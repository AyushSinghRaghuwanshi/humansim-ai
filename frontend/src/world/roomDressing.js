// Things that make a room feel lived in, added on top of the furniture: framed pictures,
// windows onto the street beside the door, potted plants in the corners and, in cafés,
// restaurants and pubs, a chalk menu board behind the counter. Decoration only: nothing here
// collides or changes where residents walk or sit.
import * as THREE from 'three';
import { seededRandom } from './random.js';
import { catalogue } from '../economy/shopCatalogue.js';
import { formatPrice } from '../economy/rules.js';

function canvasTexture(w, h, paint) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Simple original artwork: soft colour fields, a horizon or a few bold shapes.
function artwork(rand) {
  const palettes = [
    ['#e9c46a', '#f4a261', '#e76f51', '#264653'], ['#a8dadc', '#457b9d', '#1d3557', '#f1faee'],
    ['#ffcdb2', '#e5989b', '#6d6875', '#b5838d'], ['#90be6d', '#43aa8b', '#f9c74f', '#277da1'],
  ];
  const p = palettes[Math.floor(rand() * palettes.length)];
  const style = Math.floor(rand() * 3);
  return canvasTexture(256, 192, (ctx, w, h) => {
    ctx.fillStyle = p[3];
    ctx.fillRect(0, 0, w, h);
    if (style === 0) {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, p[0]); g.addColorStop(0.55, p[1]); g.addColorStop(0.56, p[2]); g.addColorStop(1, p[3]);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fff6';
      ctx.beginPath(); ctx.arc(w * 0.7, h * 0.35, 22, 0, Math.PI * 2); ctx.fill();
    } else if (style === 1) {
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = p[i % 3];
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ctx.arc(rand() * w, rand() * h, 20 + rand() * 50, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = p[i];
        ctx.fillRect(i * w / 4 + 8, 14 + rand() * 30, w / 4 - 16, h - 60 - rand() * 40);
      }
    }
  });
}

// The board lists what the place actually sells, at its prices.
function menuBoard(kind, name) {
  const items = catalogue(kind, name).slice(0, 4).map((item) => {
    const label = item.name.replace(/^(a|an|a cup of|a glass of|a bottle of|a can of|a slice of|a packet of) /, '');
    return [label[0].toUpperCase() + label.slice(1), formatPrice(item.price)];
  });
  return canvasTexture(512, 320, (ctx, w, h) => {
    ctx.fillStyle = '#23292a';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#8a6a48';
    ctx.lineWidth = 16;
    ctx.strokeRect(0, 0, w, h);
    ctx.fillStyle = '#f2efe6';
    ctx.font = 'bold 46px "Segoe Print", "Comic Sans MS", cursive';
    ctx.textAlign = 'center';
    ctx.fillText('Menu', w / 2, 62);
    ctx.font = '30px "Segoe Print", "Comic Sans MS", cursive';
    items.forEach(([name, price], i) => {
      ctx.textAlign = 'left';
      ctx.fillText(name, 40, 120 + i * 48);
      ctx.textAlign = 'right';
      ctx.fillText(price, w - 40, 120 + i * 48);
    });
  });
}

export function roomDressing(kind, building, width, depth) {
  const group = new THREE.Group();
  group.name = 'room dressing';
  const rand = seededRandom([...String(building.id)].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0);
  const halfW = width / 2, halfD = depth / 2;
  const frame = new THREE.MeshStandardMaterial({ color: '#2f2a26', roughness: 0.6 });

  // Two or three pictures on each side wall.
  for (const side of [-1, 1]) {
    for (const z of [-2.2, 1.6]) {
      if (rand() < 0.2) continue;
      const w = 0.9 + rand() * 0.5, h = w * 0.75;
      const art = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: artwork(rand), roughness: 0.7 }));
      const border = new THREE.Mesh(new THREE.BoxGeometry(0.04, h + 0.1, w + 0.1), frame);
      const x = side * (halfW - 0.13);
      art.position.set(x - side * 0.025, 1.75, z);
      art.rotation.y = -side * Math.PI / 2;
      border.position.set(x, 1.75, z);
      group.add(border, art);
    }
  }

  // Windows onto the street either side of the door, bright with daylight.
  const street = canvasTexture(256, 256, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#bfe0f5'); g.addColorStop(0.6, '#e6f1f7'); g.addColorStop(0.61, '#b9b4aa'); g.addColorStop(1, '#8f8b84');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#c98c6e';
    ctx.fillRect(20, 60, 90, 96);
    ctx.fillStyle = '#e8ddc7';
    ctx.fillRect(140, 40, 100, 116);
    ctx.fillStyle = '#5b7f4a';
    ctx.beginPath(); ctx.arc(120, 150, 26, 0, Math.PI * 2); ctx.fill();
  });
  const pane = new THREE.MeshBasicMaterial({ map: street, color: '#e8eef2' });
  for (const side of [-1, 1]) {
    const x = side * 2.6;
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.6), pane);
    glass.position.set(x, 1.65, halfD - 0.12);
    glass.rotation.y = Math.PI;
    group.add(glass);
    for (const [w, h, dx, dy] of [[2.55, 0.08, 0, 0.84], [2.55, 0.12, 0, -0.84], [0.08, 1.6, -1.24, 0], [0.08, 1.6, 1.24, 0], [0.05, 1.6, 0, 0]]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.06), new THREE.MeshStandardMaterial({ color: '#f2efe8', roughness: 0.5 }));
      bar.position.set(x + dx, 1.65 + dy, halfD - 0.14);
      group.add(bar);
    }
  }

  // Potted plants in the back corners.
  const pot = new THREE.CylinderGeometry(0.22, 0.17, 0.42, 12);
  const leaves = new THREE.IcosahedronGeometry(0.42, 1);
  const potMaterial = new THREE.MeshStandardMaterial({ color: ['#b8613f', '#e9e4da', '#3d4a55'][Math.floor(rand() * 3)], roughness: 0.8 });
  const leafMaterial = new THREE.MeshStandardMaterial({ color: '#3f7a3c', roughness: 0.9, flatShading: true });
  for (const [x, z] of [[-(halfW - 0.45), -(halfD - 0.45)], [halfW - 0.45, halfD - 0.6]]) {
    const p = new THREE.Mesh(pot, potMaterial);
    p.position.set(x, 0.21, z);
    const l = new THREE.Mesh(leaves, leafMaterial);
    l.position.set(x, 0.85, z);
    l.scale.set(1, 1.35, 1);
    group.add(p, l);
  }

  if (['cafe', 'restaurant', 'pub'].includes(kind)) {
    const board = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.2), new THREE.MeshStandardMaterial({ map: menuBoard(kind, building.name), roughness: 0.85 }));
    board.position.set(1.7, 1.95, -(halfD - 0.13));
    group.add(board);
  }
  return group;
}
