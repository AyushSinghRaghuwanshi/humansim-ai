import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as TX from './textures.js';

// Fifty buildings with a dozen parts each would cost hundreds of draw calls, so every part
// goes into a bucket keyed by material and each bucket is merged into one mesh at the end.
// Small coloured parts (trims, awnings, doors, AC units) share one vertex-coloured material.

const FACING_ANGLE = { s: 0, n: Math.PI, e: Math.PI / 2, w: -Math.PI / 2 };
const SHOPS = new Set(['shop', 'cafe', 'restaurant', 'market']);
const FACADE_TILE_W = 16; // one facade texture covers 4 bays of 4 m...
const FACADE_TILE_H = 14; // ...and 4 floors of 3.5 m

function scaleUVs(geometry, fn) {
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const [u, v] = fn(uv.getX(i), uv.getY(i), i);
    uv.setXY(i, u, v);
  }
  return geometry;
}

// BoxGeometry faces come in the order +x, -x, +y, -y, +z, -z with four vertices each.
// Split it into walls and roof so they can use different materials after merging.
function wallsAndRoof(w, h, d, offsetU, offsetV) {
  const box = new THREE.BoxGeometry(w, h, d);
  const faceSize = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  scaleUVs(box, (u, v, i) => {
    const [fw, fh] = faceSize[Math.floor(i / 4)];
    return [(u * fw) / FACADE_TILE_W + offsetU, (v * fh) / FACADE_TILE_H + offsetV];
  });
  const index = box.index.array;
  const pick = (faces) => {
    const g = box.clone();
    g.setIndex(faces.flatMap((f) => Array.from(index.slice(f * 6, f * 6 + 6))));
    g.clearGroups();
    return g;
  };
  return { walls: pick([0, 1, 4, 5]), roof: pick([2]) };
}

function painted(geometry, colour) {
  const c = new THREE.Color(colour);
  const n = geometry.attributes.position.count;
  const colours = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(colours, i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return geometry;
}

class Buckets {
  constructor() {
    this.map = new Map();
  }

  add(key, geometry) {
    if (!this.map.has(key)) this.map.set(key, []);
    this.map.get(key).push(geometry);
  }

  merged(key) {
    const list = this.map.get(key);
    return list?.length ? mergeGeometries(list) : null;
  }

  keys() {
    return [...this.map.keys()];
  }
}

export function buildBuildings(layout, root, { shadows }) {
  const base = layout.sidewalk_height;
  const buckets = new Buckets();
  const nightMaterials = [];
  const blockers = [];

  const facades = new Map();
  const facadeMaterial = (style, office) => {
    const key = `${style}|${office}`;
    if (!facades.has(key)) {
      const tex = TX.facadeTextures(style, office, 101 + style * 7 + (office ? 1 : 0));
      const material = new THREE.MeshStandardMaterial({
        map: tex.map, emissiveMap: tex.emissiveMap, emissive: '#ffffff', emissiveIntensity: 0, roughness: 0.85,
      });
      nightMaterials.push({ material, max: 0.55 });
      facades.set(key, { material, style: tex.style });
    }
    return facades.get(key);
  };

  const shopfronts = new Map();
  const shopfrontMaterial = (style) => {
    if (!shopfronts.has(style)) {
      const tex = TX.shopfrontTextures(TX.FACADE_STYLES[style].accent, 500 + style);
      const material = new THREE.MeshStandardMaterial({
        map: tex.map, emissiveMap: tex.emissiveMap, emissive: '#ffffff', emissiveIntensity: 0.05, roughness: 0.5,
      });
      nightMaterials.push({ material, max: 0.9, min: 0.05 });
      shopfronts.set(style, material);
    }
    return shopfronts.get(style);
  };

  const signs = TX.signAtlas(layout.buildings.map((b) => ({ text: b.name, accent: TX.FACADE_STYLES[b.style].accent })));
  const signMaterial = new THREE.MeshStandardMaterial({
    map: signs.texture, emissiveMap: signs.texture, emissive: '#ffffff', emissiveIntensity: 0.1, roughness: 0.4,
  });
  nightMaterials.push({ material: signMaterial, max: 1.3, min: 0.1 });

  layout.buildings.forEach((b, idx) => {
    const office = b.kind === 'office';
    const { style } = facadeMaterial(b.style, office);
    const { walls, roof } = wallsAndRoof(b.width, b.height, b.depth, (idx * 0.37) % 1, (idx * 0.21) % 1);
    walls.translate(b.x, base + b.height / 2, b.z);
    roof.translate(b.x, base + b.height / 2, b.z);
    buckets.add(`walls|${b.style}|${office}`, walls);
    buckets.add('roof', roof);

    const top = base + b.height;
    buckets.add('detail', painted(new THREE.BoxGeometry(b.width + 0.5, 0.7, b.depth + 0.5).translate(b.x, top + 0.1, b.z), style.trim));
    buckets.add('detail', painted(new THREE.BoxGeometry(b.width + 0.12, 0.35, b.depth + 0.12).translate(b.x, top - 0.6, b.z), style.accent));
    if (office || b.kind === 'apartment') {
      for (let k = 0; k < 3; k++) {
        const ac = new THREE.BoxGeometry(1.6, 1.1, 1.2).translate(b.x + (k - 1) * 3.2, top + 0.9, b.z + ((idx + k) % 2 ? 2 : -2));
        buckets.add('detail', painted(ac, '#b9bcc0'));
      }
    }

    // The street-facing details are modelled with +z pointing out of the facade, then
    // rotated into place.
    const front = new THREE.Matrix4().makeRotationY(FACING_ANGLE[b.facing]).setPosition(b.x, base, b.z);
    const wide = b.facing === 'n' || b.facing === 's' ? b.width : b.depth;
    const out = (b.facing === 'n' || b.facing === 's' ? b.depth : b.width) / 2;
    const place = (geometry, blocksCamera = false) => {
      geometry.applyMatrix4(front);
      if (blocksCamera) {
        geometry.computeBoundingBox();
        blockers.push(geometry.boundingBox);
      }
      return geometry;
    };
    const signUV = signs.uv(idx);

    if (SHOPS.has(b.kind)) {
      const glass = new THREE.PlaneGeometry(wide - 0.4, 4).translate(0, 2, out + 0.03);
      scaleUVs(glass, (u, v) => [(u * (wide - 0.4)) / 4, v]);
      buckets.add(`shopfront|${b.style}`, place(glass));
      const awning = new THREE.BoxGeometry(wide - 1, 0.12, 1.8).rotateX(0.18).translate(0, 4.2, out + 0.9);
      buckets.add('detail', painted(place(awning, true), style.accent));
      const signW = Math.min(wide * 0.75, 12);
      buckets.add('sign', place(scaleUVs(new THREE.PlaneGeometry(signW, signW * 0.1875).translate(0, 5.1, out + 0.06), signUV)));
    } else if (b.kind === 'police') {
      // Blue-and-white so it reads as the police station from down the street.
      buckets.add('detail', painted(place(new THREE.BoxGeometry(wide + 0.1, 1.1, 0.14).translate(0, 4.4, out + 0.02)), '#1d3f9a'));
      buckets.add('detail', painted(place(new THREE.BoxGeometry(wide + 0.1, 0.25, 0.16).translate(0, 3.75, out + 0.02)), '#f4f6fa'));
      buckets.add('detail', painted(place(new THREE.BoxGeometry(3.2, 2.8, 0.12).translate(0, 1.4, out + 0.04)), '#203049'));
      buckets.add('detail', painted(place(new THREE.BoxGeometry(5, 0.2, 2.2).translate(0, 3, out + 1.1), true), '#f4f6fa'));
      const signW = Math.min(wide * 0.8, 14);
      buckets.add('sign', place(scaleUVs(new THREE.PlaneGeometry(signW, signW * 0.1875).translate(0, 6.2, out + 0.06), signUV)));
    } else {
      buckets.add('detail', painted(place(new THREE.BoxGeometry(1.8, 2.6, 0.12).translate(0, 1.3, out + 0.04)), '#4a3426'));
      buckets.add('detail', painted(place(new THREE.BoxGeometry(3.2, 0.15, 1.4).translate(0, 2.75, out + 0.7), true), style.trim));
      buckets.add('sign', place(scaleUVs(new THREE.PlaneGeometry(4.2, 0.79).translate(0, 3.1, out + 0.06), signUV)));
    }
  });

  const roofMaterial = new THREE.MeshStandardMaterial({ map: TX.roofTexture(), roughness: 1 });
  const detailMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
  for (const key of buckets.keys()) {
    const [kind, a, b] = key.split('|');
    let material;
    if (kind === 'walls') material = facadeMaterial(Number(a), b === 'true').material;
    else if (kind === 'roof') material = roofMaterial;
    else if (kind === 'detail') material = detailMaterial;
    else if (kind === 'shopfront') material = shopfrontMaterial(Number(a));
    else material = signMaterial;
    const mesh = new THREE.Mesh(buckets.merged(key), material);
    mesh.castShadow = shadows && kind !== 'sign' && kind !== 'shopfront';
    mesh.receiveShadow = shadows;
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
  return { nightMaterials, blockers, boxes };
}
