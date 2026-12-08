import * as THREE from 'three';
import { seededRandom } from './random.js';

// All the city textures are painted on canvases at startup. It keeps the repo free of
// image files and every texture is reproducible from its seed.

let anisotropy = 4;
export function setAnisotropy(value) {
  anisotropy = value;
}
export const getAnisotropy = () => anisotropy;

export { seededRandom };


function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

export function drainTexture() {
  const [surface, context] = canvas(32, 64);
  context.fillStyle = '#333331';
  context.fillRect(0, 0, 32, 64);
  context.strokeStyle = '#68645a';
  context.lineWidth = 3;
  context.strokeRect(2, 2, 28, 60);
  for (let y = 7; y < 60; y += 7) {
    context.fillStyle = '#131414';
    context.fillRect(6, y, 20, 4);
  }
  const texture = new THREE.CanvasTexture(surface);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// Photographed surfaces from Poly Haven (CC0, see ASSET_LICENSES.md): colour, normal and
// roughness maps, tiled. UVs are in metres, so `tile` is how many metres one copy covers.
const photos = new THREE.TextureLoader();
export function photoMaterial(name, { tile = 4, roughness = 1, normalScale = 1, color = '#ffffff' } = {}) {
  const load = (kind, colour) => {
    const t = photos.load(`${import.meta.env.BASE_URL}assets/textures/${name}_${kind}_1k.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1 / tile, 1 / tile);
    t.anisotropy = anisotropy;
    if (colour) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return new THREE.MeshStandardMaterial({
    map: load('diff', true), normalMap: load('nor_gl'), roughnessMap: load('rough'),
    roughness, color, normalScale: new THREE.Vector2(normalScale, normalScale),
  });
}

// One photographed concrete wall (Poly Haven, CC0) shared as a weathering layer: stains,
// streaks and texture that a painted canvas wall lacks.
let weathering = null;
export function weatheringTexture() {
  if (!weathering) {
    weathering = photos.load(`${import.meta.env.BASE_URL}assets/textures/concrete_wall_001_diff_1k.jpg`);
    weathering.wrapS = weathering.wrapT = THREE.RepeatWrapping;
    weathering.anisotropy = anisotropy;
    weathering.colorSpace = THREE.SRGBColorSpace;
  }
  return weathering;
}

function texture(c, { repeat = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function speckle(ctx, w, h, rand, strength, count) {
  for (let i = 0; i < count; i++) {
    const alpha = Math.floor(rand() * strength) / 255;
    ctx.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 1 + rand() * 2);
  }
}

export function asphaltTexture() {
  const [c, ctx] = canvas(512, 512);
  const rand = seededRandom(11);
  ctx.fillStyle = '#4a4b4f';
  ctx.fillRect(0, 0, 512, 512);
  speckle(ctx, 512, 512, rand, 40, 26000);
  // a few hairline cracks
  ctx.strokeStyle = 'rgba(20,20,22,0.35)';
  for (let i = 0; i < 6; i++) {
    let x = rand() * 512, y = rand() * 512;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 8; k++) {
      x += (rand() - 0.5) * 60;
      y += (rand() - 0.5) * 60;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return texture(c);
}

export function pavingTexture() {
  const [c, ctx] = canvas(256, 256);
  const rand = seededRandom(5);
  ctx.fillStyle = '#c9c1b2';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const shade = 190 + Math.floor(rand() * 30);
      ctx.fillStyle = `rgb(${shade},${shade - 8},${shade - 22})`;
      ctx.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
    }
  }
  speckle(ctx, 256, 256, rand, 30, 5000);
  return texture(c);
}

// Lawn: mottled ground tones (drawn wrapped so the tile is seamless) under thousands of short
// blades in mixed greens, with a few dry ones, so it reads as grass rather than green paint.
export function grassTexture() {
  const size = 512;
  const [c, ctx] = canvas(size, size);
  const rand = seededRandom(9);
  ctx.fillStyle = '#4c6b30';
  ctx.fillRect(0, 0, size, size);
  const wrapped = (draw) => {
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) draw(ox, oy);
  };
  for (let i = 0; i < 70; i++) {
    const x = rand() * size, y = rand() * size, r = 20 + rand() * 70;
    const tone = rand();
    const colour = tone < 0.4 ? '38,58,24' : tone < 0.75 ? '96,124,58' : '128,128,70';
    wrapped((ox, oy) => {
      const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      g.addColorStop(0, `rgba(${colour},0.35)`);
      g.addColorStop(1, `rgba(${colour},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    });
  }
  ctx.lineCap = 'round';
  for (let i = 0; i < 26000; i++) {
    const x = rand() * size, y = rand() * size;
    const len = 3 + rand() * 6, lean = (rand() - 0.5) * 3;
    const dry = rand() < 0.05;
    const light = 0.6 + rand() * 0.6;
    ctx.strokeStyle = dry
      ? `rgba(${Math.round(150 * light)},${Math.round(140 * light)},${Math.round(80 * light)},0.8)`
      : `rgba(${Math.round(62 * light)},${Math.round(104 * light)},${Math.round(36 * light)},0.75)`;
    ctx.lineWidth = 0.8 + rand() * 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + lean, y - len);
    ctx.stroke();
  }
  const t = texture(c);
  t.generateMipmaps = true;
  return t;
}

// A tuft of grass blades on a transparent background, for crossed cards on lawns.
export function grassTuftTexture() {
  const [c, ctx] = canvas(128, 128);
  const rand = seededRandom(7717);
  ctx.clearRect(0, 0, 128, 128);
  ctx.lineCap = 'round';
  for (let i = 0; i < 70; i++) {
    const x = 20 + rand() * 88, h = 40 + rand() * 80, bend = (rand() - 0.5) * 40;
    const light = 0.65 + rand() * 0.55;
    ctx.strokeStyle = rand() < 0.08
      ? `rgb(${Math.round(150 * light)},${Math.round(140 * light)},${Math.round(84 * light)})`
      : `rgb(${Math.round(66 * light)},${Math.round(110 * light)},${Math.round(38 * light)})`;
    ctx.lineWidth = 1.5 + rand() * 1.5;
    ctx.beginPath();
    ctx.moveTo(x, 128);
    ctx.quadraticCurveTo(x + bend * 0.3, 128 - h * 0.6, x + bend, 128 - h);
    ctx.stroke();
  }
  const t = texture(c, { repeat: false });
  t.generateMipmaps = true;
  return t;
}

export function sandTexture() {
  const [c, ctx] = canvas(256, 256);
  ctx.fillStyle = '#e3cf9f';
  ctx.fillRect(0, 0, 256, 256);
  speckle(ctx, 256, 256, seededRandom(21), 45, 14000);
  return texture(c);
}

// Centre line, one dash per 6 m of road: yellow in the American town, white in British ones.
export function roadMarkingTexture(colour = '#f2d35b') {
  const [c, ctx] = canvas(32, 256);
  ctx.fillStyle = colour;
  ctx.fillRect(10, 0, 12, 150);
  return texture(c);
}

// The white zig-zag lines either side of a British zebra crossing: 8 zigs over the strip.
export function zigzagTexture() {
  const [c, ctx] = canvas(32, 256);
  ctx.strokeStyle = 'rgba(240,240,234,0.95)';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  for (let i = 0; i <= 8; i++) ctx.lineTo(i % 2 ? 26 : 6, i * 32);
  ctx.stroke();
  return texture(c, { repeat: false });
}

// A cast-iron manhole cover with a chequered top and a worn rim.
export function manholeTexture() {
  const [c, ctx] = canvas(64, 64);
  ctx.fillStyle = '#4a4844';
  ctx.beginPath(); ctx.arc(32, 32, 31, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#2c2b29';
  ctx.beginPath(); ctx.arc(32, 32, 27, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = '#3d3b38';
  for (let x = 0; x < 64; x += 6) for (let y = 0; y < 64; y += 6) if ((x + y) % 12 === 0) ctx.fillRect(x, y, 4, 4);
  ctx.restore();
  return texture(c, { repeat: false });
}

// A patch of newer, darker tarmac where the road was dug up and filled, with a sealed seam.
export function roadPatchTexture() {
  const [c, ctx] = canvas(128, 128);
  ctx.fillStyle = 'rgba(28,29,30,0.5)';
  ctx.fillRect(3, 3, 122, 122);
  ctx.strokeStyle = 'rgba(12,12,12,0.6)';
  ctx.lineWidth = 3;
  ctx.strokeRect(3, 3, 122, 122);
  const rand = seededRandom(707);
  for (let n = 0; n < 900; n++) {
    ctx.fillStyle = rand() < 0.5 ? 'rgba(90,90,88,0.35)' : 'rgba(10,10,10,0.35)';
    ctx.fillRect(4 + rand() * 120, 4 + rand() * 120, 1.5, 1.5);
  }
  return texture(c, { repeat: false });
}

export function crosswalkTexture() {
  const [c, ctx] = canvas(256, 64);
  ctx.fillStyle = 'rgba(240,240,235,0.92)';
  for (let x = 0; x < 256; x += 32) ctx.fillRect(x + 4, 0, 18, 64);
  return texture(c);
}

// Miami pastels for the buildings.
export const FACADE_STYLES = [
  { wall: '#f4c7c3', trim: '#ffffff', accent: '#3fb6c6' },
  { wall: '#bfe3e0', trim: '#fdfdf8', accent: '#f08a7e' },
  { wall: '#f7e1a8', trim: '#fffdf2', accent: '#e86a92' },
  { wall: '#d9c8f0', trim: '#ffffff', accent: '#4ba3d9' },
  { wall: '#f2efe6', trim: '#d0f0ee', accent: '#ff9f68' },
  { wall: '#a9d6f5', trim: '#ffffff', accent: '#f5c04a' },
  { wall: '#f6b8a2', trim: '#fff6ec', accent: '#2e9e8f' },
  { wall: '#e7f2c5', trim: '#ffffff', accent: '#d65db1' },
];

// A 4 x 4 grid of windows: 16 m wide, 14 m tall. The emissive map switches on a random
// set of windows so the building looks lived in at night.
export function facadeTextures(styleIndex, office, seed) {
  const style = FACADE_STYLES[styleIndex % FACADE_STYLES.length];
  const rand = seededRandom(seed);
  const [c, ctx] = canvas(512, 512);
  const [e, glow] = canvas(512, 512);
  ctx.fillStyle = style.wall;
  ctx.fillRect(0, 0, 512, 512);
  speckle(ctx, 512, 512, rand, 18, 9000);
  glow.fillStyle = '#000';
  glow.fillRect(0, 0, 512, 512);

  for (let row = 0; row < 4; row++) {
    ctx.fillStyle = style.trim;
    ctx.fillRect(0, row * 128 + 120, 512, 8);
    for (let col = 0; col < 4; col++) {
      const ww = office ? 112 : 64;
      const wh = office ? 84 : 70;
      const wx = col * 128 + (128 - ww) / 2;
      const wy = row * 128 + 22;
      ctx.fillStyle = style.trim;
      ctx.fillRect(wx - 5, wy - 5, ww + 10, wh + 10);
      const glass = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
      glass.addColorStop(0, office ? '#6fb0d8' : '#5a87a8');
      glass.addColorStop(0.55, office ? '#2b5d86' : '#2c4a63');
      glass.addColorStop(1, '#9cc9e4');
      ctx.fillStyle = glass;
      ctx.fillRect(wx, wy, ww, wh);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(wx + ww / 2 - 1, wy, 2, wh);
      if (!office) {
        ctx.fillStyle = style.accent;
        ctx.fillRect(wx - 8, wy + wh + 5, ww + 16, 5);
      }
      if (rand() < 0.42) {
        const warm = 200 + Math.floor(rand() * 55);
        glow.fillStyle = `rgb(255,${warm},${Math.floor(warm * 0.6)})`;
        glow.fillRect(wx, wy, ww, wh);
      }
    }
  }
  return { map: texture(c), emissiveMap: texture(e), style };
}

export function roofTexture() {
  const [c, ctx] = canvas(128, 128);
  ctx.fillStyle = '#8d8a85';
  ctx.fillRect(0, 0, 128, 128);
  speckle(ctx, 128, 128, seededRandom(3), 35, 3000);
  return texture(c);
}

// One 4 m bay of a shop's ground floor: a big window split down the middle.
export function shopfrontTextures(accent, seed) {
  const rand = seededRandom(seed);
  const [c, ctx] = canvas(256, 256);
  const [e, glow] = canvas(256, 256);
  ctx.fillStyle = '#efe9df';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 256, 26);
  const glass = ctx.createLinearGradient(0, 40, 0, 240);
  glass.addColorStop(0, '#3e6d8c');
  glass.addColorStop(1, '#a6d0e8');
  ctx.fillStyle = glass;
  ctx.fillRect(14, 42, 228, 200);
  ctx.strokeStyle = '#f9f9f9';
  ctx.lineWidth = 6;
  ctx.strokeRect(14, 42, 228, 200);
  ctx.beginPath();
  ctx.moveTo(128, 42);
  ctx.lineTo(128, 242);
  ctx.stroke();
  glow.fillStyle = '#000';
  glow.fillRect(0, 0, 256, 256);
  glow.fillStyle = rand() > 0.3 ? '#ffe2a8' : '#c8e6ff';
  glow.fillRect(14, 42, 228, 200);
  return { map: texture(c), emissiveMap: texture(e) };
}

// Every shop and building sign painted into one texture, so all signs are a single draw call.
// uv(i) returns a function that maps a plane's 0..1 UVs onto sign i.
export function signAtlas(entries) {
  const cellW = 512, cellH = 96, cols = 4;
  const rows = Math.ceil(entries.length / cols);
  const [c, ctx] = canvas(cellW * cols, cellH * rows);
  entries.forEach(({ text, accent }, i) => {
    const x = (i % cols) * cellW, y = Math.floor(i / cols) * cellH;
    ctx.fillStyle = '#1b1e2b';
    ctx.fillRect(x, y, cellW, cellH);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 6;
    ctx.strokeRect(x + 5, y + 5, cellW - 10, cellH - 10);
    ctx.fillStyle = accent;
    ctx.font = 'bold 44px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + cellW / 2, y + cellH / 2 + 2, cellW - 32);
  });
  const tex = texture(c, { repeat: false });
  tex.flipY = true;
  const uv = (i) => {
    const col = i % cols, row = Math.floor(i / cols);
    return (u, v) => [(col + u) / cols, 1 - (row + 1 - v) / rows];
  };
  return { texture: tex, uv };
}

export function palmFrondTexture() {
  const [c, ctx] = canvas(128, 256);
  ctx.strokeStyle = '#3d6b25';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(64, 0);
  ctx.lineTo(64, 256);
  ctx.stroke();
  for (let y = 6; y < 250; y += 7) {
    const len = 58 * Math.sin((y / 256) * Math.PI) + 6;
    ctx.strokeStyle = `rgb(${40 + (y % 3) * 8},${110 + Math.floor((y / 256) * 60)},35)`;
    ctx.beginPath();
    ctx.moveTo(64, y);
    ctx.lineTo(64 - len, y + 18);
    ctx.moveTo(64, y);
    ctx.lineTo(64 + len, y + 18);
    ctx.stroke();
  }
  return texture(c, { repeat: false });
}

// A clump of small leaves on a transparent background, for tree crowns and bushes. Leaves
// gather in several sub-clusters so the outline is ragged, darker underneath and inside,
// lighter on the sunlit top, with gaps where light shows through.
export function foliageTexture() {
  const size = 512;
  const [c, ctx] = canvas(size, size);
  const rand = seededRandom(4127);
  ctx.clearRect(0, 0, size, size);
  const clusters = Array.from({ length: 18 }, () => {
    const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * 150;
    return { x: 256 + Math.cos(a) * r, y: 256 + Math.sin(a) * r * 0.9, r: 55 + rand() * 50 };
  });
  // A few thin twigs under the leaves, showing through the gaps.
  ctx.strokeStyle = 'rgba(64,50,38,0.9)';
  ctx.lineCap = 'round';
  for (let i = 0; i < 10; i++) {
    const cl = clusters[i];
    ctx.lineWidth = 1 + rand() * 1.5;
    ctx.beginPath();
    ctx.moveTo(256 + (rand() - 0.5) * 60, 470);
    ctx.quadraticCurveTo(256 + (cl.x - 256) * 0.4, 380, cl.x, cl.y + cl.r * 0.4);
    ctx.stroke();
  }
  for (const cl of clusters) {
    for (let i = 0; i < 400; i++) {
      const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * cl.r;
      const x = cl.x + Math.cos(a) * d, y = cl.y + Math.sin(a) * d;
      if (Math.hypot(x - 256, y - 256) > 245) continue;
      const top = 1 - y / size;
      const edge = d / cl.r;
      const light = Math.min(1.25, 0.45 + 0.5 * top + 0.3 * edge * rand() + 0.15 * rand());
      const hue = rand();
      const [r, g, b] = hue < 0.15 ? [96, 128, 44] : hue < 0.3 ? [52, 96, 48] : [66, 112, 40];
      ctx.fillStyle = `rgb(${Math.round(r * light)},${Math.round(g * light)},${Math.round(b * light)})`;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rand() * Math.PI);
      ctx.beginPath();
      const len = 6 + rand() * 6, wid = 3 + rand() * 2.5;
      ctx.moveTo(-len, 0);
      ctx.quadraticCurveTo(0, -wid, len, 0);
      ctx.quadraticCurveTo(0, wid, -len, 0);
      ctx.fill();
      ctx.restore();
    }
  }
  const t = texture(c, { repeat: false });
  t.generateMipmaps = true;
  return t;
}

// A solid, seamless canopy of leaves for crowns seen from further away and the dense middle
// of nearby ones: dark gaps between overlapping leaves, lighter leaves on top, no holes.
let canopy = null;
export function canopyTexture() {
  if (canopy) return canopy;
  const size = 256;
  const [c, ctx] = canvas(size, size);
  const rand = seededRandom(7741);
  ctx.fillStyle = '#24381c';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 5200; i++) {
    const x = rand() * size, y = rand() * size;
    const light = 0.45 + 0.75 * rand() * rand() + 0.25 * (i / 5200);
    const hue = rand();
    const [r, g, b] = hue < 0.15 ? [104, 134, 50] : hue < 0.35 ? [58, 104, 52] : [72, 118, 44];
    ctx.fillStyle = `rgb(${Math.round(r * light)},${Math.round(g * light)},${Math.round(b * light)})`;
    const len = 3 + rand() * 4, wid = 1.6 + rand() * 1.6, a = rand() * Math.PI;
    // Draw wrapped copies so the texture tiles without seams.
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
      if (x + dx < -8 || x + dx > size + 8 || y + dy < -8 || y + dy > size + 8) continue;
      ctx.save();
      ctx.translate(x + dx, y + dy);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(-len, 0);
      ctx.quadraticCurveTo(0, -wid, len, 0);
      ctx.quadraticCurveTo(0, wid, -len, 0);
      ctx.fill();
      ctx.restore();
    }
  }
  canopy = texture(c);
  return canopy;
}

export function barkTexture() {
  const [c, ctx] = canvas(64, 128);
  const rand = seededRandom(9683);
  ctx.fillStyle = '#66594d';
  ctx.fillRect(0, 0, 64, 128);
  for (let i = 0; i < 130; i++) {
    ctx.fillStyle = i % 2 ? '#aca18a55' : '#28262455';
    ctx.fillRect(rand() * 64, rand() * 128, 0.5 + rand() * 2, 8 + rand() * 26);
  }
  return texture(c);
}

export function lightPoolTexture() {
  const [c, ctx] = canvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,214,150,0.9)');
  g.addColorStop(0.5, 'rgba(255,190,120,0.35)');
  g.addColorStop(1, 'rgba(255,170,100,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return texture(c, { repeat: false });
}

export function blobShadowTexture() {
  const [c, ctx] = canvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,0,0.45)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return texture(c, { repeat: false });
}
