// Procedural articulated humanoid with blended idle / walk / run animation.
//
// PLACEHOLDER (see docs/DECISIONS.md D-007): this rig keeps the vertical slice free of
// unlicensed assets. It will be replaced by CC0 skinned GLB characters (e.g. Quaternius)
// driven by THREE.AnimationMixer once those assets are downloaded and their licences
// recorded in ASSET_LICENSES.md. The public interface (update(dt, speed), setTalking,
// object3d) is what the rest of the client depends on, so the swap is local to this file.
import * as THREE from 'three';

const SKIN_TONES = ['#f1c9a5', '#e0ac85', '#c68e64', '#a7704a', '#7d4f32', '#5a3825'];
const HAIR_COLOURS = ['#1d1714', '#3b2619', '#6a4429', '#a8743d', '#d8b56a', '#8c8c8c', '#b5432f'];
const SHIRT_COLOURS = ['#e85d75', '#3fb6c6', '#f5c04a', '#ffffff', '#6c5ce7', '#2e9e8f', '#ff9f68',
  '#4ba3d9', '#d65db1', '#9bc53d', '#f4f1de', '#264653'];
const PANTS_COLOURS = ['#2f3e56', '#3d3d3d', '#c2b280', '#5c4b3b', '#1f2a44', '#e9e4d4', '#6b705c'];
const SHOE_COLOURS = ['#222222', '#f2f2f2', '#6b3e26', '#3a3a5a'];

const materialCache = new Map();
function mat(colour, roughness = 0.85) {
  const key = `${colour}|${roughness}`;
  if (!materialCache.has(key)) {
    materialCache.set(key, new THREE.MeshStandardMaterial({ color: colour, roughness, metalness: 0 }));
  }
  return materialCache.get(key);
}

const geo = {
  capsule: (r, h) => new THREE.CapsuleGeometry(r, h, 4, 10),
  sphere: (r) => new THREE.SphereGeometry(r, 16, 12),
};
// Shared geometries (one set for every character keeps memory flat as the population grows).
const G = {
  pelvis: geo.capsule(0.14, 0.12),
  torso: geo.capsule(0.17, 0.3),
  neck: new THREE.CylinderGeometry(0.05, 0.055, 0.12, 10),
  head: geo.sphere(0.11),
  hair: new THREE.SphereGeometry(0.117, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
  hairLong: new THREE.BoxGeometry(0.2, 0.22, 0.06),
  eye: geo.sphere(0.014),
  nose: new THREE.ConeGeometry(0.018, 0.04, 6),
  upperArm: geo.capsule(0.05, 0.2),
  foreArm: geo.capsule(0.042, 0.2),
  hand: geo.sphere(0.045),
  thigh: geo.capsule(0.075, 0.3),
  shin: geo.capsule(0.058, 0.3),
  shoe: new THREE.BoxGeometry(0.1, 0.075, 0.25),
  skirt: new THREE.CylinderGeometry(0.17, 0.27, 0.42, 14, 1, true),
};

function pick(rand, list) {
  return list[Math.floor(rand() * list.length) % list.length];
}

export function randomAppearance(rand) {
  return {
    skin: pick(rand, SKIN_TONES),
    hair: pick(rand, HAIR_COLOURS),
    shirt: pick(rand, SHIRT_COLOURS),
    pants: pick(rand, PANTS_COLOURS),
    shoes: pick(rand, SHOE_COLOURS),
    longHair: rand() < 0.4,
    skirt: rand() < 0.2,
    height: 0.93 + rand() * 0.13,
    build: 0.9 + rand() * 0.25,
  };
}

const damp = (current, target, lambda, dt) => THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt));

export class Humanoid {
  constructor(appearance, { castShadow = true } = {}) {
    this.appearance = appearance;
    this.object3d = new THREE.Group();
    this.phase = Math.random() * Math.PI * 2;
    this.speed = 0;
    this.time = Math.random() * 10;
    this.talking = false;
    this.talkWeight = 0;

    const a = appearance;
    const skin = mat(a.skin, 0.7);
    const shirt = mat(a.shirt);
    const pants = mat(a.pants);
    const add = (parent, geometry, material, pos = [0, 0, 0], scale = null) => {
      const m = new THREE.Mesh(geometry, material);
      m.position.set(...pos);
      if (scale) m.scale.set(...scale);
      m.castShadow = castShadow;
      parent.add(m);
      return m;
    };
    const group = (parent, pos) => {
      const g = new THREE.Group();
      g.position.set(...pos);
      parent.add(g);
      return g;
    };

    const body = group(this.object3d, [0, 0, 0]);
    body.scale.set(a.build * a.height, a.height, a.build * a.height);
    this.body = body;

    this.hips = group(body, [0, 0.95, 0]);
    const pelvis = add(this.hips, G.pelvis, pants, [0, 0.0, 0], [1, 1, 0.75]);
    pelvis.rotation.z = Math.PI / 2;
    if (a.skirt) add(this.hips, G.skirt, pants, [0, -0.17, 0]);

    this.spine = group(this.hips, [0, 0.08, 0]);
    add(this.spine, G.torso, shirt, [0, 0.24, 0], [1.05, 1, 0.66]);
    this.neck = group(this.spine, [0, 0.47, 0]);
    add(this.neck, G.neck, skin, [0, 0.04, 0]);
    this.head = group(this.neck, [0, 0.08, 0]);
    add(this.head, G.head, skin, [0, 0.1, 0], [0.9, 1.08, 0.98]);
    add(this.head, G.hair, mat(a.hair, 0.95), [0, 0.115, -0.006]);
    if (a.longHair) add(this.head, G.hairLong, mat(a.hair, 0.95), [0, 0.06, -0.075]);
    const eyeMat = mat('#1a1a1a', 0.3);
    add(this.head, G.eye, eyeMat, [0.037, 0.115, 0.093]);
    add(this.head, G.eye, eyeMat, [-0.037, 0.115, 0.093]);
    const nose = add(this.head, G.nose, skin, [0, 0.085, 0.105]);
    nose.rotation.x = Math.PI / 2;

    const makeArm = (side) => {
      const shoulder = group(this.spine, [side * 0.215, 0.42, 0]);
      add(shoulder, G.upperArm, shirt, [0, -0.14, 0]);
      const elbow = group(shoulder, [0, -0.3, 0]);
      add(elbow, G.foreArm, skin, [0, -0.13, 0]);
      add(elbow, G.hand, skin, [0, -0.28, 0.005], [0.8, 1.15, 0.6]);
      return { shoulder, elbow };
    };
    this.armL = makeArm(1);
    this.armR = makeArm(-1);

    const makeLeg = (side) => {
      const hip = group(this.hips, [side * 0.095, -0.03, 0]);
      add(hip, G.thigh, pants, [0, -0.21, 0]);
      const knee = group(hip, [0, -0.43, 0]);
      add(knee, G.shin, pants, [0, -0.2, 0]);
      const ankle = group(knee, [0, -0.43, 0]);
      add(ankle, G.shoe, mat(a.shoes, 0.6), [0, -0.022, 0.05]);
      return { hip, knee, ankle };
    };
    this.legL = makeLeg(1);
    this.legR = makeLeg(-1);
  }

  setTalking(on) {
    this.talking = on;
  }

  /** Advance the animation. `speed` is ground speed in m/s. */
  update(dt, speed) {
    this.time += dt;
    this.speed = damp(this.speed, speed, 10, dt);
    this.talkWeight = damp(this.talkWeight, this.talking ? 1 : 0, 6, dt);
    const s = this.speed;
    const walk = THREE.MathUtils.clamp(s / 1.4, 0, 1);
    const run = THREE.MathUtils.clamp((s - 2.4) / 2.4, 0, 1);
    const idle = 1 - walk;
    const stride = THREE.MathUtils.lerp(0.75, 1.25, run); // metres per step
    this.phase += (s * dt / stride) * Math.PI;
    const p = this.phase;
    const sin = Math.sin(p), cos = Math.cos(p);

    const thighAmp = 0.48 * walk + 0.42 * run;
    const kneeAmp = 0.55 * walk + 0.85 * run;
    this.legL.hip.rotation.x = -sin * thighAmp - 0.12 * run;
    this.legR.hip.rotation.x = sin * thighAmp - 0.12 * run;
    this.legL.knee.rotation.x = kneeAmp * Math.max(0, cos) + 0.08 * walk + 0.25 * run;
    this.legR.knee.rotation.x = kneeAmp * Math.max(0, -cos) + 0.08 * walk + 0.25 * run;
    this.legL.ankle.rotation.x = -0.2 * walk * Math.max(0, -sin);
    this.legR.ankle.rotation.x = -0.2 * walk * Math.max(0, sin);

    const armAmp = 0.42 * walk + 0.55 * run;
    const breathe = Math.sin(this.time * 2.1);
    this.armL.shoulder.rotation.x = sin * armAmp;
    this.armR.shoulder.rotation.x = -sin * armAmp - this.talkWeight * (0.9 + 0.25 * Math.sin(this.time * 5));
    this.armL.shoulder.rotation.z = 0.07 + 0.02 * idle * breathe + 0.05 * run;
    this.armR.shoulder.rotation.z = -0.07 - 0.02 * idle * breathe - 0.05 * run - 0.2 * this.talkWeight;
    this.armL.elbow.rotation.x = -(0.12 + 0.2 * walk + 1.0 * run);
    this.armR.elbow.rotation.x = -(0.12 + 0.2 * walk + 1.0 * run) - this.talkWeight * (0.7 + 0.3 * Math.sin(this.time * 7));

    const bob = 0.03 * walk + 0.05 * run;
    this.hips.position.y = 0.95 - bob + bob * Math.abs(cos) - 0.04 * run;
    this.hips.rotation.y = sin * 0.07 * walk;
    this.spine.rotation.y = -sin * 0.1 * walk;
    this.spine.rotation.x = 0.04 * walk + 0.2 * run + 0.012 * idle * breathe;
    this.head.rotation.y = idle * 0.25 * Math.sin(this.time * 0.37) * Math.sin(this.time * 0.11);
    this.head.rotation.x = -0.1 * run + this.talkWeight * 0.06 * Math.sin(this.time * 3);
  }
}
