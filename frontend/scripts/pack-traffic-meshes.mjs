// Packs the four CC0 Quaternius OBJ/MTL pairs into one compressed, material-baked glTF.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { VEHICLE_TYPES } from '../src/traffic/vehicleTypes.js';

const [directory] = process.argv.slice(2);
if (!directory) throw new Error('Pass the folder with the Cars Pack OBJ and MTL files.');

// GLTFExporter reads its serialised buffers through FileReader in the browser.
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};

const source = {
  sedan: ['NormalCar1', ['Blue']],
  hatchback: ['NormalCar2', ['LightBlue']],
  suv: ['SUV', ['White']],
  sports: ['SportsCar', ['Orange', 'DarkOrange']],
};
const scene = new THREE.Scene();
const loader = new OBJLoader();

function pack(name, pieces, data) {
  const geometry = mergeVertices(mergeGeometries(pieces));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true }));
  mesh.name = name;
  if (data) mesh.userData = data;
  scene.add(mesh);
}

function sideBounds(parts, transform, splitAxles = false) {
  const boxes = Array.from({ length: splitAxles ? 4 : 2 }, () => new THREE.Box3());
  const point = new THREE.Vector3();
  for (const { position, start, count } of parts) for (let i = start; i < start + count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(transform);
    const side = point.x < 0 ? 1 : 0;
    const axle = splitAxles && point.z < 0 ? 2 : 0;
    boxes[side + axle].expandByPoint(point);
  }
  return boxes;
}

for (const [type, [name, paint]] of Object.entries(source)) {
  const raw = await readFile(join(directory, `${name}.obj`), 'utf8');
  const mtl = await readFile(join(directory, `${name}.mtl`), 'utf8');
  const diffuse = new Map([...mtl.matchAll(/newmtl ([^\s]+)\s+[\s\S]*?^Kd (\S+) (\S+) (\S+)/gm)]
    .map(([, material, r, g, b]) => [material, [Number(r), Number(g), Number(b)]]));
  const pieces = [], shell = [], wheelParts = [];
  const lightParts = { head: [], tail: [] };
  loader.parse(raw).traverse((mesh) => {
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const count = geometry.attributes.position.count;
    const position = geometry.attributes.position;
    const wheel = /wheel/i.test(mesh.name);
    const colours = new Float32Array(count * 3);
    const mask = new Float32Array(count);
    const groups = geometry.groups.length ? geometry.groups : [{ start: 0, count, materialIndex: 0 }];
    for (const group of groups) {
      const material = materials[group.materialIndex].name;
      if (!diffuse.has(material)) throw new Error(`${name}: missing diffuse colour for ${material}`);
      const repaint = paint.includes(material);
      const rgb = repaint ? [1, 1, 1] : diffuse.get(material);
      const light = material === 'Headlights' ? 'head' : material === 'TailLights' ? 'tail' : null;
      if (light) lightParts[light].push({ position, start: group.start, count: group.count });
      for (let i = group.start; i < group.start + group.count; i++) {
        colours.set(rgb, i * 3);
        mask[i] = Number(repaint);
      }
    }
    geometry.clearGroups();
    geometry.deleteAttribute('uv');
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    geometry.setAttribute('paintMask', new THREE.BufferAttribute(mask, 1));
    pieces.push(geometry);
    if (wheel) wheelParts.push({ position, start: 0, count });
    else shell.push(geometry);
  });
  const bounds = new THREE.Box3();
  for (const geometry of pieces) {
    geometry.computeBoundingBox();
    bounds.union(geometry.boundingBox);
  }
  const size = bounds.getSize(new THREE.Vector3());
  const centre = bounds.getCenter(new THREE.Vector3());
  const spec = VEHICLE_TYPES[type];
  const transform = new THREE.Matrix4().makeScale(spec.width / size.x, spec.roof / size.y, spec.length / size.z)
    .multiply(new THREE.Matrix4().makeTranslation(-centre.x, -bounds.min.y, -centre.z));
  const wheels = sideBounds(wheelParts, transform, true).map((box, i) => {
    if (box.isEmpty()) throw new Error(`${name} has no vertices for wheel ${i}.`);
    const { x, y, z } = box.getCenter(new THREE.Vector3());
    return { x, y, z, front: i < 2, radius: (box.max.y - box.min.y) / 2, width: box.max.x - box.min.x };
  });
  const lights = {};
  for (const [kind, parts] of Object.entries(lightParts)) {
    lights[kind] = sideBounds(parts, transform).map((box, i) => {
      if (box.isEmpty()) throw new Error(`${name} has no ${kind} lamp on side ${i}.`);
      const { x, y, z } = box.getCenter(new THREE.Vector3());
      return { x, y, z: kind === 'head' ? box.max.z : box.min.z };
    });
  }
  for (const geometry of pieces) geometry.applyMatrix4(transform).normalizeNormals();
  pack(type, pieces);
  pack(`${type}_close`, shell, { wheels, lights });
}

const packed = await new GLTFExporter().parseAsync(scene, { binary: true });
await writeFile(new URL('../public/assets/vehicles/traffic.glbpack', import.meta.url), gzipSync(new Uint8Array(packed), { level: 9 }));
