import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { seededRandom } from '../world/textures.js';

// Cars driving round the street grid on the right-hand side of the road. They turn at
// junctions, U-turn at the edge of town, queue behind each other, take turns crossing a
// junction and stop for anyone in front of them. All cars are drawn as one instanced mesh
// (plus one for their lights), so traffic costs two draw calls however many cars there are.

const LANE = 2.5; // metres from the road's centre line
const STOP_BACK = 9; // where cars wait before a junction (clear of the zebra crossing)
const CRUISE = 9; // m/s, about 32 km/h
const TURN_SPEED = 5;
const EDGE_INSET = 8; // U-turn this far inside the edge of the asphalt
const LENGTH = 4.3;
const CAR_COLOURS = ['#f25f8a', '#3fc1c9', '#fce38a', '#f8f8f8', '#95e1d3', '#ff9a52', '#b28dff', '#e84545', '#2d4059', '#7ed957'];

function paint(geometry, colour) {
  const c = new THREE.Color(colour);
  const n = geometry.attributes.position.count;
  const colours = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colours.set([c.r, c.g, c.b], i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return geometry;
}

// A boxy 80s coupe, pointing along +z. White parts take the car's colour (instance colour
// multiplies the vertex colour); everything else keeps its own shade.
function carGeometry() {
  const parts = [
    paint(new THREE.BoxGeometry(1.8, 0.55, LENGTH).translate(0, 0.55, 0), '#ffffff'), // body
    paint(new THREE.BoxGeometry(1.84, 0.12, LENGTH + 0.04).translate(0, 0.42, 0), '#bdbdbd'), // side trim
    paint(new THREE.BoxGeometry(1.6, 0.5, 2.0).translate(0, 1.07, -0.35), '#1b2333'), // glass
    paint(new THREE.BoxGeometry(1.62, 0.07, 1.7).translate(0, 1.34, -0.45), '#ffffff'), // roof
    paint(new THREE.BoxGeometry(1.86, 0.2, 0.18).translate(0, 0.42, LENGTH / 2 + 0.02), '#9aa0a6'), // bumpers
    paint(new THREE.BoxGeometry(1.86, 0.2, 0.18).translate(0, 0.42, -LENGTH / 2 - 0.02), '#9aa0a6'),
  ];
  const wheel = new THREE.CylinderGeometry(0.34, 0.34, 0.26, 12).rotateZ(Math.PI / 2);
  for (const [x, z] of [[-0.86, 1.35], [0.86, 1.35], [-0.86, -1.35], [0.86, -1.35]]) {
    parts.push(paint(wheel.clone().translate(x, 0.34, z), '#151515'));
  }
  return mergeGeometries(parts);
}

function lightGeometry() {
  const head = new THREE.BoxGeometry(0.34, 0.14, 0.05);
  return mergeGeometries([
    paint(head.clone().translate(-0.6, 0.62, LENGTH / 2 + 0.01), '#fff6d8'),
    paint(head.clone().translate(0.6, 0.62, LENGTH / 2 + 0.01), '#fff6d8'),
    paint(head.clone().translate(-0.62, 0.62, -LENGTH / 2 - 0.01), '#ff2a2a'),
    paint(head.clone().translate(0.62, 0.62, -LENGTH / 2 - 0.01), '#ff2a2a'),
  ]);
}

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
    this.respawn();
  }

  // Start somewhere along a random road.
  respawn() {
    const { nodes, rand } = this;
    for (const n of nodes) if (n.busy === this) n.busy = null;
    const a = nodes[Math.floor(rand() * nodes.length)];
    const b = nodes[a.links[Math.floor(rand() * a.links.length)]];
    this.startStraight(a, b, 0.2 + rand() * 0.5);
    this.parked = false;
    this.driver = null;
    this.speed = 0;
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

  update(dt, cars, walkers) {
    const s = this.segment;
    let limit = s.kind === 'turn' ? TURN_SPEED : this.maxSpeed;
    let room = this.clearAhead(cars, walkers);

    // Junctions are taken one car at a time.
    const atStopLine = s.kind === 'straight' && this.to.junction;
    if (atStopLine) {
      const toLine = (1 - this.t) * s.length;
      const node = this.to;
      if (node.busy && node.busy !== this) room = Math.min(room, toLine);
      else if (toLine < 12) limit = Math.min(limit, TURN_SPEED + toLine * 0.4);
    }

    const target = Math.min(limit, Math.max(0, (room - 0.5) * 1.2));
    const rate = target < this.speed ? 14 : 3; // brake hard, pull away gently
    this.speed = THREE.MathUtils.lerp(this.speed, target, 1 - Math.exp(-rate * dt));
    if (this.speed < 0.05) this.speed = 0;
    this.blockedFor = this.speed === 0 && room < 4 ? this.blockedFor + dt : 0;

    this.t += (this.speed * dt) / Math.max(s.length, 0.01);
    if (this.t >= 1) {
      if (s.kind === 'straight') {
        if (this.to.junction) {
          if (this.to.busy && this.to.busy !== this) { this.t = 1; } else { this.to.busy = this; this.startTurn(); }
        } else {
          this.startTurn();
        }
      } else {
        if (s.node.busy === this) s.node.busy = null;
        this.startStraight(s.node, s.next);
      }
    }

    const p = this.pointAt(Math.min(this.t, 1));
    const ahead = this.pointAt(Math.min(this.t + 0.02, 1));
    if (Math.hypot(ahead.x - p.x, ahead.z - p.z) > 1e-4) this.heading = Math.atan2(ahead.x - p.x, ahead.z - p.z);
    else if (s.kind === 'straight') this.heading = Math.atan2(this.dir.x, this.dir.z);
    this.position.set(p.x, 0, p.z);
  }
}

export class Traffic {
  constructor(scene, layout, count, castShadow, seed = 99) {
    const rand = seededRandom(seed);
    this.nodes = buildRoadGraph(layout);
    this.cars = Array.from({ length: count }, (_, i) => new Car(i, this.nodes, rand));
    this.honked = new Set();

    this.body = new THREE.InstancedMesh(carGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.3 }), count);
    this.lightMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: '#ffffff', emissiveIntensity: 0, roughness: 0.3 });
    this.lights = new THREE.InstancedMesh(lightGeometry(), this.lightMaterial, count);
    this.body.castShadow = castShadow;
    this.cars.forEach((car, i) => this.body.setColorAt(i, new THREE.Color(CAR_COLOURS[Math.floor(rand() * CAR_COLOURS.length)])));
    for (const mesh of [this.body, this.lights]) {
      mesh.frustumCulled = false; // instances move all over town
      scene.add(mesh);
    }
    this.placer = new THREE.Object3D();
  }

  // walkers: [{x, z}] for everyone on foot, so drivers can stop for them.
  // Returns cars that have been stuck behind someone for a while (for a horn).
  update(dt, walkers, nightFactor, player) {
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
      car.update(dt, this.cars, walkers);
    }
    this.cars.forEach((car, i) => {
      this.placer.position.copy(car.position);
      this.placer.position.y = 0.02;
      this.placer.rotation.set(0, car.heading, 0);
      this.placer.updateMatrix();
      this.body.setMatrixAt(i, this.placer.matrix);
      this.lights.setMatrixAt(i, this.placer.matrix);
    });
    this.body.instanceMatrix.needsUpdate = true;
    this.lights.instanceMatrix.needsUpdate = true;
    this.lightMaterial.emissiveIntensity = 0.3 + nightFactor * 2.2;

    const honking = [];
    for (const car of this.cars) {
      if (car.blockedFor > 2.5 && !this.honked.has(car)) { this.honked.add(car); honking.push(car); }
      if (car.blockedFor === 0) this.honked.delete(car);
    }
    return honking;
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
