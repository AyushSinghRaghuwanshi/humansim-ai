import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

// Rigged, animated people from Quaternius' Ultimate Animated Character Pack (CC0, see
// ASSET_LICENSES.md). Each outfit is loaded once and cloned for every person who wears it,
// then repainted so no two people look quite the same.

export const OUTFITS = [
  'Casual_Male', 'Casual_Female', 'Casual2_Male', 'Casual2_Female', 'Casual3_Male', 'Casual3_Female',
  'Casual_Bald', 'Suit_Male', 'Suit_Female', 'Worker_Male', 'Worker_Female', 'OldClassy_Male',
  'OldClassy_Female', 'Doctor_Male_Young', 'Doctor_Female_Young', 'Doctor_Male_Old', 'Doctor_Female_Old',
  'Chef_Male', 'Chef_Female',
];

const SKIN = ['#f3d0b0', '#e5b48f', '#c99068', '#a8704a', '#7f5033', '#5c3a24'];
const HAIR = ['#1d1714', '#3b2619', '#6a4429', '#a8743d', '#d8b56a', '#9a9a9a'];
const SHIRTS = ['#ff6f91', '#2ec4b6', '#ffd166', '#f8f8f2', '#8e7dff', '#ff9f1c', '#4ba3d9', '#e84a5f',
  '#9bc53d', '#ffffff', '#ff85c0', '#00a6a6'];
const TROUSERS = ['#2f3e56', '#3d3d3d', '#c2b280', '#5c4b3b', '#e9e4d4', '#1f2a44', '#6b705c'];

// The pack's own colours come through the FBX loader far too dark, so known parts are
// repainted from these palettes and anything else is lifted out of the gloom a little.
function repaint(material, rand) {
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const name = material.name.toLowerCase();
  let colour;
  if (name === 'skin') colour = pick(SKIN);
  else if (name === 'face') colour = '#2a1d17'; // the eyes; white read as blank stares
  else if (name === 'hair') colour = pick(HAIR);
  else if (name === 'shirt' || name === 'main') colour = pick(SHIRTS);
  else if (name === 'pants') colour = pick(TROUSERS);
  else colour = material.color.clone().convertLinearToSRGB().offsetHSL(0, 0, 0.08);
  return new THREE.MeshStandardMaterial({ name: material.name, color: colour, roughness: 0.75 });
}

const loader = new FBXLoader();
const loading = new Map();
const loaded = new Map();
const HEIGHT = 1.75;
// The pack is drawn with big cartoon heads. Shrinking the head bone gets us much closer to
// real adult proportions (about seven heads tall) without touching the mesh.
const HEAD_SCALE = 0.62;

// The FBX loader hands back the body with ~96 material groups that alternate between the
// same six materials. Re-sort the triangles so each material is one group, which turns
// ~96 draw calls per person into 6.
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

async function loadOutfit(name) {
  const fbx = await loader.loadAsync(`${import.meta.env.BASE_URL}assets/characters/${name}.fbx`);
  fbx.traverse((o) => {
    if (o.isMesh && o.geometry.groups.length > 1) oneGroupPerMaterial(o.geometry);
    if (o.isBone && o.name === 'Head') o.scale.setScalar(HEAD_SCALE);
  });
  fbx.updateMatrixWorld(true);
  const size = new THREE.Box3().setFromObject(fbx, true).getSize(new THREE.Vector3());
  fbx.scale.setScalar(HEIGHT / size.y);

  const clips = {};
  for (const clip of fbx.animations) {
    // Drop the head's scale keys or the animation would blow the head back up.
    clip.tracks = clip.tracks.filter((t) => t.name !== 'Head.scale');
    clips[clip.name.split('|').pop()] = clip;
  }
  return { template: fbx, clips };
}

export function preloadOutfits(names) {
  return Promise.all([...new Set(names)].map((name) => {
    if (!loading.has(name)) loading.set(name, loadOutfit(name).then((data) => loaded.set(name, data)));
    return loading.get(name);
  }));
}

const WALK_CLIP_SPEED = 1.3; // ground speed (m/s) the walk cycle was animated for

// One-off moves layered over idle/walk. `hold` keeps the last pose (lying on the ground).
const MOVES = { punch: 'Punch', flinch: 'RecieveHit', fall: 'Defeat', cheer: 'Victory', sit: 'SitDown', stand: 'StandUp' };
const FADE = 0.12;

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
      o.material = Array.isArray(o.material) ? o.material.map((m) => repaint(m, rand)) : repaint(o.material, rand);
    });
    this.object3d.add(body);
    this.figure = body;
    this.topple = 0; // 0 standing, 1 flat on their back
    this.toppleTarget = 0;

    this.mixer = new THREE.AnimationMixer(body);
    this.idle = this.mixer.clipAction(clips.Idle);
    this.walk = this.mixer.clipAction(clips.Walk);
    for (const action of [this.idle, this.walk]) {
      action.play();
      action.setEffectiveWeight(0);
    }
    this.moves = {};
    for (const [move, clipName] of Object.entries(MOVES)) {
      const action = this.mixer.clipAction(clips[clipName]);
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
      this.moves[move] = action;
    }
    this.idle.time = rand() * clips.Idle.duration;
    this.speed = 0;
    this.talking = false;
    this.shot = null; // the one-off move playing now, if any
  }

  setTalking(on) {
    this.talking = on;
  }

  // Play a one-off move. Speed makes it snappier; the pack's punch is a slow wind-up.
  play(move, { speed = 1, hold = false } = {}) {
    if (this.shot && this.shot.action !== this.moves[move]) this.shot.action.stop();
    const action = this.moves[move];
    action.reset();
    action.timeScale = speed;
    action.play();
    this.shot = { action, t: 0, length: action.getClip().duration / speed, hold, weight: this.shot?.weight ?? 0 };
  }

  // The pack has no falling-over clip (its "Defeat" is a standing slump), so knocking
  // someone down plays the slump and tips the whole body over backwards in code.
  knockDown() {
    this.play('fall', { speed: 2.5, hold: true });
    this.toppleTarget = 1;
  }

  getUp() {
    this.toppleTarget = 0;
    if (this.shot) {
      this.shot.hold = false;
      this.shot.length = this.shot.t + 0.5; // ease out of the slump while rising
    }
  }

  // Instantly back on their feet (respawning).
  reset() {
    this.shot?.action.stop();
    this.shot = null;
    this.topple = this.toppleTarget = 0;
    this.figure.rotation.x = 0;
    this.figure.position.y = 0;
  }

  // Seconds a move takes at the given speed.
  moveLength(move, speed = 1) {
    return this.moves[move].getClip().duration / speed;
  }

  get busy() {
    return Boolean(this.shot);
  }

  update(dt, speed) {
    this.speed = THREE.MathUtils.lerp(this.speed, speed, 1 - Math.exp(-10 * dt));
    let overlay = 0;
    if (this.shot) {
      const shot = this.shot;
      shot.t += dt;
      const left = shot.length - shot.t;
      const target = !shot.hold && left < FADE ? Math.max(0, left / FADE) : 1;
      shot.weight = shot.t < FADE ? Math.max(shot.weight, shot.t / FADE) : target;
      overlay = shot.weight;
      shot.action.setEffectiveWeight(overlay);
      if (!shot.hold && left <= 0) {
        shot.action.stop();
        this.shot = null;
        overlay = 0;
      }
    }
    const moving = THREE.MathUtils.clamp(this.speed / 0.6, 0, 1);
    // The weights must add up to 1 or the body sags towards its bind pose.
    this.idle.setEffectiveWeight((1 - moving) * (1 - overlay));
    this.walk.setEffectiveWeight(moving * (1 - overlay));
    // No run clip in the pack, so running is the walk cycle played faster.
    this.walk.setEffectiveTimeScale(Math.max(0.6, this.speed / WALK_CLIP_SPEED));
    this.mixer.update(dt);

    if (this.topple !== this.toppleTarget) {
      // Falling speeds up like a real fall; getting up is steadier.
      const rate = this.toppleTarget > this.topple ? 1.8 : 1.2;
      this.topple = this.toppleTarget > this.topple
        ? Math.min(1, this.topple + rate * dt) : Math.max(0, this.topple - rate * dt);
      const t = this.toppleTarget ? this.topple ** 2 : 1 - (1 - this.topple) ** 2;
      this.figure.rotation.x = -t * Math.PI / 2;
      this.figure.position.y = t * 0.12; // the body's thickness, so it lies on the pavement
    }
  }
}
