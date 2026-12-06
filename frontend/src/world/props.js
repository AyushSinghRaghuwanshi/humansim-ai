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
    const crown = mergeGeometries([
      new THREE.IcosahedronGeometry(1.9, 1).translate(0, 3.6, 0),
      new THREE.IcosahedronGeometry(1.4, 1).translate(0.9, 3.1, 0.4),
      new THREE.IcosahedronGeometry(1.3, 1).translate(-0.8, 3.3, -0.5),
    ]);
    scatter(new THREE.CylinderGeometry(0.18, 0.28, 2.6, 7).translate(0, 1.3, 0), bark, trees);
    scatter(crown, new THREE.MeshStandardMaterial({ color: '#3f8a3a', roughness: 0.95, flatShading: true }), trees);
    trees.forEach((p) => circles.push({ x: p.x, z: p.z, r: 0.45 * (p.scale ?? 1), height: 2.6 * (p.scale ?? 1) }));
  }

  const bushes = ofKind('bush');
  if (bushes.length) {
    scatter(new THREE.IcosahedronGeometry(0.9, 1).scale(1.3, 0.8, 1.1).translate(0, 0.5, 0),
      new THREE.MeshStandardMaterial({ color: '#4f9a45', roughness: 1, flatShading: true }), bushes);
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
