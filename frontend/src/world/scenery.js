import * as THREE from 'three';
import { seededRandom } from './random.js';
import { photoMaterial } from './textures.js';
import { townRingRoad } from './ringRoad.js';

export function addScenery(layout, root, quality) {
  const half = layout.half_extent;
  const coast = layout.theme !== 'british';
  const roads = townRingRoad(layout);
  const rand = seededRandom(84013);
  const reach = 340;
  const elevation = (x, z) => {
    const outside = Math.max(Math.abs(x), Math.abs(z)) - half;
    const fade = THREE.MathUtils.smoothstep(outside, 27, 113);
    const hills = 6 + 4 * Math.sin(x * 0.015 + z * 0.009) + 5 * Math.cos(z * 0.034 - x * 0.013);
    const shore = coast ? THREE.MathUtils.smoothstep(z - half, 57, 118 + 22 * Math.cos(x * 0.024)) : 0;
    return -0.027 + fade * (hills * (1 - shore) - 5 * shore);
  };

  const steps = Math.ceil(2 * half / 23);
  const outsideSteps = Math.ceil(reach / 15);
  const coords = [
    ...Array.from({ length: outsideSteps }, (_, i) => -half - reach * (1 - i / outsideSteps)),
    ...Array.from({ length: steps + 1 }, (_, i) => -half + i * 2 * half / steps),
    ...Array.from({ length: outsideSteps }, (_, i) => half + reach * (i + 1) / outsideSteps),
  ];
  const points = [], colours = [], faces = [];
  const grass = new THREE.Color(coast ? '#6c8052' : '#697a50');
  const sand = new THREE.Color('#bbae8b');
  const colour = new THREE.Color();
  const row = coords.length;
  for (let j = 0; j < row; j++) for (let i = 0; i < row; i++) {
    const x = coords[i], z = coords[j];
    points.push(x, elevation(x, z), z);
    colour.copy(grass).offsetHSL(0, 0, 0.04 * Math.sin(x * 0.021 - z * 0.018) + rand() * 0.025);
    if (coast) colour.lerp(sand, THREE.MathUtils.smoothstep(z - half, -14, 48));
    colour.toArray(colours, colours.length);
    const inside = i >= outsideSteps && i < outsideSteps + steps && j >= outsideSteps && j < outsideSteps + steps;
    if (i < row - 1 && j < row - 1 && !inside) {
      const a = j * row + i;
      faces.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  }
  const terrain = new THREE.BufferGeometry();
  terrain.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  terrain.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  terrain.setIndex(faces);
  terrain.computeVertexNormals();
  const ground = new THREE.Mesh(terrain, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  ground.name = 'Outer hills and fields';
  ground.receiveShadow = quality.shadows;
  root.add(ground);
  // Match the terrain's triangles when placing the road, including the crests and dips.
  const surface = (x, z) => {
    if (Math.max(Math.abs(x), Math.abs(z)) >= half + reach) return -0.4;
    const i = coords.findIndex((v) => v > x) - 1;
    const j = coords.findIndex((v) => v > z) - 1;
    const u = (x - coords[i]) / (coords[i + 1] - coords[i]);
    const v = (z - coords[j]) / (coords[j + 1] - coords[j]);
    const at = (dx, dz) => points[((j + dz) * row + i + dx) * 3 + 1];
    return u + v <= 1 ? at(0, 0) * (1 - u - v) + at(1, 0) * u + at(0, 1) * v
      : at(1, 1) * (u + v - 1) + at(1, 0) * (1 - v) + at(0, 1) * (1 - u);
  };

  const roadPoints = [];
  const pale = [];
  const houses = [];
  const strip = (list, point, start, end, width, lift, offset = 0) => {
    const edge = (distance, side) => {
      const p = point(distance), before = point(distance - 0.2), after = point(distance + 0.2);
      const dx = after.x - before.x, dz = after.z - before.z;
      const scale = (offset + side * width / 2) / Math.hypot(dx, dz);
      const x = p.x + dz * scale, z = p.z - dx * scale;
      return [x, surface(x, z) + lift, z];
    };
    const a = edge(start, -1), b = edge(start, 1), c = edge(end, -1), d = edge(end, 1);
    list.push(...a, ...b, ...c, ...c, ...b, ...d);
  };
  const byJunction = ({ x, z }, margin) => roads.links.some(({ junction, width }) =>
    Math.hypot(x - junction.x, z - junction.z) < width / 2 + margin);
  for (const { pointAt, length, width, loop } of [roads.ring, ...roads.links]) {
    for (let d = loop ? 0 : -0.55; d < length; d += 2) {
      const end = Math.min(d + 2, length);
      strip(roadPoints, pointAt, d, end, width, loop ? 0.09 : 0.08);
      if (loop && !byJunction(pointAt(d + 1), 2.5)) {
        for (const side of [-1, 1]) strip(pale, pointAt, d, end, 0.09, 0.12, side * (width / 2 - 0.28));
      }
    }
    for (let d = 0; d < length - 5; d += 7) {
      if (!loop || !byJunction(pointAt(d + 2), 2.5)) strip(pale, pointAt, d + 0.6, d + 3.4, 0.12, 0.12);
    }
  }
  for (const { pointAt, length, width, axis } of roads.links) {
    for (let d = 19; d < length - 18; d += 11 + rand() * 4) for (const s of [-1, 1]) {
      const p = pointAt(d);
      const setback = s * (width / 2 + 6 + rand() * 4);
      if (axis === 'z') p.x += setback;
      else p.z += setback;
      houses.push({ ...p, yaw: axis === 'z' ? Math.PI / 2 : 0, height: 3.8 + rand() * 3.2, width: 6 + rand() * 3 });
    }
  }
  const asphalt = photoMaterial('asphalt_02', { tile: 5, color: '#c9c9c9' });
  asphalt.side = THREE.DoubleSide;
  const marking = new THREE.MeshStandardMaterial({ color: '#c7c4b3', roughness: 1, side: THREE.DoubleSide });
  for (const [positions, material] of [[roadPoints, asphalt], [pale, marking]]) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const uv = [];
    for (let i = 0; i < positions.length; i += 3) uv.push(positions[i], positions[i + 2]);
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = quality.shadows;
    root.add(mesh);
  }

  const transform = new THREE.Object3D();
  const batch = (geometry, count) => {
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ roughness: 1 }), count);
    root.add(mesh);
    return mesh;
  };
  const place = (mesh, i, x, y, z, w, h, d, yaw, hex) => {
    transform.position.set(x, y, z);
    transform.rotation.y = yaw;
    transform.scale.set(w, h, d);
    transform.updateMatrix();
    mesh.setMatrixAt(i, transform.matrix);
    mesh.setColorAt(i, colour.set(hex));
  };
  const walls = batch(new THREE.BoxGeometry(1, 1, 1), houses.length);
  const shape = new THREE.Shape().moveTo(-0.5, 0).lineTo(0.5, 0).lineTo(0, 1).closePath();
  const roof = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
  const roofs = batch(roof, houses.length);
  const windows = batch(new THREE.BoxGeometry(1, 1, 1), houses.length * 8);
  const boxes = [], blockers = [];
  houses.forEach(({ x, z, yaw, height, width }, i) => {
    const y = surface(x, z);
    const rotated = yaw !== 0;
    const w = rotated ? 3 : width / 2, d = rotated ? width / 2 : 3;
    boxes.push({ x0: x - w, z0: z - d, x1: x + w, z1: z + d });
    blockers.push(new THREE.Box3(new THREE.Vector3(x - w, y, z - d), new THREE.Vector3(x + w, y + height + 2, z + d)));
    place(walls, i, x, y + height / 2 - 0.15, z, width, height + 0.3, 6, yaw, ['#a68470', '#b7a18a', '#aa9680'][i % 3]);
    place(roofs, i, x, y + height, z, width + 0.5, 1.9, 6.45, yaw, ['#4f5355', '#68544b', '#575d58'][i % 3]);
    let pane = 0;
    for (const side of [-1, 1]) for (const across of [-0.25, 0.25]) for (const floor of [0.43, 0.77]) {
      const dx = across * width, dz = 3.007 * side;
      place(windows, i * 8 + pane++, x + Math.cos(yaw) * dx + Math.sin(yaw) * dz, y + height * floor,
        z - Math.sin(yaw) * dx + Math.cos(yaw) * dz, 0.96, 1.06, 0.025, yaw, '#616869');
    }
  });

  const trees = [];
  for (let side = 0; side < 4; side++) {
    for (let i = 0; i < (quality.name === 'low' ? 95 : 175); i++) {
      const along = (rand() - 0.5) * (half * 2 + 190);
      const across = half + 15 + rand() ** 1.8 * 205;
      const x = side < 2 ? across * (side ? 1 : -1) : along;
      const z = side < 2 ? along : across * (side === 3 ? 1 : -1);
      const y = elevation(x, z);
      if (y < -0.2 || Math.abs(Math.max(Math.abs(x), Math.abs(z)) - roads.edge) < 15 || byJunction({ x, z }, 25)
        || roads.links.some((road) => {
        const d = road.axis === 'z' ? z : x;
        const cross = road.axis === 'z' ? x : z;
        return Math.sign(d) === road.side && Math.abs(d) < roads.edge + 13 && Math.abs(cross - road.across) < 18;
      })) continue;
      trees.push({ x, y, z, height: 3.2 + rand() * 8, yaw: rand() * Math.PI });
    }
  }
  const trunks = batch(new THREE.CylinderGeometry(0.6, 1, 1, 5), trees.length);
  const crowns = batch(new THREE.IcosahedronGeometry(1, 1), trees.length);
  trees.forEach(({ x, y, z, height, yaw }, i) => {
    place(trunks, i, x, y + height * 0.24, z, 0.19, height * 0.56, 0.19, yaw, '#61533f');
    place(crowns, i, x, y + height * 0.72, z, height * 0.35, height * 0.46, height * 0.34, yaw,
      ['#466143', '#536d49', '#5e754d', '#687b4f'][i % 4]);
  });
  addRingSigns(roads.links, root, surface);

  const heightAt = (x, z) => Math.max(-0.4, surface(x, z) + 0.08);
  return { roads, heightAt, blockers, colliders: { boxes, circles: trees.map(({ x, z }) => ({ x, z, r: 0.24 })) } };
}

function addRingSigns(links, root, surface) {
  if (!links.length) return;
  const canvas = document.createElement('canvas');
  canvas.width = 352;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#17443b';
  ctx.fillRect(0, 0, 352, 128);
  ctx.strokeStyle = '#c9d8cd';
  ctx.lineWidth = 4;
  ctx.strokeRect(7, 7, 338, 114);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 40px sans-serif';
  ctx.fillText('Ring road', 176, 57);
  ctx.fillText('←       →', 176, 105);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const panels = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.8, 1.02),
    new THREE.MeshStandardMaterial({ map, roughness: 0.7 }), links.length);
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.09, 2.65, 0.09),
    new THREE.MeshStandardMaterial({ color: '#737d79', roughness: 0.7 }), links.length);
  const transform = new THREE.Object3D();
  links.forEach(({ length, width, pointAt }, i) => {
    const p = pointAt(length - 11), next = pointAt(length - 10);
    const angle = Math.atan2(p.x - next.x, p.z - next.z);
    const setback = width / 2 + 2;
    const x = p.x + Math.cos(angle) * setback, z = p.z - Math.sin(angle) * setback;
    const base = surface(x, z);
    transform.position.set(x, base + 1.325, z);
    transform.rotation.y = angle;
    transform.updateMatrix();
    posts.setMatrixAt(i, transform.matrix);
    transform.position.set(x + Math.sin(angle) * 0.052, base + 2.75, z + Math.cos(angle) * 0.052);
    transform.updateMatrix();
    panels.setMatrixAt(i, transform.matrix);
  });
  root.add(posts, panels);
}
