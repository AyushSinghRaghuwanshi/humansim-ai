import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildVehicleModel, buildWheel, buildDoor, buildDoorGlass, paintedMaterial } from './vehicleModels.js';
import { blobShadowTexture, lightPoolTexture } from '../world/textures.js';
import { mintModelFor, loadMintCar } from './mintCars.js';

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
const MINT_RANGE = [0, 38, 55]; // by vehicle detail: how near a parked car shows its realistic model

const LAMP = {
  headOff: new THREE.Color('#e4ecf0').multiplyScalar(0.9), // clear lens over a chrome reflector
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
      glass: new THREE.MeshStandardMaterial({ color: '#111b20', transparent: true, opacity: 0.84, roughness: 0.13, metalness: 0.4, depthWrite: false }),
    };
  }
  const high = reflections === 'high';
  // Solid paint under a glossy clear coat: the colour stays rich and the sky reflects on top.
  // Dark tinted glass, as on real cars, hides the simple cabin behind it.
  return {
    paint: paintedMaterial(THREE.MeshPhysicalMaterial, {
      roughness: 0.42, metalness: 0.12, clearcoat: 1, clearcoatRoughness: high ? 0.03 : 0.06,
      envMapIntensity: high ? 1.3 : 1.1,
    }),
    glass: new THREE.MeshPhysicalMaterial({
      color: '#0b1216', transparent: true, opacity: 0.9, roughness: 0.04, metalness: 0,
      envMapIntensity: high ? 0.6 : 0.45, specularIntensity: 0.6, depthWrite: false,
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

function alignLights(lamps, lights) {
  return lamps.map(({ kind, matrix }) => {
    const position = new THREE.Vector3().setFromMatrixPosition(matrix);
    const end = position.z > 0 ? 'head' : 'tail';
    const side = position.x < 0 ? 1 : 0;
    const original = lamps.find((lamp) => lamp.kind === end && (lamp.matrix.elements[12] < 0) === (side === 1));
    if (!original || !lights[end]?.[side]) return { kind, matrix };
    const [x, y, z] = original.matrix.elements.slice(12, 15);
    const target = lights[end][side];
    position.x += target.x - x;
    position.y += target.y - y;
    position.z += target.z - z + (end === 'head' ? 0.018 : -0.018);
    return { kind, matrix: matrix.clone().setPosition(position) };
  });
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
    }

    // Realistic models for cars near the camera (see mintCars.js). A car that can show
    // one wears that model's colour on every mesh, so nothing changes colour as it swaps.
    this.mintRange = MINT_RANGE[detail] ?? 38;
    this.mint = new Map(); // file and type -> {file, mesh, count}: one mesh per length it is drawn at
    const mintFor = (car) => (this.mintRange ? mintModelFor(car.type, car.colour) : null);
    const mintKey = (car, model) => `${model.file}|${car.type}`;
    for (const car of cars) {
      const model = mintFor(car);
      if (!model) continue;
      const key = mintKey(car, model);
      if (!this.mint.has(key)) this.mint.set(key, { file: model.file, count: 0, length: car.spec?.length ?? 4.6 });
      this.mint.get(key).count++;
    }
    this.mintReady = Promise.all([...this.mint.values()].map(async (record) => {
      const { file } = record;
      try {
        const { geometry, material, wheels } = await loadMintCar(file, record.length);
        record.wheels = wheels; // null: its wheels could not be cut out, so it only shows parked
        record.mesh = add(new THREE.InstancedMesh(geometry, material, record.count), castShadow);
        record.mesh.count = 0;
      } catch (error) {
        console.warn(`Car model ${file} could not be loaded.`, error);
      }
    }));

    let lampCount = 0;
    this.slots = new Map(); // car -> where its instances live
    for (const [index, car] of cars.entries()) {
      const entry = this.types.get(car.type);
      const mint = mintFor(car);
      const slot = { entry, index, lampStart: lampCount, clock: Infinity, hidden: false, key: '',
        parkedAtStart: car.parked, mint: mint ? this.mint.get(mintKey(car, mint)) : null,
        pose: new THREE.Matrix4(), wheels: Array.from({ length: 4 }, () => new THREE.Matrix4()),
        colour: new THREE.Color(mint ? mint.paint : car.colour) };
      lampCount += entry.model.lamps.length;
      this.slots.set(car, slot);
    }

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
    this.contactShadows = add(new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: blobShadowTexture(), transparent: true, opacity: castShadow ? 0.68 : 0.9,
        depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }), cars.length), false);
    this.contactShadows.count = 0;
    if (typeof DecompressionStream !== 'undefined' && DISTANT_TYPES.some((type) => this.types.has(type))) {
      this.distantReady = loadDistantBodies().then((bodies) => {
        const distantPaint = paintedMaterial(THREE.MeshStandardMaterial, { roughness: 0.58, metalness: 0.14 });
        for (const { name, geometry, userData } of bodies) {
          const close = name.endsWith('_close');
          const entry = this.types.get(close ? name.slice(0, -6) : name);
          if (!entry) continue;
          geometry.setAttribute('paintMask', geometry.getAttribute('_paintmask'));
          geometry.deleteAttribute('_paintmask');
          // Smooth the low-poly shells' shading across gentle curves; keep hard edges.
          const shaded = close ? toCreasedNormals(geometry, 0.6) : geometry;
          const mesh = add(new THREE.InstancedMesh(shaded, close ? paint : distantPaint, entry.count), close && castShadow);
          mesh.count = 0;
          if (close) {
            entry.close = mesh;
            entry.closeWheels = userData.wheels;
            entry.closeLights = alignLights(entry.model.lamps, userData.lights);
          } else entry.distant = mesh;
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

    for (const car of cars) {
      const slot = this.slots.get(car);
      if (!slot) continue;
      const { entry } = slot;
      const model = entry.model;
      const distance = observer ? Math.hypot(car.position.x - observer.x, car.position.z - observer.z) : 0;
      const ci = slot.index;

      if (distance > this.cull) {
        if (!slot.hidden) {
          slot.hidden = true;
          slot.key = '';
          for (let k = 0; k < model.lamps.length; k++) this.lamps.setMatrixAt(slot.lampStart + k, ZERO);
          this.pools.setMatrixAt(ci, ZERO);
          lampsDirty = true;
        }
        continue;
      }
      slot.clock += dt;
      if (car.doorSwing) openDoors++;
      const nearWheels = distance <= this.wheelsVisible;
      const distant = Boolean(entry.distant && !nearWheels && car.driver !== 'player' && !car.doorSwing);
      // Cars that start empty can use the sculpted shell throughout a player drive. Occupied
      // cars keep their matching transparent cabin, driver seat and animated door.
      // Near the camera a car shows its realistic model, parked or driving, with the game's own
      // turning wheels fitted where the model's were cut out. The player's car keeps the
      // procedural one with its see-through cabin and opening door.
      const drivable = Boolean(slot.mint?.wheels);
      const mint = Boolean(slot.mint?.mesh && !distant && distance <= this.mintRange && !car.doorSwing && car.driver !== 'player'
        && (drivable || (car.kerbParked && !car.occupant && Math.abs(car.speed) < 0.05)));
      const close = Boolean(!mint && entry.close && !distant && slot.parkedAtStart && !car.occupant && !car.doorSwing);
      const showWheels = nearWheels && (!mint || drivable);
      const spinRadius = mint && drivable ? slot.mint.wheels[0].radius : close ? entry.closeWheels[0].radius : model.wheelRadius;
      car.wheelSpin = (car.wheelSpin + car.speed * dt / spinRadius) % (Math.PI * 2);
      // Distant vehicles refresh at the preset's animation rate; parked ones only on change.
      if (distance > NEAR && slot.clock < this.refresh && !slot.hidden && slot.distant === distant && slot.close === close && slot.mint_ === mint && slot.showWheels === showWheels) continue;
      const lights = this.lightState(car, lightsOn, blink, flash);
      const key = car.kerbParked && !car.jolt ? `${car.position.x},${car.position.z},${car.heading},${lights.key},${showWheels},${distant},${close},${mint}` : null;
      if (key !== null && key === slot.key) continue;
      slot.key = key ?? '';
      slot.clock = 0;
      slot.hidden = false;
      slot.distant = distant;
      slot.close = close;
      slot.mint_ = mint;
      slot.showWheels = showWheels;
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
      slot.pose.copy(matrix);

      const wheels = mint && drivable ? slot.mint.wheels : close ? entry.closeWheels : model.wheels;
      if (showWheels) for (let w = 0; w < 4; w++) {
        const wheel = wheels[w];
        const radius = wheel.radius ?? model.wheelRadius;
        this.local.position.set(wheel.x, wheel.y ?? radius, wheel.z);
        this.local.rotation.set(car.wheelSpin, wheel.front ? car.frontSteer : 0, 0, 'YXZ');
        this.local.scale.set(wheel.width ?? model.tyreWidth, radius, radius);
        this.local.updateMatrix();
        slot.wheels[w].multiplyMatrices(matrix, this.local.matrix);
      }
      this.local.scale.set(1, 1, 1);

      const lamps = close ? entry.closeLights : model.lamps;
      // The realistic models have their lamps modelled in, so only lamps that are lit show on them.
      if (mint) lamps.forEach((lamp, k) => {
        const lit = { head: lights.head, tail: lights.tail || lights.brake, indL: lights.left, indR: lights.right, rev: lights.reverse }[lamp.kind];
        if (!lit) return this.lamps.setMatrixAt(slot.lampStart + k, ZERO);
        this.lamps.setMatrixAt(slot.lampStart + k, this.temp.multiplyMatrices(matrix, lamp.matrix));
        this.lamps.setColorAt(slot.lampStart + k, this.lampColour(lamp.kind, lights));
      });
      else lamps.forEach((lamp, k) => {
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
        this.door.setColorAt(n, this.slots.get(car).colour);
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

    this.submitBodies();
    this.pools.instanceMatrix.needsUpdate = true;
    if (lampsDirty) {
      this.lamps.instanceMatrix.needsUpdate = true;
      this.lamps.instanceColor.needsUpdate = true;
    }
  }

  submitBodies() {
    // A zero-scale instance still runs its vertex shader. Pack only the models and wheels
    // the current frame actually uses, reusing transforms from the last animation update.
    this.wheels.count = 0;
    this.contactShadows.count = 0;
    for (const { body, glass, distant, close } of this.types.values()) {
      body.count = glass.count = 0;
      if (distant) distant.count = 0;
      if (close) close.count = 0;
    }
    for (const { mesh } of this.mint.values()) if (mesh) mesh.count = 0;
    for (const [car, slot] of this.slots) {
      if (slot.hidden) continue;
      const { body, glass, distant, close } = slot.entry;
      const mesh = slot.mint_ ? slot.mint.mesh : slot.distant ? distant : slot.close ? close : body;
      const index = mesh.count++;
      mesh.setMatrixAt(index, slot.pose);
      if (!slot.mint_) mesh.setColorAt(index, slot.colour);
      if (!slot.distant && !slot.close && !slot.mint_) glass.setMatrixAt(glass.count++, slot.pose);
      if (slot.showWheels || slot.mint_) {
        if (slot.showWheels) for (const wheel of slot.wheels) this.wheels.setMatrixAt(this.wheels.count++, wheel);
        this.local.position.set(car.position.x, car.position.y + 0.017, car.position.z);
        this.local.rotation.set(0, car.heading, 0);
        this.local.scale.set(car.spec.width + 1.1, 1, car.spec.length + 1.1);
        this.local.updateMatrix();
        this.contactShadows.setMatrixAt(this.contactShadows.count++, this.local.matrix);
      }
    }
    this.local.scale.set(1, 1, 1);
    for (const { body, glass, distant, close } of this.types.values()) {
      for (const mesh of [body, glass, distant, close]) if (mesh?.count) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
    for (const { mesh } of this.mint.values()) if (mesh?.count) mesh.instanceMatrix.needsUpdate = true;
    this.wheels.instanceMatrix.needsUpdate = true;
    this.contactShadows.instanceMatrix.needsUpdate = true;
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
