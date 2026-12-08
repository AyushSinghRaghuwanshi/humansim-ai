import { seededRandom } from './random.js';
import { catalogue } from '../economy/shopCatalogue.js';

const JOBS = {
  cafe: { role: 'barista' },
  pub: { role: 'bartender' },
  restaurant: { role: 'server' },
  market: { role: 'market clerk' },
  shop: { role: 'shop assistant' },
  school: { role: 'teacher' },
};

const FIRST_NAMES = { f: ['Amelia', 'Grace', 'Iona', 'Priya', 'Sophie'], m: ['Adam', 'Callum', 'Jamie', 'Samir', 'Theo'] };
const SURNAMES = ['Brooks', 'Clarke', 'Foster', 'Hall', 'Shaw', 'Turner', 'Wright'];

export class VenueService {
  constructor(building, node, kind) {
    this.building = building;
    this.node = node;
    this.job = JOBS[kind];
    this.items = this.job ? catalogue(kind, building.name) : [];
    this.stock = new Map();
    if (!this.job) return;
    const code = Array.from(`${building.id}:${building.name}`).reduce((hash, letter) => (Math.imul(hash, 31) + letter.charCodeAt(0)) >>> 0, 7);
    const rand = seededRandom(code);
    const gender = rand() < 0.5 ? 'f' : 'm';
    const choose = (items) => items[Math.floor(rand() * items.length)];
    const first = choose(FIRST_NAMES[gender]);
    this.staff = {
      name: `${first} ${choose(SURNAMES)}`, gender, outfit: gender === 'f' ? 'Business_Female_01' : 'Business_Male_01',
      resident: { id: -1 - code, age: 24 + Math.floor(rand() * 35), occupation: this.job.role,
        traits: Array.from({ length: 8 }, () => 0.28 + rand() * 0.46), relationships: {} },
    };
  }

  isOpen(world) {
    return world.scheduledOpen(this.node) && !world.closed.has(this.node);
  }

  restock(minute) {
    const day = Math.floor(minute / 1440);
    if (this.day === day) return;
    this.day = day;
    this.stock = new Map(this.items.map((item) => [item.id, item.stock]));
  }

  // Everything on sale now, with how many are left.
  menu(world) {
    this.restock(world.minute);
    if (!this.items.length || !this.isOpen(world)) return [];
    return this.items.map((item) => ({ ...item, item: item.name, stock: this.stock.get(item.id) ?? 0 }));
  }

  // The main thing they sell (the counter prompt orders this).
  offer(world) {
    return this.menu(world).find((item) => item.stock > 0) ?? null;
  }

  // Whether a sale of `id` to someone holding `cash` can go ahead, without making it.
  quote(world, id, cash) {
    const item = this.menu(world).find((entry) => entry.id === id);
    if (!item) return { ok: false, reason: this.isOpen(world) ? 'not sold here' : 'closed' };
    if (item.stock <= 0) return { ok: false, reason: 'sold out', item };
    if (cash < item.price) return { ok: false, reason: 'cannot afford', item, cash };
    return { ok: true, item };
  }

  // The sale itself: paid for and taken from stock, or null if it can't go ahead.
  deliver(world, wallet, id = this.offer(world)?.id) {
    const { ok, item } = this.quote(world, id, wallet.cash);
    if (!ok) return null;
    wallet.spend(item.price);
    this.stock.set(id, item.stock - 1);
    return item;
  }
}
