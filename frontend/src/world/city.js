import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as TX from './textures.js';
import { buildBuildings } from './buildings.js';
import { buildProps } from './props.js';
import { addScenery, loopJump } from './scenery.js';
import { addDowntown } from './downtown.js';

// Turns city_layout.json (written by scripts/export_city.py) into a scene.

function flatPlane(w, d, material, x, y, z, tile = null) {
  const g = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
  if (tile) {
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / tile, (uv.getY(i) * d) / tile);
  }
  const mesh = new THREE.Mesh(g, material);
  mesh.position.set(x, y, z);
  mesh.receiveShadow = true;
  return mesh;
}

// Broad patches of lusher, darker and drier grass across a lawn, as vertex colours tinting the
// tiled texture, so a big lawn is not one flat repeating green. Positions are world metres.
function mottle(geometry) {
  const pos = geometry.attributes.position;
  const colours = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const n = 0.5 * Math.sin(x * 0.071 + z * 0.032) + 0.3 * Math.sin(x * 0.019 - z * 0.113 + 1.3)
      + 0.2 * Math.sin((x + z) * 0.23 + 0.7);
    const dry = Math.max(0, n), lush = Math.max(0, -n);
    colours.set([1 + 0.14 * dry - 0.12 * lush, 1 - 0.03 * dry - 0.05 * lush, 1 - 0.3 * dry - 0.1 * lush], i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return geometry;
}

// A lawn plane in world metres: subdivided every few metres so the mottling has vertices to
// vary across, with UVs in units of `tile` metres.
function lawnGeometry(w, d, cx, y, cz, tile) {
  const g = new THREE.PlaneGeometry(w, d, Math.max(1, Math.ceil(w / 3)), Math.max(1, Math.ceil(d / 3))).rotateX(-Math.PI / 2);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / tile, (uv.getY(i) * d) / tile);
  return mottle(g.translate(cx, y, cz));
}

function grassMaterial() {
  // Lawns lie a few millimetres above the paving slab under them; the polygon offset keeps the
  // slab from flickering through in jagged steps when seen from far away.
  return new THREE.MeshStandardMaterial({
    map: TX.grassTexture(), color: '#a3ad8c', roughness: 1, vertexColors: true,
    polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -6,
  });
}

// Short tufts of blades standing up from park lawns (crossed cards, lit like the ground), kept
// off the paths, so the grass has some height near the camera.
function grassTufts(parks, root) {
  const rand = TX.seededRandom(6043);
  const spots = [];
  for (const { x0, x1, z0, z1, cx, cz, y, paths } of parks) {
    const count = Math.min(1600, Math.round((x1 - x0) * (z1 - z0) * 0.3));
    for (let i = 0; i < count; i++) {
      const x = x0 + rand() * (x1 - x0), z = z0 + rand() * (z1 - z0);
      if (paths) {
        const r = Math.hypot(x - cx, z - cz);
        if (Math.abs(x - cx) < 1.6 || Math.abs(z - cz) < 1.6 || r < 10.2 || Math.abs(r - 11.2) < 0.9) continue;
      }
      spots.push({ x, y, z, a: rand() * Math.PI, s: 0.7 + rand() * 0.7, c: 0.8 + rand() * 0.35 });
    }
  }
  spots.length = Math.min(spots.length, 6000);
  if (!spots.length) return;
  const cards = [0, Math.PI / 2].map((a) => new THREE.PlaneGeometry(0.42, 0.3).translate(0, 0.15, 0).rotateY(a));
  const tuft = mergeGeometries(cards);
  const nor = tuft.attributes.normal;
  for (let i = 0; i < nor.count; i++) nor.setXYZ(i, 0, 1, 0);
  const mesh = new THREE.InstancedMesh(tuft, new THREE.MeshStandardMaterial({
    map: TX.grassTuftTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1, color: '#c4cba8',
  }), spots.length);
  const placer = new THREE.Object3D();
  const tint = new THREE.Color();
  spots.forEach((p, i) => {
    placer.position.set(p.x, p.y, p.z);
    placer.rotation.set(0, p.a, 0);
    placer.scale.set(p.s, p.s * p.c, p.s);
    placer.updateMatrix();
    mesh.setMatrixAt(i, placer.matrix);
    mesh.setColorAt(i, tint.setRGB(p.c, p.c, p.c * 0.92));
  });
  mesh.receiveShadow = true;
  root.add(mesh);
}

// A round bed of soil planted with small mixed flowers, circling the middle of a park.
function flowerBed(root, cx, y, cz) {
  const soil = new THREE.Mesh(
    new THREE.RingGeometry(10.5, 11.9, 64).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#4a3a2c', roughness: 1 }),
  );
  soil.position.set(cx, y + 0.02, cz);
  soil.receiveShadow = true;
  root.add(soil);
  const rand = TX.seededRandom(2203 + Math.round(cx * 7 + cz));
  const spots = [];
  for (let i = 0; i < 520; i++) {
    const a = rand() * Math.PI * 2, r = 10.6 + rand() * 1.2;
    spots.push({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r, h: 0.16 + rand() * 0.18, c: Math.floor(rand() * 5) });
  }
  const placer = new THREE.Object3D();
  const leaves = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.13, 0).scale(1, 0.7, 1),
    new THREE.MeshStandardMaterial({ color: '#3f6330', roughness: 1 }), spots.length);
  const heads = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.05, 0).scale(1, 0.6, 1),
    new THREE.MeshStandardMaterial({ roughness: 0.8 }), spots.length);
  const colours = ['#c8324a', '#e8b93a', '#d977b8', '#f2efe6', '#7d5bc9'].map((hex) => new THREE.Color(hex));
  spots.forEach((p, i) => {
    placer.position.set(p.x, y + 0.08, p.z);
    placer.rotation.set(0, i, 0);
    placer.scale.setScalar(1);
    placer.updateMatrix();
    leaves.setMatrixAt(i, placer.matrix);
    placer.position.y = y + p.h;
    placer.updateMatrix();
    heads.setMatrixAt(i, placer.matrix);
    heads.setColorAt(i, colours[p.c]);
  });
  leaves.receiveShadow = heads.receiveShadow = true;
  root.add(leaves, heads);
}

// Box with UVs in metres, so the paving tiles are the same size on every block.
function tiledBox(w, h, d, tile) {
  const g = new THREE.BoxGeometry(w, h, d);
  const faceSize = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const [fw, fh] = faceSize[Math.floor(i / 4)];
    uv.setXY(i, (uv.getX(i) * fw) / tile, (uv.getY(i) * fh) / tile);
  }
  return g;
}

function decal(texture) {
  return new THREE.MeshStandardMaterial({
    map: texture, transparent: true, roughness: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  });
}

function addGround(layout, root) {
  const half = layout.half_extent;
  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial(layout.theme === 'british'
      ? { color: '#727e57', roughness: 1 }
      : { color: '#1f7fa6', roughness: 0.15, metalness: 0.1 }),
  );
  sea.position.y = -0.4;
  root.add(sea);
  const sand = new THREE.MeshStandardMaterial({
    map: layout.theme === 'british' ? TX.grassTexture() : TX.sandTexture(), roughness: 1,
  });
  root.add(flatPlane(half * 2, half * 2, sand, 0, -0.02, 0, 6));
  if (layout.source) {
    root.add(flatPlane(half * 2, half * 2, TX.photoMaterial('concrete_pavement', { tile: 3 }), 0, 0, 0, 1));
    return;
  }
  const asphalt = TX.photoMaterial('asphalt_02', { tile: 5, color: '#c9c9c9' });
  root.add(flatPlane(half * 2, half * 2, asphalt, 0, 0, 0, 1));
}

function addMappedStreets(layout, root) {
  const positions = [], uvs = [], faces = [];
  for (const road of layout.roads) {
    const points = road.path ?? [];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      const dx = b.x - a.x, dz = b.z - a.z;
      const length = Math.hypot(dx, dz);
      if (!length) continue;
      const xw = -dz * road.width / (2 * length), zw = dx * road.width / (2 * length);
      const offset = positions.length / 3;
      positions.push(a.x - xw, 0.012, a.z - zw, a.x + xw, 0.012, a.z + zw,
        b.x - xw, 0.012, b.z - zw, b.x + xw, 0.012, b.z + zw);
      uvs.push(0, 0, road.width, 0, 0, length, road.width, length);
      faces.push(offset, offset + 1, offset + 2, offset + 1, offset + 3, offset + 2);
    }
  }
  const paths = new THREE.BufferGeometry();
  paths.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  paths.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  paths.setIndex(faces);
  paths.computeVertexNormals();
  const mesh = new THREE.Mesh(paths, TX.photoMaterial('asphalt_02', { tile: 5, color: '#c9c9c9' }));
  mesh.receiveShadow = true;
  root.add(mesh);
  const lawns = layout.blocks.map((park) => lawnGeometry(park.x1 - park.x0, park.z1 - park.z0,
    (park.x0 + park.x1) / 2, 0.005, (park.z0 + park.z1) / 2, 5));
  if (lawns.length) {
    const lawnMesh = new THREE.Mesh(mergeGeometries(lawns), grassMaterial());
    lawnMesh.receiveShadow = true;
    root.add(lawnMesh);
  }
  grassTufts(layout.blocks.map((b) => ({ ...b, cx: (b.x0 + b.x1) / 2, cz: (b.z0 + b.z1) / 2, y: 0.005 })), root);
}

function addRoadMarkings(layout, root) {
  const half = layout.half_extent;
  const halfRoad = layout.road_width / 2;
  const centres = layout.roads.filter((r) => r.axis === 'z').map((r) => r.center).sort((a, b) => a - b);

  // Stretches of road between junctions; the centre line stops at each junction.
  const stretches = [];
  let from = -half;
  for (const c of centres) {
    stretches.push([from, c - halfRoad]);
    from = c + halfRoad;
  }
  stretches.push([from, half]);

  const british = layout.theme === 'british';
  const lines = [];
  const edges = [];
  const drains = [];
  const covers = [];
  const patches = [];
  const rand = TX.seededRandom(4409);
  const flat = (w, l, axis, x, z, y) => {
    const g = new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2);
    if (axis === 'x') g.rotateY(Math.PI / 2);
    return g.translate(x, y, z);
  };
  for (const road of layout.roads) {
    for (const [a, b] of stretches) {
      const len = b - a;
      const g = new THREE.PlaneGeometry(0.3, len).rotateX(-Math.PI / 2);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setY(i, (uv.getY(i) * len) / 6);
      if (road.axis === 'x') g.rotateY(Math.PI / 2);
      const mid = (a + b) / 2;
      g.translate(road.axis === 'z' ? road.center : mid, 0.012, road.axis === 'z' ? mid : road.center);
      lines.push(g);
      if (len < 6) continue;
      // Manhole covers in the lanes and patches of newer tarmac, so the road is not one even sheet.
      const at = (across, along) => (road.axis === 'z' ? [road.center + across, along] : [along, road.center + across]);
      for (let along = a + 9 + rand() * 10; along < b - 6; along += 22 + rand() * 26) {
        const [x, z] = at((rand() < 0.5 ? -1 : 1) * road.width * (0.18 + rand() * 0.1), along);
        covers.push(flat(0.72, 0.72, road.axis, x, z, 0.0115));
      }
      for (let along = a + 6 + rand() * 20; along < b - 8; along += 30 + rand() * 45) {
        const w = 1.2 + rand() * 2.2, l = 1.5 + rand() * 4;
        const [x, z] = at((rand() - 0.5) * (road.width - w - 1.5), along);
        patches.push(flat(w, l, road.axis, x, z, 0.0105));
      }
      // British roads keep the edge line back from the zebra zig-zags.
      const clear = british ? 12 : 2;
      if (len <= clear * 2 + 2) continue;
      for (const side of [-1, 1]) {
        const shoulder = road.center + side * (road.width / 2 - 0.47);
        const stripe = new THREE.PlaneGeometry(0.075, len - clear * 2).rotateX(-Math.PI / 2);
        if (road.axis === 'x') stripe.rotateY(Math.PI / 2);
        stripe.translate(road.axis === 'z' ? shoulder : mid, 0.013, road.axis === 'z' ? mid : shoulder);
        edges.push(stripe);
        const gutter = road.center + side * (road.width / 2 - 0.19);
        for (let along = a + 7; along < b - 4; along += 37) {
          const grate = new THREE.PlaneGeometry(0.33, 0.64).rotateX(-Math.PI / 2);
          if (road.axis === 'x') grate.rotateY(Math.PI / 2);
          grate.translate(road.axis === 'z' ? gutter : along, 0.015, road.axis === 'z' ? along : gutter);
          drains.push(grate);
        }
      }
    }
  }

  const zebras = [];
  const zigzags = [];
  for (const cx of centres) {
    for (const cz of centres) {
      for (const [dx, dz] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const g = new THREE.PlaneGeometry(layout.road_width, 2.6).rotateX(-Math.PI / 2);
        if (dx) g.rotateY(Math.PI / 2);
        const off = halfRoad + 1.5;
        g.translate(cx + dx * off, 0.013, cz + dz * off);
        zebras.push(g);
        const stopWidth = (layout.road_width - 0.55) / 2;
        const stop = new THREE.PlaneGeometry(stopWidth, 0.22).rotateX(-Math.PI / 2);
        if (dx) stop.rotateY(Math.PI / 2);
        const before = halfRoad + 3.5;
        stop.translate(cx + dx * before + dz * stopWidth / 2, 0.014, cz + dz * before - dx * stopWidth / 2);
        edges.push(stop);
        if (british) {
          // Zig-zags along both kerbs on the approach to the crossing.
          const middle = halfRoad + 3.2 + 4;
          for (const side of [-1, 1]) {
            const lateral = side * (halfRoad - 0.5);
            zigzags.push(flat(0.32, 8, dx ? 'x' : 'z', cx + dx * middle + dz * lateral, cz + dz * middle + dx * lateral, 0.0135));
          }
        }
      }
    }
  }
  if (patches.length) root.add(new THREE.Mesh(mergeGeometries(patches), decal(TX.roadPatchTexture())));
  if (covers.length) root.add(new THREE.Mesh(mergeGeometries(covers), decal(TX.manholeTexture())));
  root.add(new THREE.Mesh(mergeGeometries(lines), decal(TX.roadMarkingTexture(british ? '#f0efe8' : '#f2d35b'))));
  if (zigzags.length) root.add(new THREE.Mesh(mergeGeometries(zigzags), decal(TX.zigzagTexture())));
  root.add(new THREE.Mesh(mergeGeometries(zebras), decal(TX.crosswalkTexture())));
  if (edges.length) root.add(new THREE.Mesh(mergeGeometries(edges), new THREE.MeshStandardMaterial({ color: '#bcb9aa', roughness: 0.88 })));
  if (drains.length) root.add(new THREE.Mesh(mergeGeometries(drains), decal(TX.drainTexture())));
}

function addBlocks(layout, root) {
  const kerbHeight = layout.sidewalk_height;
  const sw = layout.sidewalk_width;
  const paving = TX.photoMaterial('concrete_pavement', { tile: 3 });
  const parks = [];

  // A bigger town has dozens of blocks, so all slabs go in one mesh and all lawns in another.
  const slabs = [];
  const lawns = [];
  let parkPaving = null;
  const kerbs = [];
  for (const blk of layout.blocks) {
    const w = blk.x1 - blk.x0, d = blk.z1 - blk.z0;
    const cx = (blk.x0 + blk.x1) / 2, cz = (blk.z0 + blk.z1) / 2;
    slabs.push(tiledBox(w, kerbHeight, d, 1).translate(cx, kerbHeight / 2, cz));
    for (const side of [-1, 1]) {
      kerbs.push(tiledBox(w, 0.06, 0.17, 0.7).translate(cx, kerbHeight - 0.025, cz + side * (d / 2 - 0.09)));
      kerbs.push(tiledBox(0.17, 0.06, d - 0.34, 0.7).translate(cx + side * (w / 2 - 0.09), kerbHeight - 0.025, cz));
    }
    lawns.push(lawnGeometry(w - sw * 2, d - sw * 2, cx, kerbHeight + 0.005, cz, 5));

    if (blk.kind === 'park') {
      parks.push({ x0: blk.x0 + sw, x1: blk.x1 - sw, z0: blk.z0 + sw, z1: blk.z1 - sw, cx, cz, y: kerbHeight + 0.005, paths: true });
      const paths = [
        new THREE.PlaneGeometry(2.4, d - sw * 2).rotateX(-Math.PI / 2),
        new THREE.PlaneGeometry(w - sw * 2, 2.4).rotateX(-Math.PI / 2),
        new THREE.CircleGeometry(9.5, 40).rotateX(-Math.PI / 2),
      ];
      for (const g of paths) {
        const uv = g.attributes.uv, pos = g.attributes.position;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i), pos.getZ(i)); // metres
      }
      // Drawn in front of the lawn (which is itself pulled in front of the slab, see grassMaterial).
      parkPaving ??= paving.clone();
      Object.assign(parkPaving, { polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -12 });
      const walkways = new THREE.Mesh(mergeGeometries(paths), parkPaving);
      walkways.position.set(cx, kerbHeight + 0.012, cz);
      walkways.receiveShadow = true;
      root.add(walkways);
      flowerBed(root, cx, kerbHeight, cz);
    }
  }
  const slabMesh = new THREE.Mesh(mergeGeometries(slabs), paving);
  slabMesh.receiveShadow = true;
  root.add(slabMesh);
  const kerbMesh = new THREE.Mesh(mergeGeometries(kerbs), TX.photoMaterial('concrete_pavement', { tile: 1, color: '#a8a397' }));
  kerbMesh.receiveShadow = true;
  root.add(kerbMesh);
  const lawnMesh = new THREE.Mesh(mergeGeometries(lawns), grassMaterial());
  lawnMesh.receiveShadow = true;
  root.add(lawnMesh);
  grassTufts(parks, root);
}

export function buildCity(layout, scene, quality) {
  const root = new THREE.Group();
  root.name = 'city';
  scene.add(root);

  addGround(layout, root);
  const scenery = addScenery(layout, root, quality);
  if (layout.source) addMappedStreets(layout, root);
  else {
    addRoadMarkings(layout, root);
    addBlocks(layout, root);
  }
  const buildings = buildBuildings(layout, root, quality);
  const downtown = addDowntown(layout, root, quality, scenery);
  const props = buildProps(layout, root, quality);

  const kerbHeight = layout.sidewalk_height;
  const roadHeightAt = (x, z) => Math.max(Math.abs(x), Math.abs(z)) > layout.half_extent ? scenery.heightAt(x, z) : 0;
  const heightAt = (x, z) => {
    for (const b of layout.blocks) if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) return kerbHeight;
    return roadHeightAt(x, z);
  };

  return {
    root,
    heightAt,
    roadHeightAt,
    roads: scenery.roads,
    updateVisualDetail: buildings.updateDetail,
    nightMaterials: buildings.nightMaterials.concat(downtown.nightMaterials),
    tunnels: scenery.tunnels,
    hospital: scenery.hospital,
    // Past the middle of a loop tunnel: how far to move to the middle of its partner.
    loopJump: (x, z) => loopJump(scenery.tunnels, x, z),
    loopGlow: scenery.loop?.glow ?? null,
    cameraBlockers: buildings.blockers.concat(scenery.blockers, props.circles.map(({ x, z, r, height }) => new THREE.Box3(
      new THREE.Vector3(x - r, 0, z - r),
      new THREE.Vector3(x + r, kerbHeight + height, z + r),
    ))),
    colliders: { boxes: buildings.boxes, circles: props.circles },
    playerColliders: { boxes: buildings.boxes.concat(scenery.colliders.boxes), circles: props.circles.concat(scenery.colliders.circles) },
    bulbMaterial: props.bulbs,
    poolMaterial: props.pools,
    lamps: props.lamps,
    updatePlants: props.updatePlants,
  };
}
