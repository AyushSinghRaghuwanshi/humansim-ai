// Realistic car bodies from mint.gg (CC0, see ASSET_LICENSES.md), drawn for cars parked at the
// kerb near the camera. Each file is one textured mesh with the wheels modelled in, so these
// stand in only while a car is standing still; once it drives off, the procedural model with
// turning wheels takes over. Their paint is part of the texture, so a car that can show one of
// these takes that model's colour everywhere (see CarVisuals) and never changes colour.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// file -> the vehicle types it can stand in for, and its paint colour (for the other meshes).
export const MINT_MODELS = [
  { file: 'beige-sedan-car', types: ['sedan'], paint: '#d8d2c4' },
  { file: 'gold-sedan-car', types: ['sedan'], paint: '#a07c50' },
  { file: 'black-sedan-car', types: ['sedan'], paint: '#2a2d31' },
  { file: 'blue-hatchback-car', types: ['hatchback'], paint: '#3d64a8' },
  { file: 'black-suv', types: ['suv'], paint: '#3a3d41' },
  { file: 'blue-electric-suv', types: ['suv'], paint: '#5a9fd6' },
  { file: 'red-sports-car', types: ['sports'], paint: '#d03c3c' },
  { file: 'black-city-taxi', types: ['taxi'], paint: '#2c2e31' },
  { file: 'white-taxi-sedan', types: ['taxi'], paint: '#ecebe6' },
  { file: 'white-step-van', types: ['delivery_van'], paint: '#efefec' },
  { file: 'blue-minivan', types: ['small_van'], paint: '#3d5f9e' },
];

// The model closest in colour to the car's own paint, or null if none fits its type.
export function mintModelFor(type, colour) {
  const own = new THREE.Color(colour);
  const other = new THREE.Color();
  let best = null, bestD = Infinity;
  for (const model of MINT_MODELS) {
    if (!model.types.includes(type)) continue;
    other.set(model.paint);
    const d = (own.r - other.r) ** 2 + (own.g - other.g) ** 2 + (own.b - other.b) ** 2;
    if (d < bestD) { bestD = d; best = model; }
  }
  return best;
}

// One model as a geometry and material, scaled so its length is `length` metres, front to +z,
// wheels on the ground, centred like the procedural models.
export async function loadMintCar(file, length) {
  const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}assets/vehicles/mint/${file}.glb`);
  let mesh = null;
  gltf.scene.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
  mesh.updateWorldMatrix(true, false);
  const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const scale = length / (box.max.z - box.min.z);
  geometry.translate(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2).scale(scale, scale, scale);
  geometry.computeBoundingSphere();
  const material = mesh.material;
  material.envMapIntensity = 0.9;
  return { geometry, material };
}
