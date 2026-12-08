// What the player carries: things bought to keep go in their pocket (saved in the browser), and
// something to eat or drink is had on the spot, in their hand, then gone.
import { PLAYER_MAX_HEALTH } from '../combat/rules.js';

const KEY = 'humansim.pocket.v1';
const USE_DELAY = 1; // seconds between taking a drink or a bite and starting on it
const POCKET_DELAY = 1.4; // seconds a kept thing is held before it goes in the pocket

export class Pocket {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    this.items = [];
    try { this.items = JSON.parse(storage?.getItem(KEY) ?? '[]').filter((i) => i?.id && i.count > 0); } catch { /* fresh start */ }
  }

  add(item) {
    const entry = this.items.find((i) => i.id === item.id);
    if (entry) entry.count++;
    else this.items.push({ id: item.id, name: item.name, count: 1 });
    this.save();
  }

  count(id) {
    return this.items.find((i) => i.id === id)?.count ?? 0;
  }

  get total() {
    return this.items.reduce((sum, i) => sum + i.count, 0);
  }

  describe() {
    if (!this.items.length) return 'Your pocket is empty.';
    return `In your pocket: ${this.items.map((i) => (i.count > 1 ? `${i.name.replace(/^(a|an) /, '')} ×${i.count}` : i.name)).join(', ')}.`;
  }

  save() {
    try { this.storage?.setItem(KEY, JSON.stringify(this.items)); } catch { /* storage full or off */ }
  }
}

// The player's hands: something handed over is held, then drunk, eaten or pocketed.
export class PlayerHands {
  constructor({ player, pocket, hud }) {
    Object.assign(this, { player, pocket, hud });
    this.using = null; // { item, seconds, stage }
  }

  get busy() {
    return Boolean(this.using);
  }

  // The item (from the shop catalogue) and the prop to hold for it.
  receive(item, prop) {
    this.finish();
    this.player.body.holdProp(prop);
    this.player.body.play('give'); // reaching out to take it
    this.using = { item, seconds: item.use === 'keep' ? POCKET_DELAY : USE_DELAY, stage: 'holding' };
  }

  update(dt) {
    const { using } = this;
    if (!using) return;
    using.seconds -= dt;
    if (using.seconds > 0) return;
    const { item } = using;
    if (item.use === 'keep') {
      this.pocket.add(item);
      this.hud.showNotice(`You put ${item.name} in your pocket.`);
      this.hud.setPocket?.(this.pocket);
      this.finish();
    } else if (using.stage === 'holding') {
      using.stage = 'using';
      using.seconds = this.player.body.moveLength(item.use);
      this.player.body.play(item.use);
    } else {
      this.player.health = Math.min(PLAYER_MAX_HEALTH, this.player.health + item.comfort);
      this.hud.showNotice(`You finished ${item.name}.`);
      this.finish();
    }
  }

  // Let go of whatever is in hand (finished, or interrupted).
  finish() {
    if (!this.using) return;
    this.using = null;
    this.player.body.dropProp();
  }
}
