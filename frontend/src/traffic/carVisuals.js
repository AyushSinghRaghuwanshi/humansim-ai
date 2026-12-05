import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const PAINT = ['#9b2925', '#31706b', '#d7d2bd', '#e2e3dd', '#8d9c84', '#af6e43', '#43546a', '#65566d', '#303740'];
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const rounded = (w, h, d, radius, x, y, z) => new RoundedBoxGeometry(w, h, d, 2, radius).translate(x, y, z);

function painted(geometry, value) {
  const colour = new THREE.Color(value);
  const data = new Float32Array(geometry.attributes.position.count * 3);
  for (let i = 0; i < data.length; i += 3) colour.toArray(data, i);
  geometry.setAttribute('color', new THREE.BufferAttribute(data, 3));
  return geometry;
}

function merge(parts) {
  return mergeGeometries(parts.map((part) => part.index ? part.toNonIndexed() : part));
}

function glass() {
  const windscreen = box(1.39, 0.54, 0.025, 0, 0, 0).rotateX(-0.57).translate(0, 1.05, 0.65);
  const rear = box(1.4, 0.48, 0.025, 0, 0, 0).rotateX(0.62).translate(0, 1.06, -0.91);
  const side = box(0.024, 0.43, 1.45, -0.72, 1.05, -0.14);
  return merge([windscreen, rear, side]);
}

export class CarVisuals {
  constructor(scene, count, castShadow, random) {
    this.transform = new THREE.Object3D();
    this.local = new THREE.Object3D();
    this.meshes = [];
    const make = (geometry, material, instances = count, shadows = castShadow) => {
      const mesh = new THREE.InstancedMesh(geometry, material, instances);
      mesh.frustumCulled = false;
      mesh.castShadow = shadows;
      mesh.receiveShadow = true;
      scene.add(mesh);
      this.meshes.push(mesh);
      return mesh;
    };
    const paint = new THREE.MeshPhysicalMaterial({ roughness: 0.28, metalness: 0.3, clearcoat: 0.65 });
    const tintedGlass = new THREE.MeshPhysicalMaterial({ color: '#48636f', transparent: true, opacity: 0.37,
      roughness: 0.16, metalness: 0.2, depthWrite: false });
    const trim = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0.18 });
    this.body = make(merge([
      rounded(1.8, 0.49, 4.27, 0.15, 0, 0.53, 0),
      rounded(1.68, 0.17, 1.14, 0.05, 0, 0.78, 1.37),
      rounded(1.68, 0.13, 0.91, 0.05, 0, 0.77, -1.57),
      rounded(1.43, 0.08, 1.45, 0.045, 0, 1.32, -0.18),
    ]), paint);
    const bumper = (z) => painted(rounded(1.8, 0.16, 0.13, 0.03, 0, 0.39, z), '#3e4245');
    this.trim = make(merge([
      bumper(2.12), bumper(-2.12),
      painted(box(1.0, 0.16, 0.028, 0, 0.55, 2.15), '#1b2024'),
      painted(box(0.32, 0.13, 0.03, 0, 0.46, -2.18), '#b2a774'),
      painted(box(0.16, 0.46, 0.38, 0.4, 0.91, -0.38), '#292929'),
      painted(box(0.16, 0.46, 0.38, -0.4, 0.91, -0.38), '#292929'),
      painted(box(1.44, 0.15, 0.33, 0, 0.75, 0.56), '#24292a'),
      painted(box(0.21, 0.10, 0.13, -0.9, 0.96, 0.55), '#303737'),
      painted(box(0.045, 0.46, 0.08, -0.73, 1.06, -0.25), '#292e31'),
    ]), trim);
    this.glass = make(glass(), tintedGlass, count, false);
    this.door = make(rounded(0.095, 0.55, 1.39, 0.035, 0, 0.64, -0.695), paint);
    this.doorGlass = make(box(0.025, 0.44, 1.38, -0.13, 1.06, -0.695), tintedGlass, count, false);
    this.doorTrim = make(merge([
      painted(box(0.22, 0.11, 0.16, 0.045, 0.98, -0.04), '#333b3e'),
      painted(box(0.031, 0.035, 0.15, 0.058, 0.81, -1.19), '#a1a4a3'),
      painted(box(0.037, 0.45, 0.057, -0.125, 1.05, -1.35), '#313a3e'),
    ]), trim);
    const wheel = painted(new THREE.CylinderGeometry(0.33, 0.33, 0.235, 20).rotateZ(Math.PI / 2), '#181a1b');
    const hub = painted(new THREE.CylinderGeometry(0.19, 0.19, 0.25, 16).rotateZ(Math.PI / 2), '#9b9d99');
    const lug = painted(new THREE.CylinderGeometry(0.074, 0.074, 0.259, 12).rotateZ(Math.PI / 2), '#46484a');
    this.wheels = make(merge([wheel, hub, lug]), trim, count * 4);
    const lamps = (z) => merge([-0.61, 0.61].map((x) => box(0.32, 0.13, 0.031, x, 0.61, z)));
    this.heads = make(lamps(2.12), new THREE.MeshBasicMaterial(), count, false);
    this.tails = make(lamps(-2.13), new THREE.MeshBasicMaterial(), count, false);
    this.colours = [new THREE.Color(), new THREE.Color()];
    for (let i = 0; i < count; i++) {
      const colour = new THREE.Color(PAINT[Math.floor(random() * PAINT.length)]);
      this.body.setColorAt(i, colour);
      this.door.setColorAt(i, colour);
    }
  }

  update(cars, dt, nightFactor) {
    const { transform, local, colours } = this;
    for (const [i, car] of cars.entries()) {
      transform.position.copy(car.position);
      transform.position.y += 0.02;
      transform.rotation.set(0, car.heading, 0);
      transform.updateMatrix();
      for (const mesh of [this.body, this.trim, this.glass, this.heads, this.tails]) mesh.setMatrixAt(i, transform.matrix);

      local.position.set(0.87, 0, 0.55);
      local.rotation.set(0, car.doorSwing, 0);
      local.updateMatrix();
      local.matrix.premultiply(transform.matrix);
      for (const mesh of [this.door, this.doorGlass, this.doorTrim]) mesh.setMatrixAt(i, local.matrix);

      car.wheelSpin = (car.wheelSpin + car.speed * dt / 0.33) % (2 * Math.PI);
      for (let wheel = 0; wheel < 4; wheel++) {
        const front = wheel < 2;
        local.position.set(wheel % 2 ? -0.82 : 0.82, 0.33, front ? 1.35 : -1.35);
        local.rotation.set(car.wheelSpin, front ? car.frontSteer : 0, 0, 'YXZ');
        local.updateMatrix();
        this.wheels.setMatrixAt(i * 4 + wheel, local.matrix.premultiply(transform.matrix));
      }
      colours[0].set('#fff1c9').multiplyScalar(0.35 + nightFactor * 2.5);
      colours[1].set('#f42916').multiplyScalar(car.braking ? 3.4 : 0.5 + nightFactor);
      this.heads.setColorAt(i, colours[0]);
      this.tails.setColorAt(i, colours[1]);
    }
    for (const mesh of this.meshes) mesh.instanceMatrix.needsUpdate = true;
    for (const mesh of [this.heads, this.tails]) if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
}
