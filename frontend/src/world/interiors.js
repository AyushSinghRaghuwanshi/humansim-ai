import * as THREE from 'three';
import { seededRandom } from './random.js';
import { CollisionWorld } from './collision.js';
import { formatHours } from './openingHours.js';
import { blobShadowTexture, weatheringTexture } from './textures.js';
import { RoomPeople } from './roomPeople.js';
import { VenueService } from './venueService.js';
import { roomDressing } from './roomDressing.js';
import { handProp } from '../characters/handProps.js';
import { formatPrice } from '../economy/rules.js';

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
  const chair = (x, z, side, colour = '#426259') => {
    box(x, z, 0.44, 0.45, 0.07, colour, true, 0.43);
    box(x, z + side * 0.2, 0.41, 0.045, 0.38, colour, false, 0.46);
    for (const dx of [-0.16, 0.16]) for (const dz of [-0.16, 0.16]) {
      box(x + dx, z + dz, 0.045, 0.045, 0.44, '#3b332e', false);
    }
  };
  const table = (x, z, colour = '#a47750') => {
    box(x, z, 1.2, 0.8, 0.055, colour, true, 0.73);
    for (const dx of [-0.49, 0.49]) for (const dz of [-0.29, 0.29]) {
      box(x + dx, z + dz, 0.06, 0.06, 0.74, '#5c4131', false);
    }
    for (const side of [-1, 1]) chair(x, z + side * 0.76, side);
  };
  const desk = (x, z, school) => {
    box(x, z, 1.55, 0.72, 0.08, '#b69671', true, 0.72);
    for (const dx of [-0.63, 0.63]) box(x + dx, z, 0.08, 0.6, 0.72, '#586166', false);
    chair(x, z + 0.7, 1, school ? '#436d85' : '#424750');
    box(x, z - 0.18, 0.45, school ? 0.3 : 0.08, school ? 0.03 : 0.32, school ? '#356b81' : '#262d34', false, 0.8);
  };
  if (kind === 'shop' || kind === 'market') {
    for (const x of [-3, -1, 1]) {
      box(x - 0.36, -0.9, 0.06, 2.4, 1.57, '#7a827e');
      for (let tier = 0; tier < 4; tier++) {
        const shelf = 0.12 + 0.42 * tier;
        box(x, -0.9, 0.75, 2.4, 0.055, '#a5aeaa', true, shelf);
        for (let item = 0; item < 6; item++) {
          box(x, -1.86 + 0.38 * item, 0.33, 0.18 + 0.06 * (item % 3), 0.16 + 0.06 * (item % 3),
            ['#be6750', '#668267', '#d5af66', '#748caa'][(item + tier) % 4], false, shelf + 0.055);
        }
      }
    }
    box(3, -2.7, 1.3, 2.0, 1.05, '#936e52');
    box(3, -2.35, 0.42, 0.3, 0.25, '#343c42', false, 1.05);
  } else if (['cafe', 'restaurant', 'pub'].includes(kind)) {
    const pub = kind === 'pub';
    for (const x of [-2.5, 2.5]) for (const z of [-1.5, 1.35]) {
      table(x, z, pub ? '#6b4936' : '#9b6d47');
      box(x, z + 0.12, 0.18, 0.13, 0.027, '#ddd2b7', false, 0.785);
    }
    box(0, -3.6, 5.4, 0.72, 1.02, pub ? '#58382b' : '#31594c');
    box(0, -3.6, 5.55, 0.83, 0.08, '#815237', false, 1.02);
    for (let x = -2.5; x <= 2.5; x += 0.18) box(x, -3.235, 0.055, 0.025, 0.88, '#ac8969', false, 0.08);
    for (const y of [1.25, 1.74, 2.23]) {
      box(-1.55, -4.68, 2.3, 0.32, 0.075, '#755039', false, y);
      for (let i = 0; i < 10; i++) {
        box(-2.54 + i * 0.21, -4.65, pub ? 0.11 : 0.14, 0.14, pub ? 0.3 : 0.14,
          ['#e4d8ba', '#73895e', '#bba082'][i % 3], false, y + 0.075);
      }
    }
    if (pub) {
      for (const x of [-1.4, 0, 1.4]) {
        box(x, -2.68, 0.42, 0.42, 0.07, '#772f34', true, 0.73);
        box(x, -2.68, 0.085, 0.085, 0.73, '#5c5150', false);
        box(x, -3.6, 0.08, 0.08, 0.34, '#c4a164', false, 1.1);
      }
    } else {
      box(-0.62, -3.64, 0.99, 0.53, 0.38, '#c5c7c5', false, 1.1);
      box(-0.62, -3.355, 0.87, 0.04, 0.16, '#3b3938', false, 1.22);
      box(1.45, -3.63, 0.85, 0.5, 0.34, '#5b7776', false, 1.1);
    }
  } else if (kind === 'home' || kind === 'apartment') {
    box(-2.5, -2.7, 2.1, 2, 0.55, '#c4b59f');
    box(-2.5, -3.45, 1.75, 0.4, 0.2, '#ece4d5', false, 0.55);
    box(-2.6, 0.6, 2.1, 0.92, 0.64, '#65796b');
    box(-2.6, 0.2, 2.12, 0.2, 0.54, '#586f61', false, 0.51);
    for (const dx of [-0.67, 0, 0.67]) box(-2.6 + dx, 0.66, 0.62, 0.72, 0.15, '#809181', false, 0.53);
    box(2.8, -2.5, 1.2, 2.2, 0.91, '#ddd4bd');
    box(2.8, -2.5, 1.29, 2.29, 0.055, '#656764', false, 0.91);
    box(2.94, -2.76, 0.58, 0.56, 0.025, '#333437', false, 0.965);
    table(2.7, 1.65);
    box(0, -3.6, 0.21, 1.8, 2.8, '#d5c4b1');
  } else {
    const school = kind === 'school';
    for (const x of [-2.2, 2.2]) for (const z of [-2.65, -0.25]) desk(x, z, school);
    if (school) {
      box(0, -4.84, 3.6, 0.08, 1.45, '#69716f', false, 1.22);
      box(0, -4.78, 3.45, 0.025, 1.3, '#e5e4d8', false, 1.30);
      box(0, -4.72, 3.5, 0.12, 0.05, '#a0a4a1', false, 1.27);
    } else box(0, -4.3, 3.6, 0.43, 1.6, '#7c6657');
  }
  return pieces;
}

function floorSurface(kind) {
  const wood = ['home', 'apartment', 'cafe', 'restaurant', 'pub'].includes(kind);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const rand = seededRandom(578);
  const rows = wood ? 12 : 4;
  const columns = wood ? 3 : 4;
  for (let row = 0; row < rows; row++) for (let col = -1; col < columns; col++) {
    const x = (col + (wood && row % 2 ? 0.5 : 0)) * 256 / columns;
    const y = row * 256 / rows;
    const shade = Math.round(rand() * 22);
    ctx.fillStyle = wood ? `rgb(${137 + shade},${104 + shade},${76 + shade})` : `rgb(${141 + shade},${138 + shade},${129 + shade})`;
    ctx.fillRect(x, y, 256 / columns, 256 / rows);
    ctx.strokeStyle = wood ? '#685547' : '#6a6b66';
    ctx.strokeRect(x, y, 256 / columns, 256 / rows);
  }
  if (wood) {
    ctx.fillStyle = '#55443128';
    for (let n = 0; n < 1400; n++) ctx.fillRect(rand() * 256, rand() * 256, 3 + rand() * 22, 1);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 3);
  const geometry = new THREE.PlaneGeometry(WIDTH, DEPTH).rotateX(-Math.PI / 2);
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map, roughness: wood ? 0.76 : 0.91 }));
}

// Walls, counters and furniture are coloured boxes. A faint photographic surface (the CC0
// concrete used to weather facades), projected in room metres so it never stretches, gives
// them the slight unevenness of real plaster, paint and timber instead of flat plastic.
function roomSurfaceMaterial() {
  const surfaceMaterial = new THREE.MeshStandardMaterial({ roughness: 0.8 });
  surfaceMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.surfaceMap = { value: weatheringTexture() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoomPos;\nvarying vec3 vRoomNormal;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
  vec4 roomPos = vec4( transformed, 1.0 );
  vec3 roomNormal = objectNormal;
  #ifdef USE_INSTANCING
    roomPos = instanceMatrix * roomPos;
    roomNormal = mat3( instanceMatrix ) * roomNormal;
  #endif
  vRoomPos = ( modelMatrix * roomPos ).xyz;
  vRoomNormal = normalize( mat3( modelMatrix ) * roomNormal );`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D surfaceMap;\nvarying vec3 vRoomPos;\nvarying vec3 vRoomNormal;')
      .replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 n = abs( normalize( vRoomNormal ) );
    vec2 uv = n.y > 0.6 ? vRoomPos.xz : ( n.x > n.z ? vRoomPos.zy : vRoomPos.xy );
    float shade = dot( texture2D( surfaceMap, uv * 0.45 ).rgb, vec3( 0.333 ) );
    diffuseColor.rgb *= clamp( 0.55 + shade * 0.75, 0.82, 1.12 );
  }`);
  };
  surfaceMaterial.customProgramCacheKey = () => 'room-surface';
  return surfaceMaterial;
}

function contactShadows(furniture) {
  const footprints = furniture.filter((piece) => piece.collision);
  const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const map = blobShadowTexture();
  const material = new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0.3, depthWrite: false });
  const shadows = new THREE.InstancedMesh(geometry, material, footprints.length);
  const transform = new THREE.Object3D();
  footprints.forEach((piece, i) => {
    transform.position.set(piece.x, 0.006 + i * 0.00003, piece.z);
    transform.scale.set(piece.width + 0.32, 1, piece.depth + 0.32);
    transform.updateMatrix();
    shadows.setMatrixAt(i, transform.matrix);
  });
  return shadows;
}

export class Interiors {
  constructor({ town, director, player, view, hud, fade, wallet, childWalkers, hands = null }) {
    Object.assign(this, { town, director, player, view, hud, fade, wallet, childWalkers, hands });
    this.byBuilding = new Map(town.layout.destinations.map((d) => [d.building, d]));
    this.services = new Map();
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

  canTalk(actor, limit = 4) {
    return this.mode && !this.transition && actor?.resident && !actor.leaving
      && this.mode.people.actors.get(actor.resident.id) === actor
      && actor.position.distanceTo(this.player.position) < limit;
  }

  nearbyTalker(staffOnly = false) {
    if (!this.mode || this.player.down || this.player.arrested) return null;
    let nearest = null, distance = 2.6;
    for (const actor of this.mode.people.actors.values()) {
      if ((!staffOnly || actor.staff) && this.canTalk(actor, distance)) {
        nearest = actor;
        distance = actor.position.distanceTo(this.player.position);
      }
    }
    return nearest;
  }

  offer(actor) {
    return actor?.staff && !actor.route.length && this.canTalk(actor, 2.6) && !this.mode.order
      ? this.mode.service.offer(this.director.world) : null;
  }

  // What a conversation with someone here knows: the place, and for staff what is on sale.
  conversation(actor) {
    const { service, building } = this.mode;
    return { place: building.name, staff: actor.staff ? actor.name : null,
      menu: actor.staff ? service.menu(this.director.world) : [], cash: this.wallet.cash };
  }

  // Whether the player can buy `id` here now (open, in stock, enough cash), without buying it.
  quote(id) {
    return this.mode?.service.quote(this.director.world, id, this.wallet.cash) ?? { ok: false, reason: 'closed' };
  }

  // The member of staff fetches the item, brings it back and hands it over; it is paid for then.
  startOrder(actor, item) {
    if (!actor?.staff || this.mode.order || !this.canTalk(actor, 3.6) || !this.quote(item.id).ok) return false;
    this.mode.order = { actor, item: this.quote(item.id).item, stage: 'fetch', seconds: 0 };
    this.mode.people.prepare(actor);
    this.hud.showNotice(`${actor.name} goes to get ${item.name}.`);
    return true;
  }

  cancelOrder(text) {
    this.mode.order.actor.body.dropProp();
    this.mode.order = null;
    this.hud.showNotice(text);
  }

  update(dt) {
    const { mode } = this;
    mode.people.update(dt, this.player);
    const order = mode.order;
    if (!order) return;
    const { actor, item } = order;
    // The shopkeeper may go out of earshot to fetch it; the order stands while the player waits
    // near the counter.
    const { counter } = mode.people;
    const waiting = Math.hypot(this.player.position.x - counter.x, this.player.position.z - counter.z) < 4.5;
    const here = mode.people.actors.get(actor.resident.id) === actor && !actor.leaving;
    if (!here || !waiting || this.transition || !mode.service.isOpen(this.director.world)) {
      this.cancelOrder('Order cancelled.');
      return;
    }
    if (order.stage === 'fetch') {
      // Picked up at the back (the walk back to the counter has begun).
      if (actor.preparing) return;
      actor.body.holdProp(handProp(item.prop));
      order.stage = 'return';
    }
    if (order.stage === 'return') {
      if (actor.route.length) return;
      const x = this.player.position.x - actor.position.x, z = this.player.position.z - actor.position.z;
      actor.body.object3d.rotation.y = Math.atan2(x, z);
      actor.body.play('give');
      order.stage = 'hand';
      order.seconds = actor.body.moveLength('give') * 0.45;
    }
    order.seconds -= dt;
    if (order.seconds > 0) return;
    const sale = mode.service.deliver(this.director.world, this.wallet, item.id);
    if (!sale) {
      this.cancelOrder('The order could not be filled.');
      return;
    }
    mode.order = null;
    const prop = actor.body.dropProp();
    if (this.hands) this.hands.receive(sale, prop);
    this.hud.showNotice(`${actor.name} hands you ${sale.name}. You paid ${formatPrice(sale.price)}.`);
  }

  prompt() {
    if (this.mode) {
      if (this.atExit) return 'E  leave building';
      const actor = this.nearbyTalker();
      const offer = this.offer(this.nearbyTalker(true));
      return [actor && `E  talk to ${actor.name} · Enter to type · Hold R to speak`, offer && `F  order ${offer.name} · ${formatPrice(offer.price)}`].filter(Boolean).join('  ·  ') || null;
    }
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
    scene.add(new THREE.HemisphereLight('#fff2de', '#8f7e6e', 1.7));
    const floor = floorSurface(building.kind);
    scene.add(floor);
    const kind = this.childWalkers?.school === node && building.kind === 'community_centre' ? 'school' : building.kind;
    const furniture = roomFurniture(kind);
    const shadows = contactShadows(furniture);
    scene.add(shadows);
    const walls = [
      { x: 0, z: -halfD, width: WIDTH, depth: 0.2 },
      { x: 0, z: halfD, width: WIDTH, depth: 0.2 },
      { x: -halfW, z: 0, width: 0.2, depth: DEPTH },
      { x: halfW, z: 0, width: 0.2, depth: DEPTH },
    ].map((wall) => ({ ...wall, height: 3.45, colour: '#cebda9', collision: true, bottom: 0 }));
    const decor = [
      { x: 0, z: 0, width: WIDTH, depth: DEPTH, height: 0.16, bottom: 3.4, colour: '#ded0c2' },
      { x: 0, z: halfD - 0.15, width: 1.15, depth: 0.08, height: 2.3, bottom: 0, colour: '#355649' },
      { x: 0, z: halfD - 0.2, width: 0.55, depth: 0.07, height: 0.17, bottom: 2.5, colour: '#e2e6ad' },
    ];
    const hospitality = ['cafe', 'pub', 'restaurant'].includes(building.kind);
    for (const wall of walls) {
      const inside = { ...wall, x: wall.x * 0.97, z: wall.z * 0.97 };
      const colour = hospitality ? '#466657' : '#aca291';
      decor.push({ ...inside, height: hospitality ? 1.03 : 0.12, colour, collision: false });
      if (hospitality) decor.push({ ...inside, height: 0.065, bottom: 1.03, colour: '#855f44', collision: false });
    }
    for (const [x, z] of [[-2.2, -2], [2.2, -2], [-2.2, 2], [2.2, 2]]) {
      decor.push({ x, z, width: 0.045, depth: 0.045, height: 0.35, bottom: 3.07, colour: '#434140' });
      decor.push({ x, z, width: 0.47, depth: 0.47, height: 0.12, bottom: 2.95, colour: '#454749' });
      decor.push({ x, z, width: 0.39, depth: 0.39, height: 0.04, bottom: 2.92, colour: '#ffe5b1' });
      const lamp = new THREE.PointLight(hospitality ? '#ffd3a0' : '#fff0db', 17, 7.5, 2);
      lamp.position.set(x, 2.84, z);
      scene.add(lamp);
    }
    const pieces = [...walls, ...furniture, ...decor];
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const material = roomSurfaceMaterial();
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
    const dressing = roomDressing(kind, building, WIDTH, DEPTH);
    scene.add(dressing);
    const box = (p) => ({ x0: p.x - p.width / 2, x1: p.x + p.width / 2, z0: p.z - p.depth / 2, z1: p.z + p.depth / 2 });
    const collision = new CollisionWorld({ boxes: pieces.filter((p) => p.collision).map(box), circles: [] }, DEPTH);
    const blockers = [...walls, decor[0]].map((p) => {
      const { x0, x1, z0, z1 } = box(p);
      return new THREE.Box3(new THREE.Vector3(x0, p.bottom, z0), new THREE.Vector3(x1, p.bottom + p.height, z1));
    });
    if (!this.services.has(building.id)) this.services.set(building.id, new VenueService(building, node, kind));
    const service = this.services.get(building.id);
    const people = new RoomPeople({ director: this.director, scene, collision, service, kind, node,
      width: WIDTH, depth: DEPTH, exit: { x: 0, z: EXIT }, childWalkers: this.childWalkers });
    people.sync(true);
    const viewState = this.view.setEnvironment(blockers, () => 0);
    this.mode = { scene, room, dressing, geometry, material, floor, shadows, collision, viewState, service, people, outside: this.player.position.clone(),
      heading: this.player.heading, yaw: this.view.yaw, pitch: this.view.pitch, building };
    this.mode.streetObserver = { position: this.mode.outside, arrested: true, absent: true };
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
    mode.people.dispose();
    this.town.scene.add(this.player.object3d);
    this.player.position.copy(mode.outside);
    this.player.heading = YAW[mode.building.facing] ?? mode.heading;
    this.player.object3d.rotation.y = this.player.heading;
    this.player.velocity.set(0, 0, 0);
    Object.assign(this.view, mode.viewState, { yaw: mode.yaw, pitch: mode.pitch, initialised: false });
    mode.dressing.traverse((o) => {
      o.geometry?.dispose();
      for (const m of [o.material].flat()) { m?.map?.dispose(); m?.dispose(); }
    });
    mode.geometry.dispose();
    mode.material.dispose();
    mode.room.dispose();
    mode.floor.geometry.dispose();
    mode.floor.material.map.dispose();
    mode.floor.material.dispose();
    mode.shadows.geometry.dispose();
    mode.shadows.material.map.dispose();
    mode.shadows.material.dispose();
    mode.shadows.dispose();
    this.mode = null;
  }
}
