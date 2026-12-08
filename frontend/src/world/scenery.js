import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { seededRandom } from './random.js';
import { photoMaterial, canopyTexture } from './textures.js';
import { townRingRoad } from './ringRoad.js';
import { addHospital, hospitalSite } from './hospital.js';

export function addScenery(layout, root, quality) {
  const half = layout.half_extent;
  const coast = layout.theme !== 'british';
  const roads = townRingRoad(layout);
  const rand = seededRandom(84013);
  const reach = 340;
  const hillside = (x, z) => {
    const outside = Math.max(Math.abs(x), Math.abs(z)) - half;
    const fade = THREE.MathUtils.smoothstep(outside, 27, 113);
    const hills = 6 + 4 * Math.sin(x * 0.015 + z * 0.009) + 5 * Math.cos(z * 0.034 - x * 0.013);
    const shore = coast ? THREE.MathUtils.smoothstep(z - half, 57, 118 + 22 * Math.cos(x * 0.024)) : 0;
    return -0.027 + fade * (hills * (1 - shore) - 5 * shore);
  };
  const tunnels = townTunnels(layout, roads, hillside);
  const hospital = hospitalSite(roads);
  hospital.level = hillside(hospital.x, hospital.z);
  // The outbound roads run level through the hills to their tunnels.
  const elevation = (x, z) => {
    let h = hillside(x, z);
    for (const t of tunnels) {
      const along = t.axis === 'z' ? z : x, cross = t.axis === 'z' ? x : z;
      if (Math.sign(along) !== t.side || Math.abs(along) < roads.edge - 4) continue;
      const k = THREE.MathUtils.smoothstep(Math.abs(cross - t.cross), 24, 52);
      h = t.level + (h - t.level) * k;
    }
    const k = THREE.MathUtils.smoothstep(Math.hypot(x - hospital.x, z - hospital.z), 56, 85);
    return hospital.level + (h - hospital.level) * k;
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
  for (const t of tunnels) {
    const pointAt = (d) => {
      const along = t.side * (roads.edge + d);
      return t.axis === 'z' ? { x: t.cross, z: along } : { x: along, z: t.cross };
    };
    const end = t.far - roads.edge;
    for (let d = 0; d < end; d += 2) strip(roadPoints, pointAt, d, Math.min(d + 2, end), t.width, 0.08);
    for (let d = 8; d < end - 4; d += 7) strip(pale, pointAt, d + 0.6, d + 3.4, 0.12, 0.12);
    for (let d = 8; d < end; d += 2) for (const s of [-1, 1]) strip(pale, pointAt, d, Math.min(d + 2, end), 0.09, 0.12, s * (t.width / 2 - 0.28));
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
        || Math.hypot(x - hospital.x, z - hospital.z) < 70
        || tunnels.some((t) => {
          const along = t.axis === 'z' ? z : x, cross = t.axis === 'z' ? x : z;
          return Math.sign(along) === t.side && Math.abs(along) < t.far + 12 && Math.abs(cross - t.cross) < 40;
        })
        || roads.links.some((road) => {
        const d = road.axis === 'z' ? z : x;
        const cross = road.axis === 'z' ? x : z;
        return Math.sign(d) === road.side && Math.abs(d) < roads.edge + 13 && Math.abs(cross - road.across) < 18;
      })) continue;
      trees.push({ x, y, z, height: 3.2 + rand() * 8, yaw: rand() * Math.PI });
    }
  }
  const trunks = batch(new THREE.CylinderGeometry(0.6, 1, 1, 5), trees.length);
  // Crowns: a lumpy cluster of leaf-covered lobes, so the hillside trees read as foliage
  // rather than smooth green balls. Three low-poly lobes (240 triangles) keep hundreds of
  // distant trees cheap to draw.
  const lobes = [[0, 0.12, 0, 0.8], [0.5, -0.15, 0.22, 0.62], [-0.45, -0.12, -0.3, 0.64]];
  const crownShape = mergeGeometries(lobes.map(([lx, ly, lz, r]) => new THREE.IcosahedronGeometry(r, 1).translate(lx, ly, lz)));
  const crowns = batch(crownShape, trees.length);
  const leafMap = canopyTexture().clone();
  leafMap.repeat.set(4, 2);
  leafMap.needsUpdate = true;
  crowns.material = new THREE.MeshStandardMaterial({ map: leafMap, roughness: 1 });
  trees.forEach(({ x, y, z, height, yaw }, i) => {
    place(trunks, i, x, y + height * 0.24, z, 0.19, height * 0.56, 0.19, yaw, '#61533f');
    place(crowns, i, x, y + height * 0.72, z, height * 0.4, height * 0.46, height * 0.4, yaw,
      ['#c9d9b4', '#d8e2bc', '#e4e6c2', '#bccfa8'][i % 4]);
  });
  addRingSigns(roads.links, root, surface);
  const loop = addTunnels(tunnels, root, boxes, blockers);
  const hospitalBuilt = addHospital(roads, root, surface, quality);
  boxes.push(...hospitalBuilt.boxes);

  const heightAt = (x, z) => Math.max(-0.4, surface(x, z) + 0.08);
  return {
    roads, heightAt, surface, blockers, tunnels, loop, hospital: hospitalBuilt.site,
    colliders: { boxes, circles: trees.map(({ x, z }) => ({ x, z, r: 0.24 })) },
  };
}

const TUNNEL_FROM_RING = 42; // metres from the ring to the tunnel mouth
const TUNNEL_LENGTH = 64;

// Pair every outbound road with one leaving the opposite side of town. Each continues past
// the ring into a tunnel; half way through, the driver is carried to the middle of its
// partner's tunnel, still facing the same way, and comes out heading back into town.
export function townTunnels(layout, roads, hillside) {
  const coast = layout.theme !== 'british' && !layout.source;
  const links = roads.links.filter((l) => !(coast && l.axis === 'z')).map((l) => ({
    axis: l.axis, side: l.side, width: l.width,
    cross: l.axis === 'z' ? l.junction.x : l.junction.z,
  }));
  const used = new Set();
  const pairs = [];
  for (const a of links) {
    if (a.side !== 1 || used.has(a)) continue;
    let best = null;
    for (const b of links) {
      if (b.side !== -1 || b.axis !== a.axis || used.has(b)) continue;
      if (!best || Math.abs(b.cross - a.cross) < Math.abs(best.cross - a.cross)) best = b;
    }
    if (!best || Math.abs(best.cross - a.cross) > 220) continue;
    used.add(a).add(best);
    pairs.push([a, best]);
  }
  const mouth = roads.edge + TUNNEL_FROM_RING;
  const out = [];
  for (const pair of pairs) {
    const width = Math.max(7.5, Math.min(9, Math.max(pair[0].width, pair[1].width)));
    const level = Math.max(...pair.map((t) => {
      const along = t.side * roads.edge;
      return hillside(t.axis === 'z' ? t.cross : along, t.axis === 'z' ? along : t.cross);
    }));
    const made = pair.map((t) => ({ ...t, width, level, mouth, far: mouth + TUNNEL_LENGTH, wrap: mouth + TUNNEL_LENGTH / 2 }));
    made[0].partner = made[1];
    made[1].partner = made[0];
    out.push(...made);
  }
  return out;
}

// World position offset when (x, z) has passed the middle of a tunnel, or null.
export function loopJump(tunnels, x, z) {
  for (const t of tunnels) {
    const along = t.axis === 'z' ? z : x, cross = t.axis === 'z' ? x : z;
    if (along * t.side < t.wrap || Math.abs(cross - t.cross) > t.width / 2 + 2) continue;
    const dAlong = -t.side * 2 * t.wrap, dCross = t.partner.cross - t.cross;
    return t.axis === 'z' ? { dx: dCross, dz: dAlong } : { dx: dAlong, dz: dCross };
  }
  return null;
}

function addTunnels(tunnels, root, boxes, blockers) {
  if (!tunnels.length) return null;
  const hole = 5.6, clear = 6.4, top = 15, foot = 46;
  const shape = new THREE.Shape().moveTo(-foot, -0.5);
  for (let i = 0; i <= 16; i++) {
    const u = i / 16 * 2 - 1;
    shape.lineTo(u * foot, -0.5 + (top + 0.5) * Math.cos(u * Math.PI / 2) ** 1.4);
  }
  shape.closePath();
  shape.holes.push(new THREE.Path().moveTo(-hole, -0.5).lineTo(-hole, clear).lineTo(hole, clear).lineTo(hole, -0.5).closePath());
  // Split the extrusion into its end faces (stone headwalls) and its sides (grassy banks).
  const extruded = new THREE.ExtrudeGeometry(shape, { depth: TUNNEL_LENGTH, bevelEnabled: false });
  const [caps, banks] = extruded.groups.map(({ start, count }) => {
    const g = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(extruded.attributes)) {
      g.setAttribute(name, new THREE.BufferAttribute(attr.array.slice(start * attr.itemSize, (start + count) * attr.itemSize), attr.itemSize));
    }
    return g;
  });
  const lining = mergeLining(hole, clear);
  const lights = [];
  for (let d = 3; d < TUNNEL_LENGTH; d += 6) {
    lights.push(new THREE.BoxGeometry(0.5, 0.12, 1.6).translate(0, clear - 0.1, d));
  }
  const lamps = mergeGeometries(lights);
  const portal = mergeGeometries([
    new THREE.BoxGeometry(hole * 2 + 3, 1.6, 1.2).translate(0, clear + 0.8, -0.6),
    new THREE.BoxGeometry(1.5, clear + 1.6, 1.2).translate(-hole - 0.75, (clear + 1.6) / 2 - 0.5, -0.6),
    new THREE.BoxGeometry(1.5, clear + 1.6, 1.2).translate(hole + 0.75, (clear + 1.6) / 2 - 0.5, -0.6),
  ]);
  const end = new THREE.PlaneGeometry(hole * 2, clear + 0.5).translate(0, clear / 2 - 0.25, TUNNEL_LENGTH - 0.3).rotateY(0);
  const parts = { caps: [], banks: [], lining: [], lamps: [], portal: [], end: [] };
  for (const t of tunnels) {
    const start = t.side * t.mouth;
    const m = new THREE.Matrix4();
    // Local +z runs away from town along the road.
    if (t.axis === 'z') m.makeRotationY(t.side > 0 ? 0 : Math.PI).setPosition(t.cross, t.level, start);
    else m.makeRotationY(t.side > 0 ? Math.PI / 2 : -Math.PI / 2).setPosition(start, t.level, t.cross);
    parts.caps.push(caps.clone().applyMatrix4(m));
    parts.banks.push(banks.clone().applyMatrix4(m));
    parts.lining.push(lining.clone().applyMatrix4(m));
    parts.lamps.push(lamps.clone().applyMatrix4(m));
    parts.portal.push(portal.clone().applyMatrix4(m));
    parts.end.push(end.clone().rotateY(Math.PI).translate(0, 0, 2 * (TUNNEL_LENGTH - 0.3)).applyMatrix4(m));
    for (const s of [-1, 1]) {
      const c0 = t.cross + s * (hole + 0.2), c1 = t.cross + s * foot * 0.7;
      const a0 = t.mouth, a1 = t.far + 2;
      const [x0, x1, z0, z1] = t.axis === 'z'
        ? [Math.min(c0, c1), Math.max(c0, c1), Math.min(t.side * a0, t.side * a1), Math.max(t.side * a0, t.side * a1)]
        : [Math.min(t.side * a0, t.side * a1), Math.max(t.side * a0, t.side * a1), Math.min(c0, c1), Math.max(c0, c1)];
      boxes.push({ x0, x1, z0, z1 });
      blockers.push(new THREE.Box3(new THREE.Vector3(x0, t.level - 1, z0), new THREE.Vector3(x1, t.level + top, z1)));
    }
    // The ceiling keeps the camera inside the tunnel.
    const [x0, x1, z0, z1] = t.axis === 'z'
      ? [t.cross - hole, t.cross + hole, Math.min(t.side * t.mouth, t.side * t.far), Math.max(t.side * t.mouth, t.side * t.far)]
      : [Math.min(t.side * t.mouth, t.side * t.far), Math.max(t.side * t.mouth, t.side * t.far), t.cross - hole, t.cross + hole];
    blockers.push(new THREE.Box3(new THREE.Vector3(x0, t.level + clear, z0), new THREE.Vector3(x1, t.level + top, z1)));
  }
  const grass = new THREE.MeshStandardMaterial({ color: '#64843f', roughness: 1 });
  const stone = new THREE.MeshStandardMaterial({ color: '#b9b2a4', roughness: 0.9 });
  const moundMesh = new THREE.Mesh(mergeGeometries(parts.banks), grass);
  moundMesh.receiveShadow = true;
  const headwalls = new THREE.Mesh(mergeGeometries(parts.caps), new THREE.MeshStandardMaterial({ color: '#5f7f45', roughness: 1 }));
  const liningMesh = new THREE.Mesh(mergeGeometries(parts.lining), new THREE.MeshStandardMaterial({ color: '#4f5357', roughness: 0.85 }));
  const lampMesh = new THREE.Mesh(mergeGeometries(parts.lamps), new THREE.MeshBasicMaterial({ color: '#ffe2a6' }));
  const portalMesh = new THREE.Mesh(mergeGeometries(parts.portal), stone);
  // Daylight at the far end: the same brightness as the real mouth of the partner tunnel.
  const glow = new THREE.MeshBasicMaterial({ color: '#dfe8ef', fog: false });
  const endMesh = new THREE.Mesh(mergeGeometries(parts.end), glow);
  moundMesh.name = 'Loop tunnels';
  root.add(moundMesh, headwalls, liningMesh, lampMesh, portalMesh, endMesh);
  return { glow };
}

// Walls and ceiling of the tunnel bore, facing inwards.
function mergeLining(hole, clear) {
  const L = TUNNEL_LENGTH;
  const left = new THREE.PlaneGeometry(L, clear).rotateY(Math.PI / 2).translate(-hole + 0.05, clear / 2 - 0.4, L / 2);
  const right = new THREE.PlaneGeometry(L, clear).rotateY(-Math.PI / 2).translate(hole - 0.05, clear / 2 - 0.4, L / 2);
  const roof = new THREE.PlaneGeometry(hole * 2, L).rotateX(Math.PI / 2).translate(0, clear - 0.05, L / 2);
  const kerbs = [-1, 1].map((s) => new THREE.BoxGeometry(0.7, 0.25, L).translate(s * (hole - 0.35), 0.1, L / 2).toNonIndexed());
  return mergeGeometries([left, right, roof].map((g) => g.toNonIndexed()).concat(kerbs));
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
