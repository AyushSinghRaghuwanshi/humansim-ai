// The town hospital: a big civic block beside the ring road with an A&E entrance, ambulance
// bays with a parked ambulance, a car park and a rooftop helipad. It is scenery outside the
// published layout, so residents' destinations and the trained policies are unchanged.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildVehicleModel, buildWheel } from '../traffic/vehicleModels.js';

// Where it stands: outside the north-east bend of the ring, facing the road.
export function hospitalSite(roads) {
  const corner = roads.edge - 32; // ring corner centre (ringRoad.js CORNER_RADIUS)
  const out = 32 + 52;
  const d = Math.SQRT1_2;
  return { x: corner + out * d, z: -corner - out * d, yaw: -Math.PI / 4, width: 50, depth: 30, clear: 62 };
}

function coloured(g, hex) {
  g = g.index ? g.toNonIndexed() : g;
  if (g.attributes.uv) g.deleteAttribute('uv');
  const c = new THREE.Color(hex);
  const colours = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < colours.length; i += 3) c.toArray(colours, i);
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return g;
}

function signTexture(lines, bg, ink, w = 1024, h = 256) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach(([text, size, y]) => {
    ctx.font = `bold ${size}px "Segoe UI", Arial, sans-serif`;
    ctx.fillText(text, w / 2, y * h, w - 40);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function windowWall() {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f4f2ee';
  ctx.fillRect(0, 0, S, S);
  for (let r = 0; r < 2; r++) for (let k = 0; k < 2; k++) {
    const x = k * 128 + 14, y = r * 128 + 22;
    ctx.fillStyle = '#c9ced3';
    ctx.fillRect(x - 4, y + 72, 108, 8);
    const g = ctx.createLinearGradient(0, y, 0, y + 70);
    g.addColorStop(0, '#9fc7e0');
    g.addColorStop(1, '#4b6f8c');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, 100, 70);
    ctx.fillStyle = '#e8eef2';
    ctx.fillRect(x + 48, y, 4, 70);
  }
  ctx.fillStyle = '#5aa8a0';
  ctx.fillRect(0, 122, S, 6);
  ctx.fillRect(0, 250, S, 6);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Box with UVs in 3.5 m x 3.6 m window cells (two per texture tile each way).
function wallBox(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d);
  const faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const [fw, fh] = faces[Math.floor(i / 4)];
    uv.setXY(i, uv.getX(i) * fw / 7, uv.getY(i) * fh / 7.2);
  }
  return g;
}

export function addHospital(roads, root, surface, quality) {
  const site = hospitalSite(roads);
  const ground = surface(site.x, site.z);
  const group = new THREE.Group();
  group.name = 'Hospital';
  group.position.set(site.x, ground, site.z);
  group.rotation.y = site.yaw;
  // Local frame: +z faces the ring road.

  // Forecourt and car park on ground levelled for it (scenery.js flattens the hill here).
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(104, 0.3, 84).translate(0, -0.05, 4),
    new THREE.MeshStandardMaterial({ color: '#5f6468', roughness: 0.95 }));
  plinth.receiveShadow = true;
  group.add(plinth);
  const lines = [];
  for (let i = -6; i <= 6; i++) lines.push(new THREE.PlaneGeometry(0.12, 5).rotateX(-Math.PI / 2).translate(i * 2.8, 0.11, 40));
  for (const x of [-36, 36]) for (let k = -2; k <= 2; k++) lines.push(new THREE.PlaneGeometry(5, 0.12).rotateX(-Math.PI / 2).translate(x, 0.11, 6 + k * 2.8));
  group.add(new THREE.Mesh(mergeGeometries(lines), new THREE.MeshBasicMaterial({ color: '#f2f2ec' })));

  // Main block, a taller ward wing and a glass entrance hall.
  const walls = new THREE.MeshStandardMaterial({ map: windowWall(), roughness: 0.85 });
  const main = new THREE.Mesh(wallBox(site.width, 21.6, site.depth).translate(0, 10.8, -12), walls);
  const ward = new THREE.Mesh(wallBox(22, 36, 20).translate(-12, 18, -16), walls);
  main.castShadow = ward.castShadow = Boolean(quality.shadows);
  main.receiveShadow = ward.receiveShadow = Boolean(quality.shadows);
  group.add(main, ward);
  const trims = [
    coloured(new THREE.BoxGeometry(site.width + 0.6, 0.8, site.depth + 0.6).translate(0, 21.9, -12), '#5aa8a0'),
    coloured(new THREE.BoxGeometry(22.6, 0.8, 20.6).translate(-12, 36.2, -16), '#5aa8a0'),
    coloured(new THREE.BoxGeometry(18, 0.5, 10).translate(8, 4.5, 7), '#e9ecef'), // entrance canopy
    coloured(new THREE.BoxGeometry(0.4, 4.5, 0.4).translate(-0.6, 2.25, 11.6), '#9aa3aa'),
    coloured(new THREE.BoxGeometry(0.4, 4.5, 0.4).translate(16.6, 2.25, 11.6), '#9aa3aa'),
    coloured(new THREE.BoxGeometry(14, 0.5, 9).translate(-17, 4.2, 6.5), '#d8dde1'), // ambulance bay roof
    coloured(new THREE.BoxGeometry(0.4, 4.2, 0.4).translate(-23.6, 2.1, 10.6), '#9aa3aa'),
    coloured(new THREE.BoxGeometry(0.4, 4.2, 0.4).translate(-10.4, 2.1, 10.6), '#9aa3aa'),
    coloured(new THREE.BoxGeometry(4, 3, 4).translate(14, 23.2, -18), '#7d868d'), // plant
    coloured(new THREE.CylinderGeometry(7, 7, 0.3, 32).translate(-12, 36.75, -16), '#4c5258'), // helipad
  ];
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * Math.PI * 2;
    trims.push(coloured(new THREE.BoxGeometry(1.2, 0.05, 0.3).rotateY(-a).translate(-12 + Math.cos(a) * 6.2, 36.92, -16 + Math.sin(a) * 6.2), '#f3d34a'));
  }
  const trimMesh = new THREE.Mesh(mergeGeometries(trims), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }));
  trimMesh.castShadow = Boolean(quality.shadows);
  group.add(trimMesh);
  const hall = new THREE.Mesh(new THREE.BoxGeometry(14, 8, 6).translate(8, 4, 1.5),
    new THREE.MeshStandardMaterial({ color: '#7fb4d4', roughness: 0.1, metalness: 0.6, transparent: true, opacity: 0.85 }));
  group.add(hall);
  const helipadH = new THREE.Mesh(new THREE.PlaneGeometry(6, 6).rotateX(-Math.PI / 2).translate(-12, 36.93, -16),
    new THREE.MeshBasicMaterial({ map: signTexture([['H', 220, 0.52]], '#4c5258', '#ffffff', 256, 256), transparent: true }));
  group.add(helipadH);

  // Signs: the name on the parapet, a red-cross panel and the A&E entrance.
  const nameSign = new THREE.MeshStandardMaterial({
    map: signTexture([['Town General Hospital', 120, 0.55]], '#ffffff', '#1d5f8a'),
    emissive: '#ffffff', emissiveIntensity: 0.15, roughness: 0.5,
  });
  nameSign.emissiveMap = nameSign.map;
  group.add(new THREE.Mesh(new THREE.PlaneGeometry(30, 4.2).translate(6, 18.5, 3.07), nameSign));
  const cross = new THREE.MeshBasicMaterial({ map: signTexture([['✚', 230, 0.56]], '#ffffff', '#d62b2b', 256, 256) });
  group.add(new THREE.Mesh(new THREE.PlaneGeometry(4.2, 4.2).translate(-17, 13, 3.07), cross));
  const ae = new THREE.MeshBasicMaterial({ map: signTexture([['EMERGENCY  ·  A&E', 120, 0.55]], '#d62b2b', '#ffffff') });
  group.add(new THREE.Mesh(new THREE.PlaneGeometry(12, 1.6).translate(-17, 5.3, 11.05), ae));

  // A parked ambulance in the bay, nose out, and a second at the kerb.
  const model = buildVehicleModel('ambulance', quality.vehicleDetail ?? 1);
  const body = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.2 });
  const glass = new THREE.MeshStandardMaterial({ color: '#1e2a33', roughness: 0.05, metalness: 0.8 });
  const wheel = buildWheel(quality.vehicleDetail ?? 1);
  const tyres = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  const stripes = new THREE.MeshBasicMaterial({ map: battenburg(), side: THREE.DoubleSide });
  for (const [x, z, yaw] of [[-17, 6, 0], [-4, 18, Math.PI / 2]]) {
    const van = new THREE.Group();
    van.position.set(x, 0.12, z);
    van.rotation.y = yaw;
    van.add(new THREE.Mesh(model.body, body), new THREE.Mesh(model.glass, glass));
    for (const w of model.wheels) {
      const m = new THREE.Mesh(wheel, tyres);
      m.scale.set(model.tyreWidth, model.wheelRadius, model.wheelRadius);
      m.position.set(w.x, model.wheelRadius, w.z);
      van.add(m);
    }
    const { width, length, belt } = model.spec;
    for (const s of [-1, 1]) {
      const band = new THREE.Mesh(new THREE.PlaneGeometry(length * 0.62, 0.42), stripes);
      band.rotation.y = s * Math.PI / 2;
      band.position.set(s * (width / 2 + 0.012), belt - 0.05, -length * 0.13);
      van.add(band);
    }
    van.traverse((o) => { o.castShadow = Boolean(quality.shadows); });
    group.add(van);
  }
  root.add(group);

  // Colliders in world space: the building, so you can drive round it but not through it.
  const local = [[0, -12, site.width, site.depth], [8, 1.5, 14, 6]];
  const cos = Math.cos(site.yaw), sin = Math.sin(site.yaw);
  const boxes = local.map(([lx, lz, w, d]) => {
    const x = site.x + lx * cos + lz * sin, z = site.z - lx * sin + lz * cos;
    const r = (w + d) / 2 * Math.SQRT1_2;
    return { x0: x - r, x1: x + r, z0: z - r, z1: z + r };
  });
  return { site, boxes, group };
}

// Yellow-and-green chequered ambulance livery.
function battenburg() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 32;
  const ctx = c.getContext('2d');
  for (let i = 0; i < 16; i++) for (let r = 0; r < 2; r++) {
    ctx.fillStyle = (i + r) % 2 ? '#1f8a3c' : '#f5d000';
    ctx.fillRect(i * 16, r * 16, 16, 16);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
