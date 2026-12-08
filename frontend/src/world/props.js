import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as TX from './textures.js';

// Street furniture and plants. There are a few hundred of these, so each type is one
// InstancedMesh.

function palmGeometry() {
  const spine = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.25, 2.5, 0), new THREE.Vector3(0.75, 5, 0), new THREE.Vector3(1.4, 7.2, 0),
  ]);
  const trunk = new THREE.TubeGeometry(spine, 10, 0.2, 7, false);
  const uv = trunk.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 4);

  const crown = spine.getPoint(1);
  const fronds = [];
  for (let k = 0; k < 9; k++) {
    const frond = new THREE.PlaneGeometry(1.1, 3.6, 1, 6);
    const pos = frond.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const along = pos.getY(i) + 1.8;
      pos.setY(i, along);
      pos.setZ(i, -0.11 * along * along + 0.35 * along); // droop
    }
    frond.rotateX(-Math.PI / 2 + 0.15);
    frond.rotateY((k / 9) * Math.PI * 2 + (k % 2) * 0.2);
    frond.translate(crown.x, crown.y, crown.z);
    fronds.push(frond);
  }
  const leaves = mergeGeometries(fronds);
  leaves.computeVertexNormals();
  return { trunk, leaves };
}

export function buildProps(layout, root, { shadows }) {
  const groundY = layout.sidewalk_height;
  const circles = [];
  const ofKind = (kind) => layout.props.filter((p) => p.kind === kind);
  const placer = new THREE.Object3D();

  const scatter = (geometry, material, items, { castShadow = shadows } = {}) => {
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    items.forEach((p, i) => {
      placer.position.set(p.x, groundY, p.z);
      placer.rotation.set(0, p.rotation, 0);
      placer.scale.setScalar(p.scale ?? 1);
      placer.updateMatrix();
      mesh.setMatrixAt(i, placer.matrix);
    });
    mesh.castShadow = castShadow;
    root.add(mesh);
    return mesh;
  };
  const bark = new THREE.MeshStandardMaterial({ map: TX.barkTexture(), roughness: 1 });

  const palms = ofKind('palm');
  if (palms.length) {
    const { trunk, leaves } = palmGeometry();
    scatter(trunk, bark, palms);
    scatter(leaves, new THREE.MeshStandardMaterial({
      map: TX.palmFrondTexture(), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9,
    }), palms);
    palms.forEach((p) => circles.push({ x: p.x, z: p.z, r: 0.35, height: 4.8 * (p.scale ?? 1) }));
  }

  const trees = ofKind('tree');
  if (trees.length) {
    // Leafy crowns: clusters of crossed leaf cards round a few lobes, cut out with alpha so
    // light shows through gaps, rather than solid balls.
    const rand = TX.seededRandom(5521);
    const cards = [];
    const lobes = [[0.1, 4.2, -0.1, 1.5], [0.95, 3.55, 0.45, 1.1], [-1.05, 3.6, -0.4, 1.1], [-0.3, 3.85, 0.9, 1.1], [0.45, 3.85, -1.0, 1.05], [0.4, 3.0, 0.1, 1.1]];
    for (const [x, y, z, r] of lobes) {
      for (let k = 0; k < 5; k++) {
        const card = new THREE.PlaneGeometry(r * 1.7, r * 1.5);
        card.rotateY(rand() * Math.PI).rotateX((rand() - 0.5) * 0.9);
        card.translate(x + (rand() - 0.5) * r * 0.5, y + (rand() - 0.5) * r * 0.4, z + (rand() - 0.5) * r * 0.5);
        // Normals point out from the crown centre so the canopy shades like a round mass.
        const pos = card.attributes.position, nor = card.attributes.normal;
        for (let i = 0; i < pos.count; i++) {
          const n = new THREE.Vector3(pos.getX(i) - 0.1, (pos.getY(i) - 3.7) * 0.8, pos.getZ(i)).normalize();
          nor.setXYZ(i, n.x, n.y, n.z);
        }
        cards.push(card);
      }
    }
    const crown = mergeGeometries(cards);
    const branches = mergeGeometries([
      new THREE.CylinderGeometry(0.13, 0.24, 3.45, 8).translate(0, 1.72, 0),
      new THREE.CylinderGeometry(0.065, 0.11, 1.32, 6).rotateZ(-0.51).translate(0.33, 2.57, 0.21),
      new THREE.CylinderGeometry(0.058, 0.1, 1.4, 6).rotateZ(0.62).translate(-0.38, 2.76, -0.21),
    ]);
    scatter(branches, bark, trees);
    // An inner mass behind the leaf cards, so the crown reads as dense from a distance. It is
    // covered in leaves (darker, as in the shade inside a real canopy), so it never shows as a
    // smooth ball.
    const inner = mergeGeometries(lobes.map(([x, y, z, r]) => new THREE.IcosahedronGeometry(r * 0.5, 1).translate(x, y, z)));
    const innerLeaves = TX.canopyTexture().clone();
    innerLeaves.repeat.set(3, 2);
    innerLeaves.needsUpdate = true;
    scatter(inner, new THREE.MeshStandardMaterial({ map: innerLeaves, color: '#dfe8cf', roughness: 1 }), trees);
    const leaves = scatter(crown, new THREE.MeshStandardMaterial({ map: TX.foliageTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9 }), trees);
    const palette = ['#e6efd6', '#f2f0cf', '#dfeedd', '#eef2c9', '#d9e6cc', '#f4ead0'].map((hex) => new THREE.Color(hex));
    trees.forEach((_, i) => leaves.setColorAt(i, palette[i % palette.length]));
    trees.forEach((p) => circles.push({ x: p.x, z: p.z, r: 0.45 * (p.scale ?? 1), height: 2.6 * (p.scale ?? 1) }));
  }

  // Bushes and flower beds are soft: cars push through them and they flatten, then spring
  // back. Only tree trunks, walls and buildings stop a car.
  let soft = null;
  const bushes = ofKind('bush');
  if (bushes.length) {
    // A leafy shrub like the tree crowns: crossed leaf cards round three low lobes, dense enough
    // to read as foliage rather than a hollow shell or a smooth ball.
    const rand = TX.seededRandom(8807);
    const cards = [];
    const lobes = [[0, 0.62, 0, 0.72], [0.55, 0.5, 0.05, 0.55], [-0.56, 0.47, -0.05, 0.54]];
    for (const [x, y, z, r] of lobes) {
      for (let k = 0; k < 8; k++) {
        const card = new THREE.PlaneGeometry(r * 1.7, r * 1.5);
        card.rotateY(rand() * Math.PI).rotateX((rand() - 0.5) * 1.1);
        card.translate(x + (rand() - 0.5) * r * 0.4, y + (rand() - 0.5) * r * 0.35, z + (rand() - 0.5) * r * 0.4);
        const pos = card.attributes.position, nor = card.attributes.normal;
        for (let i = 0; i < pos.count; i++) {
          const n = new THREE.Vector3(pos.getX(i), (pos.getY(i) - 0.3) * 0.9, pos.getZ(i)).normalize();
          nor.setXYZ(i, n.x, n.y, n.z);
        }
        cards.push(card);
      }
    }
    const mesh = scatter(mergeGeometries(cards), new THREE.MeshStandardMaterial({
      map: TX.foliageTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.95,
    }), bushes);
    const greens = ['#b4d494', '#a3c788', '#c4d99c', '#a8c98a'].map((hex) => new THREE.Color(hex));
    bushes.forEach((_, i) => mesh.setColorAt(i, greens[i % greens.length]));
    // Clumps of small flowers on leafy stalks round some park bushes (not the ones on the street).
    const parks = (layout.blocks ?? []).filter((b) => b.kind === 'park');
    const sw = (layout.sidewalk_width ?? 0) + 0.5; // the lawn, not the pavement round it
    const inPark = (p) => parks.some((b) => p.x > b.x0 + sw && p.x < b.x1 - sw && p.z > b.z0 + sw && p.z < b.z1 - sw);
    const blooms = bushes.filter((p, i) => i % 2 === 0 && inPark(p));
    const heads = [];
    const stalks = [];
    const frand = TX.seededRandom(3301);
    for (let k = 0; k < 9; k++) {
      const a = frand() * Math.PI * 2, d = frand() * 0.22, h = 0.2 + frand() * 0.16;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      heads.push(new THREE.IcosahedronGeometry(0.045 + frand() * 0.02, 0).scale(1, 0.6, 1).translate(x, h, z));
      stalks.push(new THREE.CylinderGeometry(0.008, 0.01, h, 3).translate(x, h / 2, z));
    }
    const headGeometry = mergeGeometries(heads);
    const stalkGeometry = mergeGeometries(stalks);
    const clumps = blooms.flatMap((p, i) => Array.from({ length: 8 }, (_, k) => {
      const a = k / 8 * Math.PI * 2 + i;
      return { x: p.x + Math.cos(a) * 1.15, z: p.z + Math.sin(a) * 1.15, rotation: a * 3, scale: 0.85 + ((i + k) % 3) * 0.15 };
    }));
    const petals = clumps.length && scatter(headGeometry, new THREE.MeshStandardMaterial({ roughness: 0.8 }), clumps, { castShadow: false });
    if (clumps.length) scatter(stalkGeometry, new THREE.MeshStandardMaterial({ color: '#4d6b34', roughness: 1 }), clumps, { castShadow: false });
    const flowerColours = ['#c8324a', '#e8b93a', '#d977b8', '#f2efe6', '#7d5bc9'].map((hex) => new THREE.Color(hex));
    if (petals) clumps.forEach((_, i) => petals.setColorAt(i, flowerColours[i % flowerColours.length]));
    soft = { meshes: [mesh], items: bushes.map((p) => ({ ...p, squash: 0, lean: 0 })) };
  }

  const benches = ofKind('bench');
  if (benches.length) {
    const seat = mergeGeometries([
      new THREE.BoxGeometry(1.8, 0.06, 0.45).translate(0, 0.45, 0),
      new THREE.BoxGeometry(1.8, 0.4, 0.06).translate(0, 0.72, -0.22),
    ]);
    const legs = mergeGeometries([
      new THREE.BoxGeometry(0.06, 0.45, 0.45).translate(-0.8, 0.22, 0),
      new THREE.BoxGeometry(0.06, 0.45, 0.45).translate(0.8, 0.22, 0),
    ]);
    scatter(seat, new THREE.MeshStandardMaterial({ color: '#a8703f', roughness: 0.8 }), benches);
    scatter(legs, new THREE.MeshStandardMaterial({ color: '#2c2f33', roughness: 0.5, metalness: 0.6 }), benches);
    // A bench is long and thin, so two small circles fit it better than one big one.
    benches.forEach((p) => {
      const ax = Math.cos(p.rotation), az = -Math.sin(p.rotation);
      circles.push({ x: p.x + ax * 0.5, z: p.z + az * 0.5, r: 0.45, height: 0.95 });
      circles.push({ x: p.x - ax * 0.5, z: p.z - az * 0.5, r: 0.45, height: 0.95 });
    });
  }

  let bulbs = null;
  let pools = null;
  let lampSet = null;
  const lamps = ofKind('streetlight');
  if (lamps.length) {
    const post = mergeGeometries([
      new THREE.CylinderGeometry(0.07, 0.11, 5.6, 8).translate(0, 2.8, 0),
      new THREE.BoxGeometry(0.08, 0.08, 1.4).translate(0, 5.5, 0.65),
      new THREE.CylinderGeometry(0.16, 0.16, 0.25, 8).translate(0, 0.12, 0),
    ]);
    const postMaterial = new THREE.MeshStandardMaterial({ color: '#30353b', roughness: 0.5, metalness: 0.7 });
    const postMesh = scatter(post, postMaterial, lamps);
    bulbs = new THREE.MeshStandardMaterial({ color: '#fff4dc', emissive: '#ffd28a', emissiveIntensity: 0 });
    const bulbMesh = scatter(new THREE.BoxGeometry(0.4, 0.12, 0.6).translate(0, 5.42, 1.25), bulbs, lamps, { castShadow: false });
    // Fake light: a soft additive splash on the pavement instead of hundreds of real lights.
    pools = new THREE.MeshBasicMaterial({
      map: TX.lightPoolTexture(), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const splash = new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2).translate(0, 0.03, 1.25);
    const poolMesh = scatter(splash, pools, lamps, { castShadow: false });
    poolMesh.renderOrder = 2;
    const lampCircles = lamps.map((p) => ({ x: p.x, z: p.z, r: 0.2, height: 5.6 * (p.scale ?? 1), kind: 'lamp' }));
    circles.push(...lampCircles);
    // Lamp posts can be knocked down by cars (world/impacts.js).
    lampSet = { items: lamps, circles: lampCircles, meshes: [postMesh, bulbMesh, poolMesh], geometry: post, material: postMaterial };
  }

  // Cars and runners flatten soft plants they pass through.
  const bent = new Set();
  const updatePlants = (dt, movers) => {
    if (!soft) return;
    let changed = false;
    for (const m of movers) {
      for (const p of soft.items) {
        const dx = p.x - m.x, dz = p.z - m.z;
        if (dx * dx + dz * dz > 2.4 * 2.4) continue;
        const hit = Math.min(1, m.speed / 6);
        if (hit > p.squash) {
          p.squash = hit;
          p.lean = Math.atan2(dx, dz);
          bent.add(p);
        }
      }
    }
    for (const p of bent) {
      p.squash = Math.max(0, p.squash - dt * 0.12);
      const s = p.scale ?? 1;
      placer.position.set(p.x, groundY, p.z);
      placer.rotation.set(Math.sin(p.lean) * 0.5 * p.squash, p.rotation, Math.cos(p.lean) * 0.5 * p.squash);
      placer.scale.set(s * (1 + 0.25 * p.squash), s * (1 - 0.7 * p.squash), s * (1 + 0.25 * p.squash));
      placer.updateMatrix();
      for (const m of soft.meshes) m.setMatrixAt(soft.items.indexOf(p), placer.matrix);
      if (p.squash === 0) bent.delete(p);
      changed = true;
    }
    if (changed) for (const m of soft.meshes) m.instanceMatrix.needsUpdate = true;
  };

  return { circles, bulbs, pools, lamps: lampSet, updatePlants };
}
