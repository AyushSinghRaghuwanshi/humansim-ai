// Small things a person carries in their hand: a cup of tea, a book, an apple. Each is a few
// simple shapes, centred on the palm, sized in metres.
import * as THREE from 'three';

const materials = new Map();
const material = (colour) => {
  if (!materials.has(colour)) materials.set(colour, new THREE.MeshStandardMaterial({ color: colour, roughness: 0.7 }));
  return materials.get(colour);
};
const cylinder = (top, bottom, height, colour, y = 0) => {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, height, 12), material(colour));
  mesh.position.y = y;
  return mesh;
};
const box = (x, y, z, colour, dy = 0) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(x, y, z), material(colour));
  mesh.position.y = dy;
  return mesh;
};
const ball = (radius, colour, sy = 1, y = 0) => {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 8), material(colour));
  mesh.scale.y = sy;
  mesh.position.y = y;
  return mesh;
};

const SHAPES = {
  cup: () => [cylinder(0.042, 0.034, 0.09, '#f2efe8'), cylinder(0.038, 0.038, 0.004, '#6b4226', 0.044)],
  glass: () => [cylinder(0.034, 0.03, 0.12, '#d8e8e0'), cylinder(0.03, 0.028, 0.08, '#f3d36b', -0.015)],
  bottle: () => [cylinder(0.03, 0.03, 0.15, '#9ccbe0'), cylinder(0.012, 0.02, 0.05, '#9ccbe0', 0.1)],
  can: () => [cylinder(0.032, 0.032, 0.12, '#c8342c')],
  plate: () => [cylinder(0.11, 0.09, 0.015, '#f4f1ea', -0.03), box(0.12, 0.04, 0.08, '#c9863f', -0.005)],
  tray: () => [box(0.16, 0.04, 0.1, '#ffffff', -0.02), box(0.14, 0.03, 0.08, '#e3b85d', 0.01)],
  pastry: () => [ball(0.05, '#d59a52', 0.6)],
  bag: () => [box(0.1, 0.13, 0.03, '#e2b23a')],
  bar: () => [box(0.12, 0.025, 0.05, '#5a2f1d')],
  apple: () => [ball(0.042, '#b8312d')],
  banana: () => [box(0.17, 0.03, 0.035, '#f1d146')],
  roll: () => [ball(0.06, '#e0b97a', 0.6)],
  loaf: () => [box(0.22, 0.09, 0.1, '#c8873e')],
  book: () => [box(0.15, 0.2, 0.035, '#2f5d8a'), box(0.14, 0.19, 0.03, '#f1ece0')],
  record: () => [box(0.3, 0.3, 0.01, '#222222'), box(0.12, 0.12, 0.012, '#d24b3a')],
  box: () => [box(0.09, 0.06, 0.04, '#ffffff'), box(0.092, 0.02, 0.042, '#3e8d5a')],
  paper: () => [box(0.03, 0.3, 0.22, '#e9e6dd')],
  torch: () => [cylinder(0.02, 0.02, 0.16, '#303438'), cylinder(0.028, 0.022, 0.03, '#d8d0a0', 0.09)],
  cloth: () => [box(0.16, 0.05, 0.12, '#7a4c8f')],
  comb: () => [box(0.14, 0.03, 0.006, '#3a3a3a')],
  earphones: () => [box(0.05, 0.07, 0.025, '#f5f5f5')],
  glasses: () => [box(0.14, 0.04, 0.02, '#1b1b1b')],
  flowers: () => [cylinder(0.025, 0.015, 0.18, '#4d7a3a', -0.04), ball(0.06, '#d9487a', 0.8, 0.07)],
};

// A carried item of the named shape (unknown shapes are a small parcel).
export function handProp(shape) {
  const prop = new THREE.Group();
  prop.name = `prop:${shape}`;
  for (const part of (SHAPES[shape] ?? SHAPES.box)()) {
    part.castShadow = true;
    prop.add(part);
  }
  return prop;
}

export const PROP_SHAPES = Object.keys(SHAPES);
