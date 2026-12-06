// Architectural choices for each building, made deterministically from its kind, `style` and
// index in the layout. Plain numbers and strings (no Three.js), so it runs in Node tests.
// buildings.js turns these choices into geometry.

import { seededRandom } from './random.js';

// Nominal storey height and window bay width per facade group, in metres. The real values are
// stretched a little per building and per wall so every wall holds whole floors and bays.
export const FACADE_GROUPS = {
  home: { floor: 2.9, bay: 4, variants: 2 },
  apartment: { floor: 3.1, bay: 3.6, variants: 2 },
  office: { floor: 3.7, bay: 3, variants: 2 },
  shop: { floor: 3.5, bay: 4, variants: 1 }, // shops with an upper floor
  shopPlain: { floor: 3.5, bay: 4, variants: 1 }, // single-storey shops
  civic: { floor: 3.5, bay: 4, variants: 2 }, // police (variant 0) and community centre (1)
};

export const SHOP_KINDS = new Set(['shop', 'cafe', 'restaurant', 'market', 'pub']);
export const SHOPFRONT_HEIGHT = 3.6; // glazed ground floor
export const UPPER_FLOOR_FROM = 4.7; // where the first upper storey starts on a shop
const TWO_STOREY_SHOP = 7.2; // shorter shops get a plain parapet wall instead of upper windows

// Shopfront atlas rows and generic words for the projecting blade signs.
export const SHOPFRONT_ROWS = { cafe: 0, restaurant: 1, market: 2, shop: 3, pub: 1 };
const SHOP_WORDS = [
  [/pharm/i, 'Pharmacy'], [/hardware/i, 'Hardware'], [/record|music/i, 'Records'], [/surf/i, 'Surf Shop'],
  [/electr/i, 'Electronics'], [/thread|cloth|fashion|boutique/i, 'Clothing'], [/book/i, 'Books'],
  [/flor|flower/i, 'Florist'], [/bak|bread/i, 'Bakery'], [/barber|hair/i, 'Barber'], [/optic/i, 'Optician'],
  [/gift/i, 'Gifts'], [/pet/i, 'Pet Shop'], [/toy/i, 'Toys'], [/shoe/i, 'Shoes'], [/deli/i, 'Deli'],
];
const SHOP_FALLBACK = ['Pharmacy', 'Bakery', 'Books', 'Florist', 'Hardware', 'Deli', 'Gifts', 'Barber', 'Clothing', 'Optician'];
const KIND_WORDS = {
  cafe: ['Café', 'Coffee', 'Espresso Bar'],
  restaurant: ['Bistro', 'Grill', 'Kitchen', 'Diner'],
  market: ['Market', 'Grocer', 'Fresh Food'],
  pub: ['Public House'],
};

// The generic word on a shop's blade sign, e.g. "Pharmacy" or "Café".
export function shopCategory(building, index = 0) {
  if (building.kind === 'restaurant' && /chippy/i.test(building.name)) return 'Fish & Chips';
  if (building.kind === 'shop') {
    for (const [pattern, word] of SHOP_WORDS) if (pattern.test(building.name ?? '')) return word;
    return SHOP_FALLBACK[index % SHOP_FALLBACK.length];
  }
  const words = KIND_WORDS[building.kind];
  if (!words) return null;
  if (building.kind === 'cafe' && /coffee|espresso|bean/i.test(building.name ?? '')) return 'Coffee';
  if (building.kind === 'market' && /grocer/i.test(building.name ?? '')) return 'Grocer';
  return words[index % words.length];
}

export const ROOF_COLOURS = ['#b5562f', '#4d5560', '#6b4a3a', '#7d8f84', '#9a6a4a', '#5a6f86'];
export const BALCONY_PATTERNS = ['every', 'alternate', 'pairs', 'centre'];

// Everything buildings.js needs to know about one building's look.
export function buildingPlan(b, index, theme) {
  const rand = seededRandom(7919 * (index + 1) + 31 * (b.style ?? 0));
  const shop = SHOP_KINDS.has(b.kind);

  // Roofs: homes are mostly pitched, markets get a shallow metal gable, the rest are flat.
  let roof = 'flat';
  const r = rand();
  if (b.kind === 'home') roof = theme === 'british' || r < 0.45 ? 'gable' : r < 0.82 ? 'hip' : 'flat';
  else if (b.kind === 'market') roof = r < 0.6 ? 'gable' : 'flat';
  else if (b.kind === 'community_centre') roof = 'lantern';
  const shortSide = Math.min(b.width, b.depth);
  let rise = 0;
  if (roof === 'gable' || roof === 'hip') {
    rise = b.kind === 'market' ? Math.min(1.6, shortSide * 0.12) : Math.min(2.8, shortSide * 0.27, b.height - 5.4);
    if (rise < 0.8) { roof = 'flat'; rise = 0; }
  }
  const wallHeight = b.height - rise;
  let group;
  if (b.kind === 'home') group = 'home';
  else if (b.kind === 'apartment') group = 'apartment';
  else if (b.kind === 'office') group = 'office';
  else if (shop) group = wallHeight >= TWO_STOREY_SHOP ? 'shop' : 'shopPlain';
  else group = 'civic';
  const variants = FACADE_GROUPS[group].variants;
  const variant = b.kind === 'community_centre' ? 1 : b.kind === 'police' ? 0 : Math.floor(rand() * variants) % variants;
  const g = FACADE_GROUPS[group];
  const floors = Math.max(1, Math.round(wallHeight / g.floor));
  const floorHeight = shop ? g.floor : wallHeight / floors;

  return {
    group, variant, roof, rise, wallHeight, floors, floorHeight,
    // Which quarter of the lit-window pattern this building samples, so neighbours differ.
    tileOffset: [Math.floor(rand() * 2), Math.floor(rand() * 2)],
    roofColour: ROOF_COLOURS[Math.floor(rand() * ROOF_COLOURS.length)],
    balconies: b.kind === 'apartment' ? BALCONY_PATTERNS[Math.floor(rand() * BALCONY_PATTERNS.length)] : null,
    balconyColour: ['#f4f4f0', '#3b4148', '#9fb3bf'][Math.floor(rand() * 3)],
    shutters: b.kind === 'home' && rand() < (theme === 'british' ? 0.15 : 0.6),
    shutterColour: ['#3e5f55', '#2f4a6b', '#7a3b33', '#f2efe6', '#4b4b4b'][Math.floor(rand() * 5)],
    chimney: (roof === 'gable' || roof === 'hip') && rand() < (theme === 'british' ? 0.95 : 0.55),
    wallJitter: (rand() - 0.5) * 0.08, // small lightness change so a street of one style isn't cloned
    rand,
  };
}

// Split a wall of `length` metres into whole bays of roughly `nominal` metres.
export function baysFor(length, nominal) {
  const count = Math.max(1, Math.round(length / nominal));
  return { count, width: length / count };
}

// The street front: an odd number of bays, so the (central) entrance sits in the middle of a
// bay rather than between two windows.
export function frontBays(length, nominal) {
  let count = Math.max(1, Math.round(length / nominal));
  if (count % 2 === 0) count += length / nominal >= count ? 1 : -1;
  count = Math.max(1, count);
  return { count, width: length / count };
}

// Where along the facade (metres from the building centre, in the facade's own frame with +x
// to the right as seen from the street) the entrance is. `facingAngle` rotates local +z (out of
// the facade) onto the world direction the building faces.
export function entranceOffset(b, facingAngle) {
  const dx = b.entrance.x - b.x, dz = b.entrance.z - b.z;
  const local = dx * Math.cos(facingAngle) - dz * Math.sin(facingAngle);
  const wide = b.facing === 'n' || b.facing === 's' ? b.width : b.depth;
  const limit = Math.max(0, wide / 2 - 1.3);
  return Math.max(-limit, Math.min(limit, Math.abs(local) < 1e-9 ? 0 : local));
}
