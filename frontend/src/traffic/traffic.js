import * as THREE from 'three';
import { CarVisuals } from './carVisuals.js';
import { seededRandom } from '../world/textures.js';
import { TrafficSignals, axisOf } from './signals.js';

// Cars driving round the street grid on the right-hand side of the road. They turn at
// junctions, U-turn at the edge of town, queue behind each other, stop at red lights, take
// turns crossing a junction and stop for anyone in front of them. Bodywork and wheels use instanced meshes.

const LANE = 2.5; // metres from the road's centre line
const STOP_BACK = 9; // where cars wait before a junction (clear of the zebra crossing)
const CRUISE = 9; // m/s, about 32 km/h
const TURN_SPEED = 5;
const EDGE_INSET = 8; // U-turn this far inside the edge of the asphalt
const LENGTH = 4.3;
// Junctions where the roads cross, plus a turning point near each end of every road.
function buildRoadGraph(layout) {
  const xs = layout.roads.filter((r) => r.axis === 'z').map((r) => r.center).sort((a, b) => a - b);
  const zs = layout.roads.filter((r) => r.axis === 'x').map((r) => r.center).sort((a, b) => a - b);
  const edge = layout.half_extent - EDGE_INSET;
  const nodes = [];
  const find = (x, z) => {
    let n = nodes.find((m) => m.x === x && m.z === z);
    if (!n) { n = { id: nodes.length, x, z, links: [], junction: false, busy: null }; nodes.push(n); }
    return n;
  };
  const chain = (points) => {
    for (let i = 0; i < points.length - 1; i++) {
      const a = find(...points[i]), b = find(...points[i + 1]);
      a.links.push(b.id);
      b.links.push(a.id);
    }
  };
  for (const x of xs) chain([[x, -edge], ...zs.map((z) => [x, z]), [x, edge]]);
  for (const z of zs) chain([[-edge, z], ...xs.map((x) => [x, z]), [edge, z]]);
  for (const n of nodes) n.junction = n.links.length > 2;
  return nodes;
}

const right = (d) => ({ x: -d.z, z: d.x });
const dirTo = (a, b) => {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  return { x: (b.x - a.x) / len, z: (b.z - a.z) / len };
};

class Car {
  constructor(id, nodes, rand) {
    this.id = id;
    this.nodes = nodes;
    this.rand = rand;
    this.speed = 0;
    this.maxSpeed = CRUISE * (0.85 + rand() * 0.3);
    this.position = new THREE.Vector3();
    this.heading = 0;
    this.blockedFor = 0;
    this.driver = null; // 'player' while you're driving it
    this.parked = false; // left where the player got out
    this.parkedFor = 0;
    this.occupant = null;
    this.doorSwing = 0;
    this.wheelSpin = 0;
    this.frontSteer = 0;
    this.braking = false;
    this.committed = false; // decided to go through an amber
    this.waited = 0; // seconds stopped this trip, for the signal benchmark
    this.respawn();
  }

  // Start somewhere along a random road.
  respawn() {
    const { nodes, rand } = this;
    for (const n of nodes) if (n.busy === this) n.busy = null;
    const a = nodes[Math.floor(rand() * nodes.length)];
    const b = nodes[a.links[Math.floor(rand() * a.links.length)]];
    this.startStraight(a, b, 0.2 + rand() * 0.5);
    this.heading = Math.atan2(this.dir.x, this.dir.z);
    this.parked = false;
    this.driver = null;
    this.speed = 0;
    this.braking = false;
    this.frontSteer = 0;
    const p = this.pointAt(this.t);
    this.position.set(p.x, 0, p.z);
  }

  // Drive the straight part of the road from node a towards node b.
  startStraight(a, b, fraction = 0) {
    this.from = a;
    this.to = b;
    const d = dirTo(a, b);
    const r = right(d);
    const backA = a.links.length > 1 ? STOP_BACK : 0;
    const backB = STOP_BACK;
    this.dir = d;
    this.segment = {
      kind: 'straight',
      p0: { x: a.x + d.x * backA + r.x * LANE, z: a.z + d.z * backA + r.z * LANE },
      p3: { x: b.x - d.x * backB + r.x * LANE, z: b.z - d.z * backB + r.z * LANE },
    };
    this.segment.length = Math.hypot(this.segment.p3.x - this.segment.p0.x, this.segment.p3.z - this.segment.p0.z);
    this.t = fraction;
  }

  // At node `this.to`: pick where to go next and build a curve through the junction.
  startTurn() {
    const at = this.to;
    const options = at.links.filter((id) => id !== this.from.id);
    const next = this.nodes[options.length ? options[Math.floor(this.rand() * options.length)] : this.from.id];
    const dIn = this.dir;
    const dOut = dirTo(at, next);
    const rIn = right(dIn), rOut = right(dOut);
    const back = at.junction ? STOP_BACK : 0;
    const p0 = this.segment.p3;
    const p3 = { x: at.x + dOut.x * back + rOut.x * LANE, z: at.z + dOut.z * back + rOut.z * LANE };
    // A U-turn needs to swing out wider than a corner.
    const uTurn = dIn.x * dOut.x + dIn.z * dOut.z < -0.5;
    const k = uTurn ? 7 : STOP_BACK * 0.55;
    const p1 = { x: p0.x + dIn.x * k, z: p0.z + dIn.z * k };
    const p2 = { x: p3.x - dOut.x * k, z: p3.z - dOut.z * k };
    let length = 0;
    let prev = p0;
    for (let i = 1; i <= 8; i++) {
      const q = this.bezier(p0, p1, p2, p3, i / 8);
      length += Math.hypot(q.x - prev.x, q.z - prev.z);
      prev = q;
    }
    this.segment = { kind: 'turn', p0, p1, p2, p3, length, node: at, next };
    this.t = 0;
  }

  bezier(p0, p1, p2, p3, t) {
    const u = 1 - t;
    return {
      x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
      z: u * u * u * p0.z + 3 * u * u * t * p1.z + 3 * u * t * t * p2.z + t * t * t * p3.z,
    };
  }

  pointAt(t) {
    const s = this.segment;
    if (s.kind === 'straight') return { x: s.p0.x + (s.p3.x - s.p0.x) * t, z: s.p0.z + (s.p3.z - s.p0.z) * t };
    return this.bezier(s.p0, s.p1, s.p2, s.p3, t);
  }

  // How far we can drive before hitting something: other cars, people, a busy junction.
  clearAhead(cars, walkers) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    let room = Infinity;
    const check = (x, z, lateral, extra) => {
      const dx = x - this.position.x, dz = z - this.position.z;
      const ahead = dx * fx + dz * fz;
      const side = Math.abs(dx * fz - dz * fx);
      if (ahead > 0 && side < lateral) room = Math.min(room, ahead - extra);
    };
    for (const other of cars) if (other !== this) check(other.position.x, other.position.z, 1.6, LENGTH + 1.5);
    for (const w of walkers) check(w.x, w.z, 1.7, LENGTH / 2 + 1.8);
    return room;
  }

  // How far to the stop line, when the next node is a junction.
  get toLine() {
    return this.segment.kind === 'straight' && this.to.junction ? (1 - this.t) * this.segment.length : Infinity;
  }

  update(dt, cars, walkers, signals = null) {
    const s = this.segment;
    let limit = s.kind === 'turn' ? TURN_SPEED : this.maxSpeed;
    let room = this.clearAhead(cars, walkers);

    // Red lights first, then junctions are taken one car at a time. A car that has already
    // committed through an amber keeps going.
    const toLine = this.toLine;
    if (toLine < Infinity) {
      const node = this.to;
      const axis = axisOf(this.dir);
      if (this.speed < 1) this.committed = false; // stopped anyway: wait for the next green
      if (signals && !this.committed && toLine < 60) {
        if (signals.mayEnter(node.id, axis, toLine, this.speed)) {
          if (signals.light(node.id, axis) === 'amber') this.committed = true;
        } else {
          room = Math.min(room, toLine);
        }
      }
      if (node.busy && node.busy !== this) room = Math.min(room, toLine);
      else if (toLine < 12) limit = Math.min(limit, TURN_SPEED + toLine * 0.4);
    }

    const target = Math.min(limit, Math.max(0, (room - 0.5) * 1.2));
    this.braking = target < this.speed - 0.65;
    const rate = target < this.speed ? 14 : 3; // brake hard, pull away gently
    this.speed = THREE.MathUtils.lerp(this.speed, target, 1 - Math.exp(-rate * dt));
    if (this.speed < 0.05) this.speed = 0;
    this.blockedFor = this.speed === 0 && room < 4 ? this.blockedFor + dt : 0;
    if (this.speed < 0.5) this.waited += dt;

    this.t += (this.speed * dt) / Math.max(s.length, 0.01);
    if (this.t >= 1) {
      if (s.kind === 'straight') {
        if (this.to.junction) {
          const red = signals && !this.committed && !signals.mayEnter(this.to.id, axisOf(this.dir), 0, this.speed);
          if (red || (this.to.busy && this.to.busy !== this)) { this.t = 1; } else { this.to.busy = this; this.committed = false; this.startTurn(); }
        } else {
          this.startTurn();
        }
      } else {
        if (s.node.busy === this) s.node.busy = null;
        this.startStraight(s.node, s.next);
      }
    }

    const previousHeading = this.heading;
    const p = this.pointAt(Math.min(this.t, 1));
    const ahead = this.pointAt(Math.min(this.t + 0.02, 1));
    if (Math.hypot(ahead.x - p.x, ahead.z - p.z) > 1e-4) this.heading = Math.atan2(ahead.x - p.x, ahead.z - p.z);
    else if (s.kind === 'straight') this.heading = Math.atan2(this.dir.x, this.dir.z);
    const turn = this.heading - previousHeading;
    const delta = Math.atan2(Math.sin(turn), Math.cos(turn));
    const steer = this.speed > 1 && dt > 0 ? THREE.MathUtils.clamp(delta / dt * 0.25, -0.55, 0.55) : 0;
    this.frontSteer = THREE.MathUtils.damp(this.frontSteer, steer, 9, dt);
    this.position.set(p.x, 0, p.z);
  }
}

export class Traffic {
  // scene = null runs headless (tests and the signal benchmark): no meshes.
  constructor(scene, layout, count, castShadow, createDriver, seed = 99, { signalPolicy = 'fixed', Visuals = CarVisuals } = {}) {
    const rand = seededRandom(seed);
    this.nodes = buildRoadGraph(layout);
    this.cars = Array.from({ length: count }, (_, i) => new Car(i, this.nodes, rand));
    this.honked = new Set();
    this.signals = new TrafficSignals(this.nodes.filter((n) => n.junction), layout.roads, { policy: signalPolicy, rand });
    this.crossings = 0; // cars that entered a junction, for throughput

    this.visuals = scene ? new Visuals(scene, count, castShadow, rand) : null;
    this.createDriver = createDriver;
  }

  ensureOccupant(car) {
    if (car.parked || car.driver === 'player') return null;
    car.occupant ??= this.createDriver?.();
    if (car.occupant) this.seatOccupant(car, true, 0);
    return car.occupant;
  }

  seatOccupant(car, visible, dt) {
    const person = car.occupant;
    if (!person) return;
    person.object3d.visible = visible;
    if (!visible) return;
    const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
    person.position.set(car.position.x + cos * 0.39 - sin * 0.19,
      car.position.y + 0.04, car.position.z - sin * 0.39 - cos * 0.19);
    person.object3d.rotation.y = car.heading;
    person.body.update(dt, 0, dt === 0 ? 1 : (car.speed > 0 ? 4 : 8));
  }

  // walkers: [{x, z}] for everyone on foot, so drivers can stop for them.
  // Returns cars that have been stuck behind someone for a while (for a horn).
  update(dt, walkers, nightFactor, player, observer = player) {
    for (const car of this.cars) {
      if (car.driver === 'player') {
        for (const n of this.nodes) if (n.busy === car) n.busy = null;
        continue;
      }
      if (car.parked) {
        // A car you abandoned goes back into traffic once you're well away from it.
        car.parkedFor += dt;
        if (car.parkedFor > 25 && car.position.distanceTo(player) > 45) car.respawn();
        continue;
      }
      const before = car.segment;
      car.update(dt, this.cars, walkers, this.signals);
      if (before.kind === 'straight' && car.segment.kind === 'turn' && car.segment.node.junction) this.crossings++;
    }
    this.signals.update(dt, this.queues());
    for (const car of this.cars) {
      if (!this.visuals) break;
      if (car.driver === 'player' || car.parked) continue;
      const visible = car.position.distanceToSquared(observer) < 36 ** 2;
      if (visible && !car.occupant) this.ensureOccupant(car);
      this.seatOccupant(car, visible, dt);
    }
    this.visuals?.update(this.cars, dt, nightFactor);

    const honking = [];
    for (const car of this.cars) {
      if (car.blockedFor > 2.5 && !this.honked.has(car)) { this.honked.add(car); honking.push(car); }
      if (car.blockedFor === 0) this.honked.delete(car);
    }
    return honking;
  }

  // Stopped or crawling cars within 60 m of each junction's stop line, per axis.
  queues() {
    const out = new Map();
    for (const car of this.cars) {
      if (car.driver === 'player' || car.parked || car.speed > 2) continue;
      if (car.toLine > 60) continue;
      const q = out.get(car.to.id) ?? { ns: 0, ew: 0 };
      q[axisOf(car.dir)]++;
      out.set(car.to.id, q);
    }
    return out;
  }

  // Cars as pairs of circles, for collisions (optionally leaving one car out).
  colliders(except = null) {
    const out = [];
    for (const car of this.cars) {
      if (car === except) continue;
      const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
      out.push({ x: car.position.x + fx * 1.1, z: car.position.z + fz * 1.1, r: 0.95 });
      out.push({ x: car.position.x - fx * 1.1, z: car.position.z - fz * 1.1, r: 0.95 });
    }
    return out;
  }
}
