import * as THREE from 'three';
import { CarVisuals } from './carVisuals.js';
import { seededRandom } from '../world/textures.js';
import { TrafficSignals, axisOf } from './signals.js';
import { Fleet, kerbOffset, laneDirection } from './fleet.js';
import { VEHICLE_TYPES } from './vehicleTypes.js';
import { driverProfile } from './driverProfiles.js';

// Vehicles driving round the street grid on the right-hand side of the road. They turn at
// junctions (indicating first), U-turn at the edge of town, queue behind each other, stop at
// red lights, take turns crossing a junction, don't enter one unless the exit is clear, and
// stop for anyone in front of them. Each driver has their own bounded style (driverProfiles.js).
// Police cars and the ambulance now and then run a response trip with their lights on; the
// traffic ahead of them slows and pulls towards the kerb where there is room.
//
// Every vehicle comes from the fleet registry (fleet.js). Some stand in kerbside parking
// slots; fleet.unparkVehicle() makes one pull out and join the traffic, fleet.parkVehicle()
// makes one drive to a slot and park there.
//
// Collision prevention stays deterministic: a vehicle's speed is capped by the free room in
// front of it (other vehicles, people, the stop line, a busy junction), whatever its profile.

const LANE = 1.9; // metres from the road's centre line to the middle of the driving lane
const STOP_BACK = 9; // where a turn ends after a junction (clear of the crossing)
const STOP_FRONT = 8.9; // where the front bumper waits before a junction (stop line at 8.5)
const TURN_SPEED = 5;
const EDGE_INSET = 8; // U-turn this far inside the edge of the asphalt
const PULL_OUT = 8; // metres driven while easing out of a kerbside slot...
const PULL_IN = 7; // ...and into one (slots are 12 m apart, so the neighbours stay clear)
const YIELD_SHIFT = 1.2; // how far towards the kerb a car moves to let an emergency vehicle by
const RESPONDER_SHIFT = -0.9; // and how far towards the centre line the emergency vehicle moves
const RESPONSE_SPEED = 13; // m/s on a response trip

// Junctions where the roads cross, plus a turning point near each end of every road.
export function buildRoadGraph(layout) {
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
// +1 right turn, -1 left turn or U-turn, 0 straight on (traffic keeps to the right).
export function turnSign(dIn, dOut) {
  if (dIn.x * dOut.x + dIn.z * dOut.z < -0.5) return -1;
  const cross = dIn.x * dOut.z - dIn.z * dOut.x;
  return cross > 0.5 ? 1 : cross < -0.5 ? -1 : 0;
}

// Shortest way to drive along the directed road edge from -> to, starting on edge a -> b
// (no U-turns except at the dead ends near the edge of town). Returns the nodes to visit
// after b, ending with `to`, or null.
export function routeTo(nodes, a, b, from, to) {
  const key = (u, v) => u * 1000 + v;
  const start = key(a, b);
  const prev = new Map([[start, null]]);
  const queue = [[a, b]];
  while (queue.length) {
    const [u, v] = queue.shift();
    const options = nodes[v].links.length > 1 ? nodes[v].links.filter((w) => w !== u) : nodes[v].links;
    for (const w of options) {
      const k = key(v, w);
      if (prev.has(k)) continue;
      prev.set(k, key(u, v));
      if (v === from && w === to) {
        const path = [];
        for (let c = k; c !== start; c = prev.get(c)) path.unshift(c % 1000);
        return path;
      }
      queue.push([v, w]);
    }
  }
  return null;
}

class Car {
  constructor(record, traffic, rand) {
    this.id = record.id;
    this.type = record.type;
    this.colour = record.colour;
    this.spec = VEHICLE_TYPES[record.type];
    this.length = this.spec.length;
    this.halfWidth = this.spec.width / 2;
    this.emergency = Boolean(this.spec.emergency);
    this.profile = driverProfile(record.id, record.type);
    this.traffic = traffic;
    this.nodes = traffic.nodes;
    this.rand = rand;
    this.speed = 0;
    this.maxSpeed = this.profile.preferredSpeed;
    this.position = new THREE.Vector3();
    this.heading = 0;
    this.blockedFor = 0;
    this.driver = null; // 'player' while you're driving it
    this.parked = false; // standing still: left by the player, or in a kerbside slot
    this.kerbParked = false; // in a fleet parking slot
    this.parkedFor = 0;
    this.occupant = null;
    this.doorSwing = 0;
    this.wheelSpin = 0;
    this.frontSteer = 0;
    this.braking = false;
    this.indicator = 0; // -1 left, +1 right
    this.committed = false; // decided to go through an amber
    this.waited = 0; // seconds stopped this trip, for the signal benchmark
    this.lateral = 0; // metres towards the kerb from the middle of the lane
    this.lateralTarget = 0;
    this.pull = null; // {from, to, progress}: easing out of or into a slot
    this.parkTarget = null; // slot record it is driving to
    this.route = null;
    this.reacting = 0;
    this.emergencyActive = false;
    this.yieldingTo = null;
    this.next = null;
  }

  // Start somewhere along a random road, with room in the lane (keeping the roomiest of a
  // few tries).
  respawn(cars = []) {
    const { nodes, rand } = this;
    for (const n of nodes) if (n.busy === this) n.busy = null;
    let best = null;
    for (let attempt = 0; attempt < 24; attempt++) {
      const a = nodes[Math.floor(rand() * nodes.length)];
      const b = nodes[a.links[Math.floor(rand() * a.links.length)]];
      const t = 0.1 + rand() * 0.75;
      this.startStraight(a, b, t);
      const p = this.pointAt(t);
      let room = Infinity;
      for (const c of cars) {
        if (c === this || c.kerbParked || c.from === undefined) continue;
        const dx = c.position.x - p.x, dz = c.position.z - p.z;
        if (Math.abs(dx * this.dir.z - dz * this.dir.x) > 1.6) continue; // another lane
        room = Math.min(room, Math.abs(dx * this.dir.x + dz * this.dir.z));
      }
      if (!best || room > best.room) best = { a, b, t, room };
      if (room > 14) break;
    }
    this.startStraight(best.a, best.b, best.t);
    const p = this.pointAt(best.t);
    this.position.set(p.x, 0, p.z);
    this.heading = Math.atan2(this.dir.x, this.dir.z);
    this.parked = false;
    this.kerbParked = false;
    this.driver = null;
    this.speed = 0;
    this.braking = false;
    this.frontSteer = 0;
    this.lateral = this.lateralTarget = 0;
    this.pull = null;
    this.route = null;
    this.blockedFor = 0;
  }

  // Drive the straight part of the road from node a towards node b.
  startStraight(a, b, fraction = 0) {
    this.from = a;
    this.to = b;
    const d = dirTo(a, b);
    const r = right(d);
    const backA = a.links.length > 1 ? STOP_BACK : 0;
    // Wait with the front bumper behind the stop line, whatever the vehicle's length.
    const backB = b.junction ? STOP_FRONT + this.length / 2 : STOP_BACK;
    this.dir = d;
    this.segment = {
      kind: 'straight',
      p0: { x: a.x + d.x * backA + r.x * LANE, z: a.z + d.z * backA + r.z * LANE },
      p3: { x: b.x - d.x * backB + r.x * LANE, z: b.z - d.z * backB + r.z * LANE },
    };
    this.segment.length = Math.hypot(this.segment.p3.x - this.segment.p0.x, this.segment.p3.z - this.segment.p0.z);
    this.t = fraction;
    this.next = this.chooseNext();
  }

  // Where to go after this.to: the route to a parking slot if there is one, else at random.
  chooseNext() {
    const at = this.to;
    const target = this.parkTarget;
    if (target && !this.route?.length) this.route = routeTo(this.nodes, this.from.id, at.id, target.fromNode, target.toNode);
    if (this.route?.length) {
      const id = this.route.shift();
      if (at.links.includes(id)) return this.nodes[id];
      this.route = null;
    }
    const options = at.links.filter((id) => id !== this.from.id);
    return this.nodes[options.length ? options[Math.floor(this.rand() * options.length)] : this.from.id];
  }

  // At node `this.to`: build a curve through the junction towards this.next.
  startTurn() {
    const at = this.to;
    const next = this.next ?? this.chooseNext();
    const dIn = this.dir;
    const dOut = dirTo(at, next);
    const rOut = right(dOut);
    const back = at.junction ? STOP_BACK : 0;
    const p0 = this.segment.p3;
    const p3 = { x: at.x + dOut.x * back + rOut.x * LANE, z: at.z + dOut.z * back + rOut.z * LANE };
    // A U-turn needs to swing out wider than a corner.
    const uTurn = dIn.x * dOut.x + dIn.z * dOut.z < -0.5;
    const k = uTurn ? 7 : Math.hypot(p3.x - p0.x, p3.z - p0.z) * 0.36;
    const p1 = { x: p0.x + dIn.x * k, z: p0.z + dIn.z * k };
    const p2 = { x: p3.x - dOut.x * k, z: p3.z - dOut.z * k };
    let length = 0;
    let prev = p0;
    for (let i = 1; i <= 8; i++) {
      const q = this.bezier(p0, p1, p2, p3, i / 8);
      length += Math.hypot(q.x - prev.x, q.z - prev.z);
      prev = q;
    }
    this.segment = { kind: 'turn', p0, p1, p2, p3, length, node: at, next, sign: turnSign(dIn, dOut) };
    this.t = 0;
  }

  // Where the turn out of the next junction ends: it must have room before we go in.
  exitPoint() {
    const at = this.to, next = this.next;
    if (!next) return null;
    const dOut = dirTo(at, next);
    const rOut = right(dOut);
    return { x: at.x + dOut.x * (STOP_BACK + 1) + rOut.x * LANE, z: at.z + dOut.z * (STOP_BACK + 1) + rOut.z * LANE };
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

  // Put the car on the road position (segment point plus the sideways offset).
  place() {
    const p = this.pointAt(Math.min(this.t, 1));
    const r = this.segment.kind === 'straight' ? right(this.dir) : { x: 0, z: 0 };
    this.position.set(p.x + r.x * this.lateral, 0, p.z + r.z * this.lateral);
  }

  // How far we can drive before hitting something: other vehicles, people.
  clearAhead(cars, walkers) {
    if (this.segment.kind === 'turn') return this.clearAlongTurn(cars, walkers);
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    let room = Infinity;
    const gap = this.profile.followGap;
    for (const other of cars) {
      if (other === this) continue;
      const dx = other.position.x - this.position.x, dz = other.position.z - this.position.z;
      const ahead = dx * fx + dz * fz;
      if (ahead <= 0 || ahead > 80) continue;
      const side = Math.abs(dx * fz - dz * fx);
      // Normally anything within 1.6 m sideways is in our lane. An emergency vehicle squeezing
      // past cars that have pulled over only counts what its body would actually touch.
      const lateral = this.emergencyActive && other.yieldingTo === this ? this.halfWidth + other.halfWidth + 0.03 : 1.6;
      if (side < lateral) room = Math.min(room, ahead - (this.length + other.length) / 2 - gap);
    }
    for (const w of walkers) {
      const dx = w.x - this.position.x, dz = w.z - this.position.z;
      const ahead = dx * fx + dz * fz;
      if (ahead > 0 && Math.abs(dx * fz - dz * fx) < 1.7) room = Math.min(room, ahead - this.length / 2 - 1.8);
    }
    return room;
  }

  // In a junction a straight look-ahead would sweep across the queues waiting at the other
  // stop lines, so follow the curve itself (and a little of the road beyond it) instead.
  clearAlongTurn(cars, walkers) {
    const s = this.segment;
    const samples = [];
    let prev = this.pointAt(this.t), along = 0;
    for (let i = 1; i <= 8; i++) {
      const q = this.pointAt(this.t + ((1 - this.t) * i) / 8);
      along += Math.hypot(q.x - prev.x, q.z - prev.z);
      samples.push({ x: q.x, z: q.z, along });
      prev = q;
    }
    const out = dirTo(s.node, s.next);
    for (let k = 2; k <= 18; k += 2) samples.push({ x: s.p3.x + out.x * k, z: s.p3.z + out.z * k, along: along + k });
    let room = Infinity;
    const gap = this.profile.followGap;
    for (const other of cars) {
      if (other === this) continue;
      const dx = other.position.x - this.position.x, dz = other.position.z - this.position.z;
      if (dx * dx + dz * dz > 40 ** 2) continue;
      for (const p of samples) {
        if (Math.hypot(other.position.x - p.x, other.position.z - p.z) < 1.5) {
          room = Math.min(room, p.along - (this.length + other.length) / 2 - gap + 1);
          break;
        }
      }
    }
    for (const w of walkers) {
      for (const p of samples) {
        if (p.along > 20) break;
        if (Math.hypot(w.x - p.x, w.z - p.z) < 1.7) { room = Math.min(room, p.along - this.length / 2 - 1.2); break; }
      }
    }
    return room;
  }

  // How far to the stop line, when the next node is a junction.
  get toLine() {
    return this.segment.kind === 'straight' && this.to.junction ? (1 - this.t) * this.segment.length : Infinity;
  }

  // Is the lane next to a kerbside slot clear enough to pull out into?
  laneClear(cars) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const r = right(this.dir);
    for (const other of cars) {
      if (other === this || other.kerbParked) continue;
      const dx = other.position.x - this.position.x, dz = other.position.z - this.position.z;
      const ahead = dx * fx + dz * fz;
      const laneSide = dx * r.x + dz * r.z + this.lateral;
      if (Math.abs(laneSide) < 1.8 && ahead > -24 && ahead < 8 + this.length) return false;
    }
    return true;
  }

  update(dt, cars, walkers, signals = null) {
    const s = this.segment;
    const profile = this.profile;
    let limit = s.kind === 'turn' ? TURN_SPEED : this.emergencyActive ? RESPONSE_SPEED : this.maxSpeed;
    let room = this.clearAhead(cars, walkers);

    // Red lights first, then junctions are taken one car at a time. A car that has already
    // committed through an amber keeps going. An emergency vehicle on a response may go
    // through a red at crawling speed, but still only into an empty junction.
    const toLine = this.toLine;
    if (toLine < Infinity) {
      const node = this.to;
      const axis = axisOf(this.dir);
      if (this.speed < 1) this.committed = false; // stopped anyway: wait for the next green
      if (signals && !this.committed && toLine < 60) {
        if (signals.mayEnter(node.id, axis, toLine, this.speed)) {
          if (signals.light(node.id, axis) === 'amber') this.committed = true;
        } else if (this.emergencyActive) {
          limit = Math.min(limit, 3 + toLine * 0.35);
        } else {
          room = Math.min(room, toLine);
        }
      }
      // Don't drive into the junction unless the exit is clear (keep the box clear).
      if ((node.busy && node.busy !== this) || (toLine < 15 && !this.exitClear(cars))) room = Math.min(room, toLine);
      else if (toLine < 12) limit = Math.min(limit, TURN_SPEED + toLine * 0.4);
    }

    // Easing out of or into a kerbside slot, and the stop at the slot itself.
    if (this.pull) limit = Math.min(limit, 4);
    let slotStop = null;
    if (this.parkTarget && !this.pull && s.kind === 'straight' && this.from.id === this.parkTarget.fromNode && this.to.id === this.parkTarget.toNode) {
      const along = (this.slotT(this.parkTarget) - this.t) * s.length;
      if (along > -0.5) {
        slotStop = along;
        room = Math.min(room, along + 0.3);
        if (along < 45) this.indicator = 1;
        this.lateralTarget = this.kerbLateral() * THREE.MathUtils.smoothstep(1 - along / PULL_IN, 0, 1);
        limit = Math.min(limit, 2.2 + along * 0.35);
      }
    }
    if (this.yieldingTo) limit = Math.min(limit, 2.5);

    let target = Math.min(limit, Math.max(0, (room - 0.5) * 1.2));
    // Just been hit (traffic/driving.js crash): the driver stops for a moment.
    if (this.stunned > 0) { this.stunned -= dt; target = 0; }
    // A moment's reaction before moving off from a standstill.
    if (this.speed < 0.3 && target > 1.5) {
      if (this.reacting <= 0) this.reacting = profile.reactionDelay;
      this.reacting -= dt;
      if (this.reacting > 0) target = 0;
    } else if (this.speed > 1) this.reacting = 0;
    this.braking = target < this.speed - 0.65;
    const rate = target < this.speed ? profile.braking : profile.acceleration * 0.75;
    this.speed = THREE.MathUtils.lerp(this.speed, target, 1 - Math.exp(-rate * dt));
    if (this.speed < 0.05) this.speed = 0;
    this.blockedFor = this.speed === 0 && room < 4 ? this.blockedFor + dt : 0;
    if (this.speed < 0.5) this.waited += dt;

    const travelled = this.speed * dt;
    this.t += travelled / Math.max(s.length, 0.01);
    if (this.t >= 1) {
      if (s.kind === 'straight') {
        if (this.to.junction) {
          const red = signals && !this.committed && !this.emergencyActive && !signals.mayEnter(this.to.id, axisOf(this.dir), 0, this.speed);
          if (red || (this.to.busy && this.to.busy !== this) || !this.exitClear(cars)) {
            this.t = 1;
          } else {
            this.to.busy = this;
            this.committed = false;
            this.startTurn();
          }
        } else {
          this.startTurn();
        }
      } else {
        if (s.node.busy === this) s.node.busy = null;
        this.startStraight(s.node, s.next);
      }
    }

    // Sideways: pulling out of a slot, pulling over for an emergency vehicle, parking.
    // Vehicles can't slide sideways: the offset changes at most half a metre per metre driven.
    if (this.pull) {
      this.pull.progress += travelled;
      const k = THREE.MathUtils.smoothstep(this.pull.progress / PULL_OUT, 0, 1);
      this.lateral = this.pull.from + (this.pull.to - this.pull.from) * k;
      this.indicator = -1;
      if (k >= 1) { this.pull = null; this.lateral = this.lateralTarget = 0; this.indicator = 0; }
    } else {
      const goal = slotStop !== null || (this.segment.kind === 'straight' && this.toLine >= 16) ? this.lateralTarget : 0;
      const step = 0.5 * travelled;
      this.lateral += THREE.MathUtils.clamp(goal - this.lateral, -step, step);
    }

    // Indicators: before and through a turn.
    if (!this.pull && slotStop === null) {
      if (this.segment.kind === 'turn') this.indicator = this.segment.sign;
      else if ((this.toLine < 32 || (!this.to.junction && (1 - this.t) * this.segment.length < 25)) && this.next) {
        this.indicator = turnSign(this.dir, dirTo(this.to, this.next));
      } else this.indicator = 0;
    }

    const previousHeading = this.heading;
    const before = { x: this.position.x, z: this.position.z };
    this.place();
    const mx = this.position.x - before.x, mz = this.position.z - before.z;
    if (mx * mx + mz * mz > 1e-5) this.heading = Math.atan2(mx, mz);
    else if (this.segment.kind === 'straight' && this.lateral === 0) this.heading = Math.atan2(this.dir.x, this.dir.z);
    const turn = this.heading - previousHeading;
    const delta = Math.atan2(Math.sin(turn), Math.cos(turn));
    const steer = this.speed > 0.5 && dt > 0 ? THREE.MathUtils.clamp((delta / dt) * 0.25, -0.55, 0.55) : 0;
    this.frontSteer = THREE.MathUtils.damp(this.frontSteer, steer, 9, dt);

    if (slotStop !== null && slotStop < 0.35 && this.speed < 0.4) this.traffic.finishParking(this);
  }

  // Lateral offset that puts this vehicle against the kerb.
  kerbLateral() {
    return kerbOffset(this.traffic.layout, this.type) - LANE;
  }

  // Fraction along the current straight where a slot is (by projecting it on the segment).
  slotT(slot) {
    const s = this.segment;
    const dx = s.p3.x - s.p0.x, dz = s.p3.z - s.p0.z;
    return ((slot.x - s.p0.x) * dx + (slot.z - s.p0.z) * dz) / (dx * dx + dz * dz);
  }

  // Would entering the junction now block it? (Keep the box clear: no gridlock.)
  exitClear(cars) {
    const exit = this.exitPoint();
    if (!exit) return true;
    const out = dirTo(this.to, this.next);
    for (const other of cars) {
      if (other === this || other.kerbParked) continue;
      const dx = other.position.x - exit.x, dz = other.position.z - exit.z;
      const along = dx * out.x + dz * out.z, side = Math.abs(dx * out.z - dz * out.x);
      if (side < 1.6 && Math.abs(along) < other.length / 2 + this.length / 2 + 0.5) return false;
    }
    return true;
  }
}

export class Traffic {
  // scene = null runs headless (tests and the signal benchmark): no meshes.
  // count: moving vehicles. options.parked: vehicles standing in kerbside slots.
  // options.emergencies: police/ambulance response trips (on by default when drawn).
  constructor(scene, layout, count, castShadow, createDriver, seed = 99, {
    signalPolicy = 'fixed', Visuals = CarVisuals, parked = 0, quality = {}, emergencies = Boolean(scene), playerParking = null,
  } = {}) {
    const rand = seededRandom(seed);
    this.layout = layout;
    this.nodes = buildRoadGraph(layout);
    this.fleet = Fleet.build(layout, { moving: count, parked, seed: seed * 31 + 7 });
    this.cars = this.fleet.vehicles.map((record) => new Car(record, this, rand));
    this.byId = new Map(this.cars.map((c) => [c.id, c]));
    for (const car of this.cars) {
      const record = this.fleet.getVehicle(car.id);
      if (record.state === 'parked') this.placeInSlot(car, this.fleet.getSlot(record.slotId));
      else car.respawn(this.cars);
    }
    if (playerParking) {
      const car = new Car({ id: 'player-parking', type: 'hatchback', colour: '#496c8b' }, this, rand);
      car.position.set(playerParking.x, 0, playerParking.z);
      car.heading = playerParking.heading;
      car.parked = true;
      car.playerOnly = true;
      this.cars.push(car);
      this.byId.set(car.id, car);
    }
    this.honked = new Set();
    this.signals = new TrafficSignals(this.nodes.filter((n) => n.junction), layout.roads, { policy: signalPolicy, rand });
    this.crossings = 0; // cars that entered a junction, for throughput
    this.rand = rand;
    this.emergencies = emergencies;
    this.nextResponse = 40 + rand() * 60;
    this.observer = { x: 0, z: 0 };

    this.visuals = scene ? new Visuals(scene, this.cars, castShadow, quality) : null;
    this.createDriver = createDriver;
    this.fleet.subscribe((event) => this.onFleetEvent(event));
  }

  // The directed road edge (and its nodes) a slot's lane runs along.
  slotEdge(slot) {
    if (slot.fromNode !== undefined) return slot;
    const d = laneDirection(slot.axis, slot.side);
    const onRoad = this.nodes.filter((n) => (slot.axis === 'z' ? n.x === slot.roadCenter : n.z === slot.roadCenter));
    const along = (n) => (slot.axis === 'z' ? n.z : n.x) * (slot.axis === 'z' ? d.z : d.x);
    const here = slot.along * (slot.axis === 'z' ? d.z : d.x);
    onRoad.sort((a, b) => along(a) - along(b));
    for (let i = 0; i < onRoad.length - 1; i++) {
      if (along(onRoad[i]) <= here && here <= along(onRoad[i + 1])) {
        slot.fromNode = onRoad[i].id;
        slot.toNode = onRoad[i + 1].id;
        return slot;
      }
    }
    return null;
  }

  // Stand a car in a slot (instantly).
  placeInSlot(car, slot) {
    const edge = this.slotEdge(slot);
    for (const n of this.nodes) if (n.busy === car) n.busy = null;
    car.startStraight(this.nodes[edge.fromNode], this.nodes[edge.toNode]);
    car.t = car.slotT(slot);
    car.lateral = car.lateralTarget = car.kerbLateral();
    car.place();
    car.heading = Math.atan2(car.dir.x, car.dir.z);
    car.speed = 0;
    car.parked = car.kerbParked = true;
    car.pull = null;
    car.parkTarget = null;
    car.route = null;
    car.indicator = 0;
    car.braking = false;
    car.emergencyActive = false;
    car.frontSteer = 0;
    if (car.occupant) car.occupant.object3d.visible = false;
  }

  // Leave a slot: ease out into the lane once it is clear.
  pullOut(car) {
    car.parked = car.kerbParked = false;
    car.pull = { from: car.lateral, to: 0, progress: 0, waiting: true };
    car.lateralTarget = 0;
  }

  finishParking(car) {
    const slot = car.parkTarget;
    car.parkTarget = null;
    this.placeInSlot(car, slot);
    this.fleet.arrived(car.id);
  }

  // Head for a slot: route there on the road graph.
  sendToSlot(car, slot) {
    const edge = this.slotEdge(slot);
    car.parkTarget = edge;
    const turning = car.segment.kind === 'turn';
    const a = turning ? car.segment.node.id : car.from.id;
    const b = turning ? car.segment.next.id : car.to.id;
    const already = a === edge.fromNode && b === edge.toNode && (turning || car.slotT(edge) - car.t > 0.02);
    if (already) { car.route = null; return; }
    car.route = routeTo(this.nodes, a, b, edge.fromNode, edge.toNode);
    if (!turning && car.route) car.next = car.route.length ? this.nodes[car.route.shift()] : car.next;
  }

  onFleetEvent(event) {
    const car = this.byId.get(event.vehicleId);
    if (!car) return;
    if (event.type === 'parked') {
      // Parked at once (immediate): appear in the slot.
      if (car.driver !== 'player') this.placeInSlot(car, this.fleet.getSlot(event.slotId));
    } else if (event.type === 'unpark') {
      car.parkTarget = null;
      car.route = null;
      if (car.kerbParked) this.pullOut(car);
    } else if (event.type === 'park') {
      const slot = this.fleet.getSlot(event.slotId);
      if (car.kerbParked) this.pullOut(car);
      if (car.driver !== 'player' && !car.parked) this.sendToSlot(car, slot);
      else car.parkTarget = this.slotEdge(slot); // after the player is done with it
    }
  }

  // The resident AI can use the fleet directly (traffic.fleet); these are conveniences.
  listSlots() { return this.fleet.listSlots(); }
  nearestFreeSlot(x, z, buildingId) { return this.fleet.nearestFreeSlot(x, z, buildingId); }
  claimVehicle(vehicleId, ownerId) { return this.fleet.claimVehicle(vehicleId, ownerId); }
  parkVehicle(vehicleId, slotId, options) { return this.fleet.parkVehicle(vehicleId, slotId, options); }
  unparkVehicle(vehicleId) { return this.fleet.unparkVehicle(vehicleId); }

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
    const seat = { x: car.spec.width / 2 - 0.52, y: car.spec.seatY, z: car.spec.driverZ };
    person.position.set(car.position.x + cos * seat.x + sin * seat.z, car.position.y + seat.y + 0.02,
      car.position.z - sin * seat.x + cos * seat.z);
    person.object3d.rotation.y = car.heading;
    person.body.update(dt, 0, dt === 0 ? 1 : (car.speed > 0 ? 4 : 8));
  }

  // Police and ambulance now and then drive with lights on for a while.
  updateEmergencies(dt) {
    if (!this.emergencies) return;
    for (const car of this.cars) {
      if (!car.emergencyActive) continue;
      car.responseLeft -= dt;
      if (car.responseLeft <= 0 || car.driver === 'player' || car.parked) car.emergencyActive = false;
    }
    this.nextResponse -= dt;
    if (this.nextResponse > 0) return;
    this.nextResponse = 70 + this.rand() * 90;
    const ready = this.cars.filter((c) => c.emergency && !c.emergencyActive && !c.parked && !c.driver && !c.pull);
    if (!ready.length) return;
    const car = ready[Math.floor(this.rand() * ready.length)];
    car.emergencyActive = true;
    car.responseLeft = 35 + this.rand() * 30;
  }

  // Vehicles ahead of a responding emergency vehicle in its lane slow down and, where no
  // parked car is in the way, pull towards the kerb; the responder moves towards the centre.
  updateYielding() {
    for (const car of this.cars) {
      car.yieldingTo = null;
      if (!car.pull && !car.parkTarget && !car.kerbParked) car.lateralTarget = 0;
    }
    if (!this.emergencies) return;
    for (const e of this.cars) {
      if (!e.emergencyActive || e.segment.kind !== 'straight') continue;
      const ex = Math.sin(e.heading), ez = Math.cos(e.heading);
      for (const c of this.cars) {
        if (c === e || c.parked || c.driver === 'player' || c.segment.kind !== 'straight' || c.pull || c.parkTarget) continue;
        if (c.from !== e.from || c.to !== e.to) continue;
        const ahead = (c.position.x - e.position.x) * ex + (c.position.z - e.position.z) * ez;
        if (ahead < -7 || ahead > 45) continue;
        c.yieldingTo = e;
        const blocked = this.cars.some((p) => p.kerbParked && p.from === c.from && p.to === c.to
          && Math.abs((p.position.x - c.position.x) * ex + (p.position.z - c.position.z) * ez) < (p.length + c.length) / 2 + 2.5);
        c.lateralTarget = blocked || c.toLine < 16 ? 0 : YIELD_SHIFT;
        if (!blocked && ahead < 35 && e.toLine > 16) e.lateralTarget = RESPONDER_SHIFT;
      }
    }
  }

  // walkers: [{x, z}] for everyone on foot, so drivers can stop for them.
  // Returns cars that have been stuck behind someone for a while (for a horn).
  update(dt, walkers, nightFactor, player, observer = player) {
    this.observer = observer;
    this.updateEmergencies(dt);
    this.updateYielding();
    const moving = this.cars.filter((c) => !c.kerbParked);
    for (const car of this.cars) {
      if (car.playerOnly) continue;
      if (car.driver === 'player') {
        for (const n of this.nodes) if (n.busy === car) n.busy = null;
        if (car.kerbParked || this.fleet.getVehicle(car.id)?.state !== 'driving') {
          car.kerbParked = false;
          car.pull = null;
          this.fleet.unparkVehicle(car.id);
        }
        continue;
      }
      if (car.parked) {
        if (car.kerbParked) continue;
        // A car you abandoned goes back into traffic once you're well away from it.
        car.parkedFor += dt;
        if (car.parkedFor > 25 && car.position.distanceTo(player) > 45) {
          car.respawn(this.cars);
          if (car.parkTarget) this.finishParking(car);
        }
        continue;
      }
      if (car.pull?.waiting) {
        // Indicate and wait for a gap before easing out of the slot.
        car.indicator = -1;
        if (!car.laneClear(moving)) continue;
        car.pull.waiting = false;
        if (car.parkTarget) this.sendToSlot(car, car.parkTarget);
      }
      const before = car.segment;
      car.update(dt, moving, walkers, this.signals);
      if (before.kind === 'straight' && car.segment.kind === 'turn' && car.segment.node.junction) this.crossings++;
      // Safety valve: a vehicle stuck for a long time out of sight starts afresh elsewhere.
      if (car.blockedFor > 45 && Math.hypot(car.position.x - observer.x, car.position.z - observer.z) > 70) {
        if (car.parkTarget) this.finishParking(car);
        else car.respawn(moving);
      }
    }
    this.signals.update(dt, this.queues());
    for (const car of this.cars) {
      if (!this.visuals) break;
      if (car.driver === 'player' || car.parked) {
        if (car.parked && car.occupant && car.driver !== 'player') car.occupant.object3d.visible = false;
        continue;
      }
      const visible = car.position.distanceToSquared(observer) < 36 ** 2;
      if (visible && !car.occupant) this.ensureOccupant(car);
      this.seatOccupant(car, visible, dt);
    }
    this.visuals?.update(this.cars, dt, nightFactor, observer);

    const honking = [];
    for (const car of this.cars) {
      if (car.blockedFor > car.profile.patience + 1 && !this.honked.has(car)) { this.honked.add(car); honking.push(car); }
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

  // Vehicles as rows of circles, for collisions (optionally leaving one out).
  colliders(except = null) {
    const out = [];
    for (const car of this.cars) {
      if (car === except) continue;
      const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
      const r = car.halfWidth + 0.05;
      const reach = car.length / 2 - r;
      const n = Math.max(2, Math.ceil((2 * reach) / r) + 1); // spaced at most a radius apart: no gap to slip through
      for (let i = 0; i < n; i++) {
        const along = -reach + (2 * reach * i) / (n - 1);
        out.push({ x: car.position.x + fx * along, z: car.position.z + fz * along, r });
      }
    }
    return out;
  }

  // Counts for the HUD and benchmarks.
  stats() {
    let parked = 0, moving = 0, responding = 0;
    for (const car of this.cars) {
      if (car.kerbParked) parked++;
      else moving++;
      if (car.emergencyActive) responding++;
    }
    return { moving, parked, responding, slots: this.fleet.slots.length };
  }
}
