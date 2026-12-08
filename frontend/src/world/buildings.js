import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as TX from './textures.js';
import * as BT from './buildingTextures.js';
import {
  FACADE_GROUPS, SHOP_KINDS, SHOPFRONT_HEIGHT, SHOPFRONT_ROWS, UPPER_FLOOR_FROM,
  baysFor, buildingPlan, frontBays, entranceOffset, shopCategory,
} from './buildingStyle.js';

// The 162 buildings of the town. Each kind gets its own architecture (pitched or hipped
// roofs and shuttered windows on homes, balconies on apartments, curtain walls on offices,
// shopfronts with awnings and signs, a police station and a community centre), varied per
// building by its `style` and index (see buildingStyle.js). Footprints, heights, facing and
// entrances come unchanged from city_layout.json.
//
// Hundreds of parts would cost hundreds of draw calls, so every part goes into a bucket keyed
// by material and each bucket is merged into one mesh: about 15-20 meshes for the whole town.
// Wall colours are vertex colours on shared facade textures; small parts (trims, doors,
// balconies, rooftop plant) share one vertex-coloured material.
//
// quality.buildingDetail: 0 = walls, roofs, shopfronts, doors and signs; 1 = + balconies,
// parapet cornices, shutters, rooftop plant, office fins; 2 = + chimneys, planters, details on
// every side.

const FACING_ANGLE = { s: 0, n: Math.PI, e: Math.PI / 2, w: -Math.PI / 2 };
const SIDES = [
  { angle: 0, along: 'width', half: 'depth' }, // +z
  { angle: Math.PI / 2, along: 'depth', half: 'width' }, // +x
  { angle: Math.PI, along: 'width', half: 'depth' }, // -z
  { angle: -Math.PI / 2, along: 'depth', half: 'width' }, // -x
];
const KEEP = new Set(['position', 'normal', 'uv', 'color']);
const WARM_LAMP = '#ffe0a8';
const BLUE_LAMP = '#3d6bff';
const WALL_BASE = new THREE.Color('#f4f1ea'); // the facade textures' unpainted wall
const HIGH_STREET = ['#294b41', '#713e36', '#4b5231', '#364958', '#746048', '#49464e', '#2e575c', '#3e5246'];

function painted(geometry, colour) {
  const c = colour instanceof THREE.Color ? colour : new THREE.Color(colour);
  const n = geometry.attributes.position.count;
  const colours = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(colours, i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return geometry;
}

function scaleUVs(geometry, fn) {
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const [u, v] = fn(uv.getX(i), uv.getY(i), i);
    uv.setXY(i, u, v);
  }
  return geometry;
}

const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

// Every geometry in a bucket must have the same attributes to merge.
function prepare(g) {
  const geo = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(geo.attributes)) if (!KEEP.has(name)) geo.deleteAttribute(name);
  const n = geo.attributes.position.count;
  if (!geo.attributes.normal) geo.computeVertexNormals();
  if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  if (!geo.attributes.color) painted(geo, '#ffffff');
  geo.morphAttributes = {};
  geo.clearGroups();
  return geo;
}

class Buckets {
  constructor() {
    this.map = new Map();
  }

  add(key, geometry) {
    if (!this.map.has(key)) this.map.set(key, []);
    this.map.get(key).push(prepare(geometry));
  }

  merged(key) {
    const list = this.map.get(key);
    return list?.length ? mergeGeometries(list) : null;
  }

  keys() {
    return [...this.map.keys()];
  }
}

// A flat polygon (convex, in order) as triangles, with UVs in metres / tile along its first
// edge. `outward` is roughly the way the face should point; the winding is fixed to match.
function polygon(points, outward, tile = 2) {
  let pts = points.map((p) => new THREE.Vector3(...p));
  const normal = new THREE.Vector3().subVectors(pts[1], pts[0]).cross(new THREE.Vector3().subVectors(pts[2], pts[0]));
  if (normal.dot(new THREE.Vector3(...outward)) < 0) pts = pts.reverse();
  const e = new THREE.Vector3().subVectors(pts[1], pts[0]).normalize();
  const n = new THREE.Vector3().subVectors(pts[1], pts[0]).cross(new THREE.Vector3().subVectors(pts[2], pts[0])).normalize();
  const s = new THREE.Vector3().crossVectors(n, e);
  const pos = [];
  const uv = [];
  for (let i = 1; i < pts.length - 1; i++) {
    for (const p of [pts[0], pts[i], pts[i + 1]]) {
      pos.push(p.x, p.y, p.z);
      uv.push(p.dot(e) / tile, p.dot(s) / tile);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

// Gable or hipped roof over a w x d footprint, ridge along x (w >= d), sitting on y = 0.
function pitchedRoof(w, d, rise, type, overhang) {
  const W = w / 2 + overhang, D = d / 2 + overhang;
  const drop = overhang * rise / (d / 2);
  const ys = -drop;
  const r = type === 'gable' ? W : Math.max(0, W - D);
  const slopes = [
    polygon([[-W, ys, D], [W, ys, D], [r, rise, 0], [-r, rise, 0]], [0, 1, 1]),
    polygon([[W, ys, -D], [-W, ys, -D], [-r, rise, 0], [r, rise, 0]], [0, 1, -1]),
  ];
  const under = [
    polygon([[-W, ys - 0.06, D], [W, ys - 0.06, D], [r, rise - 0.06, 0], [-r, rise - 0.06, 0]], [0, -1, -1]),
    polygon([[W, ys - 0.06, -D], [-W, ys - 0.06, -D], [-r, rise - 0.06, 0], [r, rise - 0.06, 0]], [0, -1, 1]),
  ];
  const gables = [];
  if (type === 'hip') {
    slopes.push(polygon([[W, ys, D], [W, ys, -D], [r, rise, 0]], [1, 1, 0]));
    slopes.push(polygon([[-W, ys, -D], [-W, ys, D], [-r, rise, 0]], [-1, 1, 0]));
    under.push(polygon([[W, ys - 0.06, D], [W, ys - 0.06, -D], [r, rise - 0.06, 0]], [-1, -1, 0]));
    under.push(polygon([[-W, ys - 0.06, -D], [-W, ys - 0.06, D], [-r, rise - 0.06, 0]], [1, -1, 0]));
  } else {
    for (const sx of [-1, 1]) gables.push(polygon([[sx * w / 2, 0, d / 2], [sx * w / 2, 0, -d / 2], [sx * w / 2, rise, 0]], [sx, 0, 0]));
    // Barge boards along the sloping edges.
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const len = Math.hypot(D, rise + drop);
        const board = new THREE.BoxGeometry(0.12, 0.22, len).rotateX(sz * Math.atan2(rise + drop, D))
          .translate(sx * W, (ys + rise) / 2, sz * D / 2);
        gables.push(board);
      }
    }
  }
  return { slopes, under, gables };
}

function facadeMaterialFor({ map, emissiveMap, reliefMap }, office) {
  const material = new THREE.MeshStandardMaterial({
    map, emissiveMap, emissive: '#ffffff', emissiveIntensity: 0, vertexColors: true,
    roughness: office ? 0.58 : 0.94, metalness: office ? 0.15 : 0,
    bumpMap: reliefMap, bumpScale: 0.075,
  });
  // Tint only the wall: the texture's alpha marks glass and frames (alpha < 1) to keep as painted.
  const weathering = TX.weatheringTexture();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.weathering = { value: weathering };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D weathering;')
      .replace('#include <color_fragment>', `
      #if defined( USE_MAP ) && defined( USE_COLOR )
        float wallMask = smoothstep( 0.72, 0.95, sampledDiffuseColor.a );
        diffuseColor.rgb *= mix( vec3( 1.0 ), vColor.rgb, wallMask );
        // Photographic stains and grain on the wall (not the glass), strongest low down.
        vec3 grime = texture2D( weathering, vMapUv * vec2( 3.0, 2.2 ) ).rgb;
        float shade = dot( grime, vec3( 0.333 ) ) / 0.55;
        float low = 1.0 - smoothstep( 0.0, 0.5, fract( vMapUv.y ) ) * 0.4;
        diffuseColor.rgb *= mix( vec3( 1.0 ), clamp( vec3( shade ), 0.45, 1.3 ), wallMask * 0.9 * low );
        diffuseColor.a = opacity;
      #endif
    `);
  };
  material.customProgramCacheKey = () => 'building-facade';
  return material;
}

export function buildBuildings(layout, root, quality = {}) {
  const shadows = Boolean(quality.shadows);
  const detail = quality.buildingDetail ?? 1;
  const base = layout.sidewalk_height;
  const buckets = new Buckets();
  const nightMaterials = [];
  const blockers = [];
  const detailCells = [];
  const signs = []; // { entry, geometry, u0, u1 }, mapped onto the atlas once it is painted

  const british = layout.theme === 'british';
  const accents = british ? HIGH_STREET : TX.FACADE_STYLES.map((s) => s.accent);
  const awnings = BT.awningAtlas(accents);

  // Identical signs (every "Café" blade, say) share one atlas cell.
  const cells = new Map();
  const entries = [];
  const requestSign = (geometry, entry, u0 = 0, u1 = 1) => {
    const key = `${entry.kind}|${entry.text}|${entry.accent ?? ''}|${(entry.alt ?? 0) % 3}`;
    if (!cells.has(key)) { cells.set(key, entries.length); entries.push(entry); }
    signs.push({ geometry, index: cells.get(key), u0, u1 });
  };

  layout.buildings.forEach((b, idx) => {
    const plan = buildingPlan(b, idx, layout.theme);
    const styleIndex = b.style % TX.FACADE_STYLES.length;
    const style = TX.FACADE_STYLES[styleIndex];
    const group = FACADE_GROUPS[plan.group];
    const shop = SHOP_KINDS.has(b.kind);
    const office = b.kind === 'office';
    const wallH = plan.wallHeight;
    const rand = plan.rand;
    const wall = new THREE.Color(style.wall).offsetHSL(0, 0, plan.wallJitter);
    if (british && b.kind === 'home') {
      wall.set(['#9a5541', '#ad7158', '#8a5245', '#a05d45'][b.style % 4]).offsetHSL(0, 0, plan.wallJitter);
    } else if (british && (shop || b.kind === 'apartment')) {
      // A high street mixes brick with painted render: cream, sage, sky, coral, mustard, teal.
      const painted = ['#e8dcc0', '#9fbf9a', '#8fb8d6', '#e59a80', '#e3bf5c', '#6fa9a4', '#d98c9e', '#f1ece0'];
      wall.set(idx % 3 === 0 ? ['#9a5541', '#ad7158', '#8a5245'][b.style % 3] : painted[(idx * 7 + b.style) % painted.length])
        .offsetHSL(0, 0, plan.wallJitter);
    } else if (british && !office) {
      wall.set(['#ae9e81', '#aaa194', '#b4a488', '#a79682'][b.style % 4]).offsetHSL(0, 0, plan.wallJitter);
    }
    if (office) wall.lerp(new THREE.Color('#ffffff'), 0.35);
    const trim = new THREE.Color(british ? '#cfc4b3' : style.trim);
    const accent = new THREE.Color(accents[styleIndex]);
    const at = (angle) => new THREE.Matrix4().makeRotationY(angle).setPosition(b.x, base, b.z);
    const facadeKey = `walls|${plan.group}|${plan.variant}`;

    // Walls: one textured plane per side, with whole bays and floors on every wall.
    for (const side of SIDES) {
      const len = b[side.along], out = b[side.half] / 2;
      const bays = side.angle === FACING_ANGLE[b.facing] ? frontBays(len, group.bay) : baysFor(len, group.bay);
      const plane = new THREE.PlaneGeometry(len, wallH).translate(0, wallH / 2, out);
      const [ou, ov] = plan.tileOffset;
      const shopLike = plan.group === 'shop' || plan.group === 'shopPlain';
      scaleUVs(plane, (u, v) => {
        const y = v * wallH;
        const storeys = shopLike ? (y - UPPER_FLOOR_FROM) / group.floor : y / plan.floorHeight;
        return [(u * len) / bays.width / 4 + ou, storeys / 4 + ov];
      });
      buckets.add(facadeKey, painted(plane, wall).applyMatrix4(at(side.angle)));
    }

    // Roof.
    const top = base + wallH;
    if (plan.roof === 'gable' || plan.roof === 'hip') {
      const alongX = b.width >= b.depth;
      const w = alongX ? b.width : b.depth, d = alongX ? b.depth : b.width;
      const roof = pitchedRoof(w, d, plan.rise, plan.roof, b.kind === 'market' ? 0.3 : 0.45);
      const place = new THREE.Matrix4().makeRotationY(alongX ? 0 : Math.PI / 2).setPosition(b.x, top, b.z);
      const colour = b.kind === 'market' ? '#8d989f' : plan.roofColour;
      for (const g of roof.slopes) buckets.add('tiles', painted(g, colour).applyMatrix4(place));
      for (const g of roof.under) buckets.add('detail', painted(g, '#e9e4da').applyMatrix4(place));
      roof.gables.forEach((g, i) => buckets.add('detail', painted(g, i < 2 ? wall : trim).applyMatrix4(place)));
      if (detail >= 1 && plan.chimney) {
        const cx = (rand() - 0.5) * w * 0.5, cz = d * (0.08 + rand() * 0.12) * (rand() < 0.5 ? -1 : 1);
        const roofY = plan.rise * (1 - Math.abs(cz) / (d / 2));
        const chimney = box(0.75, plan.rise - roofY + 1.3, 0.75, cx, roofY + (plan.rise - roofY + 1.3) / 2 - 0.2, cz);
        buckets.add('detail', painted(chimney, '#9a5a44').applyMatrix4(place));
        buckets.add('detail', painted(box(0.95, 0.15, 0.95, cx, plan.rise + 1.05, cz), '#6d6a66').applyMatrix4(place));
      }
    } else {
      const flat = new THREE.PlaneGeometry(b.width, b.depth).rotateX(-Math.PI / 2).translate(b.x, top + 0.01, b.z);
      scaleUVs(flat, (u, v) => [(u * b.width) / 8, (v * b.depth) / 8]);
      buckets.add('roof', flat);
      // Parapet round the edge, inside the footprint; a cornice band at higher detail.
      const ph = b.kind === 'home' ? 0.6 : 0.95, t = 0.3;
      const parapetColour = shop ? trim : (rand() < 0.5 ? trim : accent);
      buckets.add('detail', painted(box(b.width, ph, t, b.x, top + ph / 2, b.z + b.depth / 2 - t / 2), parapetColour));
      buckets.add('detail', painted(box(b.width, ph, t, b.x, top + ph / 2, b.z - b.depth / 2 + t / 2), parapetColour));
      buckets.add('detail', painted(box(t, ph, b.depth - 2 * t, b.x + b.width / 2 - t / 2, top + ph / 2, b.z), parapetColour));
      buckets.add('detail', painted(box(t, ph, b.depth - 2 * t, b.x - b.width / 2 + t / 2, top + ph / 2, b.z), parapetColour));
      if (detail >= 1) {
        buckets.add('detail', painted(box(b.width + 0.3, 0.28, b.depth + 0.3, b.x, top - 0.12, b.z), office ? '#d7dde2' : trim));
      }
      if (plan.roof === 'lantern') {
        // Community centre: a glazed lantern lighting the hall below.
        const lw = b.width * 0.45, ld = b.depth * 0.5;
        buckets.add('glass', box(lw, 1.7, ld, b.x, top + 0.85, b.z));
        buckets.add('detail', painted(box(lw + 0.4, 0.2, ld + 0.4, b.x, top + 1.8, b.z), '#e9d9a6'));
        for (let k = 0; k <= 4; k++) {
          buckets.add('detail', painted(box(0.1, 1.7, ld + 0.04, b.x - lw / 2 + (k * lw) / 4, top + 0.85, b.z), '#5b6b66'));
        }
      }
      if (detail >= 1) addRooftopPlant(buckets, b, top, rand, detail);
    }

    // Street-facing details are modelled with +z out of the facade, then rotated into place.
    const facing = FACING_ANGLE[b.facing];
    const front = at(facing);
    const wide = b.facing === 'n' || b.facing === 's' ? b.width : b.depth;
    const deep = b.facing === 'n' || b.facing === 's' ? b.depth : b.width;
    const out = deep / 2;
    const door = entranceOffset(b, facing);
    const place = (geometry, blocksCamera = false) => {
      geometry.applyMatrix4(front);
      if (blocksCamera) {
        geometry.computeBoundingBox();
        blockers.push(geometry.boundingBox.clone());
      }
      return geometry;
    };
    const add = (key, geometry, colour = null, blocksCamera = false) => {
      if (colour) painted(geometry, colour);
      buckets.add(key, place(geometry, blocksCamera));
    };
    const nearDetail = (geometry, colour) => {
      const cell = `${Math.floor(b.x / 72)}|${Math.floor(b.z / 72)}`;
      buckets.add(`near|${cell}`, place(painted(geometry, colour)));
    };
    const lamp = (x, y, z, colour = WARM_LAMP, size = [0.16, 0.26, 0.14]) => add('lamp', box(...size, x, y, z), colour);
    const sign = (geometry, entry, u0, u1) => requestSign(place(geometry), entry, u0, u1);

    if (shop) {
      addShopfront({ b, idx, wide, out, door, trim, styleIndex, accent: accents[styleIndex], add, lamp, sign, awnings, detail, rand });
    } else {
      addEntrance({ b, idx, plan, wide, out, door, wall, trim, accent, add, lamp, sign, detail, rand, wallH });
    }

    if (detail >= 1 && !office) {
      const downpipe = wide / 2 - 0.23;
      nearDetail(box(wide + 0.14, 0.12, 0.20, 0, wallH - 0.08, out + 0.12), '#454246');
      nearDetail(new THREE.CylinderGeometry(0.043, 0.043, wallH - 0.2, 6).translate(downpipe, wallH / 2, out + 0.18), '#4f4c4d');
      if (b.kind === 'home' || plan.group === 'shop') {
        const bays = frontBays(wide, group.bay);
        const sill = plan.group === 'shop' ? UPPER_FLOOR_FROM + 0.15 * group.floor : 0.29 * plan.floorHeight;
        for (let k = 0; k < bays.count; k++) {
          const x = -wide / 2 + (k + 0.5) * bays.width;
          if (b.kind === 'home' && Math.abs(x - door) < 0.9) continue;
          nearDetail(box(bays.width * 0.52, 0.083, 0.21, x, sill, out + 0.08), '#bdb2a0');
        }
      }
    }

    if (b.kind === 'apartment' && detail >= 1) addBalconies({ plan, wide, out, add, rand, detail, wallH, blockers, front });
    if (b.kind === 'home' && detail >= 1) addShutters({ plan, wide, out, door, add, detail });
    if (office && detail >= 1) {
      // Vertical fins at the bay lines of the street front, and a crown band.
      const bays = frontBays(wide, group.bay);
      for (let k = 1; k < bays.count; k++) {
        add('detail', box(0.14, wallH - 4.2, 0.45, -wide / 2 + k * bays.width, 4.2 + (wallH - 4.2) / 2, out + 0.22), '#d7dde2');
      }
      add('detail', box(wide + 0.1, 0.9, 0.2, 0, wallH - 0.45, out + 0.1), '#c3cbd2');
    }
  });

  // Paint every sign into one atlas, then map each sign plane onto its cell.
  const atlas = BT.signAtlasV2(entries);
  for (const s of signs) buckets.add('sign', scaleUVs(s.geometry, atlas.uv(s.index, s.u0, s.u1)));

  // Materials, one per bucket.
  const facades = new Map();
  const facadeMaterial = (groupName, variant) => {
    const key = `${groupName}|${variant}`;
    if (!facades.has(key)) {
      const seed = 101 + Object.keys(FACADE_GROUPS).indexOf(groupName) * 17 + variant * 5;
      const tex = BT.facadeAtlas(groupName, variant, seed, detail >= 1);
      const material = facadeMaterialFor(tex, groupName === 'office');
      nightMaterials.push({ material, max: 0.6 });
      facades.set(key, material);
    }
    return facades.get(key);
  };
  const front = BT.shopfrontAtlas(500);
  const shopfrontMaterial = new THREE.MeshStandardMaterial({
    // Glossy glass over a lit room: shops keep their lights on by day, so the interior glows a
    // little through the pane while the sky reflects softly on top.
    map: front.map, emissiveMap: front.emissiveMap, emissive: '#ffffff', emissiveIntensity: 0.08, roughness: 0.16, metalness: 0,
    envMapIntensity: 0.45,
  });
  nightMaterials.push({ material: shopfrontMaterial, max: 0.9, min: 0.08 });
  const signMaterial = new THREE.MeshStandardMaterial({
    map: atlas.texture, emissiveMap: atlas.texture, emissive: '#ffffff', emissiveIntensity: 0.1, roughness: 0.4,
  });
  nightMaterials.push({ material: signMaterial, max: 1.3, min: 0.1 });
  const lampMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: '#ffffff', emissiveIntensity: 0, roughness: 0.3 });
  lampMaterial.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n#ifdef USE_COLOR\n  totalEmissiveRadiance *= vColor.rgb;\n#endif');
  };
  lampMaterial.customProgramCacheKey = () => 'building-lamp';
  nightMaterials.push({ material: lampMaterial, max: 2.6, min: 0 });
  const glassMaterial = new THREE.MeshStandardMaterial({
    color: '#8fc1d9', roughness: 0.08, metalness: 0.6, emissive: '#ffd59a', emissiveIntensity: 0,
  });
  nightMaterials.push({ material: glassMaterial, max: 0.35 });
  const detailMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.76 });
  const roofTiles = BT.roofTileTexture();
  const materials = {
    roof: new THREE.MeshStandardMaterial({ map: TX.roofTexture(), color: '#9a9ea3', roughness: 1 }),
    tiles: new THREE.MeshStandardMaterial({ map: roofTiles, bumpMap: detail ? roofTiles : null, bumpScale: 0.05, vertexColors: true, roughness: 0.82 }),
    detail: detailMaterial, near: detailMaterial,
    awning: new THREE.MeshStandardMaterial({ map: awnings.texture, roughness: 0.9, side: THREE.DoubleSide }),
    shopfront: shopfrontMaterial, sign: signMaterial, lamp: lampMaterial, glass: glassMaterial,
  };

  for (const key of buckets.keys()) {
    const [kind, groupName, variant] = key.split('|');
    const material = kind === 'walls' ? facadeMaterial(groupName, Number(variant)) : materials[kind];
    const mesh = new THREE.Mesh(buckets.merged(key), material);
    mesh.name = `buildings-${kind}`;
    mesh.castShadow = shadows && !['sign', 'shopfront', 'lamp', 'glass', 'near'].includes(kind);
    mesh.receiveShadow = shadows;
    if (kind === 'near') {
      mesh.geometry.computeBoundingSphere();
      detailCells.push(mesh);
    }
    root.add(mesh);
  }

  const boxes = layout.buildings.map((b) => ({
    x0: b.x - b.width / 2, x1: b.x + b.width / 2, z0: b.z - b.depth / 2, z1: b.z + b.depth / 2,
  }));
  boxes.forEach(({ x0, x1, z0, z1 }, i) => {
    blockers.push(new THREE.Box3(
      new THREE.Vector3(x0 - 0.25, 0, z0 - 0.25),
      new THREE.Vector3(x1 + 0.25, base + layout.buildings[i].height + 0.5, z1 + 0.25),
    ));
  });
  const updateDetail = (eye) => {
    const distance = detail >= 2 ? 108 : 72;
    for (const mesh of detailCells) {
      const { center, radius } = mesh.geometry.boundingSphere;
      mesh.visible = center.distanceToSquared(eye) < (distance + radius) ** 2;
    }
  };
  return { nightMaterials, blockers, boxes, updateDetail };
}

// Ground-floor shop: glazed front, pilasters, a fascia with the shop's name, a striped awning
// above 2.4 m, a door frame at the entrance and a projecting blade sign with a generic word.
function addShopfront({ b, idx, wide, out, door, trim, styleIndex, accent, add, lamp, sign, awnings, detail, rand }) {
  const glassW = wide - 0.6;
  const bays = baysFor(glassW, 4);
  const row = SHOPFRONT_ROWS[b.kind] ?? 3;
  const glass = new THREE.PlaneGeometry(glassW, SHOPFRONT_HEIGHT).translate(0, SHOPFRONT_HEIGHT / 2, out + 0.03);
  scaleUVs(glass, (u, v) => [(u * glassW) / bays.width, 1 - (row + 1 - v) / 4]);
  add('shopfront', glass);
  // Pilasters and the fascia board.
  for (const sx of [-1, 1]) add('detail', box(0.32, SHOPFRONT_HEIGHT + 1.1, 0.22, sx * (wide / 2 - 0.16), (SHOPFRONT_HEIGHT + 1.1) / 2, out + 0.1), trim);
  const fasciaColour = new THREE.Color(accent).lerp(new THREE.Color('#1d2128'), 0.55);
  add('detail', box(wide - 0.3, 1.05, 0.14, 0, SHOPFRONT_HEIGHT + 0.55, out + 0.07), fasciaColour);
  const signW = Math.min(wide - 1.4, 7.2);
  sign(new THREE.PlaneGeometry(signW, signW / 8).translate(0, SHOPFRONT_HEIGHT + 0.55, out + 0.15),
    { text: b.name, accent, kind: 'fascia', alt: idx });

  // Door frame at the entrance (the glass itself is part of the shopfront texture).
  const doorColour = '#2a2f35';
  add('detail', box(0.1, 2.5, 0.1, door - 0.85, 1.25, out + 0.08), doorColour);
  add('detail', box(0.1, 2.5, 0.1, door + 0.85, 1.25, out + 0.08), doorColour);
  add('detail', box(1.8, 0.1, 0.1, door, 2.5, out + 0.08), doorColour);
  add('detail', box(0.05, 0.5, 0.06, door + 0.6, 1.1, out + 0.12), '#c9c9c9');

  // Awning: one long one, or one per bay on some shops, from 3.55 m at the wall to 2.95 m at
  // 1.4 m out, with a valance down to 2.65 m.
  const perBay = detail >= 1 && b.kind === 'shop' && bays.count > 1 && rand() < 0.5;
  const accentRow = styleIndex;
  const spans = perBay
    ? Array.from({ length: bays.count }, (_, k) => [-glassW / 2 + (k + 0.08) * bays.width, -glassW / 2 + (k + 0.92) * bays.width])
    : [[-(wide / 2 - 0.75), wide / 2 - 0.75]];
  for (const [x0, x1] of spans) {
    const w = x1 - x0, cx = (x0 + x1) / 2;
    const slope = new THREE.PlaneGeometry(w, Math.hypot(1.4, 0.6)).rotateX(-Math.PI / 2 + Math.atan2(0.6, 1.4))
      .translate(cx, 3.25, out + 0.7);
    scaleUVs(slope, (u, v) => awnings.uv(accentRow)(u * w, 0.3 + v * 0.7));
    add('awning', slope, null, true);
    const valance = new THREE.PlaneGeometry(w, 0.3).translate(cx, 2.8, out + 1.4);
    scaleUVs(valance, (u, v) => awnings.uv(accentRow)(u * w, v * 0.3));
    add('awning', valance);
    if (detail >= 1) {
      for (const sx of [x0, x1]) {
        add('detail', new THREE.BoxGeometry(0.04, 0.04, 1.5).rotateX(Math.atan2(0.6, 1.4)).translate(sx, 3.25, out + 0.72), '#40464c');
      }
    }
  }

  // Blade sign with a generic word ("Pharmacy", "Café"...), hung from the pilaster.
  const word = shopCategory(b, idx);
  const bx = (door > 0 ? -1 : 1) * (wide / 2 - 0.34);
  add('detail', box(0.05, 0.05, 1.55, bx, 3.35, out + 0.85), '#2f3439');
  for (const dir of [1, -1]) {
    const plate = new THREE.PlaneGeometry(1.4, 0.35).rotateY((dir * Math.PI) / 2).translate(bx + dir * 0.02, 3.05, out + 0.85);
    sign(plate, { text: word, accent, kind: 'blade' }, 0.25, 0.75);
  }
  // Lamps over the shop window and the door.
  lamp(door, 2.75, out + 0.16, WARM_LAMP, [0.4, 0.1, 0.18]);
  if (detail >= 1) for (const sx of [-0.3, 0.3]) lamp(sx * wide, SHOPFRONT_HEIGHT + 1.15, out + 0.25, WARM_LAMP, [0.12, 0.12, 0.3]);
}

// Door, step, canopy, lamps and name board of every building that isn't a shop.
function addEntrance({ b, idx, plan, wide, out, door, wall, trim, accent, add, lamp, sign, detail, rand, wallH }) {
  const dw = { home: 1.05, apartment: 1.8, office: 2.6 }[b.kind] ?? 2.2;
  const dh = b.kind === 'home' ? 2.25 : 2.6;
  // Cover the ground-floor window behind the door with plain wall.
  const groundTop = Math.min(plan.floorHeight - 0.1, dh + 0.4);
  add('detail', box(dw + 1.9, groundTop, 0.04, door, groundTop / 2, out + 0.02), wall.clone().multiply(WALL_BASE));
  add('detail', box(dw + 0.3, dh + 0.16, 0.12, door, (dh + 0.16) / 2, out + 0.06), b.kind === 'home' ? '#fbfaf6' : '#3a4048');
  const doorColour = b.kind === 'home'
    ? ['#7a3b33', '#2f4a6b', '#3e5f55', '#6b4a35', '#d7c9a7'][Math.floor(rand() * 5)]
    : '#1f2c36';
  add('detail', box(dw, dh, 0.06, door, dh / 2, out + 0.1), doorColour);
  if (b.kind !== 'home') add('detail', box(0.05, dh - 0.1, 0.08, door, dh / 2, out + 0.12), '#9aa3aa'); // double-door split
  add('detail', box(0.05, 0.3, 0.05, door + (b.kind === 'home' ? dw * 0.35 : 0.2), 1.05, out + 0.16), '#c9b37a');
  add('detail', box(dw + 0.8, 0.12, 0.45, door, 0.06, out + 0.22), '#bdb6a8'); // step

  if (b.kind === 'home') {
    // A little hood over the door, a wall lamp and the house number.
    add('detail', box(dw + 0.9, 0.12, 0.9, door, dh + 0.42, out + 0.45), trim, true);
    lamp(door - dw / 2 - 0.4, dh - 0.25, out + 0.1);
    const number = (b.name.match(/^\d+/) ?? [String(idx)])[0];
    sign(new THREE.PlaneGeometry(0.44, 0.22).translate(door + dw / 2 + 0.45, dh - 0.55, out + 0.03), { text: number, kind: 'plaque' }, 0.375, 0.625);
    return;
  }

  // Canopy over the entrance with downlights; police and community centre get their own looks.
  const canopyW = b.kind === 'police' ? 6.5 : b.kind === 'community_centre' ? Math.min(wide * 0.6, 9) : Math.min(dw + 2.6, wide - 1);
  const canopyY = b.kind === 'office' ? 3.5 : 3.15;
  const canopyColour = b.kind === 'police' ? '#f4f6fa' : b.kind === 'community_centre' ? '#e9d9a6' : b.kind === 'office' ? '#3a4048' : trim;
  add('detail', box(canopyW, 0.24, 1.5, door, canopyY, out + 0.75), canopyColour, true);
  for (const sx of [-0.3, 0.3]) lamp(door + sx * canopyW, canopyY - 0.15, out + 0.9, WARM_LAMP, [0.3, 0.05, 0.3]);

  if (b.kind === 'police') {
    // Blue-and-white band with POLICE on it, a blue lamp over the door, the station's name.
    // (The band runs along the top of the front, over the parapet.)
    add('detail', box(wide + 0.1, 1.15, 0.14, 0, wallH + 0.55, out + 0.07), '#1d3f9a');
    add('detail', box(wide + 0.1, 0.2, 0.16, 0, wallH - 0.12, out + 0.08), '#f4f6fa');
    add('detail', box(wide + 0.1, 0.2, 0.16, 0, wallH + 1.22, out + 0.08), '#f4f6fa');
    sign(new THREE.PlaneGeometry(6.4, 0.8).translate(0, wallH + 0.55, out + 0.16), { text: 'POLICE', kind: 'police' });
    add('detail', box(0.12, 0.5, 0.12, door, canopyY + 0.37, out + 1.35), '#2a2f35');
    lamp(door, canopyY + 0.82, out + 1.35, BLUE_LAMP, [0.42, 0.42, 0.42]);
    sign(new THREE.PlaneGeometry(5.6, 0.7).translate(door, canopyY + 0.12, out + 1.51), { text: b.name, kind: 'police' });
    if (detail >= 1) {
      // Radio mast on the roof.
      add('detail', box(0.14, 5, 0.14, wide / 2 - 2, wallH + 2.5, -out + 2), '#9aa0a6');
    }
    return;
  }
  if (b.kind === 'community_centre') {
    // A glazed hall front with mullions.
    const gw = Math.min(wide * 0.5, 8), gh = wallH - 1.2;
    add('glass', box(gw, gh, 0.1, door, gh / 2 + 0.05, out + 0.06));
    for (let k = 0; k <= Math.round(gw / 1.5); k++) {
      add('detail', box(0.09, gh, 0.14, door - gw / 2 + (k * gw) / Math.round(gw / 1.5), gh / 2 + 0.05, out + 0.1), '#2e5d4b');
    }
    add('detail', box(gw + 0.2, 0.12, 0.16, door, gh * 0.55, out + 0.1), '#2e5d4b');
    sign(new THREE.PlaneGeometry(Math.min(canopyW - 0.4, 7), Math.min(canopyW - 0.4, 7) / 8).translate(door, canopyY + 0.12 + 0.2, out + 1.51),
      { text: 'Community Centre', kind: 'civic' });
    return;
  }
  // Apartments and offices: the building's name on the canopy edge.
  const signW = Math.min(canopyW - 0.3, 4.8);
  sign(new THREE.PlaneGeometry(signW, signW / 8).translate(door, canopyY + 0.13 + signW / 16, out + 1.51),
    { text: b.name, accent: accent.getStyle(), kind: 'fascia', alt: idx + 1 });
}

// Apartment balconies on the street front, one pattern per building, above the ground floor.
function addBalconies({ plan, wide, out, add, rand, detail, wallH, blockers, front }) {
  const bays = frontBays(wide, FACADE_GROUPS.apartment.bay);
  const pick = (k) => {
    switch (plan.balconies) {
      case 'alternate': return k % 2 === 0;
      case 'pairs': return k % 3 !== 2;
      case 'centre': return Math.abs(k - (bays.count - 1) / 2) <= 1;
      default: return true;
    }
  };
  const bw = bays.width * 0.82;
  let any = false;
  for (let f = 1; f < plan.floors; f++) {
    const y = f * plan.floorHeight;
    if (y + 1.1 > wallH) break;
    for (let k = 0; k < bays.count; k++) {
      if (!pick(k)) continue;
      const x = -wide / 2 + (k + 0.5) * bays.width;
      add('detail', box(bw, 0.16, 1.2, x, y - 0.02, out + 0.6), '#e3e0d8');
      add('detail', box(bw, 1.0, 0.05, x, y + 0.56, out + 1.18), plan.balconyColour);
      for (const sx of [-1, 1]) add('detail', box(0.05, 1.0, 1.15, x + (sx * bw) / 2, y + 0.56, out + 0.6), plan.balconyColour);
      if (detail >= 2) {
        add('detail', box(bw + 0.04, 0.05, 0.09, x, y + 1.08, out + 1.18), '#8c949a');
        if (rand() < 0.3) add('detail', box(bw * 0.5, 0.35, 0.3, x, y + 0.26, out + 0.95), '#4f8a3c');
      }
      any = true;
    }
  }
  if (any) {
    const zone = new THREE.Box3(new THREE.Vector3(-wide / 2, plan.floorHeight - 0.2, out), new THREE.Vector3(wide / 2, wallH, out + 1.25));
    blockers.push(zone.applyMatrix4(front));
  }
}

// Shutters beside the street-facing windows of homes that have them.
function addShutters({ plan, wide, out, door, add, detail }) {
  if (!plan.shutters) return;
  const bays = frontBays(wide, FACADE_GROUPS.home.bay);
  const [x0, y0, x1, y1] = plan.variant ? [0.22, 0.24, 0.78, 0.66] : [0.3, 0.2, 0.7, 0.66];
  for (let f = 0; f < plan.floors; f++) {
    const storeyTop = (f + 1) * plan.floorHeight;
    const top = storeyTop - y0 * plan.floorHeight, bottom = storeyTop - y1 * plan.floorHeight;
    for (let k = 0; k < bays.count; k++) {
      const left = -wide / 2 + (k + x0) * bays.width, right = -wide / 2 + (k + x1) * bays.width;
      if (f === 0 && right > door - 1.6 && left < door + 1.6) continue; // the door is here
      const sw = (right - left) * 0.48, h = top - bottom;
      add('detail', box(sw, h, 0.05, left - 0.1 - sw / 2, (top + bottom) / 2, out + 0.04), plan.shutterColour);
      add('detail', box(sw, h, 0.05, right + 0.1 + sw / 2, (top + bottom) / 2, out + 0.04), plan.shutterColour);
      if (detail >= 2) add('detail', box(right - left + 0.3, 0.08, 0.16, (left + right) / 2, bottom - 0.12, out + 0.08), '#efece4');
    }
  }
}

// AC units, water tanks and stair housings on flat roofs, kept inside the parapet.
function addRooftopPlant(buckets, b, top, rand, detail) {
  if (b.kind === 'home') return;
  const inset = 1.3;
  const spot = (w, d) => [
    b.x + (rand() - 0.5) * Math.max(0, b.width - 2 * inset - w),
    b.z + (rand() - 0.5) * Math.max(0, b.depth - 2 * inset - d),
  ];
  const units = Math.min(6, Math.max(1, Math.round((b.width * b.depth) / 120)));
  for (let k = 0; k < units; k++) {
    const [x, z] = spot(1.4, 1.1);
    buckets.add('detail', painted(box(1.4, 0.9, 1.1, x, top + 0.45, z), '#b9bcc0'));
    if (detail >= 2) buckets.add('detail', painted(new THREE.CylinderGeometry(0.36, 0.36, 0.06, 12).translate(x, top + 0.93, z), '#3d4247'));
  }
  if (b.kind === 'apartment' || b.kind === 'office' || b.kind === 'police') {
    const [x, z] = spot(2.6, 3);
    buckets.add('detail', painted(box(2.6, 2.4, 3, x, top + 1.2, z), '#d8d4cb'));
    buckets.add('detail', painted(box(0.9, 1.9, 0.06, x, top + 0.95, z + 1.52), '#4a5058'));
  }
  if (b.kind === 'apartment' && rand() < 0.7) {
    const [x, z] = spot(2.2, 2.2);
    buckets.add('detail', painted(new THREE.CylinderGeometry(1, 1, 1.8, 14).translate(x, top + 2.1, z), '#7d8a93'));
    for (const [dx, dz] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) {
      buckets.add('detail', painted(box(0.12, 1.2, 0.12, x + dx, top + 0.6, z + dz), '#5c646b'));
    }
  }
}
