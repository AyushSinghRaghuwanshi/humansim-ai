// The downtown layer: glass towers rising from the office blocks, rooftop billboards with
// HumanSim's own made-up brands, and a skyline of distant towers past the ring road so the
// town reads as part of a bigger city in every direction.
//
// Everything here is visual only. It sits on top of the published layout (no footprint,
// entrance, road or navigation data changes) and adds no colliders: the towers stand on
// existing roofs, and the skyline is outside the drivable area.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { seededRandom } from './random.js';
import { getAnisotropy } from './textures.js';

const FLOOR = 3.8; // curtain-wall storey, metres
const BAY = 3.0; // curtain-wall mullion spacing, metres

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function texture(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = getAnisotropy();
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Curtain wall: 4 bays x 4 storeys per tile. Glass catches a sky gradient, spandrel bands
// separate the floors and bright aluminium mullions frame each pane. The emissive map lights
// a random set of offices at night.
function curtainWall(seed) {
  const rand = seededRandom(seed);
  const S = 512, cell = S / 4;
  const [c, ctx] = canvas(S, S);
  const [e, ectx] = canvas(S, S);
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, S, S);
  // One sky reflection across the whole tile, so neighbouring panes read as one sheet of glass.
  const sky = ctx.createLinearGradient(0, 0, S * 0.6, S);
  sky.addColorStop(0, '#bcd9ee');
  sky.addColorStop(0.35, '#6f9fc4');
  sky.addColorStop(0.7, '#3e6c92');
  sky.addColorStop(1, '#7aa6c7');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, S, S);
  for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) {
    const x = col * cell, y = row * cell;
    ctx.fillStyle = `rgba(${rand() < 0.5 ? '255,255,255' : '10,30,50'},${(rand() * 0.12).toFixed(3)})`;
    ctx.fillRect(x, y, cell, cell);
    // Blinds and desks behind some panes.
    if (rand() < 0.35) {
      ctx.fillStyle = 'rgba(230,232,228,0.35)';
      ctx.fillRect(x + 6, y + 6, cell - 12, cell * (0.15 + rand() * 0.3));
    }
    // Spandrel: the opaque band hiding the floor slab.
    ctx.fillStyle = '#2c3a46';
    ctx.fillRect(x, y + cell * 0.8, cell, cell * 0.2);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(x, y + cell * 0.8, cell, 3);
    if (rand() < 0.4) {
      ectx.fillStyle = rand() < 0.7 ? '#ffe2a8' : '#cfe6ff';
      ectx.fillRect(x + 4, y + 4, cell - 8, cell * 0.76 - 4);
    }
  }
  // Mullions and transoms.
  ctx.fillStyle = '#d7dee3';
  for (let i = 0; i <= 4; i++) {
    ctx.fillRect(i * cell - 3, 0, 6, S);
    ctx.fillRect(0, i * cell - 2, S, 4);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath();
  ctx.moveTo(S * 0.1, 0); ctx.lineTo(S * 0.35, 0); ctx.lineTo(S * 0.05, S); ctx.lineTo(-S * 0.2, S);
  ctx.fill();
  return { map: texture(c), emissiveMap: texture(e) };
}

// Concrete-framed office with punched windows, for the distant skyline and some towers.
function punchedWall(seed) {
  const rand = seededRandom(seed);
  const S = 512, cell = S / 4;
  const [c, ctx] = canvas(S, S);
  const [e, ectx] = canvas(S, S);
  ctx.fillStyle = '#f3efe8';
  ctx.fillRect(0, 0, S, S);
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, S, S);
  for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) {
    const x = col * cell + cell * 0.14, y = row * cell + cell * 0.16, w = cell * 0.72, h = cell * 0.6;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(x - 3, y - 3, w + 6, h + 8);
    const g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, '#9cc4dd');
    g.addColorStop(1, '#3a5a74');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#e6e2da';
    ctx.fillRect(x + w / 2 - 2, y, 4, h);
    if (rand() < 0.35) {
      ectx.fillStyle = '#ffdca0';
      ectx.fillRect(x, y, w, h);
    }
  }
  return { map: texture(c), emissiveMap: texture(e) };
}

// Tinted glass and concrete, so one texture gives blue, green, bronze and silver towers.
function towerMaterial({ map, emissiveMap }, glass) {
  const material = new THREE.MeshStandardMaterial({
    map, emissiveMap, emissive: '#ffffff', emissiveIntensity: 0, vertexColors: true,
    roughness: glass ? 0.16 : 0.8, metalness: glass ? 0.55 : 0.05,
  });
  return material;
}

// A box without its bottom, with UVs counted in bays and storeys so every tower shares the
// same window size.
function towerBox(w, h, d, x, y, z, colour) {
  const g = new THREE.BoxGeometry(w, h, d);
  const faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const [fw, fh] = faces[Math.floor(i / 4)];
    uv.setXY(i, (uv.getX(i) * fw) / BAY / 4, (uv.getY(i) * fh) / FLOOR / 4);
  }
  g.translate(x, y + h / 2, z);
  const colours = [];
  const c = new THREE.Color(colour);
  for (let i = 0; i < g.attributes.position.count; i++) colours.push(c.r, c.g, c.b);
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  return g.toNonIndexed();
}

function plainBox(w, h, d, x, y, z, colour) {
  const g = new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z).toNonIndexed();
  g.deleteAttribute('uv');
  const c = new THREE.Color(colour);
  const colours = [];
  for (let i = 0; i < g.attributes.position.count; i++) colours.push(c.r, c.g, c.b);
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  return g;
}

const GLASS_TINTS = ['#9ec8ff', '#a6e3d4', '#e6c9a0', '#d7dde6', '#b5d0f2', '#8fd0e8', '#c7b8e8'];
const STONE_TINTS = ['#f1ece2', '#e9d7bf', '#d9dde2', '#f0d9c8', '#cfd9cf'];

// Towers on the office blocks: taller nearer the middle of town, set back in tiers, with a
// dark plant storey on top and a mast on the tallest.
function officeTowers(layout, quality) {
  const rand = seededRandom(6113);
  const base = layout.sidewalk_height;
  const offices = layout.buildings
    .filter((b) => b.kind === 'office' && Math.min(b.width, b.depth) >= 12)
    .map((b) => ({ b, d: Math.hypot(b.x, b.z) }))
    .sort((a, c) => a.d - c.d)
    .slice(0, layout.source ? 26 : 22);
  const glass = [], stone = [], plant = [];
  const reach = layout.half_extent * (layout.source ? 0.55 : 0.85);
  let tallest = null;
  for (const { b, d } of offices) {
    const central = THREE.MathUtils.clamp(1 - d / reach, 0.15, 1);
    const extra = (18 + rand() * 30) * central + 12 * central * central * (layout.source ? 1 : 2.4);
    const top = base + b.height;
    const tint = GLASS_TINTS[Math.floor(rand() * GLASS_TINTS.length)];
    const useGlass = rand() < 0.75;
    const list = useGlass ? glass : stone;
    const colour = useGlass ? tint : STONE_TINTS[Math.floor(rand() * STONE_TINTS.length)];
    const w1 = b.width - 1.6, d1 = b.depth - 1.6;
    const tier1 = extra > 34 ? extra * (0.55 + rand() * 0.15) : extra;
    list.push(towerBox(w1, tier1, d1, b.x, top, b.z, colour));
    let roof = top + tier1, w = w1, dd = d1;
    if (extra > 34) {
      w = Math.max(8, w1 - 5); dd = Math.max(8, d1 - 5);
      list.push(towerBox(w, extra - tier1, dd, b.x, roof, b.z, colour));
      roof = top + extra;
    }
    // Ledge between podium and tower, then a plant storey.
    plant.push(plainBox(b.width - 0.6, 0.45, b.depth - 0.6, b.x, top, b.z, '#c9ccce'));
    plant.push(plainBox(w - 1.2, 2.6, dd - 1.2, b.x, roof, b.z, '#4a5158'));
    plant.push(plainBox(w + 0.3, 0.5, dd + 0.3, b.x, roof - 0.25, b.z, '#d8dcdf'));
    if (!tallest || roof > tallest.roof) tallest = { b, roof };
  }
  if (tallest) {
    plant.push(plainBox(0.5, 14, 0.5, tallest.b.x, tallest.roof + 2.6, tallest.b.z, '#9aa2a8'));
  }
  return { glass, stone, plant, count: offices.length, quality };
}

// Billboard artwork: eight original adverts for brands that only exist in HumanSim.
const ADVERTS = [
  { bg: ['#ff5a36', '#ffb03a'], title: 'KESTREL COLA', line: 'Ice cold since 1962', ink: '#fff', mark: 'circle' },
  { bg: ['#1f3c88', '#3fa9f5'], title: 'HALCYON MOBILE', line: '5G on every street', ink: '#fff', mark: 'bars' },
  { bg: ['#0f5f4a', '#3cc58f'], title: 'BRIGHTWATER BANK', line: 'Your money, nearer', ink: '#fff', mark: 'wave' },
  { bg: ['#ffd23f', '#ff7aa2'], title: 'JUNIPER JUICE', line: 'Squeezed this morning', ink: '#3b1f47', mark: 'circle' },
  { bg: ['#14121f', '#5b2a86'], title: 'ORBIT CINEMA', line: 'Now showing · Late shows', ink: '#ffe26a', mark: 'ring' },
  { bg: ['#f2f2ee', '#c9e7f5'], title: 'VELO BIKES', line: 'Ride the ring road', ink: '#1d2a3a', mark: 'wave' },
  { bg: ['#7a1730', '#e2445c'], title: 'NORTHLINE RAIL', line: 'City centre in 9 min', ink: '#fff', mark: 'bars' },
  { bg: ['#2b2d42', '#ef8354'], title: 'SUNNYSIDE FM', line: 'Hits all day · 98.1', ink: '#fff', mark: 'ring' },
];

function advertAtlas() {
  const W = 1024, H = 1024, cw = 512, ch = 256;
  const [c, ctx] = canvas(W, H);
  ADVERTS.forEach((ad, i) => {
    const x = (i % 2) * cw, y = Math.floor(i / 2) * ch;
    const g = ctx.createLinearGradient(x, y, x + cw, y + ch);
    g.addColorStop(0, ad.bg[0]);
    g.addColorStop(1, ad.bg[1]);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, cw, ch);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, cw, ch);
    ctx.clip();
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = ad.ink;
    if (ad.mark === 'circle') {
      ctx.beginPath(); ctx.arc(x + cw * 0.82, y + ch * 0.5, ch * 0.55, 0, Math.PI * 2); ctx.fill();
    } else if (ad.mark === 'bars') {
      for (let k = 0; k < 4; k++) ctx.fillRect(x + cw * 0.72 + k * 28, y + ch * (0.7 - k * 0.15), 20, ch * (0.3 + k * 0.15));
    } else if (ad.mark === 'wave') {
      ctx.beginPath();
      ctx.moveTo(x, y + ch * 0.8);
      for (let k = 0; k <= 16; k++) ctx.lineTo(x + k * cw / 16, y + ch * (0.75 + 0.08 * Math.sin(k)));
      ctx.lineTo(x + cw, y + ch); ctx.lineTo(x, y + ch); ctx.fill();
    } else {
      ctx.lineWidth = 22; ctx.strokeStyle = ad.ink;
      ctx.beginPath(); ctx.arc(x + cw * 0.85, y + ch * 0.45, ch * 0.32, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = ad.ink;
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 58px "Bebas Neue", Impact, "Arial Black", sans-serif';
    ctx.fillText(ad.title, x + 30, y + ch * 0.4, cw - 60);
    ctx.font = '30px "Segoe UI", Arial, sans-serif';
    ctx.fillText(ad.line, x + 32, y + ch * 0.68, cw - 64);
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 6;
    ctx.strokeRect(x + 3, y + 3, cw - 6, ch - 6);
  });
  const t = texture(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

const FACING = { n: Math.PI, s: 0, e: Math.PI / 2, w: -Math.PI / 2 };

// Billboards stand on flat roofs facing the street, on steel legs with a catwalk and lamps.
function billboards(layout, towers) {
  const rand = seededRandom(4421);
  const base = layout.sidewalk_height;
  const towerIds = new Set(towers);
  const candidates = layout.buildings.filter((b) => !towerIds.has(b.id) && b.kind !== 'home'
    && b.height >= 7 && b.height <= 24 && Math.min(b.width, b.depth) >= 9);
  const picked = [];
  for (const b of candidates.sort(() => rand() - 0.5)) {
    if (picked.length >= (layout.source ? 24 : 14)) break;
    if (picked.some((p) => Math.hypot(p.x - b.x, p.z - b.z) < 45)) continue;
    picked.push(b);
  }
  const panels = [], frames = [];
  picked.forEach((b, i) => {
    const yaw = FACING[b.facing] ?? 0;
    const wide = b.facing === 'n' || b.facing === 's' ? b.width : b.depth;
    const deep = b.facing === 'n' || b.facing === 's' ? b.depth : b.width;
    const w = Math.min(12, wide - 2), h = w / 2;
    const lift = base + b.height + 1.6;
    const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(b.x, 0, b.z);
    const front = deep / 2 - 2;
    const ad = i % ADVERTS.length;
    const panel = new THREE.PlaneGeometry(w, h);
    const uv = panel.attributes.uv;
    const u0 = (ad % 2) / 2, v0 = 1 - (Math.floor(ad / 2) + 1) / 4;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) / 2, v0 + uv.getY(k) / 4);
    panels.push(panel.translate(0, lift + h / 2, front + 0.08).applyMatrix4(m));
    const steel = '#3c4248';
    frames.push(plainBox(w + 0.4, h + 0.4, 0.12, 0, lift - 0.2, front, steel).applyMatrix4(m));
    for (const s of [-0.35, 0.35]) frames.push(plainBox(0.25, 1.8 + h * 0.6, 0.25, s * w, base + b.height, front - 0.6, steel).applyMatrix4(m));
    frames.push(plainBox(w, 0.08, 0.9, 0, lift - 0.25, front + 0.5, '#5b6268').applyMatrix4(m));
    for (let k = -1; k <= 1; k++) frames.push(plainBox(0.25, 0.18, 0.5, k * w * 0.33, lift + h + 0.2, front + 0.35, '#2a2d30').applyMatrix4(m));
  });
  return { panels, frames, count: picked.length };
}

// Distant towers past the ring road and the hills, in loose clusters, avoiding the outbound
// roads and their tunnels so nothing blocks a view along them.
function skyline(layout, roads, surface, quality) {
  const rand = seededRandom(9001);
  const half = layout.half_extent;
  const coast = layout.theme !== 'british' && !layout.source;
  const glass = [], stone = [];
  const count = quality.name === 'low' ? 40 : 85;
  const clusters = Array.from({ length: 7 }, (_, i) => {
    const a = (i / 7) * Math.PI * 2 + rand() * 0.6;
    return { a, r: roads.edge + 110 + rand() * 130 };
  });
  let placed = 0;
  for (let attempt = 0; attempt < count * 8 && placed < count; attempt++) {
    const cl = clusters[attempt % clusters.length];
    const a = cl.a + (rand() - 0.5) * 0.55;
    const r = cl.r + (rand() - 0.5) * 120;
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    const out = Math.max(Math.abs(x), Math.abs(z));
    if (out < roads.edge + 70) continue;
    if (coast && z > half + 40) continue; // the sea
    const blocked = roads.links.some((link) => {
      const along = link.axis === 'z' ? z : x, cross = link.axis === 'z' ? x : z;
      return Math.sign(along) === link.side && Math.abs(cross - link.junction[link.axis === 'z' ? 'x' : 'z']) < 34;
    });
    if (blocked) continue;
    const w = 14 + rand() * 18, d = 14 + rand() * 18;
    const h = 24 + rand() ** 1.6 * 95 * THREE.MathUtils.clamp(1.3 - (r - roads.edge) / 400, 0.5, 1);
    const y = Math.min(surface(x - w / 2, z - d / 2), surface(x + w / 2, z + d / 2), surface(x, z)) - 1;
    const isGlass = rand() < 0.55;
    const tint = isGlass ? GLASS_TINTS[Math.floor(rand() * GLASS_TINTS.length)] : STONE_TINTS[Math.floor(rand() * STONE_TINTS.length)];
    const list = isGlass ? glass : stone;
    list.push(towerBox(w, h, d, x, y, z, tint));
    if (h > 60 && rand() < 0.6) list.push(towerBox(w * 0.6, h * 0.25, d * 0.6, x, y + h, z, tint));
    placed++;
  }
  return { glass, stone };
}

export function addDowntown(layout, root, quality, scenery) {
  const nightMaterials = [];
  const shadows = Boolean(quality.shadows);
  const towers = officeTowers(layout, quality);
  const sky = skyline(layout, scenery.roads, scenery.surface, quality);
  const glassMaterial = towerMaterial(curtainWall(77), true);
  const stoneMaterial = towerMaterial(punchedWall(78), false);
  nightMaterials.push({ material: glassMaterial, max: 0.9 }, { material: stoneMaterial, max: 0.8 });
  const add = (list, material, name, castShadow) => {
    if (!list.length) return;
    const mesh = new THREE.Mesh(mergeGeometries(list), material);
    mesh.name = name;
    mesh.castShadow = shadows && castShadow;
    mesh.receiveShadow = shadows && castShadow;
    root.add(mesh);
  };
  add([...towers.glass, ...sky.glass], glassMaterial, 'downtown-glass', true);
  add([...towers.stone, ...sky.stone], stoneMaterial, 'downtown-stone', true);
  add(towers.plant, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.2 }), 'downtown-plant', true);

  const officeIds = layout.buildings
    .filter((b) => b.kind === 'office' && Math.min(b.width, b.depth) >= 12)
    .map((b) => b.id);
  const boards = billboards(layout, officeIds);
  if (boards.count) {
    const map = advertAtlas();
    const advert = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0.05, roughness: 0.5 });
    nightMaterials.push({ material: advert, max: 0.85, min: 0.05 });
    add(boards.panels, advert, 'billboard-adverts', false);
    add(boards.frames, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.4 }), 'billboard-frames', true);
  }
  return { nightMaterials, towers: towers.count, billboards: boards.count };
}
