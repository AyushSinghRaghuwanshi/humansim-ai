import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

// Realistic people from Microsoft's Rocketbox avatar library (MIT, see ASSET_LICENSES.md).
// Every avatar shares the same "Bip01" skeleton, so one set of motion-captured clips (idle,
// walk, run, sit, talk, cheer) drives all of them. The library has no fighting clips, so
// punches, flinches and falls are posed in code on top of whatever clip is playing.

export const OUTFITS = [
  'Male_Adult_01', 'Male_Adult_02', 'Male_Adult_03', 'Male_Adult_04', 'Male_Adult_05', 'Male_Adult_06',
  'Female_Adult_01', 'Female_Adult_02', 'Female_Adult_03', 'Female_Adult_04', 'Female_Adult_05', 'Female_Adult_06',
  'Business_Male_01', 'Business_Female_01', 'Delivery_Male_01', 'Construction_Male_01',
];
export const POLICE_OUTFITS = ['Police_Male_01', 'Police_Male_02', 'Police_Female_01'];

const BASE = `${import.meta.env.BASE_URL}assets/people/`;
const CLIPS = {
  m: { idle: 'm_idle_neutral_01', walk: 'm_walk_neutral_01', run: 'm_run_neutral_01', sit: 'm_sit_chair_idle_neutral_01', talk: 'm_gestic_talk_neutral_01', cheer: 'm_cheer_01' },
  f: { idle: 'f_idle_neutral_01', walk: 'f_walk_neutral_01', run: 'f_run_neutral_01', sit: 'f_sit_chair_idle_neutral_01', talk: 'f_gestic_talk_neutral_01', cheer: 'f_cheer_01' },
};

// The FBX files point at the original 2048 px TGA textures, which we don't ship; hand the
// loader a 1-pixel image for those and attach our shrunk JPGs ourselves.
const manager = new THREE.LoadingManager();
manager.setURLModifier((url) => (/\.tga$/i.test(url) ? 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' : url));
const loader = new FBXLoader(manager);
const textures = new THREE.TextureLoader();

const genderOf = (outfit) => (outfit.includes('Female') ? 'f' : 'm');

function texture(file, colour) {
  const t = textures.load(file);
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Material names look like "m002_body", "m002_head", "m002_opacity"; the texture files are
// named after them.
function materialFor(outfit, source) {
  const name = source.name;
  const dir = `${BASE}${outfit}/`;
  if (name.endsWith('opacity')) {
    // Hair, eyelashes and the like: cut out with alpha.
    return new THREE.MeshStandardMaterial({
      name, map: texture(`${dir}${name}_color.png`, true), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85,
    });
  }
  return new THREE.MeshStandardMaterial({
    name,
    map: texture(`${dir}${name}_color.jpg`, true),
    normalMap: texture(`${dir}${name}_normal.jpg`, false),
    roughness: name.endsWith('head') ? 0.55 : 0.75,
  });
}

// The loader splits the body into many small groups; one group per material is far fewer
// draw calls.
function oneGroupPerMaterial(geometry) {
  const index = geometry.index ? geometry.index.array : [...Array(geometry.attributes.position.count).keys()];
  const byMaterial = new Map();
  for (const g of geometry.groups) {
    if (!byMaterial.has(g.materialIndex)) byMaterial.set(g.materialIndex, []);
    const list = byMaterial.get(g.materialIndex);
    for (let i = g.start; i < g.start + g.count; i++) list.push(index[i]);
  }
  const sorted = [];
  geometry.clearGroups();
  for (const [materialIndex, list] of [...byMaterial].sort((a, b) => a[0] - b[0])) {
    geometry.addGroup(sorted.length, list.length, materialIndex);
    sorted.push(...list);
  }
  geometry.setIndex(sorted);
}

// Clips come with the walk's forward travel baked into the hips. Measure that speed (so the
// legs can be matched to how fast the character really moves), then pin the hips in place.
function inPlace(clip) {
  const root = clip.tracks.find((t) => t.name === 'Bip01.position');
  let speed = 0;
  if (root) {
    const v = root.values;
    const n = v.length;
    speed = Math.hypot(v[n - 3] - v[0], v[n - 1] - v[2]) / 100 / clip.duration; // cm → m
    for (let i = 0; i < n; i += 3) {
      v[i] = v[0];
      v[i + 2] = v[2];
    }
  }
  clip.tracks = clip.tracks.filter((t) => !t.name.startsWith('Bip01_Footsteps'));
  return { clip, speed };
}

const clipCache = new Map();
function loadClip(name) {
  if (!clipCache.has(name)) {
    clipCache.set(name, loader.loadAsync(`${BASE}clips/${name}.fbx`).then((fbx) => inPlace(fbx.animations[0])));
  }
  return clipCache.get(name);
}

const loading = new Map();
const loaded = new Map();

async function loadOutfit(outfit) {
  const gender = genderOf(outfit);
  const [fbx, ...clipList] = await Promise.all([
    loader.loadAsync(`${BASE}${outfit}/${outfit}.fbx`),
    ...Object.values(CLIPS[gender]).map(loadClip),
  ]);
  fbx.traverse((o) => {
    if (!o.isMesh) return;
    if (o.geometry.groups.length > 1) oneGroupPerMaterial(o.geometry);
    o.material = Array.isArray(o.material) ? o.material.map((m) => materialFor(outfit, m)) : materialFor(outfit, o.material);
  });
  fbx.scale.setScalar(0.01); // the avatars are modelled in centimetres
  const clips = Object.fromEntries(Object.keys(CLIPS[gender]).map((key, i) => [key, clipList[i]]));
  return { template: fbx, clips };
}

export function preloadOutfits(names) {
  return Promise.all([...new Set(names)].map((name) => {
    if (!loading.has(name)) loading.set(name, loadOutfit(name).then((data) => loaded.set(name, data)));
    return loading.get(name);
  }));
}

// ---------------------------------------------------------------------------------------
// Moves posed in code. Each bends bones a little after the clips have set the pose, so they
// layer over walking or standing. `t` runs 0 → 1 over the move.

const ease = (x) => x * x * (3 - 2 * x);
const bump = (t, a, b, c) => (t < a ? 0 : t < b ? ease((t - a) / (b - a)) : t < c ? 1 - ease((t - b) / (c - b)) : 0);

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _m = new THREE.Matrix4();

// Turn `bone` (by `weight`) so the line from it to `child` points along world direction `dir`.
function aim(bone, child, dir, weight) {
  if (weight <= 0) return;
  bone.updateWorldMatrix(true, false);
  child.updateWorldMatrix(false, false);
  const from = _v1.setFromMatrixPosition(bone.matrixWorld);
  const now = _v2.setFromMatrixPosition(child.matrixWorld).sub(from).normalize();
  _q.setFromUnitVectors(now, dir); // world-space swing
  bone.getWorldQuaternion(_q2);
  _q2.premultiply(_q); // desired world rotation
  bone.parent.getWorldQuaternion(_q).invert();
  _q2.premultiply(_q); // back into the parent's space
  bone.quaternion.slerp(_q2, weight);
  bone.updateWorldMatrix(false, true);
}

// Lean a bone round a world axis.
function lean(bone, axis, angle) {
  if (!angle) return;
  bone.getWorldQuaternion(_q2);
  _q.setFromAxisAngle(axis, angle);
  _q2.premultiply(_q);
  bone.parent.getWorldQuaternion(_q).invert();
  bone.quaternion.copy(_q2.premultiply(_q));
  bone.updateWorldMatrix(false, true);
}

const MOVE_LENGTH = { punch: 0.62, pull: 0.9, flinch: 0.5, fall: 0.7, stand: 0.6, cuffed: 1, cuffing: 1.2 };
const FADE = 0.15;

export class Person {
  // Call preloadOutfits() first; building a person is synchronous after that.
  constructor(outfit, rand, { castShadow = true, height = 1 } = {}) {
    const { template, clips } = loaded.get(outfit);
    this.object3d = new THREE.Group();
    const body = SkeletonUtils.clone(template);
    body.scale.multiplyScalar(height);
    body.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = castShadow;
      o.frustumCulled = false; // skinned bounds are taken from the bind pose and cull too eagerly
    });
    this.object3d.add(body);
    this.figure = body;
    const bone = (name) => body.getObjectByName(name);
    this.bones = {
      spine: bone('Bip01_Spine1'), neck: bone('Bip01_Neck'), head: bone('Bip01_Head'),
      rUpper: bone('Bip01_R_UpperArm'), rFore: bone('Bip01_R_Forearm'), rHand: bone('Bip01_R_Hand'),
      lUpper: bone('Bip01_L_UpperArm'), lFore: bone('Bip01_L_Forearm'), lHand: bone('Bip01_L_Hand'),
    };

    this.mixer = new THREE.AnimationMixer(body);
    this.actions = {};
    this.natural = {};
    for (const [key, { clip, speed }] of Object.entries(clips)) {
      const action = this.mixer.clipAction(clip);
      action.play();
      action.setEffectiveWeight(0);
      this.actions[key] = action;
      this.natural[key] = speed;
    }
    this.actions.idle.time = rand() * clips.idle.clip.duration;
    this.walkSpeed = this.natural.walk || 1.3;
    this.runSpeed = this.natural.run || 2.9;

    this.speed = 0;
    this.talking = false;
    this.seated = false;
    this.cheering = 0;
    this.shot = null; // the coded move playing now: {move, t, length, hold}
    this.topple = 0; // 0 standing, 1 flat on their back
    this.toppleTarget = 0;
    this.frame = 0;
    this.saved = 0; // time not yet animated, when we're skipping frames
  }

  setTalking(on) {
    this.talking = on;
  }

  moveLength(move, speed = 1) {
    if (move === 'cheer') return this.actions.cheer.getClip().duration / speed;
    return (MOVE_LENGTH[move] ?? 0.6) / speed;
  }

  // punch · flinch · cheer · sit (hold: stays seated) · stand
  play(move, { speed = 1, hold = false } = {}) {
    if (move === 'sit') { this.seated = true; return; }
    if (move === 'stand') this.seated = false;
    if (move === 'cheer') { this.cheering = this.moveLength('cheer'); this.actions.cheer.reset(); return; }
    this.shot = { move, t: 0, length: this.moveLength(move, speed), hold };
  }

  // The library has no falling clip, so the whole body tips over backwards.
  knockDown() {
    this.shot = { move: 'fall', t: 0, length: MOVE_LENGTH.fall, hold: true };
    this.toppleTarget = 1;
  }

  getUp() {
    this.toppleTarget = 0;
    this.shot = null;
  }

  reset() {
    this.shot = null;
    this.seated = false;
    this.cheering = 0;
    this.topple = this.toppleTarget = 0;
    this.figure.rotation.x = 0;
    this.figure.position.y = 0;
  }

  braceForDrag(weight) {
    const forward = this.object3d.getWorldDirection(new THREE.Vector3());
    lean(this.bones.spine, forward, -0.42 * weight);
  }

  dragGrip(out) {
    return this.bones.lUpper.getWorldPosition(out);
  }

  gripWithRightHand(target, weight) {
    if (weight <= 0) return;
    const { rUpper, rFore, rHand } = this.bones;
    const shoulder = rUpper.getWorldPosition(new THREE.Vector3());
    const elbow = rFore.getWorldPosition(new THREE.Vector3());
    const wrist = rHand.getWorldPosition(new THREE.Vector3());
    const upperLength = elbow.distanceTo(shoulder);
    const foreLength = wrist.distanceTo(elbow);
    const reach = target.clone().sub(shoulder);
    const distance = reach.length();
    if (distance < 1e-5) return;
    reach.divideScalar(distance);

    // Keep the elbow on the same side of the reach line as in the underlying pose.
    const bend = elbow.sub(shoulder);
    bend.addScaledVector(reach, -bend.dot(reach));
    if (bend.lengthSq() < 1e-8) {
      bend.crossVectors(reach, this.object3d.getWorldDirection(new THREE.Vector3()));
      if (bend.lengthSq() < 1e-8) bend.crossVectors(reach, new THREE.Vector3(0, 1, 0));
    }
    const extension = THREE.MathUtils.clamp(distance, Math.abs(upperLength - foreLength) + 1e-5, upperLength + foreLength - 1e-5);
    const along = (upperLength ** 2 + extension ** 2 - foreLength ** 2) / (2 * extension);
    const offset = Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2));
    const upperDirection = bend.normalize().multiplyScalar(offset).addScaledVector(reach, along).normalize();
    aim(rUpper, rFore, upperDirection, weight);
    const foreDirection = wrist.copy(shoulder).addScaledVector(reach, extension).sub(rFore.getWorldPosition(elbow)).normalize();
    aim(rFore, rHand, foreDirection, weight);
  }

  get busy() {
    return Boolean(this.shot) || this.cheering > 0;
  }

  // `every`: animate on one frame in this many. People far away or off screen don't need
  // their bones posed sixty times a second; the time they skip is caught up in one step.
  update(dt, speed, every = 1) {
    this.saved += dt;
    if (++this.frame < every && !this.shot && this.topple === this.toppleTarget) return;
    this.frame = 0;
    dt = this.saved;
    this.saved = 0;
    this.speed = THREE.MathUtils.lerp(this.speed, speed, 1 - Math.exp(-10 * dt));
    const a = this.actions;
    const s = Math.abs(this.speed);
    const w = { idle: 0, walk: 0, run: 0, sit: 0, talk: 0, cheer: 0 };
    if (this.seated) {
      w.sit = 1;
    } else if (this.shot?.move === 'stand') {
      w.idle = THREE.MathUtils.smoothstep(this.shot.t + dt, 0, this.shot.length);
      w.sit = 1 - w.idle;
    } else if (this.cheering > 0) {
      this.cheering -= dt;
      w.cheer = 1;
    } else if (s < 0.15) {
      if (this.talking) w.talk = 1; else w.idle = 1;
    } else {
      // Idle → walk → run, matching the legs to the ground speed.
      const walkBlend = THREE.MathUtils.clamp(s / 0.6, 0, 1);
      const runBlend = THREE.MathUtils.clamp((s - this.walkSpeed * 1.15) / (this.walkSpeed * 0.8), 0, 1);
      w.idle = 1 - walkBlend;
      w.walk = walkBlend * (1 - runBlend);
      w.run = walkBlend * runBlend;
    }
    for (const key of Object.keys(w)) a[key]?.setEffectiveWeight(w[key]);
    a.walk.setEffectiveTimeScale((this.speed < 0 ? -1 : 1) * THREE.MathUtils.clamp(s / this.walkSpeed, 0.5, 2));
    a.run.setEffectiveTimeScale(THREE.MathUtils.clamp(s / this.runSpeed, 0.7, 1.8));
    this.mixer.update(dt);

    if (this.shot) {
      const shot = this.shot;
      shot.t += dt;
      const t = Math.min(shot.t / shot.length, 1);
      this.pose(shot.move, t);
      if (t >= 1 && !shot.hold) this.shot = null;
    }

    if (this.topple !== this.toppleTarget) {
      const rate = this.toppleTarget > this.topple ? 1.8 : 1.2;
      this.topple = this.toppleTarget > this.topple
        ? Math.min(1, this.topple + rate * dt) : Math.max(0, this.topple - rate * dt);
      const t = this.toppleTarget ? this.topple ** 2 : 1 - (1 - this.topple) ** 2;
      this.figure.rotation.x = -t * Math.PI / 2;
      this.figure.position.y = t * 0.12;
    }
  }

  // Bend bones for the coded moves. Directions are in the character's own frame (z forward,
  // x to their left), turned into world space here.
  pose(move, t) {
    const b = this.bones;
    const turn = this.object3d.getWorldQuaternion(_q2.clone());
    const dir = (x, y, z) => new THREE.Vector3(x, y, z).normalize().applyQuaternion(turn);
    const side = new THREE.Vector3(1, 0, 0).applyQuaternion(turn);
    if (move === 'punch') {
      // Guard up, a quick right jab, back to guard.
      const guard = bump(t, 0, 0.15, 1.0);
      const strike = bump(t, 0.2, 0.42, 0.75);
      aim(b.lUpper, b.lFore, dir(0.35, -0.75, 0.55), guard);
      aim(b.lFore, b.lHand, dir(-0.1, 0.75, 0.65), guard);
      aim(b.rUpper, b.rFore, dir(-0.35, -0.6, 0.7), guard * (1 - strike));
      aim(b.rFore, b.rHand, dir(0.1, 0.8, 0.6), guard * (1 - strike));
      aim(b.rUpper, b.rFore, dir(0.08, 0.12, 1), strike);
      aim(b.rFore, b.rHand, dir(0.08, 0.12, 1), strike);
      lean(b.spine, new THREE.Vector3(0, 1, 0), 0.35 * strike);
    } else if (move === 'pull') {
      const reach = bump(t, 0.04, 0.3, 0.69);
      const draw = bump(t, 0.32, 0.58, 0.9);
      for (const [sign, upper, fore, hand] of [[1, b.lUpper, b.lFore, b.lHand], [-1, b.rUpper, b.rFore, b.rHand]]) {
        aim(upper, fore, dir(sign * 0.24, -0.31, 0.92), Math.max(reach, draw));
        aim(fore, hand, dir(-sign * 0.22, 0.12 + draw * 0.65, 1 - draw * 0.8), Math.max(reach, draw));
      }
      lean(b.spine, side, reach * 0.18 - draw * 0.28);
    } else if (move === 'flinch') {
      const k = bump(t, 0, 0.25, 1);
      lean(b.spine, side, -0.35 * k);
      lean(b.head, side, -0.45 * k);
    } else if (move === 'fall') {
      // Arms flung up as they go over.
      const k = ease(Math.min(t * 1.5, 1));
      aim(b.lUpper, b.lFore, dir(0.7, 0.5, 0.2), k);
      aim(b.rUpper, b.rFore, dir(-0.7, 0.5, 0.2), k);
    } else if (move === 'cuffed') {
      // Hands held together behind the back.
      const k = ease(Math.min(t * 3, 1));
      aim(b.lUpper, b.lFore, dir(0.25, -0.85, -0.45), k);
      aim(b.rUpper, b.rFore, dir(-0.25, -0.85, -0.45), k);
      aim(b.lFore, b.lHand, dir(-0.75, -0.2, -0.6), k);
      aim(b.rFore, b.rHand, dir(0.75, -0.2, -0.6), k);
      lean(b.head, side, 0.2 * k);
    } else if (move === 'cuffing') {
      // Both hands reaching forward and down to the other person's wrists.
      const k = ease(Math.min(t * 4, 1));
      aim(b.lUpper, b.lFore, dir(-0.15, -0.55, 0.8), k);
      aim(b.rUpper, b.rFore, dir(0.15, -0.55, 0.8), k);
      aim(b.lFore, b.lHand, dir(-0.3, -0.3, 0.9), k);
      aim(b.rFore, b.rHand, dir(0.3, -0.3, 0.9), k);
      lean(b.spine, side, 0.25 * k);
    }
  }
}
