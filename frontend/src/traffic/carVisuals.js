import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildVehicleModel, buildWheel, buildDoor, buildDoorGlass, paintedMaterial } from './vehicleModels.js';
import { lightPoolTexture } from '../world/textures.js';

// Draws every vehicle with instanced meshes: per type one mesh for the bodywork (paint and
// trim in one, see paintedMaterial) and one for the glass; shared meshes for all wheels, all
// lamps (head, tail/brake, indicators, reverse, beacons, taxi signs), the driver's door while
// it swings open, and the pools of headlight on the road at night. About 2 draw calls per
// vehicle type plus 6, whatever the number of vehicles.
//
// Detail by distance: beyond `cull` metres a vehicle is hidden, beyond 35-80 m (by detail) its wheels are,
// and beyond 45 m it is refreshed only `animationHz` times a second.

const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const NEAR = 45;
const WHEELS_VISIBLE = [35, 55, 80]; // by vehicle detail
const POOLS_VISIBLE = 90;
const DISTANT_TYPES = ['sedan', 'hatchback', 'suv', 'sports'];

const LAMP = {
  headOff: new THREE.Color('#c9c8bf').multiplyScalar(0.55),
  head: new THREE.Color('#fff1c9'),
  tail: new THREE.Color('#e0200f'),
  ind: new THREE.Color('#ff9a1a'),
  rev: new THREE.Color('#f4f4f0'),
  red: new THREE.Color('#ff1d1d'),
  blue: new THREE.Color('#2a5bff'),
  sign: new THREE.Color('#ffe9a8'),
};

function paintMaterials(reflections) {
  if (reflections === 'low') {
    return {
      paint: paintedMaterial(THREE.MeshStandardMaterial, { roughness: 0.38, metalness: 0.25, envMapIntensity: 0.8 }),
      glass: new THREE.MeshStandardMaterial({ color: '#2a3a44', transparent: true, opacity: 0.6, roughness: 0.08, metalness: 0.6, depthWrite: false }),
    };
  }
  const high = reflections === 'high';
  return {
    paint: paintedMaterial(THREE.MeshPhysicalMaterial, {
      roughness: high ? 0.24 : 0.3, metalness: 0.3, clearcoat: high ? 0.9 : 0.55, clearcoatRoughness: high ? 0.08 : 0.18,
      envMapIntensity: high ? 1.25 : 1,
    }),
    glass: new THREE.MeshPhysicalMaterial({
      color: '#33474f', transparent: true, opacity: 0.42, roughness: 0.04, metalness: 0.15,
      envMapIntensity: high ? 2.2 : 1.6, specularIntensity: 1, depthWrite: false,
    }),
  };
}

async function loadDistantBodies() {
  // The asset is already compressed. The custom suffix keeps static servers from adding a
  // gzip Content-Encoding header and decompressing it before it reaches the loader.
  const response = await fetch(`${import.meta.env.BASE_URL}assets/vehicles/traffic.glbpack`);
  if (!response.ok || !response.body) throw new Error(`Traffic models returned HTTP ${response.status}`);
  const bytes = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  return (await new GLTFLoader().parseAsync(bytes, '')).scene.children;
}

export class CarVisuals {
  // cars: the Car objects (each has .type and .colour). quality: the graphics preset.
  constructor(scene, cars, castShadow, quality = {}) {
    const detail = quality.vehicleDetail ?? 1;
    this.cull = (quality.fogFar ?? 240) + 15;
    this.wheelsVisible = WHEELS_VISIBLE[detail] ?? 55;
    this.refresh = 1 / (quality.animationHz ?? 30);
    this.time = 0;
    this.meshes = [];
    this.matrix = new THREE.Matrix4();
    this.local = new THREE.Object3D();
    this.temp = new THREE.Matrix4();
    this.colour = new THREE.Color();
    const { paint, glass } = paintMaterials(quality.reflections ?? 'medium');
    const add = (mesh, shadows) => {
      mesh.frustumCulled = false;
      mesh.castShadow = shadows;
      mesh.receiveShadow = shadows;
      scene.add(mesh);
      this.meshes.push(mesh);
      return mesh;
    };

    this.models = new Map();
    this.types = new Map(); // type -> {model, body, glass, count}
    for (const car of cars) {
      if (!this.types.has(car.type)) this.types.set(car.type, { count: 0 });
      this.types.get(car.type).count++;
    }
    for (const [type, entry] of this.types) {
      const model = buildVehicleModel(type, detail);
      entry.model = model;
      entry.body = add(new THREE.InstancedMesh(model.body, paint, entry.count), castShadow);
      entry.glass = add(new THREE.InstancedMesh(model.glass, glass, entry.count), false);
      entry.used = 0;
    }

    let lampCount = 0;
    this.slots = new Map(); // car -> where its instances live
    for (const car of cars) {
      const entry = this.types.get(car.type);
      const slot = { entry, index: entry.used++, lampStart: lampCount, wheelStart: 0, clock: Infinity, hidden: false, key: '' };
      lampCount += entry.model.lamps.length;
      this.slots.set(car, slot);
      entry.body.setColorAt(slot.index, this.colour.set(car.colour));
    }
    cars.forEach((car, i) => { this.slots.get(car).wheelStart = i * 4; });

    this.wheels = add(new THREE.InstancedMesh(buildWheel(detail),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.35 }), cars.length * 4), false);
    this.lamps = add(new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), Math.max(1, lampCount)), false);
    this.lamps.setColorAt(0, LAMP.headOff);
    this.door = add(new THREE.InstancedMesh(buildDoor(), paint, 4), castShadow);
    this.doorGlass = add(new THREE.InstancedMesh(buildDoorGlass(), glass, 4), false);
    this.door.setColorAt(0, this.colour.set('#ffffff'));
    this.door.visible = this.doorGlass.visible = false;
    this.poolMaterial = new THREE.MeshBasicMaterial({
      map: lightPoolTexture(), color: '#fff0d0', transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3,
    });
    this.pools = add(new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.poolMaterial, cars.length), false);
    for (let i = 0; i < cars.length; i++) this.pools.setMatrixAt(i, ZERO);
    this.carIndex = new Map(cars.map((car, i) => [car, i]));
    if (typeof DecompressionStream !== 'undefined' && DISTANT_TYPES.some((type) => this.types.has(type))) {
      this.distantReady = loadDistantBodies().then((bodies) => {
        const paint = paintedMaterial(THREE.MeshStandardMaterial, { roughness: 0.58, metalness: 0.14 });
        for (const { name, geometry } of bodies) {
          const entry = this.types.get(name);
          if (!entry) continue;
          geometry.setAttribute('paintMask', geometry.getAttribute('_paintmask'));
          geometry.deleteAttribute('_paintmask');
          entry.distant = add(new THREE.InstancedMesh(geometry, paint, entry.count), false);
          entry.distant.visible = false;
          for (let i = 0; i < entry.count; i++) {
            entry.distant.setMatrixAt(i, ZERO);
            entry.body.getColorAt(i, this.colour);
            entry.distant.setColorAt(i, this.colour);
          }
        }
        return true;
      }).catch((error) => {
        console.warn('Distant vehicle meshes could not be loaded.', error);
        return false;
      });
    }
  }

  // nightFactor 0..1; observer: where the camera is looking from (for detail by distance).
  update(cars, dt, nightFactor, observer = null) {
    this.time += dt;
    const blink = this.time % 0.7 < 0.38;
    const flash = Math.floor(this.time * 7) % 2 === 0;
    const lightsOn = nightFactor > 0.25;
    this.poolMaterial.opacity = 0.5 * THREE.MathUtils.smoothstep(nightFactor, 0.25, 0.8);
    let openDoors = 0;
    let lampsDirty = false;
    for (const entry of this.types.values()) if (entry.distant) entry.distant.visible = false;

    for (const car of cars) {
      const slot = this.slots.get(car);
      if (!slot) continue;
      const { entry } = slot;
      const model = entry.model;
      car.wheelSpin = (car.wheelSpin + (car.speed * dt) / model.wheelRadius) % (Math.PI * 2);
      const distance = observer ? Math.hypot(car.position.x - observer.x, car.position.z - observer.z) : 0;
      const ci = this.carIndex.get(car);

      if (distance > this.cull) {
        if (!slot.hidden) {
          slot.hidden = true;
          slot.key = '';
          entry.body.setMatrixAt(slot.index, ZERO);
          entry.glass.setMatrixAt(slot.index, ZERO);
          entry.distant?.setMatrixAt(slot.index, ZERO);
          for (let w = 0; w < 4; w++) this.wheels.setMatrixAt(slot.wheelStart + w, ZERO);
          for (let k = 0; k < model.lamps.length; k++) this.lamps.setMatrixAt(slot.lampStart + k, ZERO);
          this.pools.setMatrixAt(ci, ZERO);
          lampsDirty = true;
        }
        continue;
      }
      slot.clock += dt;
      if (car.doorSwing) openDoors++;
      const distant = Boolean(entry.distant && distance > this.wheelsVisible && car.driver !== 'player' && !car.doorSwing);
      if (distant) entry.distant.visible = true;
      // Distant vehicles refresh at the preset's animation rate; parked ones only on change.
      if (distance > NEAR && slot.clock < this.refresh && !slot.hidden && slot.distant === distant) continue;
      const lights = this.lightState(car, lightsOn, blink, flash);
      const key = car.kerbParked && !car.jolt ? `${car.position.x},${car.position.z},${car.heading},${lights.key},${distance > this.wheelsVisible},${distant}` : null;
      if (key !== null && key === slot.key) continue;
      slot.key = key ?? '';
      slot.clock = 0;
      slot.hidden = false;
      slot.distant = distant;
      lampsDirty = true;

      const matrix = this.matrix;
      this.local.position.set(car.position.x, car.position.y + 0.01, car.position.z);
      // A jolted car rocks on its suspension for a second (driving.js joltCar).
      let pitch = 0, roll = 0;
      if (car.jolt) {
        car.jolt.t += Math.max(dt, slot.clock);
        const fade = Math.exp(-4.5 * car.jolt.t) * Math.cos(car.jolt.t * 17);
        pitch = car.jolt.pitch * fade;
        roll = car.jolt.roll * fade;
        if (car.jolt.t > 1.4) car.jolt = null;
      }
      this.local.rotation.set(pitch, car.heading, roll, 'YXZ');
      this.local.scale.set(1, 1, 1);
      this.local.updateMatrix();
      matrix.copy(this.local.matrix);
      entry.body.setMatrixAt(slot.index, distant ? ZERO : matrix);
      entry.glass.setMatrixAt(slot.index, distant ? ZERO : matrix);
      entry.distant?.setMatrixAt(slot.index, distant ? matrix : ZERO);

      const r = model.wheelRadius;
      for (let w = 0; w < 4; w++) {
        if (distance > this.wheelsVisible) { this.wheels.setMatrixAt(slot.wheelStart + w, ZERO); continue; }
        const wheel = model.wheels[w];
        this.local.position.set(wheel.x, r, wheel.z);
        this.local.rotation.set(car.wheelSpin, wheel.front ? car.frontSteer : 0, 0, 'YXZ');
        this.local.scale.set(model.tyreWidth, r, r);
        this.local.updateMatrix();
        this.wheels.setMatrixAt(slot.wheelStart + w, this.temp.multiplyMatrices(matrix, this.local.matrix));
      }
      this.local.scale.set(1, 1, 1);

      model.lamps.forEach((lamp, k) => {
        this.lamps.setMatrixAt(slot.lampStart + k, this.temp.multiplyMatrices(matrix, lamp.matrix));
        this.lamps.setColorAt(slot.lampStart + k, this.lampColour(lamp.kind, lights));
      });

      if (lights.head && distance < POOLS_VISIBLE) {
        const spec = model.spec;
        this.local.position.set(0, 0.03, spec.length / 2 + 4.2);
        this.local.rotation.set(0, 0, 0);
        this.local.scale.set(spec.width + 1.6, 1, 7.5);
        this.local.updateMatrix();
        this.pools.setMatrixAt(ci, this.temp.multiplyMatrices(matrix, this.local.matrix));
        this.local.scale.set(1, 1, 1);
      } else {
        this.pools.setMatrixAt(ci, ZERO);
      }
    }

    // The driver's door, only while it is open (the player pulling someone out).
    if (openDoors) {
      let n = 0;
      for (const car of cars) {
        if (!car.doorSwing || n >= 4) continue;
        const { door, spec } = this.slots.get(car).entry.model;
        this.local.position.set(car.position.x, car.position.y + 0.01, car.position.z);
        this.local.rotation.set(0, car.heading, 0);
        this.local.updateMatrix();
        const base = this.temp.copy(this.local.matrix);
        this.local.position.copy(door.hinge);
        this.local.rotation.set(0, car.doorSwing, 0);
        this.local.scale.set(1, door.height, door.length);
        this.local.updateMatrix();
        this.door.setMatrixAt(n, this.matrix.multiplyMatrices(base, this.local.matrix));
        this.door.setColorAt(n, this.colour.set(car.colour));
        this.local.position.set(door.hinge.x - door.glassInset, spec.belt, door.hinge.z);
        this.local.scale.set(1, door.glassHeight, door.length * 0.92);
        this.local.updateMatrix();
        this.doorGlass.setMatrixAt(n, this.matrix.multiplyMatrices(base, this.local.matrix));
        this.local.scale.set(1, 1, 1);
        n++;
      }
      this.door.count = this.doorGlass.count = n;
      this.door.instanceMatrix.needsUpdate = this.doorGlass.instanceMatrix.needsUpdate = true;
      this.door.instanceColor.needsUpdate = true;
    }
    this.door.visible = this.doorGlass.visible = openDoors > 0;

    for (const entry of this.types.values()) {
      entry.body.instanceMatrix.needsUpdate = true;
      entry.glass.instanceMatrix.needsUpdate = true;
      if (entry.distant) entry.distant.instanceMatrix.needsUpdate = true;
    }
    this.wheels.instanceMatrix.needsUpdate = true;
    this.pools.instanceMatrix.needsUpdate = true;
    if (lampsDirty) {
      this.lamps.instanceMatrix.needsUpdate = true;
      this.lamps.instanceColor.needsUpdate = true;
    }
  }

  // Which lamps are lit on this car right now.
  lightState(car, lightsOn, blink, flash) {
    const driven = !car.kerbParked && !car.parked;
    const hazards = car.parked && !car.kerbParked; // left in the road by the player
    const head = driven && (lightsOn || car.emergencyActive) || (car.driver === 'player' && lightsOn);
    const left = (hazards || car.indicator < 0) && blink;
    const right = (hazards || car.indicator > 0) && blink;
    const state = {
      head, tail: head || (car.driver === 'player' && lightsOn), brake: car.braking && !car.kerbParked,
      left, right, reverse: car.speed < -0.2, beacon: car.emergencyActive ? (flash ? 1 : 2) : 0,
      sign: car.type === 'taxi' && driven, night: lightsOn,
    };
    state.key = `${+state.head}${+state.tail}${+state.brake}${+left}${+right}${+state.reverse}${state.beacon}`;
    return state;
  }

  lampColour(kind, s) {
    const c = this.colour;
    switch (kind) {
      case 'head': return s.head ? c.copy(LAMP.head).multiplyScalar(3.2) : c.copy(LAMP.headOff);
      case 'tail': return c.copy(LAMP.tail).multiplyScalar(s.brake ? 3.6 : s.tail ? 1.5 : 0.42);
      case 'indL': return c.copy(LAMP.ind).multiplyScalar(s.left ? 3.4 : 0.38);
      case 'indR': return c.copy(LAMP.ind).multiplyScalar(s.right ? 3.4 : 0.38);
      case 'rev': return s.reverse ? c.copy(LAMP.rev).multiplyScalar(3) : c.copy(LAMP.rev).multiplyScalar(0.45);
      case 'beaconA': return s.beacon === 1 ? c.copy(LAMP.red).multiplyScalar(5) : c.copy(LAMP.red).multiplyScalar(0.3);
      case 'beaconB': return s.beacon === 2 ? c.copy(LAMP.blue).multiplyScalar(5) : c.copy(LAMP.blue).multiplyScalar(0.3);
      case 'sign': return c.copy(LAMP.sign).multiplyScalar(s.sign ? (s.night ? 2.4 : 1.1) : 0.5);
      default: return c.set('#ffffff');
    }
  }
}
