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
    const leaf = (x, y, z, radius, stretch) => new THREE.IcosahedronGeometry(radius, 1)
      .scale(1, stretch, 0.9).rotateY(x * 1.5).translate(x, y, z);
    const crown = mergeGeometries([
      leaf(0.12, 4.11, -0.12, 1.44, 1.11), leaf(0.97, 3.5, 0.45, 1.01, 1.06),
      leaf(-1.08, 3.55, -0.44, 1.06, 0.91), leaf(-0.35, 3.79, 0.84, 1.05, 0.94),
      leaf(0.43, 3.82, -1.02, 1.04, 0.93), leaf(0.44, 2.98, 0.1, 1.07, 0.78),
    ]);
    const branches = mergeGeometries([
      new THREE.CylinderGeometry(0.13, 0.24, 3.45, 8).translate(0, 1.72, 0),
      new THREE.CylinderGeometry(0.065, 0.11, 1.32, 6).rotateZ(-0.51).translate(0.33, 2.57, 0.21),
      new THREE.CylinderGeometry(0.058, 0.1, 1.4, 6).rotateZ(0.62).translate(-0.38, 2.76, -0.21),
    ]);
    scatter(branches, bark, trees);
    const leaves = scatter(crown, new THREE.MeshStandardMaterial({ roughness: 0.96 }), trees);
    const palette = ['#43603c', '#536a3b', '#526f45', '#3f593d'].map((hex) => new THREE.Color(hex));
    trees.forEach((_, i) => leaves.setColorAt(i, palette[i % palette.length]));
    trees.forEach((p) => circles.push({ x: p.x, z: p.z, r: 0.45 * (p.scale ?? 1), height: 2.6 * (p.scale ?? 1) }));
  }

  const bushes = ofKind('bush');
  if (bushes.length) {
    const hedge = mergeGeometries([
      new THREE.IcosahedronGeometry(0.75, 1).scale(1, 0.83, 0.9).translate(0, 0.61, 0),
      new THREE.IcosahedronGeometry(0.58, 1).translate(0.55, 0.5, 0.02),
      new THREE.IcosahedronGeometry(0.55, 1).translate(-0.57, 0.46, -0.05),
    ]);
    scatter(hedge, new THREE.MeshStandardMaterial({ color: '#49643c', roughness: 1 }), bushes);
    bushes.forEach((p) => circles.push({ x: p.x, z: p.z, r: 1.0, height: 1.2 * (p.scale ?? 1) }));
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

  return { circles, bulbs, pools, lamps: lampSet };
}
