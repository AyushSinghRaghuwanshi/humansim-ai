// What a room looks like inside: a theme from the kind of place and its name (a bookshop, a
// pharmacy, a pub, a tandoori restaurant...) and a colour scheme picked per building, so two
// cafÃ©s on the same street are not identical. Only looks change here: the floor plan that
// people walk, sit and fetch on (interiors.js, roomPeople.js) stays the same for each kind.
import { seededRandom } from './random.js';

const SHOP_THEMES = [
  [/book/i, 'books'],
  [/record|music|vinyl/i, 'records'],
  [/pharmac|chemist/i, 'pharmacy'],
  [/baker|bread|patisser/i, 'bakery'],
  [/barber|hair|cuts/i, 'barber'],
  [/hardware|tool|diy/i, 'hardware'],
  [/electr|phone|mobile|games|gadget/i, 'electronics'],
  [/thread|cloth|fashion|wear|tailor|boutique|sneaker|shoe|surf/i, 'clothes'],
  [/florist|flower/i, 'florist'],
  [/jewel/i, 'jeweller'],
  [/toy/i, 'toys'],
  [/bike|cycle/i, 'bikes'],
];

const RESTAURANT_THEMES = [
  [/tandoori|curry|spice|lotus|masala|india|bombay|dragon|wok|china/i, 'spice'],
  [/pizz|trattoria|casa|italia|bella|pasta/i, 'trattoria'],
  [/diner|grill|burger/i, 'diner'],
];

export function roomTheme(kind, name = '') {
  if (kind === 'shop') return SHOP_THEMES.find(([pattern]) => pattern.test(name))?.[1] ?? 'general';
  if (kind === 'market') return 'supermarket';
  if (kind === 'restaurant') return RESTAURANT_THEMES.find(([pattern]) => pattern.test(name))?.[1] ?? 'bistro';
  return kind;
}

// Colour schemes per theme: walls, lower wall, trim, counter, wood, accent.
const PALETTES = {
  cafe: [
    { wall: '#e9dcc6', lower: '#2f5a4b', trim: '#8a6040', counter: '#2f5a4b', wood: '#9b6d47', accent: '#d9a441' },
    { wall: '#f1e6d6', lower: '#26394f', trim: '#b08a5c', counter: '#26394f', wood: '#c09366', accent: '#d36b4f' },
    { wall: '#efe3cf', lower: '#b5583a', trim: '#6e4a33', counter: '#c86a46', wood: '#7a5238', accent: '#e2c36b' },
    { wall: '#e4e8e2', lower: '#5e7f6a', trim: '#d9d4c7', counter: '#f0ede6', wood: '#c9a77d', accent: '#2f4c3e' },
    { wall: '#f4ece0', lower: '#e8e2d6', trim: '#3a3a3c', counter: '#2b2b2e', wood: '#d8c7a8', accent: '#e0603a' },
    { wall: '#dce6ea', lower: '#e9a83a', trim: '#2f3a44', counter: '#e9a83a', wood: '#7a5238', accent: '#2f3a44' },
  ],
  pub: [
    { wall: '#7a2f2c', lower: '#3b2419', trim: '#b4884a', counter: '#4a2c1e', wood: '#5a3826', accent: '#c9a45a' },
    { wall: '#2f4a3a', lower: '#3a2418', trim: '#b4884a', counter: '#4b2d1d', wood: '#5c3a27', accent: '#d7b46a' },
    { wall: '#283a56', lower: '#352117', trim: '#a07a44', counter: '#3e271a', wood: '#553524', accent: '#c4a062' },
  ],
  bistro: [
    { wall: '#f2ece2', lower: '#384b5c', trim: '#b9a789', counter: '#384b5c', wood: '#8f6646', accent: '#a2352f' },
    { wall: '#ece3d5', lower: '#6b2f35', trim: '#c4a47a', counter: '#6b2f35', wood: '#6f4a33', accent: '#d8b56b' },
  ],
  spice: [
    { wall: '#b4462f', lower: '#4f1f1a', trim: '#d8a640', counter: '#5a2a1d', wood: '#6b3a24', accent: '#e8b84a' },
    { wall: '#d79a3e', lower: '#5c2a1c', trim: '#7a2a2a', counter: '#6b2f20', wood: '#7b4a2c', accent: '#2e5e6b' },
  ],
  trattoria: [
    { wall: '#e8d4b4', lower: '#a8553a', trim: '#5e7a4a', counter: '#a8553a', wood: '#8a5a38', accent: '#3f6b3a' },
    { wall: '#f0e2c8', lower: '#3f6b3a', trim: '#a8553a', counter: '#7e4a30', wood: '#9a6a44', accent: '#c13b2f' },
  ],
  diner: [
    { wall: '#f3efe6', lower: '#b8262c', trim: '#c9cdd0', counter: '#d43a3a', wood: '#d9dcdf', accent: '#2a7fb8' },
    { wall: '#e9f4f3', lower: '#2c8c8a', trim: '#c9cdd0', counter: '#2c8c8a', wood: '#e2e4e6', accent: '#f2c14a' },
  ],
  home: [
    { wall: '#e9e1d3', lower: '#d8cfbf', trim: '#f4f1ea', counter: '#ddd4bd', wood: '#a47750', accent: '#65796b' },
    { wall: '#dfe6ea', lower: '#d0d8dc', trim: '#f4f4f2', counter: '#e8e6e0', wood: '#7c5a40', accent: '#3f5f80' },
    { wall: '#efe0d6', lower: '#e2d1c4', trim: '#f6f0ea', counter: '#d9cbb7', wood: '#b88a5e', accent: '#a3534a' },
    { wall: '#e3e8da', lower: '#d4dbc8', trim: '#f2f3ee', counter: '#e6e1d4', wood: '#8f6a4a', accent: '#c48a3a' },
  ],
  office: [
    { wall: '#e6e7e4', lower: '#5d6a73', trim: '#c9ccc9', counter: '#7c6657', wood: '#b69671', accent: '#2f6f9f' },
    { wall: '#eceae4', lower: '#3c4a44', trim: '#d0cec8', counter: '#5b6168', wood: '#d2c3a8', accent: '#d36b2f' },
  ],
  school: [
    { wall: '#f2ecd8', lower: '#4f86a8', trim: '#d9d4c2', counter: '#b69671', wood: '#c7a57a', accent: '#e0a83a' },
    { wall: '#e9f0e2', lower: '#6c9a5a', trim: '#d9d4c2', counter: '#b69671', wood: '#c7a57a', accent: '#d1584a' },
  ],
  community_centre: [
    { wall: '#ece6d8', lower: '#7a6a8a', trim: '#d5cdbb', counter: '#8a6e58', wood: '#b49270', accent: '#4f8a6a' },
  ],
  police: [
    { wall: '#e4e7ea', lower: '#23395b', trim: '#c9ccd0', counter: '#2c4268', wood: '#8a8f96', accent: '#e4c24a' },
  ],
  books: [
    { wall: '#e8dfcc', lower: '#2d4636', trim: '#5a3d2b', counter: '#5a3d2b', wood: '#5a3d2b', accent: '#9b3a2e' },
    { wall: '#ece4d2', lower: '#4a2c22', trim: '#3f2a1e', counter: '#6b4630', wood: '#6b4630', accent: '#2d4f6b' },
  ],
  records: [
    { wall: '#2b2b30', lower: '#1d1d22', trim: '#d64b3a', counter: '#26262b', wood: '#3a3530', accent: '#f0c23a' },
    { wall: '#3a5f6b', lower: '#22343a', trim: '#e8d6a8', counter: '#22343a', wood: '#4a3a2e', accent: '#e86a4a' },
  ],
  pharmacy: [{ wall: '#f4f6f5', lower: '#dfe8e5', trim: '#2e9b6a', counter: '#f4f6f5', wood: '#eef1f0', accent: '#2e9b6a' }],
  bakery: [
    { wall: '#f4e9d4', lower: '#d9b98a', trim: '#8a5a34', counter: '#e9dcc2', wood: '#a87444', accent: '#c45a3a' },
    { wall: '#eef0ea', lower: '#9bb8c4', trim: '#7a5a3a', counter: '#f2ede2', wood: '#b88452', accent: '#3a6e8a' },
  ],
  barber: [{ wall: '#ecebe6', lower: '#1f2a33', trim: '#c23a3a', counter: '#20272e', wood: '#6a4a34', accent: '#2a5aa8' }],
  hardware: [{ wall: '#dfe2e0', lower: '#7d868a', trim: '#e0a020', counter: '#5b6064', wood: '#8a9094', accent: '#d8402a' }],
  electronics: [{ wall: '#eef1f4', lower: '#c9d0d6', trim: '#20262c', counter: '#f2f4f6', wood: '#e8ebee', accent: '#2a7fd8' }],
  clothes: [
    { wall: '#f1efea', lower: '#d9d4cb', trim: '#1f1f22', counter: '#e9e5dd', wood: '#c4a27e', accent: '#d46a8a' },
    { wall: '#e9eef0', lower: '#c3ccd2', trim: '#2a2f35', counter: '#2a2f35', wood: '#a88a68', accent: '#3a8a9a' },
  ],
  florist: [{ wall: '#eef2e6', lower: '#6f8f5a', trim: '#e6e1d4', counter: '#7a5a3a', wood: '#8a6a48', accent: '#d8577a' }],
  jeweller: [{ wall: '#f0ebe2', lower: '#2a2230', trim: '#c9a85a', counter: '#2a2230', wood: '#3a2c38', accent: '#c9a85a' }],
  toys: [{ wall: '#f6f0dc', lower: '#3a8ad0', trim: '#f2c12e', counter: '#e2453a', wood: '#d8b27a', accent: '#4aa84a' }],
  bikes: [{ wall: '#e6e8e4', lower: '#2c3236', trim: '#e2632a', counter: '#2c3236', wood: '#8a9094', accent: '#e2632a' }],
  general: [
    { wall: '#eef0ec', lower: '#2f6b8a', trim: '#e0e3e0', counter: '#936e52', wood: '#a5aeaa', accent: '#d2523a' },
    { wall: '#f2efe6', lower: '#6b3a6b', trim: '#e2ddd2', counter: '#5a5f66', wood: '#b6bcb8', accent: '#e8a43a' },
  ],
  supermarket: [
    { wall: '#f4f5f2', lower: '#2b8a4a', trim: '#e8eae6', counter: '#e8eae6', wood: '#d9dcd8', accent: '#e8a020' },
    { wall: '#f3f4f6', lower: '#1f5fa8', trim: '#e6e8ea', counter: '#e6e8ea', wood: '#d6d9dc', accent: '#e2452e' },
  ],
};

// Floors: kind of surface and its base colour.
const FLOORS = {
  cafe: ['wood', '#a47a55'], pub: ['carpet', '#6a2430'], bistro: ['tile', '#d9d2c4'], spice: ['tile', '#b8865a'],
  trattoria: ['tile', '#b45e3e'], diner: ['check', '#e8e8e8'], home: ['wood', '#a8825c'], apartment: ['wood', '#b48c66'],
  office: ['carpet', '#5d6670'], school: ['vinyl', '#c8c4b4'], community_centre: ['wood', '#c09a6a'], police: ['vinyl', '#a9adb0'],
  books: ['wood', '#8a6446'], records: ['check', '#2a2a2a'], pharmacy: ['vinyl', '#e4e8e6'], bakery: ['tile', '#cfc3ad'],
  barber: ['check', '#efefef'], hardware: ['concrete', '#9a9a96'], electronics: ['vinyl', '#dfe2e4'], clothes: ['wood', '#c8a882'],
  florist: ['concrete', '#a8a59c'], jeweller: ['carpet', '#3a3040'], toys: ['vinyl', '#d8e6ee'], bikes: ['concrete', '#8f918e'],
  general: ['vinyl', '#cfccc2'], supermarket: ['vinyl', '#e6e6e0'],
};

export function roomStyle(kind, building = {}) {
  const theme = roomTheme(kind, building.name ?? '');
  let code = Array.from(`${building.id}:${building.name}`).reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 11);
  // Mix the bits, so neighbours such as "Café" and "Café 2" land far apart.
  code = Math.imul(code ^ (code >>> 16), 0x45d9f3b) >>> 0;
  code = Math.imul(code ^ (code >>> 16), 0x45d9f3b) >>> 0;
  const rand = seededRandom((code ^ (code >>> 16)) >>> 0);
  const options = PALETTES[theme] ?? PALETTES[kind] ?? PALETTES.home;
  const palette = options[Math.floor(rand() * options.length)];
  const [floor, floorColour] = FLOORS[theme] ?? FLOORS[kind] ?? ['vinyl', '#c8c4b8'];
  const hospitality = ['cafe', 'pub', 'restaurant'].includes(kind);
  const warm = hospitality || ['home', 'apartment', 'books', 'records', 'jeweller'].includes(theme);
  return { kind, theme, rand, ...palette, floor, floorColour, hospitality, lamp: warm ? '#ffd3a0' : '#fff4e6',
    lowerHeight: theme === 'pub' ? 1.25 : hospitality ? 1.03 : ['school', 'office', 'home', 'apartment'].includes(kind) ? 0.12 : 0.9 };
}

const pick = (rand, list) => list[Math.floor(rand() * list.length)];
const SPINES = ['#7a2c2a', '#24395a', '#2f5a3e', '#d9c9a3', '#8a5a2a', '#4a2a4a', '#b8862e', '#1f1f24', '#9a3d2e', '#567a8a', '#e2dccb'];
const SLEEVES = ['#e04a3a', '#f0c23a', '#2a7fd8', '#1f1f22', '#f2efe8', '#8a3ab8', '#3aa86a', '#e8783a', '#d94a8a'];
const GOODS = ['#be6750', '#668267', '#d5af66', '#748caa', '#e2452e', '#f0c23a', '#2a7fd8', '#f2efe8'];
const PHARMACY = ['#f6f7f6', '#e8f2ef', '#f2dfe6', '#dfe9f4', '#2e9b6a', '#f6f7f6'];
const BREAD = ['#c8955a', '#b57a42', '#d9ac70', '#a8692e', '#e2c08a'];
const CLOTHES = ['#1f2a44', '#e8e4da', '#9a2f3a', '#3f6b4a', '#c9a24a', '#2a2a2e', '#d46a8a', '#6a8ab8', '#b8b2a6'];
const PETALS = ['#e2456a', '#f2c12e', '#f6f2f0', '#c43a6a', '#e8783a', '#a84ad0', '#f29ab8'];

// Fittings for a theme on top of the kind's floor plan. `box` takes
// (x, z, width, depth, height, colour, collision, bottom); nothing added here blocks walking
// except along the back wall, behind where people walk.
export function themeFittings(style, box) {
  const { theme, rand } = style;
  const shelfUnits = [-3, -1, 1];
  const tiers = [0.12, 0.54, 0.96, 1.38];
  const backWall = (x0, x1, height, colour, collision = true) => box((x0 + x1) / 2, -4.72, x1 - x0, 0.36, height, colour, collision);
  // A glass fridge door: a frame and a handle, with the lit shelves showing through.
  const fridgeDoor = (x) => {
    for (const dx of [-0.44, 0.44]) box(x + dx, -4.52, 0.04, 0.04, 1.75, '#9aa3a8', false, 0.18);
    for (const y of [0.18, 1.9]) box(x, -4.52, 0.92, 0.04, 0.05, '#9aa3a8', false, y);
    box(x + 0.36, -4.49, 0.03, 0.03, 0.6, '#d9dde0', false, 0.8);
    for (const y of [0.33, 0.73, 1.13, 1.53]) box(x, -4.66, 0.86, 0.3, 0.02, '#f2f6f8', false, y);
  };

  // What sits on each shelf tier of the three shop units, in a row along z.
  const stock = (fill) => {
    for (const x of shelfUnits) for (const [t, y] of tiers.entries()) {
      let z = -2.05;
      while (z < 0.22) z += fill(x, y + 0.055, z, t) ?? 0.4;
    }
  };

  switch (theme) {
    case 'books':
    case 'records': {
      const books = theme === 'books';
      stock((x, y, z) => {
        const w = books ? 0.035 + rand() * 0.035 : 0.018;
        const h = books ? 0.2 + rand() * 0.12 : 0.31;
        box(x, z + w / 2, books ? 0.2 + rand() * 0.05 : 0.31, w, h, pick(rand, books ? SPINES : SLEEVES), false, y);
        return w + (books ? 0.004 : 0.03);
      });
      // Floor-to-ceiling shelving along the back wall, filled the same way.
      backWall(-3.6, 2.2, 2.6, style.wood);
      for (const y of [0.25, 0.75, 1.25, 1.75, 2.25]) {
        box(-0.7, -4.52, 5.8, 0.06, 0.035, style.trim, false, y - 0.035);
        for (let x = -3.55; x < 2.15;) {
          const w = books ? 0.035 + rand() * 0.04 : 0.02;
          box(x + w / 2, -4.62, w, books ? 0.2 : 0.3, books ? 0.2 + rand() * 0.14 : 0.31, pick(rand, books ? SPINES : SLEEVES), false, y);
          x += w + (books ? 0.004 : 0.012);
        }
      }
      break;
    }
    case 'pharmacy':
    case 'general':
    case 'electronics':
    case 'toys':
    case 'hardware': {
      const colours = theme === 'pharmacy' ? PHARMACY : theme === 'hardware' ? ['#d8402a', '#e0a020', '#3a6ea8', '#5b6064', '#2f7a3a', '#c9ccc9']
        : theme === 'electronics' ? ['#1f2328', '#f2f4f6', '#2a7fd8', '#3a3f46', '#d9dde2'] : theme === 'toys' ? ['#e2453a', '#f2c12e', '#3a8ad0', '#4aa84a', '#a84ad0', '#f08a2e'] : GOODS;
      // Rows of packs with small gaps.
      for (const x of shelfUnits) for (const y of tiers) {
        for (let z = -2.02; z < 0.18;) {
          const d = 0.14 + rand() * 0.16, h = 0.12 + rand() * 0.2;
          box(x + 0.02, z + d / 2, 0.3 + rand() * 0.1, d, h, pick(rand, colours), false, y + 0.055);
          z += d + 0.025;
        }
      }
      if (theme === 'pharmacy') {
        backWall(-3.6, 2.2, 2.2, '#f6f7f6');
        box(-0.7, -4.53, 5.8, 0.04, 0.3, style.accent, false, 2.25); // green band
        box(2.6, -4.86, 0.6, 0.06, 0.6, '#2e9b6a', false, 2.2); // cross sign
        box(2.6, -4.82, 0.2, 0.05, 0.5, '#f6f7f6', false, 2.25);
        box(2.6, -4.82, 0.5, 0.05, 0.2, '#f6f7f6', false, 2.4);
      } else if (theme === 'hardware') {
        backWall(-3.6, 2.2, 2.4, '#b8a37a'); // pegboard
        for (let x = -3.4; x < 2.1; x += 0.35) for (const y of [0.9, 1.4, 1.9]) {
          box(x, -4.5, 0.05 + rand() * 0.08, 0.06, 0.18 + rand() * 0.25, pick(rand, ['#5b6064', '#d8402a', '#e0a020', '#2b2b2e']), false, y);
        }
      } else if (theme === 'electronics') {
        backWall(-3.6, 2.2, 0.9, '#f2f4f6');
        for (let x = -3.2; x < 2; x += 1.1) {
          box(x, -4.6, 0.95, 0.05, 0.56, '#14181c', false, 1.3);
          box(x, -4.57, 0.86, 0.02, 0.48, pick(rand, ['#2a5f9a', '#3a8a6a', '#8a4a9a', '#c46a3a']), false, 1.34);
        }
      } else {
        // Drinks fridges with lit shelves along the back wall.
        backWall(-3.6, 2.2, 2.05, '#e8ebee');
        for (let x = -3.3; x < 2.1; x += 0.95) {
          fridgeDoor(x);
          for (const y of [0.35, 0.75, 1.15, 1.55]) for (let k = -0.35; k <= 0.36; k += 0.1) {
            box(x + k, -4.62, 0.07, 0.07, 0.24, pick(rand, ['#c42a2a', '#2a7fd8', '#f0c23a', '#3aa86a', '#f2efe8', '#e8783a']), false, y);
          }
        }
      }
      break;
    }
    case 'supermarket': {
      for (const x of shelfUnits) {
        box(x, -0.9, 0.78, 2.4, 0.06, style.lower, false, 1.75); // aisle header
        for (const y of tiers) {
          box(x + 0.38, -0.9, 0.015, 2.4, 0.04, '#f6f6f2', false, y + 0.02); // price strip
          for (let z = -2.02; z < 0.18;) {
            const d = 0.12 + rand() * 0.12, h = 0.14 + rand() * 0.18;
            box(x + 0.02, z + d / 2, 0.34, d, h, pick(rand, GOODS), false, y + 0.055);
            z += d + 0.015;
          }
        }
      }
      backWall(-3.6, 2.2, 2.05, '#e8ebee');
      for (let x = -3.3; x < 2.1; x += 0.95) {
        fridgeDoor(x);
        for (const y of [0.35, 0.75, 1.15, 1.55]) for (let k = -0.35; k <= 0.36; k += 0.12) {
          box(x + k, -4.62, 0.1, 0.12, 0.18, pick(rand, ['#f2efe8', '#2a7fd8', '#e8c040', '#3aa86a', '#e2452e']), false, y);
        }
      }
      box(-0.7, -4.53, 5.8, 0.05, 0.3, style.accent, false, 2.2);
      break;
    }
    case 'bakery':
    case 'florist': {
      const bakery = theme === 'bakery';
      for (const x of shelfUnits) for (const y of tiers) {
        for (let z = -1.95; z < 0.15; z += 0.36) {
          if (bakery) {
            box(x, z, 0.4, 0.3, 0.03, '#b08a5a', false, y + 0.055); // basket
            for (let k = 0; k < 3; k++) box(x - 0.1 + k * 0.1, z, 0.09, 0.24, 0.08 + rand() * 0.04, pick(rand, BREAD), false, y + 0.085);
          } else {
            box(x, z, 0.24, 0.24, 0.22, '#3a5a46', false, y + 0.055); // bucket
            for (let k = 0; k < 4; k++) {
              box(x - 0.08 + rand() * 0.16, z - 0.08 + rand() * 0.16, 0.04, 0.04, 0.2, '#4f7a3a', false, y + 0.27);
              box(x - 0.08 + rand() * 0.16, z - 0.08 + rand() * 0.16, 0.12, 0.12, 0.1, pick(rand, PETALS), false, y + 0.42);
            }
          }
        }
      }
      // A glass-topped display at the till.
      box(3, -2.7, 1.25, 1.95, 0.3, '#dfeef2', false, 1.05);
      backWall(-3.6, 2.2, bakery ? 1.9 : 0.9, style.wood);
      if (bakery) for (const y of [0.6, 1.1, 1.6]) for (let x = -3.4; x < 2.1; x += 0.22) box(x, -4.6, 0.18, 0.22, 0.1, pick(rand, BREAD), false, y);
      break;
    }
    case 'clothes':
    case 'barber':
    case 'jeweller':
    case 'bikes': {
      if (theme === 'clothes') {
        for (const x of shelfUnits) {
          box(x, -0.9, 0.04, 2.4, 0.04, '#c9ccd0', false, 1.6); // rail
          for (let z = -2.0; z < 0.2; z += 0.075) {
            const h = 0.6 + rand() * 0.35;
            box(x + (rand() - 0.5) * 0.04, z, 0.42, 0.05, h, pick(rand, CLOTHES), false, 1.58 - h);
          }
        }
        backWall(-3.6, 2.2, 0.45, style.counter);
        for (let x = -3.4; x < 2.1; x += 0.3) box(x, -4.65, 0.24, 0.28, 0.1, pick(rand, CLOTHES), false, 0.45); // folded jumpers
        box(-3.9, -4.86, 0.8, 0.04, 1.9, '#d8e2e6', false, 0.3); // mirror
      } else if (theme === 'barber') {
        backWall(-3.6, 2.2, 0.85, style.counter);
        for (let x = -3.0; x < 2.1; x += 1.4) {
          box(x, -4.86, 1.0, 0.04, 1.1, '#d8e2e6', false, 1.1); // mirror
          box(x, -3.9, 0.6, 0.6, 0.5, '#20272e', false, 0); // barber chair base
          box(x, -3.9, 0.62, 0.62, 0.12, '#7a1f24', false, 0.5);
          box(x, -4.18, 0.6, 0.1, 0.7, '#7a1f24', false, 0.6);
        }
        for (const x of shelfUnits) for (const y of tiers) for (let z = -1.95; z < 0.15; z += 0.2) {
          box(x, z, 0.08, 0.08, 0.18, pick(rand, ['#2a5aa8', '#f2efe8', '#c23a3a', '#1f2a33', '#d9a441']), false, y + 0.055);
        }
      } else if (theme === 'jeweller') {
        for (const x of shelfUnits) {
          box(x, -0.9, 0.74, 2.38, 0.3, '#e6f0f2', false, 0.96); // glass case
          for (let z = -1.9; z < 0.1; z += 0.22) box(x, z, 0.1, 0.1, 0.03, pick(rand, ['#e8c45a', '#d9dde2', '#c9a85a', '#e85a7a']), false, 0.99);
        }
        backWall(-3.6, 2.2, 1.0, style.counter);
        box(-0.7, -4.53, 5.8, 0.03, 1.2, '#3a2c38', false, 1.2);
      } else {
        for (const x of shelfUnits) for (let z = -1.9; z < 0.2; z += 0.55) {
          // A bike standing in a rack: two wheels and a frame.
          const colour = pick(rand, ['#e2632a', '#2a7fd8', '#1f1f22', '#3aa86a', '#d8d8d8']);
          box(x + 0.4, z - 0.22, 0.04, 0.6, 0.6, '#1c1c1e', false, 0.02);
          box(x + 0.4, z + 0.22, 0.04, 0.6, 0.6, '#1c1c1e', false, 0.02);
          box(x + 0.4, z, 0.05, 0.7, 0.05, colour, false, 0.55);
          box(x + 0.4, z + 0.08, 0.05, 0.05, 0.45, colour, false, 0.3);
        }
        backWall(-3.6, 2.2, 2.4, '#b8a37a');
        for (let x = -3.4; x < 2.1; x += 0.4) box(x, -4.5, 0.12, 0.08, 0.2, pick(rand, ['#1f1f22', '#e2632a', '#5b6064']), false, 1.2 + rand() * 0.8);
      }
      break;
    }
    case 'cafe': {
      // Espresso machine with group heads, cups on top, a grinder and a cake cabinet.
      box(-0.62, -3.75, 0.95, 0.5, 0.42, '#c9cdd0', false, 1.1);
      box(-0.62, -3.49, 0.86, 0.03, 0.14, style.accent, false, 1.3);
      for (const dx of [-0.25, 0, 0.25]) {
        box(-0.62 + dx, -3.45, 0.08, 0.1, 0.06, '#2a2a2c', false, 1.22);
        box(-0.62 + dx, -3.42, 0.08, 0.08, 0.06, '#f2efe8', false, 1.12);
      }
      for (let i = 0; i < 6; i++) box(-0.95 + i * 0.13, -3.75, 0.08, 0.08, 0.07, '#f2efe8', false, 1.52);
      box(0.2, -3.8, 0.18, 0.2, 0.4, '#2a2a2c', false, 1.1);
      box(0.2, -3.8, 0.14, 0.14, 0.12, '#6b4630', false, 1.5);
      box(1.45, -3.63, 0.85, 0.5, 0.36, '#dfeef2', false, 1.1);
      for (const dx of [-0.25, 0, 0.25]) box(1.45 + dx, -3.63, 0.18, 0.18, 0.08, pick(rand, ['#e8d2a8', '#6b3a24', '#f2c8d2', '#d9a441']), false, 1.16);
      break;
    }
    case 'pub': {
      // Beer pumps, a mirrored back bar and rows of bottles.
      for (let i = 0; i < 6; i++) {
        const x = -1.6 + i * 0.32;
        box(x, -3.45, 0.06, 0.06, 0.12, '#c9a45a', false, 1.1);
        box(x, -3.45, 0.04, 0.04, 0.3, pick(rand, ['#1f1f22', '#f2efe8', '#7a2a2a']), false, 1.22);
      }
      box(-1.55, -4.86, 2.4, 0.03, 1.3, '#cfd6d8', false, 1.15); // mirror behind the bottle shelves
      box(-1.55, -4.83, 2.55, 0.04, 0.08, style.accent, false, 2.45);
      break;
    }
    case 'bistro':
    case 'spice':
    case 'trattoria':
    case 'diner': {
      // Tablecloths, plates and glasses; a kitchen pass on the back wall.
      for (const x of [-2.5, 2.5]) for (const z of [-1.5, 1.35]) {
        if (theme !== 'diner') {
          box(x, z, 1.3, 0.9, 0.02, theme === 'spice' ? '#e8c84a' : theme === 'trattoria' ? '#e8e2d8' : '#f6f4ef', false, 0.785);
          box(x, z, 1.32, 0.92, 0.16, theme === 'trattoria' ? '#c13b2f' : '#f2efe8', false, 0.63);
        }
        for (const side of [-1, 1]) {
          box(x, z + side * 0.24, 0.24, 0.24, 0.015, '#f6f6f4', false, 0.81);
          box(x + 0.18, z + side * 0.24, 0.05, 0.05, 0.14, '#dfe8ea', false, 0.81);
        }
        box(x, z, 0.05, 0.05, 0.1, theme === 'spice' ? '#e8a020' : '#f2efe8', false, 0.81);
      }
      if (theme === 'trattoria') {
        box(3.6, -4.4, 1.2, 0.9, 1.1, '#a8553a', false, 0); // pizza oven
        box(3.6, -4.4, 0.9, 0.7, 0.5, '#8a4430', false, 1.1);
        box(3.6, -3.94, 0.5, 0.02, 0.3, '#2a1a14', false, 0.75);
      }
      break;
    }
    case 'office': {
      for (const x of [-3.9, 3.9]) box(x, 3.6, 0.5, 0.6, 1.3, '#8a9096', false); // filing cabinets
      box(-0.7, -4.75, 2.2, 0.05, 0.85, '#f2f4f2', false, 1.75); // whiteboard above the cabinet
      for (let i = 0; i < 4; i++) box(-1.5 + i * 0.5, -4.72, 0.3, 0.02, 0.2, pick(rand, ['#2a7fd8', '#e2452e', '#3aa86a']), false, 1.95 + rand() * 0.4);
      break;
    }
    case 'school': {
      // Display board, coloured trays and a reading corner along the back wall.
      box(-3.4, -4.86, 1.6, 0.03, 1.0, style.accent, false, 1.3);
      for (let i = 0; i < 8; i++) box(-4.0 + (i % 4) * 0.4, -4.84, 0.3, 0.02, 0.36, pick(rand, ['#f2efe8', '#f2c12e', '#3a8ad0', '#e2453a']), false, 1.36 + Math.floor(i / 4) * 0.46);
      box(3.4, -4.7, 1.6, 0.35, 0.9, style.wood, false);
      for (let i = 0; i < 12; i++) box(2.75 + (i % 4) * 0.42, -4.62, 0.36, 0.3, 0.12, pick(rand, ['#e2453a', '#3a8ad0', '#f2c12e', '#4aa84a']), false, 0.1 + Math.floor(i / 4) * 0.27);
      for (let i = 0; i < 26; i++) box(-4.2 + i * 0.32, -4.86, 0.22, 0.02, 0.22, pick(rand, ['#e2453a', '#3a8ad0', '#f2c12e', '#4aa84a', '#a84ad0']), false, 2.8);
      break;
    }
    case 'community_centre':
    case 'police': {
      box(-3.4, -4.86, 1.8, 0.03, 1.1, theme === 'police' ? '#2c4268' : '#b8956a', false, 1.2); // noticeboard
      for (let i = 0; i < 6; i++) box(-4.0 + (i % 3) * 0.55, -4.84, 0.36, 0.02, 0.46, pick(rand, ['#f2efe8', '#f2e6a8', '#d8e8f2', '#f2d8d8']), false, 1.3 + Math.floor(i / 3) * 0.52);
      if (theme === 'community_centre') {
        box(3.6, -4.55, 1.2, 0.6, 0.75, '#c9ccc9', false); // tea table and urn
        box(3.4, -4.55, 0.3, 0.3, 0.42, '#b9bec2', false, 0.75);
        for (let i = 0; i < 5; i++) box(3.85 + (i % 2) * 0.1, -4.5, 0.08, 0.08, 0.09, '#f2efe8', false, 0.75);
      }
      break;
    }
    case 'home':
    case 'apartment': {
      box(-2.5, -0.9, 2.4, 1.6, 0.012, style.accent, false, 0.004); // rug
      box(0, -4.75, 1.4, 0.3, 0.6, style.wood, false); // sideboard
      box(0, -4.8, 1.1, 0.04, 0.62, '#1c1f24', false, 1.0); // television
      break;
    }
    default:
  }
}
