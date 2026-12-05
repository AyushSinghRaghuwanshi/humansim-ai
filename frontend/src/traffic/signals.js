// Traffic lights at every junction, obeyed by drivers and pedestrians.
//
// Each junction cycles NS green -> NS amber -> all red -> EW green -> EW amber -> all red.
// "NS" is traffic moving along the z axis and "EW" traffic moving along x. A pedestrian walks
// with the traffic that runs parallel to them, so someone walking along z crosses on NS green.
//
// The decision to end a green phase belongs to a policy:
// - fixed: a timer, the usual baseline;
// - actuated: a max-pressure heuristic that compares the two queues;
// - learned: a small network trained with PPO (training/train_signals.py) and exported as JSON.
// Safety stays outside the policy: every policy gets the same minimum and maximum green, amber
// and all-red, so a bad network can make queues longer but cannot make two greens meet.
// Plain numbers only (no Three.js), so it runs in Node tests and the headless benchmark.

export const TIMING = { minGreen: 6, maxGreen: 60, amber: 3, allRed: 1.5, fixedGreen: 20 };
export const AXES = ['ns', 'ew'];
const other = (axis) => (axis === 'ns' ? 'ew' : 'ns');
const ROAD_HALF = 5; // half the asphalt width
const CORNER = 14; // a crossing this close to a junction belongs to it

// Inputs to the learned policy; the Python environment builds the same vector.
export const SIGNAL_FEATURES = ['queue on green axis', 'queue on red axis', 'pedestrians waiting with green',
  'pedestrians waiting with red', 'time in green / max green', 'past minimum green'];
export const SIGNAL_VERSION = 1;
const QUEUE_SCALE = 10;

export function signalFeatures(j) {
  const green = j.axis, red = other(j.axis);
  return [
    Math.min(j.queue[green] / QUEUE_SCALE, 1.5), Math.min(j.queue[red] / QUEUE_SCALE, 1.5),
    Math.min(j.walkers[green] / 4, 1), Math.min(j.walkers[red] / 4, 1),
    Math.min(j.time / TIMING.maxGreen, 1), j.time >= TIMING.minGreen ? 1 : 0,
  ];
}

// The policies return true to end the current green.
export const POLICIES = {
  fixed: (j) => j.time >= TIMING.fixedGreen,
  // Max pressure: serve whichever axis has more waiting. People on foot count as two cars, so
  // nobody waits for ever at a quiet junction.
  actuated: (j) => {
    const green = j.axis, red = other(j.axis);
    const pressureGreen = j.queue[green] + 2 * j.walkers[green];
    const pressureRed = j.queue[red] + 2 * j.walkers[red];
    return pressureRed > pressureGreen + 1 || (pressureGreen === 0 && pressureRed > 0);
  },
};

// A two-layer tanh network exported by training/train_signals.py: outputs [keep, switch].
export function learnedPolicy(model) {
  if (model?.version !== SIGNAL_VERSION || model.inputs !== SIGNAL_FEATURES.length) throw new Error('incompatible signal model');
  const dense = (x, layer, act) => layer.weight.map((row, i) => {
    let s = layer.bias[i];
    for (let k = 0; k < row.length; k++) s += row[k] * x[k];
    return act ? Math.tanh(s) : s;
  });
  const policy = (j) => {
    let x = signalFeatures(j);
    for (const layer of model.hidden) x = dense(x, layer, true);
    const [keep, change] = dense(x, model.output, false);
    return change > keep;
  };
  policy.label = 'learned';
  return policy;
}

export class TrafficSignals {
  // junctions: [{id, x, z}]; roads: the layout's road list.
  constructor(junctions, roads, { policy = 'fixed', rand = Math.random } = {}) {
    this.roads = roads;
    this.list = junctions.map((n, i) => ({
      id: n.id, x: n.x, z: n.z,
      // Stagger the starting phases so the whole town doesn't switch at once.
      axis: i % 2 ? 'ns' : 'ew', stage: 'green', time: rand() * TIMING.fixedGreen * 0.8,
      queue: { ns: 0, ew: 0 }, walkers: { ns: 0, ew: 0 }, switches: 0,
    }));
    this.byId = new Map(this.list.map((j) => [j.id, j]));
    this.setPolicy(policy);
    this.version = 0; // bumps whenever any light changes, so visuals only repaint then
  }

  setPolicy(policy) {
    this.policy = typeof policy === 'function' ? policy : POLICIES[policy];
    if (!this.policy) throw new Error(`unknown signal policy ${policy}`);
    this.policyName = typeof policy === 'function' ? policy.label ?? 'custom' : policy;
  }

  // queues: Map(junctionId -> {ns, ew}) of stopped cars; the walker counts come from mayCross.
  update(dt, queues = new Map()) {
    for (const j of this.list) {
      const q = queues.get(j.id);
      j.queue.ns = q?.ns ?? 0;
      j.queue.ew = q?.ew ?? 0;
      j.time += dt;
      if (j.stage === 'green') {
        const forced = j.time >= TIMING.maxGreen;
        if (forced || (j.time >= TIMING.minGreen && this.policy(j))) this.advance(j, 'amber');
      } else if (j.stage === 'amber' && j.time >= TIMING.amber) {
        this.advance(j, 'red');
      } else if (j.stage === 'red' && j.time >= TIMING.allRed) {
        j.axis = other(j.axis);
        j.switches++;
        this.advance(j, 'green');
      }
      j.walkers.ns = 0;
      j.walkers.ew = 0;
    }
  }

  advance(j, stage) {
    j.stage = stage;
    j.time = 0;
    this.version++;
  }

  // What a head facing `axis` traffic shows.
  light(junctionId, axis) {
    const j = this.byId.get(junctionId);
    if (!j || j.axis !== axis || j.stage === 'red') return 'red';
    return j.stage;
  }

  // May a car moving along `axis` drive into the junction? On amber, only if it's too close
  // to stop comfortably.
  mayEnter(junctionId, axis, toLine = 0, speed = 0) {
    const light = this.light(junctionId, axis);
    if (light === 'green') return true;
    if (light === 'amber') return toLine < (speed * speed) / (2 * 5) + 0.5;
    return false;
  }

  // Is the leg from (ax, az) to (bx, bz) a crossing at a signalled junction? Returns the
  // junction and the axis the walker moves along, or null.
  crossingOf(ax, az, bx, bz) {
    const alongX = Math.abs(bx - ax) > Math.abs(bz - az);
    for (const road of this.roads) {
      // A walker moving along x crosses roads that run along z, and the other way round.
      if (road.axis !== (alongX ? 'z' : 'x')) continue;
      const a = alongX ? ax : az, b = alongX ? bx : bz;
      if ((a - road.center) * (b - road.center) >= 0) continue; // same side
      if (Math.min(Math.abs(a - road.center), Math.abs(b - road.center)) < ROAD_HALF - 0.5) continue; // already on it
      const across = alongX ? az : ax;
      let best = null;
      for (const j of this.list) {
        const onRoad = alongX ? j.x : j.z;
        const offset = Math.abs((alongX ? j.z : j.x) - across);
        if (onRoad === road.center && offset < CORNER && (!best || offset < best.offset)) best = { j, offset };
      }
      if (best) return { junction: best.j, axis: alongX ? 'ew' : 'ns' };
    }
    return null;
  }

  // Can someone walk from a to b now? Waiting walkers are counted for the policy.
  mayCross(ax, az, bx, bz) {
    const crossing = this.crossingOf(ax, az, bx, bz);
    if (!crossing) return true;
    const { junction: j, axis } = crossing;
    // Don't step off the kerb when the green is about to end.
    const ok = j.axis === axis && j.stage === 'green' && (j.time < TIMING.maxGreen - 6);
    if (!ok) j.walkers[axis]++;
    return ok;
  }

  stats() {
    return { policy: this.policyName, switches: this.list.reduce((s, j) => s + j.switches, 0) };
  }
}

export const axisOf = (dir) => (Math.abs(dir.x) > Math.abs(dir.z) ? 'ew' : 'ns');
