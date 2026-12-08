// Realistic car bodies from mint.gg (CC0, see ASSET_LICENSES.md), drawn for cars parked at the
// near the camera. Each file is one textured mesh with the wheels modelled in; the loader cuts
// those wheels out (see cutWheels) so the game's own turning, steering wheels go in their place
// and the same body can drive. Their paint is part of the texture, so a car that can show one of
// these takes that model's colour everywhere (see CarVisuals) and never changes colour.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// file -> the vehicle types it can stand in for, and its paint colour (for the other meshes).
export const MINT_MODELS = [
  { file: 'beige-sedan-car', types: ['sedan'], paint: '#d8d2c4' },
  { file: 'gold-sedan-car', types: ['sedan'], paint: '#a07c50' },
  { file: 'black-sedan-car', types: ['sedan', 'luxury'], paint: '#2a2d31' },
  { file: 'blue-hatchback-car', types: ['hatchback'], paint: '#3d64a8' },
  // Pickups have no model of their own; a full-size SUV stretched to their length stands in.
  { file: 'black-suv', types: ['suv', 'pickup'], paint: '#3a3d41' },
  { file: 'blue-electric-suv', types: ['suv', 'pickup'], paint: '#5a9fd6' },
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
  const wheels = cutWheels(geometry);
  geometry.computeBoundingSphere();
  const material = mesh.material;
  material.envMapIntensity = 0.9;
  return { geometry, material, wheels };
}

// Finds the four modelled wheels and removes their triangles, so a body with no wheels is left.
// Only the tyres touch the ground, so the vertices at ground level, grouped by corner, give each
// wheel's centre; its radius is the circle round that centre (in the side view) that the most
// tread vertices lie on. Returns the wheels as {x, z, radius, front}, or null if any is missing.
export function cutWheels(geometry) {
  const pos = geometry.attributes.position;
  const corners = new Map();
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) > 0.03) continue;
    const key = `${pos.getX(i) > 0 ? 1 : -1},${pos.getZ(i) > 0 ? 1 : -1}`;
    const c = corners.get(key) ?? { x: 0, z: 0, n: 0 };
    c.x += pos.getX(i); c.z += pos.getZ(i); c.n++;
    corners.set(key, c);
  }
  if (corners.size !== 4) return null;
  const wheels = [...corners.values()].map(({ x, z, n }) => {
    const wheel = { x: x / n, z: z / n, front: z > 0 };
    let best = 0;
    for (let r = 0.24; r <= 0.56; r += 0.01) {
      let hits = 0;
      for (let i = 0; i < pos.count; i++) {
        if (Math.abs(pos.getX(i) - wheel.x) > 0.1) continue;
        const d = Math.hypot(pos.getY(i) - r, pos.getZ(i) - wheel.z);
        if (Math.abs(d - r) < 0.012) hits++;
      }
      if (hits > best) { best = hits; wheel.radius = r; }
    }
    return wheel;
  });
  if (wheels.some((w) => !w.radius)) return null;
  // All four are the same size; the median ignores one caught on a brake disc instead of the tread.
  const sizes = wheels.map((w) => w.radius).sort((a, b) => a - b);
  for (const w of wheels) w.radius = (sizes[1] + sizes[2]) / 2;
  // A vertex belongs to a wheel if it lies inside that wheel's disc (side view) and near its
  // tread across. A triangle goes only if all three of its corners do.
  const inWheel = (i) => wheels.some((w) => Math.abs(Math.abs(pos.getX(i)) - Math.abs(w.x)) < 0.2
    && Math.sign(pos.getX(i)) === Math.sign(w.x)
    && Math.hypot(pos.getY(i) - w.radius, pos.getZ(i) - w.z) <= w.radius * 1.04);
  const index = geometry.index;
  const kept = [];
  for (let t = 0; t < index.count; t += 3) {
    const a = index.getX(t), b = index.getX(t + 1), c = index.getX(t + 2);
    if (!(inWheel(a) && inWheel(b) && inWheel(c))) kept.push(a, b, c);
  }
  geometry.setIndex(kept);
  return wheels;
}
