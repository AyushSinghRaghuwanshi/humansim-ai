// Police dispatch as a small multi-agent resource-allocation problem (section 22 of the brief).
// Fictional and non-violent: incidents are welfare checks on unwell residents and a presence at
// community events. Movement stays deterministic (shortest walking paths); only the decision of
// which officer goes where, and where idle officers patrol, changes between strategies.
//
//   broadcast:   the game's original rule. Every idle officer within 180 m answers (as with a
//                chase alert); if nobody is that close, the nearest goes. Random beats.
//   nearest:     the nearest idle officer by straight-line distance answers. Random beats.
//   coordinated: a planner. Officers patrol their own zone (k-medoids over the walking graph),
//                and idle officers are matched to waiting incidents to minimise total walking
//                time (exact assignment over the small cost matrix).

export const STRATEGIES = ['broadcast', 'nearest', 'coordinated'];
export const BROADCAST_RADIUS = 180;
const BEAT_RADIUS = 140;

// Shortest walking distances from one node to all others, with a predecessor tree pointing back
// towards the source (so following it from any node walks to the source).
export class WalkingDistances {
  constructor(nav) {
    this.nav = nav;
    this.cache = new Map();
  }

  from(source) {
    let tree = this.cache.get(source);
    if (tree) return tree;
    const n = this.nav.nodes.length;
    const dist = new Float64Array(n).fill(Infinity);
    const next = new Int32Array(n).fill(-1);
    dist[source] = 0;
    const heap = [[0, source]];
    const push = (item) => {
      heap.push(item);
      for (let i = heap.length - 1; i > 0;) {
        const p = (i - 1) >> 1;
        if (heap[p][0] <= heap[i][0]) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        i = p;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ;) {
          const l = 2 * i + 1, r = l + 1;
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]];
          i = m;
        }
      }
      return top;
    };
    while (heap.length) {
      const [d, u] = pop();
      if (d > dist[u]) continue;
      for (const { to, w } of this.nav.adj.get(u)) {
        if (d + w < dist[to]) {
          dist[to] = d + w;
          next[to] = u;
          push([dist[to], to]);
        }
      }
    }
    tree = { dist, next };
    if (this.cache.size > 400) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(source, tree);
    return tree;
  }

  distance(a, b) { return this.from(b).dist[a]; }

  // Node ids from a to b.
  route(a, b) {
    const { next, dist } = this.from(b);
    if (!Number.isFinite(dist[a])) return [a];
    const out = [a];
    while (out[out.length - 1] !== b) out.push(next[out[out.length - 1]]);
    return out;
  }
}

// k-medoids over walking-graph nodes (k-means++ start, straight-line distance, then snapped to
// the member nearest the centroid). Returns one zone per officer: { centre, nodes }.
export function patrolZones(nav, k, rand) {
  const nodes = nav.nodes;
  const centres = [nodes[Math.floor(rand() * nodes.length)]];
  while (centres.length < k) {
    const d2 = nodes.map((n) => Math.min(...centres.map((c) => (c.x - n.x) ** 2 + (c.z - n.z) ** 2)));
    let t = rand() * d2.reduce((a, b) => a + b, 0);
    let pick = nodes.length - 1;
    for (let i = 0; i < d2.length; i++) if ((t -= d2[i]) <= 0) { pick = i; break; }
    centres.push(nodes[pick]);
  }
  let members = [];
  for (let iteration = 0; iteration < 12; iteration++) {
    members = centres.map(() => []);
    for (const n of nodes) {
      let best = 0, bd = Infinity;
      centres.forEach((c, i) => { const d = (c.x - n.x) ** 2 + (c.z - n.z) ** 2; if (d < bd) { bd = d; best = i; } });
      members[best].push(n);
    }
    for (let i = 0; i < k; i++) {
      if (!members[i].length) continue;
      const mx = members[i].reduce((a, n) => a + n.x, 0) / members[i].length;
      const mz = members[i].reduce((a, n) => a + n.z, 0) / members[i].length;
      centres[i] = members[i].reduce((b, n) => ((n.x - mx) ** 2 + (n.z - mz) ** 2 < (b.x - mx) ** 2 + (b.z - mz) ** 2 ? n : b));
    }
  }
  return centres.map((c, i) => ({ centre: c.id, nodes: members[i].map((n) => n.id) }));
}

// Exact minimum-cost assignment of rows to columns (rows <= 8 or columns <= 8 in practice):
// depth-first branch and bound. Returns [[row, column], ...] covering min(rows, columns) pairs.
export function assign(cost) {
  const rows = cost.length, cols = rows ? cost[0].length : 0;
  if (!rows || !cols) return [];
  const transpose = rows > cols;
  const c = transpose ? cost[0].map((_, j) => cost.map((row) => row[j])) : cost;
  const n = c.length, m = c[0].length;
  let best = Infinity, bestPick = null;
  const pick = new Array(n);
  const used = new Array(m).fill(false);
  const minRow = c.map((row) => Math.min(...row));
  const rest = (i) => { let s = 0; for (let r = i; r < n; r++) s += minRow[r]; return s; };
  const search = (i, total) => {
    if (total + rest(i) >= best) return;
    if (i === n) { best = total; bestPick = pick.slice(); return; }
    const order = [...c[i].keys()].filter((j) => !used[j]).sort((a, b) => c[i][a] - c[i][b]);
    for (const j of order) {
      used[j] = true; pick[i] = j;
      search(i + 1, total + c[i][j]);
      used[j] = false;
    }
  };
  search(0, 0);
  return bestPick.map((j, i) => (transpose ? [j, i] : [i, j]));
}

// Decide who answers which incidents. officers: [{ id, node, idle, zone }], incidents waiting
// for an officer: [{ id, node, x, z }]. Returns Map(officer id -> incident id).
export function dispatch(strategy, officers, incidents, nav, walking) {
  const out = new Map();
  const idle = officers.filter((o) => o.idle);
  if (!incidents.length || !idle.length) return out;
  const at = (o) => nav.nodes[o.node];
  if (strategy === 'broadcast') {
    for (const incident of incidents) {
      const free = idle.filter((o) => !out.has(o.id));
      const near = free.filter((o) => Math.hypot(at(o).x - incident.x, at(o).z - incident.z) < BROADCAST_RADIUS);
      const answering = near.length ? near : free.sort((a, b) => Math.hypot(at(a).x - incident.x, at(a).z - incident.z)
        - Math.hypot(at(b).x - incident.x, at(b).z - incident.z)).slice(0, 1);
      for (const o of answering) out.set(o.id, incident.id);
    }
    return out;
  }
  if (strategy === 'nearest') {
    for (const incident of incidents) {
      const free = idle.filter((o) => !out.has(o.id));
      if (!free.length) break;
      const o = free.reduce((b, x) => (Math.hypot(at(x).x - incident.x, at(x).z - incident.z) < Math.hypot(at(b).x - incident.x, at(b).z - incident.z) ? x : b));
      out.set(o.id, incident.id);
    }
    return out;
  }
  // coordinated: exact assignment on walking distance, at most 8 incidents considered at once.
  const waiting = incidents.slice(0, 8);
  const cost = idle.map((o) => waiting.map((incident) => walking.distance(o.node, incident.node)));
  for (const [i, j] of assign(cost)) out.set(idle[i].id, waiting[j].id);
  return out;
}

// A patrol destination: anywhere within a couple of blocks (broadcast, nearest) or anywhere in
// the officer's own zone (coordinated).
export function beat(strategy, officer, nav, rand, zones) {
  if (strategy === 'coordinated' && zones?.[officer.zone]) {
    const own = zones[officer.zone].nodes;
    return own[Math.floor(rand() * own.length)];
  }
  const here = nav.nodes[officer.node];
  for (let attempt = 0; attempt < 10; attempt++) {
    const node = nav.nodes[Math.floor(rand() * nav.nodes.length)];
    if (Math.hypot(node.x - here.x, node.z - here.z) < BEAT_RADIUS) return node.id;
  }
  return officer.node;
}

// Headless benchmark of one strategy on one incident stream. Times in seconds of walking.
export function simulateDispatch({ nav, walking = new WalkingDistances(nav), strategy, officers = 6, incidents, seconds,
  rand, speed = 1.35, onScene = 30, deadline = 240, coverRadius = 60, sample = 120 }) {
  const zones = patrolZones(nav, officers, rand);
  const start = zones.map((z) => z.centre);
  const cops = Array.from({ length: officers }, (_, i) => ({ id: i, zone: i, node: start[i], x: nav.nodes[start[i]].x, z: nav.nodes[start[i]].z,
    route: [], task: null, busy: 0, idle: true }));
  const samples = Array.from({ length: sample }, () => nav.nodes[Math.floor(rand() * nav.nodes.length)]);
  const open = [];
  const done = [];
  let covered = 0, ticks = 0, next = 0;
  const go = (cop, node) => { cop.route = walking.route(cop.node, node).slice(1); };
  for (let t = 0; t < seconds; t++) {
    while (next < incidents.length && incidents[next].at <= t) {
      const s = incidents[next++];
      const node = nav.nearest(s.x, s.z);
      open.push({ ...s, node, x: nav.nodes[node].x, z: nav.nodes[node].z, assigned: [], arrived: null, attended: 0, finished: null });
    }
    const waiting = open.filter((s) => !s.assigned.length);
    const orders = dispatch(strategy, cops.map((c) => ({ ...c, idle: !c.task })), waiting, nav, walking);
    for (const [id, incidentId] of orders) {
      const cop = cops[id];
      const s = open.find((x) => x.id === incidentId);
      cop.task = s;
      s.assigned.push(id);
      go(cop, s.node);
    }
    for (const cop of cops) {
      let budget = speed;
      while (budget > 0 && cop.route.length) {
        const target = nav.nodes[cop.route[0]];
        const d = Math.hypot(target.x - cop.x, target.z - cop.z);
        if (d <= budget) { cop.x = target.x; cop.z = target.z; cop.node = cop.route.shift(); budget -= d; }
        else { cop.x += (target.x - cop.x) * budget / d; cop.z += (target.z - cop.z) * budget / d; budget = 0; }
      }
      const s = cop.task;
      if (s) {
        cop.busy++;
        if (!cop.route.length) {
          if (s.arrived == null) s.arrived = t;
          if (s.finished == null && ++s.attended >= onScene) s.finished = t;
          if (s.finished != null) cop.task = null; // back to normal duties
        }
      } else if (!cop.route.length) {
        go(cop, beat(strategy, cop, nav, rand, zones));
      }
    }
    for (let i = open.length - 1; i >= 0; i--) if (open[i].finished != null) done.push(...open.splice(i, 1));
    // Coverage: share of sample points within coverRadius of an officer who is free to respond.
    const free = cops.filter((c) => !c.task);
    covered += samples.filter((p) => free.some((c) => Math.hypot(c.x - p.x, c.z - p.z) <= coverRadius)).length / samples.length;
    ticks++;
  }
  // Judge only incidents that had the full deadline to be dealt with before the run ended.
  const all = [...done, ...open].filter((s) => s.at <= seconds - deadline);
  const answered = all.filter((s) => s.arrived != null);
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
  return {
    strategy,
    incidents: all.length,
    response_seconds: mean(answered.map((s) => s.arrived - s.at)),
    completed_within_deadline: all.length ? all.filter((s) => s.finished != null && s.finished - s.at <= deadline).length / all.length : NaN,
    redundant_per_incident: all.length ? all.reduce((a, s) => a + Math.max(0, s.assigned.length - 1), 0) / all.length : NaN,
    coverage: covered / ticks,
    utilisation: cops.reduce((a, c) => a + c.busy, 0) / (cops.length * seconds),
  };
}

// A reproducible stream of incidents at residents' usual haunts (destinations).
export function incidentStream(layout, rand, { seconds = 1200, every = 45 } = {}) {
  const places = layout.destinations.filter((d) => d.kind !== 'home');
  const out = [];
  for (let t = rand() * every, id = 0; t < seconds; t += -Math.log(1 - rand()) * every) {
    const p = places[Math.floor(rand() * places.length)];
    const node = layout.nav_nodes[p.node];
    out.push({ id: id++, at: Math.floor(t), x: node.x, z: node.z });
  }
  return out;
}
