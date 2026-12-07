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
  const grass = new THREE.MeshStandardMaterial({ map: TX.grassTexture(), color: '#93a57e', roughness: 1 });
  for (const park of layout.blocks) {
    root.add(flatPlane(park.x1 - park.x0, park.z1 - park.z0, grass,
      (park.x0 + park.x1) / 2, 0.005, (park.z0 + park.z1) / 2, 5));
  }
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

  const lines = [];
  const edges = [];
  const drains = [];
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
      for (const side of [-1, 1]) {
        const shoulder = road.center + side * (road.width / 2 - 0.47);
        const stripe = new THREE.PlaneGeometry(0.075, len - 4).rotateX(-Math.PI / 2);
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
      }
    }
  }
  root.add(new THREE.Mesh(mergeGeometries(lines), decal(TX.roadMarkingTexture())));
  root.add(new THREE.Mesh(mergeGeometries(zebras), decal(TX.crosswalkTexture())));
  if (edges.length) root.add(new THREE.Mesh(mergeGeometries(edges), new THREE.MeshStandardMaterial({ color: '#bcb9aa', roughness: 0.88 })));
  if (drains.length) root.add(new THREE.Mesh(mergeGeometries(drains), decal(TX.drainTexture())));
}

function addBlocks(layout, root) {
  const kerbHeight = layout.sidewalk_height;
  const sw = layout.sidewalk_width;
  const paving = TX.photoMaterial('concrete_pavement', { tile: 3 });
  const grass = new THREE.MeshStandardMaterial({ map: TX.grassTexture(), color: '#93a57e', roughness: 1 });

  // A bigger town has dozens of blocks, so all slabs go in one mesh and all lawns in another.
  const slabs = [];
  const lawns = [];
  const kerbs = [];
  for (const blk of layout.blocks) {
    const w = blk.x1 - blk.x0, d = blk.z1 - blk.z0;
    const cx = (blk.x0 + blk.x1) / 2, cz = (blk.z0 + blk.z1) / 2;
    slabs.push(tiledBox(w, kerbHeight, d, 1).translate(cx, kerbHeight / 2, cz));
    for (const side of [-1, 1]) {
      kerbs.push(tiledBox(w, 0.06, 0.17, 0.7).translate(cx, kerbHeight - 0.025, cz + side * (d / 2 - 0.09)));
      kerbs.push(tiledBox(0.17, 0.06, d - 0.34, 0.7).translate(cx + side * (w / 2 - 0.09), kerbHeight - 0.025, cz));
    }
    const lawn = new THREE.PlaneGeometry(w - sw * 2, d - sw * 2).rotateX(-Math.PI / 2);
    const uv = lawn.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * (w - sw * 2)) / 5, (uv.getY(i) * (d - sw * 2)) / 5);
    lawns.push(lawn.translate(cx, kerbHeight + 0.005, cz));

    if (blk.kind === 'park') {
      const paths = [
        new THREE.PlaneGeometry(2.4, d - sw * 2).rotateX(-Math.PI / 2),
        new THREE.PlaneGeometry(w - sw * 2, 2.4).rotateX(-Math.PI / 2),
        new THREE.CircleGeometry(9.5, 40).rotateX(-Math.PI / 2),
      ];
      for (const g of paths) {
        const uv = g.attributes.uv, pos = g.attributes.position;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i), pos.getZ(i)); // metres
      }
      const walkways = new THREE.Mesh(mergeGeometries(paths), paving);
      walkways.position.set(cx, kerbHeight + 0.012, cz);
      walkways.receiveShadow = true;
      root.add(walkways);
      const flowers = new THREE.Mesh(
        new THREE.TorusGeometry(11.2, 0.45, 6, 48).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({ color: '#d94f8a', roughness: 0.9 }),
      );
      flowers.position.set(cx, kerbHeight + 0.1, cz);
      flowers.scale.y = 0.5;
      root.add(flowers);
    }
  }
  const slabMesh = new THREE.Mesh(mergeGeometries(slabs), paving);
  slabMesh.receiveShadow = true;
  root.add(slabMesh);
  const kerbMesh = new THREE.Mesh(mergeGeometries(kerbs), TX.photoMaterial('concrete_pavement', { tile: 1, color: '#a8a397' }));
  kerbMesh.receiveShadow = true;
  root.add(kerbMesh);
  const lawnMesh = new THREE.Mesh(mergeGeometries(lawns), grass);
  lawnMesh.receiveShadow = true;
  root.add(lawnMesh);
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
