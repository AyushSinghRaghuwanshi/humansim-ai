import * as THREE from 'three';
import { Person } from '../characters/people.js';
import { seededRandom } from './random.js';
import { CollisionWorld } from './collision.js';
import { formatHours } from './openingHours.js';

const WIDTH = 9;
const DEPTH = 10;
const EXIT = 4;
const YAW = { n: Math.PI, e: Math.PI / 2, s: 0, w: -Math.PI / 2 };
const halfW = WIDTH / 2;
const halfD = DEPTH / 2;

export function roomFurniture(kind) {
  const pieces = [];
  const box = (x, z, width, depth, height, colour, collision = true, bottom = 0) =>
    pieces.push({ x, z, width, depth, height, colour, collision, bottom });
  const table = (x, z) => {
    box(x, z, 1.2, 0.8, 0.79, '#87604c');
    for (const side of [-1, 1]) box(x, z + side * 0.88, 0.46, 0.46, 0.48, '#405b61');
  };
  const desk = (x, z) => {
    box(x, z, 1.55, 0.72, 0.82, '#ad8866');
    box(x, z - 0.22, 0.44, 0.13, 0.33, '#2c3b43', false, 0.82);
  };
  if (kind === 'shop' || kind === 'market') {
    for (const x of [-3, -1, 1]) {
      box(x, -0.9, 0.75, 2.4, 1.4, '#a6adab');
      for (let i = 0; i < 4; i++) box(x, -1.75 + 0.55 * i, 0.37, 0.36, 0.28,
        ['#bd634c', '#5c8772', '#e0c079', '#8e9bb7'][i], false, 1.4);
    }
    box(3, -2.7, 1.3, 2.0, 1.05, '#936e52');
    box(3, -2.35, 0.42, 0.3, 0.25, '#343c42', false, 1.05);
  } else if (['cafe', 'restaurant', 'pub'].includes(kind)) {
    for (const x of [-2.4, 2.4]) for (const z of [-1.9, 1.1]) table(x, z);
    box(0, -4, 5.4, 0.7, 1.1, kind === 'pub' ? '#59382a' : '#866551');
    for (let x = -1.7; x < 2; x += 0.7) box(x, -4.08, 0.22, 0.2, 0.34, '#769057', false, 1.1);
  } else if (kind === 'home' || kind === 'apartment') {
    box(-2.5, -2.7, 2.1, 2, 0.55, '#c4b59f');
    box(-2.5, -3.45, 1.75, 0.4, 0.2, '#ece4d5', false, 0.55);
    box(-2.6, 0.6, 2.1, 0.92, 0.64, '#65796b');
    box(2.8, -2.5, 1.2, 2.2, 0.91, '#ddd4bd');
    table(2.7, 1.65);
    box(0, -3.6, 0.21, 1.8, 2.8, '#d5c4b1');
  } else {
    for (const x of [-2.2, 2.2]) for (const z of [-2.65, -0.25]) desk(x, z);
    box(0, -4.3, 3.6, 0.43, 1.6, '#7c6657');
  }
  return pieces;
}

export class Interiors {
  constructor({ town, director, player, view, hud, fade }) {
    Object.assign(this, { town, director, player, view, hud, fade });
    this.byBuilding = new Map(town.layout.destinations.map((d) => [d.building, d]));
    this.mode = null;
    this.transition = null;
    this.fadeAge = 0;
  }

  nearby() {
    return this.town.layout.buildings.find((b) => b.accessible &&
      Math.hypot(b.entrance.x - this.player.position.x, b.entrance.z - this.player.position.z) < 1.65);
  }

  get atExit() {
    return Math.hypot(this.player.position.x, this.player.position.z - EXIT) < 1.4;
  }

  prompt() {
    if (this.mode) return this.atExit ? 'E  leave building' : null;
    const building = this.nearby();
    if (!building) return null;
    const world = this.director.world;
    const node = this.byBuilding.get(building.id)?.node;
    if (world.scheduledOpen(node) && !world.closed.has(node)) return `E  enter ${building.name}`;
    const hours = world.openingHours.get(node);
    return `${building.name} is closed${hours ? ` · ${formatHours(hours, world.minute)}` : ''}`;
  }

  interact() {
    if (this.transition) return true;
    if (this.mode) {
      if (this.atExit) this.transition = () => this.exit();
      return true;
    }
    const building = this.nearby();
    if (!building) return false;
    const world = this.director.world;
    const node = this.byBuilding.get(building.id)?.node;
    if (!world.scheduledOpen(node) || world.closed.has(node)) {
      this.hud.showNotice(this.prompt());
      return true;
    }
    this.transition = () => this.enter(building, node);
    return true;
  }

  updateFade(dt) {
    if (this.transition) {
      this.fadeAge = Math.min(1, this.fadeAge + 9 * dt);
      if (this.fadeAge === 1) {
        const action = this.transition;
        this.transition = null;
        action();
      }
    } else this.fadeAge = Math.max(0, this.fadeAge - 7 * dt);
    this.fade.style.opacity = this.fadeAge;
  }

  enter(building, node) {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#333135');
    scene.add(new THREE.HemisphereLight('#f0e7dc', '#655957', 2.4));
    const light = new THREE.DirectionalLight('#fff1cb', 1.6);
    light.position.set(2, 4, 2);
    scene.add(light);
    const furniture = roomFurniture(building.kind);
    const walls = [
      { x: 0, z: -halfD, width: WIDTH, depth: 0.2 },
      { x: 0, z: halfD, width: WIDTH, depth: 0.2 },
      { x: -halfW, z: 0, width: 0.2, depth: DEPTH },
      { x: halfW, z: 0, width: 0.2, depth: DEPTH },
    ].map((wall) => ({ ...wall, height: 3.45, colour: '#cebda9', collision: true, bottom: 0 }));
    const decor = [
      { x: 0, z: 0, width: WIDTH, depth: DEPTH, height: 0.16, bottom: -0.16, colour: '#806b60' },
      { x: 0, z: 0, width: WIDTH, depth: DEPTH, height: 0.16, bottom: 3.4, colour: '#ded0c2' },
      { x: 0, z: halfD - 0.15, width: 1.15, depth: 0.08, height: 2.3, bottom: 0, colour: '#355649' },
      { x: 0, z: halfD - 0.2, width: 0.55, depth: 0.07, height: 0.17, bottom: 2.5, colour: '#e2e6ad' },
    ];
    const pieces = [...walls, ...furniture, ...decor];
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const material = new THREE.MeshStandardMaterial({ roughness: 0.8 });
    const room = new THREE.InstancedMesh(geometry, material, pieces.length);
    const transform = new THREE.Object3D();
    for (const [i, p] of pieces.entries()) {
      transform.position.set(p.x, p.bottom + p.height / 2, p.z);
      transform.scale.set(p.width, p.height, p.depth);
      transform.updateMatrix();
      room.setMatrixAt(i, transform.matrix);
      room.setColorAt(i, new THREE.Color(p.colour));
    }
    scene.add(room);
    const box = (p) => ({ x0: p.x - p.width / 2, x1: p.x + p.width / 2, z0: p.z - p.depth / 2, z1: p.z + p.depth / 2 });
    const collision = new CollisionWorld({ boxes: pieces.filter((p) => p.collision).map(box), circles: [] }, DEPTH);
    const blockers = [...walls, decor[1]].map((p) => {
      const { x0, x1, z0, z1 } = box(p);
      return new THREE.Box3(new THREE.Vector3(x0, p.bottom, z0), new THREE.Vector3(x1, p.bottom + p.height, z1));
    });
    for (const npc of this.director.people) {
      const r = npc.resident;
      if (!r.indoors || r.goal !== node || r.unavailable) continue;
      const rand = seededRandom(121 + r.id);
      const body = new Person(npc.outfit, rand, { castShadow: false });
      body.object3d.position.set((rand() - 0.5) * 7, 0, (rand() - 0.5) * 6);
      collision.resolve(body.object3d.position, 0.35);
      body.object3d.rotation.y = rand() * Math.PI * 2;
      body.update(0.1, 0);
      scene.add(body.object3d);
    }
    const viewState = this.view.setEnvironment(blockers, () => 0);
    this.mode = { scene, room, geometry, material, collision, viewState, outside: this.player.position.clone(),
      heading: this.player.heading, yaw: this.view.yaw, pitch: this.view.pitch, building };
    this.player.position.set(0, 0, EXIT - 0.35);
    this.player.heading = Math.PI;
    this.player.velocity.set(0, 0, 0);
    this.player.object3d.rotation.y = Math.PI;
    scene.add(this.player.object3d);
    this.view.yaw = 0;
    this.view.pitch = 0.22;
    this.hud.showArea(building.name);
  }

  exit() {
    const mode = this.mode;
    this.town.scene.add(this.player.object3d);
    this.player.position.copy(mode.outside);
    this.player.heading = YAW[mode.building.facing] ?? mode.heading;
    this.player.object3d.rotation.y = this.player.heading;
    this.player.velocity.set(0, 0, 0);
    Object.assign(this.view, mode.viewState, { yaw: mode.yaw, pitch: mode.pitch, initialised: false });
    mode.geometry.dispose();
    mode.material.dispose();
    mode.room.dispose();
    this.mode = null;
  }
}
