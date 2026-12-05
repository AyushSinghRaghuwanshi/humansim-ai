// Procedural canvas textures. Generated at runtime, so no external image assets
// (and no licensing questions) are needed for the vertical slice.
import * as THREE from 'three';

let anisotropy = 4;
export function setAnisotropy(value) {
  anisotropy = value;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function toTexture(c, { repeat = true, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

function noise(ctx, w, h, rand, amount, count) {
  for (let i = 0; i < count; i++) {
    const v = Math.floor(rand() * amount);
    ctx.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${v / 255})` : `rgba(0,0,0,${v / 255})`;
    ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 1 + rand() * 2);
  }
}

export function asphaltTexture() {
  const [c, ctx] = canvas(512, 512);
  const rand = mulberry32(11);
  ctx.fillStyle = '#4a4b4f';
  ctx.fillRect(0, 0, 512, 512);
  noise(ctx, 512, 512, rand, 40, 26000);
  for (let i = 0; i < 6; i++) {
    ctx.strokeStyle = 'rgba(20,20,22,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    let x = rand() * 512, y = rand() * 512;
    ctx.moveTo(x, y);
    for (let k = 0; k < 8; k++) {
      x += (rand() - 0.5) * 60;
      y += (rand() - 0.5) * 60;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return toTexture(c);
}

export function pavingTexture() {
  const [c, ctx] = canvas(256, 256);
  const rand = mulberry32(5);
  ctx.fillStyle = '#c9c1b2';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const shade = 190 + Math.floor(rand() * 30);
      ctx.fillStyle = `rgb(${shade},${shade - 8},${shade - 22})`;
      ctx.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
    }
  }
  noise(ctx, 256, 256, rand, 30, 5000);
  return toTexture(c);
}

export function grassTexture() {
  const [c, ctx] = canvas(256, 256);
  const rand = mulberry32(9);
  ctx.fillStyle = '#5f9a3c';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    const g = 110 + Math.floor(rand() * 80);
    ctx.fillStyle = `rgba(${50 + Math.floor(rand() * 40)},${g},${30 + Math.floor(rand() * 30)},0.6)`;
    ctx.fillRect(rand() * 256, rand() * 256, 1, 2 + rand() * 3);
  }
  return toTexture(c);
}

export function sandTexture() {
  const [c, ctx] = canvas(256, 256);
  const rand = mulberry32(21);
  ctx.fillStyle = '#e3cf9f';
  ctx.fillRect(0, 0, 256, 256);
  noise(ctx, 256, 256, rand, 45, 14000);
  return toTexture(c);
}

export function roadMarkingTexture() {
  // Dashed centre line: one dash per 6 m tile (the texture repeats along the road).
  const [c, ctx] = canvas(32, 256);
  ctx.clearRect(0, 0, 32, 256);
  ctx.fillStyle = '#f2d35b';
  ctx.fillRect(10, 0, 12, 150);
  return toTexture(c);
}

export function crosswalkTexture() {
  const [c, ctx] = canvas(256, 64);
  ctx.clearRect(0, 0, 256, 64);
  ctx.fillStyle = 'rgba(240,240,235,0.92)';
  for (let x = 0; x < 256; x += 32) ctx.fillRect(x + 4, 0, 18, 64);
  return toTexture(c);
}

// Building facade palette: Miami/art-deco pastels (original, not copied from any game).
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

/**
 * A 4x4 window facade (one tile = 16 m wide x 14 m tall, i.e. 4 m bays and 3.5 m floors).
 * Returns colour + emissive maps; the emissive map lights a random subset of windows at night.
 */
export function facadeTextures(styleIndex, kind, seed) {
  const style = FACADE_STYLES[styleIndex % FACADE_STYLES.length];
  const rand = mulberry32(seed);
  const [c, ctx] = canvas(512, 512);
  const [e, ectx] = canvas(512, 512);
  ctx.fillStyle = style.wall;
  ctx.fillRect(0, 0, 512, 512);
  noise(ctx, 512, 512, rand, 18, 9000);
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, 512, 512);
  const office = kind === 'office';
  for (let row = 0; row < 4; row++) {
    // floor divider band
    ctx.fillStyle = style.trim;
    ctx.fillRect(0, row * 128 + 120, 512, 8);
    for (let col = 0; col < 4; col++) {
      const x = col * 128, y = row * 128;
      const ww = office ? 112 : 64, wh = office ? 84 : 70;
      const wx = x + (128 - ww) / 2, wy = y + 22;
      ctx.fillStyle = style.trim;
      ctx.fillRect(wx - 5, wy - 5, ww + 10, wh + 10);
      const grad = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
      grad.addColorStop(0, office ? '#6fb0d8' : '#5a87a8');
      grad.addColorStop(0.55, office ? '#2b5d86' : '#2c4a63');
      grad.addColorStop(1, '#9cc9e4');
      ctx.fillStyle = grad;
      ctx.fillRect(wx, wy, ww, wh);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(wx + ww / 2 - 1, wy, 2, wh);
      if (!office) {
        ctx.fillStyle = style.accent;
        ctx.fillRect(wx - 8, wy + wh + 5, ww + 16, 5); // little sill/balcony accent
      }
      if (rand() < 0.42) {
        const warm = 200 + Math.floor(rand() * 55);
        ectx.fillStyle = `rgb(255,${warm},${Math.floor(warm * 0.6)})`;
        ectx.fillRect(wx, wy, ww, wh);
      }
    }
  }
  return { map: toTexture(c), emissiveMap: toTexture(e), style };
}

export function roofTexture() {
  const [c, ctx] = canvas(128, 128);
  const rand = mulberry32(3);
  ctx.fillStyle = '#8d8a85';
  ctx.fillRect(0, 0, 128, 128);
  noise(ctx, 128, 128, rand, 35, 3000);
  return toTexture(c);
}

export function shopfrontTextures(accent, seed) {
  // One tile = 4 m bay of the ground floor (4 m tall): a big window + door frame.
  const rand = mulberry32(seed);
  const [c, ctx] = canvas(256, 256);
  const [e, ectx] = canvas(256, 256);
  ctx.fillStyle = '#efe9df';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 256, 26);
  const grad = ctx.createLinearGradient(0, 40, 0, 240);
  grad.addColorStop(0, '#3e6d8c');
  grad.addColorStop(1, '#a6d0e8');
  ctx.fillStyle = grad;
  ctx.fillRect(14, 42, 228, 200);
  ctx.strokeStyle = '#f9f9f9';
  ctx.lineWidth = 6;
  ctx.strokeRect(14, 42, 228, 200);
  ctx.beginPath();
  ctx.moveTo(128, 42);
  ctx.lineTo(128, 242);
  ctx.stroke();
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, 256, 256);
  ectx.fillStyle = rand() > 0.3 ? '#ffe2a8' : '#c8e6ff';
  ectx.fillRect(14, 42, 228, 200);
  return { map: toTexture(c), emissiveMap: toTexture(e) };
}

export function signTexture(text, accent) {
  const [c, ctx] = canvas(512, 96);
  ctx.fillStyle = '#1b1e2b';
  ctx.fillRect(0, 0, 512, 96);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, 502, 86);
  ctx.fillStyle = accent;
  ctx.font = 'bold 44px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 50, 480);
  return toTexture(c, { repeat: false });
}

export function palmFrondTexture() {
  const [c, ctx] = canvas(128, 256);
  ctx.clearRect(0, 0, 128, 256);
  ctx.strokeStyle = '#3d6b25';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(64, 0);
  ctx.lineTo(64, 256);
  ctx.stroke();
  for (let y = 6; y < 250; y += 7) {
    const len = 58 * Math.sin((y / 256) * Math.PI) + 6;
    const g = 110 + Math.floor((y / 256) * 60);
    ctx.strokeStyle = `rgb(${40 + (y % 3) * 8},${g},${35})`;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(64, y);
    ctx.lineTo(64 - len, y + 18);
    ctx.moveTo(64, y);
    ctx.lineTo(64 + len, y + 18);
    ctx.stroke();
  }
  return toTexture(c, { repeat: false });
}

export function barkTexture() {
  const [c, ctx] = canvas(64, 128);
  ctx.fillStyle = '#8a6b4a';
  ctx.fillRect(0, 0, 64, 128);
  for (let y = 0; y < 128; y += 10) {
    ctx.fillStyle = 'rgba(60,40,25,0.55)';
    ctx.fillRect(0, y, 64, 3);
  }
  return toTexture(c);
}

export function lightPoolTexture() {
  const [c, ctx] = canvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,214,150,0.9)');
  g.addColorStop(0.5, 'rgba(255,190,120,0.35)');
  g.addColorStop(1, 'rgba(255,170,100,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return toTexture(c, { repeat: false });
}

export function blobShadowTexture() {
  const [c, ctx] = canvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,0,0.45)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return toTexture(c, { repeat: false });
}
