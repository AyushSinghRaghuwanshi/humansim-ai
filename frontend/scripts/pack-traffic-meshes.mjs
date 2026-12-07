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
for (const [type, [name, paint]] of Object.entries(source)) {
  const raw = await readFile(join(directory, `${name}.obj`), 'utf8');
  const mtl = await readFile(join(directory, `${name}.mtl`), 'utf8');
  const diffuse = new Map([...mtl.matchAll(/newmtl ([^\s]+)\s+[\s\S]*?^Kd (\S+) (\S+) (\S+)/gm)]
    .map(([, material, r, g, b]) => [material, [Number(r), Number(g), Number(b)]]));
  const pieces = [];
  loader.parse(raw).traverse((mesh) => {
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const count = geometry.attributes.position.count;
    const colours = new Float32Array(count * 3);
    const mask = new Float32Array(count);
    const groups = geometry.groups.length ? geometry.groups : [{ start: 0, count, materialIndex: 0 }];
    for (const group of groups) {
      const material = materials[group.materialIndex].name;
      if (!diffuse.has(material)) throw new Error(`${name}: missing diffuse colour for ${material}`);
      const repaint = paint.includes(material);
      const rgb = repaint ? [1, 1, 1] : diffuse.get(material);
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
  });
  const geometry = mergeVertices(mergeGeometries(pieces));
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox;
  const size = bounds.getSize(new THREE.Vector3());
  const centre = bounds.getCenter(new THREE.Vector3());
  const spec = VEHICLE_TYPES[type];
  geometry.translate(-centre.x, -bounds.min.y, -centre.z).scale(spec.width / size.x, spec.roof / size.y, spec.length / size.z);
  geometry.normalizeNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true }));
  mesh.name = type;
  scene.add(mesh);
}

const packed = await new GLTFExporter().parseAsync(scene, { binary: true });
await writeFile(new URL('../public/assets/vehicles/traffic.glbpack', import.meta.url), gzipSync(new Uint8Array(packed), { level: 9 }));
