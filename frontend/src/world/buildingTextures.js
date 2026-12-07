import * as THREE from 'three';
import { seededRandom } from './random.js';
import { getAnisotropy } from './textures.js';

// Canvas textures for the buildings. Facades are painted on a light neutral wall; the wall
// colour comes from vertex colours, and the alpha channel marks what must NOT be tinted
// (glass, white frames, shutters): alpha 1 = wall (tinted), alpha ~0.6 = keep as painted.
// buildings.js reads that mask in its facade shader.

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function texture(c, { repeat = true, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = getAnisotropy();
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function speckle(ctx, w, h, rand, strength, count) {
  for (let i = 0; i < count; i++) {
    const alpha = Math.floor(rand() * strength) / 255;
    ctx.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 1 + rand() * 2);
  }
}

const KEEP_ALPHA = 153; // ~0.6: "don't tint this pixel"

// Windows of each facade group, per bay x floor cell, in cell fractions [x0, y0, x1, y1] with
// y measured down from the top of the storey.
const WINDOWS = {
  home: [[[0.3, 0.2, 0.7, 0.66]], [[0.22, 0.24, 0.78, 0.66]]],
  apartment: [[[0.26, 0.1, 0.74, 0.93]], [[0.14, 0.1, 0.48, 0.93], [0.58, 0.28, 0.88, 0.72]]],
  office: [[[0, 0, 1, 0.72]], [[0.1, 0.06, 0.9, 0.78]]],
  shop: [[[0.26, 0.36, 0.74, 0.8]]],
  shopPlain: [[]],
  civic: [[[0.36, 0.12, 0.64, 0.86]], [[0.08, 0.14, 0.92, 0.84]]],
};

// One facade: a 4 x 4 grid of bay x storey cells in the colour map (128 px each) and an
// 8 x 8 grid in the emissive map, which repeats half as often so the lit windows only repeat
// every 8 bays and 8 floors. Returns { map, emissiveMap }.
export function facadeAtlas(group, variant, seed, relief = false) {
  const rand = seededRandom(seed);
  const windows = WINDOWS[group][variant % WINDOWS[group].length];
  const [c, ctx] = canvas(512, 512);
  const [m, mask] = canvas(512, 512);
  const [e, glow] = canvas(512, 512);
  const [h, height] = relief ? canvas(512, 512) : [];
  const C = 128;
  ctx.fillStyle = '#f4f1ea';
  ctx.fillRect(0, 0, 512, 512);
  const stone = group === 'civic';
  const brick = ['home', 'apartment', 'shop', 'shopPlain'].includes(group) && !(group === 'home' && variant === 1);
  if (height) {
    height.fillStyle = '#696969';
    height.fillRect(0, 0, 512, 512);
  }
  if (stone || brick) {
    const course = stone ? 8 : 4;
    const width = stone ? 32 : 8;
    const masonry = seededRandom(seed + 247);
    for (let y = 0; y < 512; y += course) {
      const offset = (y / course) % 2 ? width / 2 : 0;
      ctx.fillStyle = 'rgba(106,98,83,0.22)';
      ctx.fillRect(0, y, 512, 1);
      for (let x = offset - width; x < 512; x += width) {
        const shade = Math.round(185 + masonry() * 70);
        ctx.fillStyle = `rgba(${shade},${shade},${shade},0.33)`;
        ctx.fillRect(x + 1, y + 1, width - 1, course - 1);
        ctx.fillStyle = 'rgba(106,98,83,0.19)';
        ctx.fillRect(x, y + 1, 1, course - 1);
        if (height) {
          height.fillStyle = `rgb(${shade},${shade},${shade})`;
          height.fillRect(x + 1, y + 1, width - 1, course - 1);
        }
      }
    }
  } else if (height) {
    height.fillStyle = '#a0a0a0';
    height.fillRect(0, 0, 512, 512);
    if (group !== 'office') speckle(height, 512, 512, seededRandom(seed + 23), 45, 6000);
  }
  speckle(ctx, 512, 512, rand, 16, 9000);
  mask.fillStyle = '#000';
  mask.fillRect(0, 0, 512, 512);
  mask.fillStyle = '#fff';
  const keep = (x, y, w, h, tone = '#e0e0e0') => {
    mask.fillRect(x, y, w, h);
    if (height) {
      height.fillStyle = tone;
      height.fillRect(x, y, w, h);
    }
  };

  for (let row = 0; row < 4; row++) {
    const y = row * C;
    // Floor line / string course, tinted (a shade of the wall).
    if (group === 'apartment') {
      ctx.fillStyle = 'rgba(0,0,0,0.13)';
      ctx.fillRect(0, y + C - 9, 512, 9);
    } else if (group === 'office') {
      ctx.fillStyle = 'rgba(0,0,0,0.08)';
      ctx.fillRect(0, y + C * 0.72, 512, C * 0.28);
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fillRect(0, y + C * 0.72, 512, 3);
    } else if (group === 'shopPlain') {
      ctx.fillStyle = 'rgba(0,0,0,0.07)';
      for (let k = 0; k < 4; k++) ctx.fillRect(0, y + k * 32, 512, 2);
    } else {
      ctx.fillStyle = 'rgba(0,0,0,0.06)';
      ctx.fillRect(0, y + C - 5, 512, 5);
    }
    for (let col = 0; col < 4; col++) {
      const x = col * C;
      if (group === 'office' && variant === 1) {
        ctx.fillStyle = 'rgba(0,0,0,0.12)'; // piers between the windows
        ctx.fillRect(x, y, 10, C);
        ctx.fillRect(x + C - 10, y, 10, C);
      }
      for (const [x0, y0, x1, y1] of windows) {
        const wx = x + x0 * C, wy = y + y0 * C, ww = (x1 - x0) * C, wh = (y1 - y0) * C;
        const framed = group !== 'office';
        if (framed) {
          ctx.fillStyle = '#fbfaf6';
          ctx.fillRect(wx - 5, wy - 5, ww + 10, wh + 10);
          keep(wx - 5, wy - 5, ww + 10, wh + 10);
        }
        const glass = ctx.createLinearGradient(wx, wy, wx + ww * 0.6, wy + wh);
        if (group === 'office') {
          glass.addColorStop(0, variant ? '#344c5b' : '#526f84');
          glass.addColorStop(0.6, variant ? '#182c36' : '#365566');
          glass.addColorStop(1, variant ? '#48636f' : '#6e8b9a');
        } else {
          glass.addColorStop(0, '#4f6775');
          glass.addColorStop(0.55, '#283c47');
          glass.addColorStop(1, '#6b8b9b');
        }
        ctx.fillStyle = glass;
        ctx.fillRect(wx, wy, ww, wh);
        ctx.fillStyle = 'rgba(16,24,28,0.3)';
        ctx.fillRect(wx, wy, ww, Math.max(2, wh * 0.09));
        ctx.fillRect(wx, wy, 2.5, wh);
        keep(wx, wy, ww, wh, '#242424');
        // Mullions and glazing bars.
        ctx.fillStyle = group === 'office' ? '#c9d3da' : '#fbfaf6';
        if (group === 'office') {
          for (let k = 1; k < 4; k++) ctx.fillRect(wx + (ww * k) / 4 - 1.5, wy, 3, wh);
          ctx.fillRect(wx, wy, ww, 3);
        } else if (group === 'home') {
          ctx.fillRect(wx + ww / 2 - 2, wy, 4, wh);
          ctx.fillRect(wx, wy + wh * (variant ? 0.3 : 0.5) - 2, ww, 4);
        } else if (group === 'civic' && variant === 1) {
          for (let k = 1; k < 3; k++) ctx.fillRect(wx + (ww * k) / 3 - 2, wy, 4, wh);
        } else {
          ctx.fillRect(wx + ww / 2 - 1.5, wy, 3, wh);
        }
        // A sill (tinted darker) under homes', shops' and civic windows.
        if (group === 'home' || group === 'shop' || group === 'civic') {
          const damp = ctx.createLinearGradient(0, wy + wh + 9, 0, wy + wh + 19);
          damp.addColorStop(0, 'rgba(69,59,43,0.21)');
          damp.addColorStop(1, 'rgba(69,59,43,0)');
          ctx.fillStyle = damp;
          ctx.fillRect(wx - 7, wy + wh + 9, ww + 14, 10);
          ctx.fillStyle = '#e9e6df';
          ctx.fillRect(wx - 9, wy + wh + 5, ww + 18, 6);
          keep(wx - 9, wy + wh + 5, ww + 18, 6);
        }
        // Curtains behind some windows.
        if (group !== 'office' && rand() < 0.35) {
          ctx.fillStyle = ['rgba(240,228,200,0.55)', 'rgba(200,215,230,0.5)', 'rgba(230,190,180,0.5)'][Math.floor(rand() * 3)];
          ctx.fillRect(wx, wy, ww * 0.22, wh);
          ctx.fillRect(wx + ww * 0.78, wy, ww * 0.22, wh);
        }
      }
    }
  }

  // Lit windows: 8 x 8 cells of 64 px. Offices light whole floors more often.
  glow.fillStyle = '#000';
  glow.fillRect(0, 0, 512, 512);
  const G = 64;
  for (let row = 0; row < 8; row++) {
    const floorLit = group === 'office' && rand() < 0.3;
    for (let col = 0; col < 8; col++) {
      for (const [x0, y0, x1, y1] of windows) {
        const chance = group === 'office' ? (floorLit ? 0.85 : 0.2) : group === 'home' ? 0.5 : 0.42;
        if (rand() > chance) continue;
        const warm = 190 + Math.floor(rand() * 60);
        glow.fillStyle = group === 'office' && rand() < 0.6 ? `rgb(${warm - 20},${warm},255)` : `rgb(255,${warm},${Math.floor(warm * 0.58)})`;
        const wx = col * G + x0 * G, wy = row * G + y0 * G, ww = (x1 - x0) * G, wh = (y1 - y0) * G;
        // Some rooms are only partly lit (a lamp in one corner, a drawn blind).
        const part = rand() < 0.25 ? 0.5 + rand() * 0.3 : 1;
        glow.fillRect(wx, wy + wh * (1 - part), ww, wh * part);
      }
    }
  }

  // Bake the tint mask into the alpha channel.
  const pixels = ctx.getImageData(0, 0, 512, 512);
  const marks = mask.getImageData(0, 0, 512, 512).data;
  for (let i = 3; i < pixels.data.length; i += 4) pixels.data[i] = marks[i - 1] > 127 ? KEEP_ALPHA : 255;
  ctx.putImageData(pixels, 0, 0);
  m.width = 0; // free the scratch canvas

  const map = texture(c);
  map.premultiplyAlpha = false;
  const emissiveMap = texture(e);
  emissiveMap.repeat.set(0.5, 0.5);
  return { map, emissiveMap, reliefMap: h ? texture(h, { srgb: false }) : null };
}

// Ground-floor shop windows: one 4 m bay per 256 px, one row per kind (cafe, restaurant,
// market, shop). wrapS repeats along the street; each row is selected through v.
export function shopfrontAtlas(seed = 500) {
  const rand = seededRandom(seed);
  const W = 256, H = 256;
  const [c, ctx] = canvas(W, H * 4);
  const [e, glow] = canvas(W, H * 4);
  glow.fillStyle = '#000';
  glow.fillRect(0, 0, W, H * 4);
  for (let row = 0; row < 4; row++) {
    const y = row * H;
    ctx.fillStyle = '#e8e2d6';
    ctx.fillRect(0, y, W, H);
    // Stall riser and transom.
    ctx.fillStyle = ['#3b2a22', '#5a2320', '#2f4a2e', '#2c3440'][row];
    ctx.fillRect(0, y + H - 34, W, 34);
    const gx = 12, gy = y + 30, gw = W - 24, gh = H - 70;
    const glass = ctx.createLinearGradient(0, gy, 0, gy + gh);
    glass.addColorStop(0, '#213845');
    glass.addColorStop(1, '#567586');
    ctx.fillStyle = glass;
    ctx.fillRect(gx, gy, gw, gh);
    // What you can see inside.
    if (row === 0) { // café: counter, stools, pendant lamps
      ctx.fillStyle = '#6b4a35';
      ctx.fillRect(gx + 20, gy + gh - 60, gw - 40, 26);
      ctx.fillStyle = '#c8b59a';
      for (let k = 0; k < 4; k++) ctx.fillRect(gx + 30 + k * 52, gy + gh - 34, 8, 34);
      ctx.fillStyle = '#ffd98a';
      for (let k = 0; k < 3; k++) ctx.fillRect(gx + 40 + k * 70, gy + 20, 18, 12);
    } else if (row === 1) { // restaurant: tables with white cloths, warm light
      ctx.fillStyle = 'rgba(255,200,140,0.25)';
      ctx.fillRect(gx, gy, gw, gh);
      ctx.fillStyle = '#f4f1ea';
      for (let k = 0; k < 3; k++) ctx.fillRect(gx + 14 + k * 76, gy + gh - 55, 54, 14);
      ctx.fillStyle = '#5a3a2a';
      for (let k = 0; k < 3; k++) ctx.fillRect(gx + 36 + k * 76, gy + gh - 41, 8, 41);
    } else if (row === 2) { // market: crates of produce
      const fruit = ['#d94a2b', '#f2a93b', '#7cb342', '#f4d03f', '#8e44ad', '#e67e22'];
      for (let k = 0; k < 4; k++) {
        ctx.fillStyle = '#8a6a43';
        ctx.fillRect(gx + 8 + k * 56, gy + gh - 48, 48, 48);
        ctx.fillStyle = fruit[Math.floor(rand() * fruit.length)];
        for (let n = 0; n < 9; n++) ctx.fillRect(gx + 11 + k * 56 + (n % 3) * 15, gy + gh - 60 + Math.floor(n / 3) * 7, 12, 10);
      }
      ctx.fillStyle = '#d9d2c3';
      ctx.fillRect(gx + 10, gy + 30, gw - 20, 6);
    } else { // shop: shelves and a display stand
      ctx.fillStyle = '#d8d4cc';
      for (let k = 0; k < 3; k++) ctx.fillRect(gx + 8, gy + 30 + k * 45, gw - 16, 5);
      for (let k = 0; k < 14; k++) {
        ctx.fillStyle = `hsl(${Math.floor(rand() * 360)},45%,${45 + Math.floor(rand() * 25)}%)`;
        ctx.fillRect(gx + 14 + Math.floor(rand() * (gw - 40)), gy + 12 + Math.floor(rand() * 3) * 45, 12, 18);
      }
    }
    // Darken the display through the glass and let a reflection cross it at an angle.
    ctx.fillStyle = 'rgba(22,30,34,0.26)';
    ctx.fillRect(gx, gy, gw, gh);
    ctx.fillStyle = 'rgba(229,243,243,0.13)';
    ctx.beginPath();
    ctx.moveTo(gx + 30, gy);
    ctx.lineTo(gx + 90, gy);
    ctx.lineTo(gx + 20, gy + gh);
    ctx.lineTo(gx - 40, gy + gh);
    ctx.fill();
    ctx.strokeStyle = '#d4d3cb';
    ctx.lineWidth = 6;
    ctx.strokeRect(gx, gy, gw, gh);
    ctx.beginPath();
    ctx.moveTo(gx, gy + 34);
    ctx.lineTo(gx + gw, gy + 34);
    ctx.moveTo(W / 2, gy);
    ctx.lineTo(W / 2, gy + gh);
    ctx.stroke();
    glow.fillStyle = ['#ffd9a0', '#ffc27a', '#f4f6ff', '#fff0d0'][row];
    glow.fillRect(gx, gy, gw, gh);
  }
  const map = texture(c);
  map.wrapT = THREE.ClampToEdgeWrapping;
  const emissiveMap = texture(e);
  emissiveMap.wrapT = THREE.ClampToEdgeWrapping;
  return { map, emissiveMap };
}

// Striped awnings: one 32 px row per colourway, a 1 m stripe repeat along u.
export function awningAtlas(accents) {
  const rows = accents.length;
  const [c, ctx] = canvas(128, 32 * rows);
  accents.forEach((accent, i) => {
    const y = i * 32;
    ctx.fillStyle = i % 3 === 2 ? '#2f3b45' : '#f6f2e8';
    ctx.fillRect(0, y, 128, 32);
    ctx.fillStyle = accent;
    ctx.fillRect(0, y, 64, 32);
    ctx.fillStyle = 'rgba(0,0,0,0.12)'; // shading toward the valance
    ctx.fillRect(0, y + 24, 128, 8);
  });
  const t = texture(c);
  t.wrapT = THREE.ClampToEdgeWrapping;
  const uv = (i) => (u, v) => [u, 1 - (i + 1 - v * 0.92 - 0.04) / rows];
  return { texture: t, uv };
}

// Clay / slate roof tiles in greys; the roof colour comes from vertex colours. 2 m per repeat.
export function roofTileTexture() {
  const [c, ctx] = canvas(256, 256);
  const rand = seededRandom(41);
  ctx.fillStyle = '#d9d9d9';
  ctx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 8; row++) {
    const y = row * 32;
    const shift = row % 2 ? 16 : 0;
    for (let col = -1; col < 9; col++) {
      const v = 200 + Math.floor(rand() * 50);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(col * 32 + shift + 1, y + 1, 30, 29);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(0, y + 28, 256, 4);
  }
  speckle(ctx, 256, 256, rand, 30, 3000);
  return texture(c);
}

// Every sign in town in one texture. Cells are 512 x 64 (8:1). kind: 'fascia' (shop name
// board), 'blade' (a generic word, painted in the middle half of the cell for a 4:1 plate),
// 'plaque' (a house number), 'police' and 'civic' (public building boards).
export function signAtlasV2(entries) {
  const cellW = 512, cellH = 64, cols = 8;
  const rows = Math.max(1, Math.ceil(entries.length / cols));
  const [c, ctx] = canvas(cellW * cols, cellH * rows);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  entries.forEach(({ text, accent = '#3fb6c6', kind = 'fascia', alt = 0 }, i) => {
    const x = (i % cols) * cellW, y = Math.floor(i / cols) * cellH;
    if (kind === 'blade' || kind === 'plaque') {
      // Painted only in the middle of the cell: half of it for a 4:1 blade, a quarter for a
      // 2:1 house-number plaque.
      const bw = kind === 'blade' ? cellW / 2 : cellW / 4, bx = x + (cellW - bw) / 2;
      if (kind === 'plaque') {
        ctx.fillStyle = '#2d2a26';
        ctx.fillRect(bx, y, bw, cellH);
        ctx.strokeStyle = '#e6c98a';
        ctx.lineWidth = 4;
        ctx.strokeRect(bx + 4, y + 4, bw - 8, cellH - 8);
        ctx.fillStyle = '#e6c98a';
        ctx.font = 'bold 40px Georgia, serif';
        ctx.fillText(text, bx + bw / 2, y + cellH / 2 + 2, bw - 16);
        return;
      }
      ctx.fillStyle = '#fbf8f0';
      ctx.fillRect(bx, y, bw, cellH);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 6;
      ctx.strokeRect(bx + 4, y + 4, bw - 8, cellH - 8);
      ctx.fillStyle = '#1f2630';
      ctx.font = 'bold 34px "Trebuchet MS", sans-serif';
      ctx.fillText(text, bx + bw / 2, y + cellH / 2 + 1, bw - 24);
      return;
    }
    let bg = '#1b1e2b', fg = accent, border = accent, font = 'bold 40px "Trebuchet MS", sans-serif';
    if (kind === 'fascia' && alt % 3 === 1) { bg = accent; fg = '#ffffff'; border = '#ffffff'; }
    if (kind === 'fascia' && alt % 3 === 2) { bg = '#f6f1e6'; fg = '#26303a'; border = accent; font = 'italic bold 40px Georgia, serif'; }
    if (kind === 'police') { bg = '#1d3f9a'; fg = '#ffffff'; border = '#ffffff'; font = 'bold 46px "Trebuchet MS", sans-serif'; }
    if (kind === 'civic') { bg = '#2e5d4b'; fg = '#ffffff'; border = '#e9d9a6'; }
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, cellW, cellH);
    ctx.strokeStyle = border;
    ctx.lineWidth = 4;
    ctx.strokeRect(x + 4, y + 4, cellW - 8, cellH - 8);
    ctx.fillStyle = fg;
    ctx.font = font;
    ctx.fillText(text, x + cellW / 2, y + cellH / 2 + 2, cellW - 28);
  });
  const tex = texture(c, { repeat: false });
  // uv(i, u0, u1) maps a plane's 0..1 UVs onto (part of) sign i.
  const uv = (i, u0 = 0, u1 = 1) => {
    const col = i % cols, row = Math.floor(i / cols);
    return (u, v) => [(col + u0 + u * (u1 - u0)) / cols, 1 - (row + 1 - v) / rows];
  };
  return { texture: tex, uv };
}
