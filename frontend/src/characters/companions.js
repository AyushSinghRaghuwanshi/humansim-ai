// Cosmetic touches on residents: some adults walk a dog on a lead, and some women are visibly
// pregnant. They are looks only. Where residents go and what they do still comes from the
// trained policy; a dog simply trots after whoever holds its lead.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { seededRandom } from '../world/random.js';

function tinted(g, hex) {
  g = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(hex);
  const colours = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < colours.length; i += 3) c.toArray(colours, i);
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  g.deleteAttribute('uv');
  return g;
}

// A small low-poly dog, about 0.5 m at the shoulder, facing +z. Legs are separate so they
// can swing.
function dogParts(coat, dark) {
  const body = mergeGeometries([
    tinted(new THREE.CapsuleGeometry(0.13, 0.42, 3, 8).rotateX(Math.PI / 2).translate(0, 0.42, 0), coat),
    tinted(new THREE.CapsuleGeometry(0.075, 0.12, 2, 8).rotateX(-0.9).translate(0, 0.55, 0.3), coat), // neck
    tinted(new THREE.SphereGeometry(0.11, 10, 8).scale(1, 0.95, 1.1).translate(0, 0.66, 0.38), coat), // head
    tinted(new THREE.CapsuleGeometry(0.05, 0.09, 2, 6).rotateX(Math.PI / 2).translate(0, 0.62, 0.5), coat), // snout
    tinted(new THREE.SphereGeometry(0.022, 6, 4).translate(0, 0.63, 0.57), '#111111'), // nose
    tinted(new THREE.ConeGeometry(0.045, 0.1, 4).rotateZ(0.35).translate(-0.065, 0.76, 0.36), dark),
    tinted(new THREE.ConeGeometry(0.045, 0.1, 4).rotateZ(-0.35).translate(0.065, 0.76, 0.36), dark),
    tinted(new THREE.CapsuleGeometry(0.025, 0.2, 2, 5).rotateX(-0.8).translate(0, 0.52, -0.33), coat), // tail
    tinted(new THREE.TorusGeometry(0.075, 0.015, 4, 10).rotateX(Math.PI / 2 - 0.9).translate(0, 0.56, 0.29), '#c8352b'), // collar
  ]);
  const leg = tinted(new THREE.CapsuleGeometry(0.035, 0.26, 2, 5).translate(0, -0.15, 0), coat);
  return { body, leg };
}

const COATS = [['#c89a5d', '#7a5530'], ['#2b2522', '#120f0e'], ['#efe7da', '#b89a7a'], ['#8a5a36', '#3d2716'], ['#9a9ea2', '#55595d']];

class Dog {
  constructor(owner, rand, material) {
    const [coat, dark] = COATS[Math.floor(rand() * COATS.length)];
    const { body, leg } = dogParts(coat, dark);
    const size = 0.8 + rand() * 0.45;
    this.owner = owner;
    this.object3d = new THREE.Group();
    this.object3d.add(new THREE.Mesh(body, material));
    this.legs = [[0.07, 0.24], [-0.07, 0.24], [0.07, -0.2], [-0.07, -0.2]].map(([x, z]) => {
      const m = new THREE.Mesh(leg, material);
      m.position.set(x, 0.33, z);
      this.object3d.add(m);
      return m;
    });
    this.object3d.scale.setScalar(size);
    this.object3d.traverse((o) => { o.castShadow = true; });
    this.side = rand() < 0.5 ? -1 : 1;
    this.phase = rand() * 6;
    this.heading = 0;
    this.leash = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: '#7a1f1f' }));
    this.leash.frustumCulled = false;
    this.hand = new THREE.Vector3();
    this.placed = false;
  }

  update(dt) {
    const owner = this.owner;
    const visible = owner.object3d.visible && owner.object3d.parent && !['inside', 'down', 'sit', 'bench'].includes(owner.state);
    this.object3d.visible = this.leash.visible = Boolean(visible);
    if (!visible) { this.placed = false; return; }
    const p = owner.position;
    const h = owner.heading ?? owner.object3d.rotation.y;
    // Trot a little ahead and to one side of the owner.
    const tx = p.x + Math.sin(h) * 0.7 + Math.cos(h) * 0.55 * this.side;
    const tz = p.z + Math.cos(h) * 0.7 - Math.sin(h) * 0.55 * this.side;
    const o = this.object3d.position;
    if (!this.placed || o.distanceToSquared(p) > 25) { o.set(tx, p.y, tz); this.placed = true; }
    const before = o.clone();
    const k = 1 - Math.exp(-6 * dt);
    o.x += (tx - o.x) * k;
    o.z += (tz - o.z) * k;
    o.y = p.y;
    const moved = Math.hypot(o.x - before.x, o.z - before.z);
    const speed = dt > 0 ? moved / dt : 0;
    if (moved > 0.002) this.heading = Math.atan2(o.x - before.x, o.z - before.z);
    else this.heading += Math.atan2(Math.sin(h - this.heading), Math.cos(h - this.heading)) * k;
    this.object3d.rotation.y = this.heading;
    this.phase += dt * (4 + speed * 5);
    const swing = Math.min(0.7, speed * 0.4);
    this.legs.forEach((leg, i) => { leg.rotation.x = Math.sin(this.phase + (i === 0 || i === 3 ? 0 : Math.PI)) * swing; });
    // Lead from the owner's hand to the collar.
    owner.body?.bones?.rHand?.getWorldPosition(this.hand) ?? this.hand.set(p.x, p.y + 0.9, p.z);
    const collar = new THREE.Vector3(0, 0.56, 0.29).multiplyScalar(this.object3d.scale.x).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.heading).add(o);
    const pos = this.leash.geometry.attributes.position;
    pos.setXYZ(0, this.hand.x, this.hand.y, this.hand.z);
    pos.setXYZ(1, collar.x, collar.y, collar.z);
    pos.needsUpdate = true;
  }
}

// The colour of the clothes at a point on the body: the texture under the nearest vertex in
// the rest pose. Null if the texture cannot be read.
function clothingAt(figure, point) {
  let best = null, bestD = Infinity;
  const v = new THREE.Vector3();
  figure?.traverse((o) => {
    if (!o.isSkinnedMesh || !o.material?.map?.image || !o.geometry.attributes.uv) return;
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      o.localToWorld(v);
      const d = v.distanceToSquared(point);
      if (d < bestD) { bestD = d; best = { mesh: o, i }; }
    }
  });
  if (!best) return null;
  try {
    const { map } = best.mesh.material;
    const uv = new THREE.Vector2().fromBufferAttribute(best.mesh.geometry.attributes.uv, best.i);
    map.transformUv(uv);
    const img = map.image;
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, uv.x * img.width, uv.y * img.height, 1, 1, 0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return new THREE.Color(`rgb(${r},${g},${b})`);
  } catch {
    return null;
  }
}

// A rounded bump under the top, fixed to the spine so it leans with the body.
function addBump(person, rand) {
  const spine = person.body?.bones?.spine;
  if (!spine) return false;
  const root = person.object3d;
  root.updateWorldMatrix(true, true);
  const height = person.body.height ?? 1;
  const world = new THREE.Vector3(0, 1.08 * height, 0.055 * height).applyMatrix4(root.matrixWorld);
  const local = spine.worldToLocal(world.clone());
  const top = clothingAt(person.body.figure, world) ?? ['#5d7fb5', '#c86b7b', '#6aa58f', '#8c6bb0'][Math.floor(rand() * 4)];
  const bump = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), new THREE.MeshStandardMaterial({ color: top, roughness: 0.92 }));
  bump.position.copy(local);
  const spineWorld = new THREE.Quaternion();
  spine.getWorldQuaternion(spineWorld);
  const rootWorld = new THREE.Quaternion();
  root.getWorldQuaternion(rootWorld);
  bump.quaternion.copy(spineWorld.invert().multiply(rootWorld));
  const spineScale = new THREE.Vector3();
  spine.getWorldScale(spineScale);
  bump.scale.set(0.145, 0.15, 0.135).multiplyScalar(height).divide(spineScale);
  bump.castShadow = true;
  spine.add(bump);
  return true;
}

export class Companions {
  constructor(scene, people) {
    this.scene = scene;
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    this.dogs = [];
    this.mothers = [];
    for (const person of people) {
      const rand = seededRandom(person.id * 31 + 7);
      const adult = !/Child|Police/.test(person.outfit);
      if (!adult) continue;
      // Looks are fixed by id, so the same residents have the same dogs every visit.
      if (person.id % 6 === 2) {
        const dog = new Dog(person, rand, this.material);
        scene.add(dog.object3d, dog.leash);
        this.dogs.push(dog);
      }
      if (/Female_Adult/.test(person.outfit) && person.id % 5 === 1 && addBump(person, rand)) this.mothers.push(person);
    }
  }

  update(dt) {
    for (const dog of this.dogs) dog.update(dt);
  }
}
