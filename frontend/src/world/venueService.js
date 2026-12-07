import { seededRandom } from './random.js';

const JOBS = {
  cafe: { role: 'barista', item: 'a cup of tea', price: 3, stock: 16, comfort: 5 },
  pub: { role: 'bartender', item: 'a lemonade', price: 4, stock: 14, comfort: 5 },
  restaurant: { role: 'server', item: 'a hot meal', price: 8, stock: 12, comfort: 15 },
  market: { role: 'market clerk', item: 'a piece of fruit', price: 2, stock: 24, comfort: 4 },
  shop: { role: 'shop assistant', item: 'a snack', price: 3, stock: 20, comfort: 6 },
  school: { role: 'teacher' },
};

const FIRST_NAMES = { f: ['Amelia', 'Grace', 'Iona', 'Priya', 'Sophie'], m: ['Adam', 'Callum', 'Jamie', 'Samir', 'Theo'] };
const SURNAMES = ['Brooks', 'Clarke', 'Foster', 'Hall', 'Shaw', 'Turner', 'Wright'];

export class VenueService {
  constructor(building, node, kind) {
    this.building = building;
    this.node = node;
    this.job = JOBS[kind];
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
    this.stock = this.job?.stock ?? 0;
  }

  offer(world) {
    this.restock(world.minute);
    if (!this.job?.item || !this.stock || !this.isOpen(world)) return null;
    const { item, price } = this.job;
    return { item, price, stock: this.stock };
  }

  deliver(world, wallet) {
    const offer = this.offer(world);
    if (!offer) return null;
    if (wallet.cash < offer.price) return null;
    wallet.spend(offer.price);
    this.stock--;
    return { ...offer, comfort: this.job.comfort };
  }
}
