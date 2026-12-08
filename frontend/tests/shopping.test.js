import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogue } from '../src/economy/shopCatalogue.js';
import { PlayerHands, Pocket } from '../src/economy/inventory.js';
import { PROP_SHAPES } from '../src/characters/handProps.js';
import { VenueService } from '../src/world/venueService.js';

const memory = () => {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
};

test('each kind of place sells its own things, and every one can be held in the hand', () => {
  assert.deepEqual(catalogue('cafe').map((i) => i.id), ['tea', 'coffee', 'cake']);
  assert.deepEqual(catalogue('shop', 'Old Mill Books').map((i) => i.id), ['book', 'newspaper']);
  assert.deepEqual(catalogue('restaurant', 'The Chippy').map((i) => i.id), ['chips', 'tea']);
  assert.deepEqual(catalogue('shop', 'Somewhere Else').map((i) => i.id), ['snack', 'fizzy']);
  assert.deepEqual(catalogue('school'), []);
  const all = ['cafe', 'pub', 'restaurant', 'market'].flatMap((kind) => catalogue(kind))
    .concat(['Books', 'Records', 'Pharmacy', 'Bakery', 'Barbers', 'Hardware', 'Electronics', 'Palm Threads', 'Surf Co.', 'Corner Shop', 'Beech Florist', 'Crown Tailors'].flatMap((name) => catalogue('shop', name)));
  for (const item of all) {
    assert.ok(PROP_SHAPES.includes(item.prop), `${item.id} has a hand prop`);
    assert.ok(['keep', 'drink', 'eat'].includes(item.use));
    assert.ok(item.price > 0 && item.stock > 0);
  }
});

test('the till says whether a sale can go ahead without making it, and each item has its own stock', () => {
  const service = new VenueService({ id: 'books', name: 'Old Mill Books' }, 4, 'shop');
  const world = { minute: 12 * 60, scheduledOpen: () => true, closed: new Map() };
  const wallet = { cash: 5, spend(price) { this.cash -= price; } };
  assert.deepEqual(service.menu(world).map((i) => [i.id, i.price]), [['book', 9], ['newspaper', 1.8]]);
  assert.deepEqual(service.quote(world, 'book', wallet.cash), { ok: false, reason: 'cannot afford', item: service.menu(world)[0], cash: 5 });
  assert.equal(service.quote(world, 'coffee', 50).reason, 'not sold here');
  assert.equal(wallet.cash, 5, 'asking costs nothing');
  assert.equal(service.deliver(world, wallet, 'newspaper').id, 'newspaper');
  assert.equal(Math.round(wallet.cash * 100), 320);
  const left = Object.fromEntries(service.menu(world).map((i) => [i.id, i.stock]));
  assert.equal(left.newspaper, 19);
  assert.equal(left.book, 12, 'only what was sold goes down');
  world.closed.set(4, true);
  assert.equal(service.quote(world, 'newspaper', 50).reason, 'closed');
});

test('things bought to keep go in the pocket, and it remembers them', () => {
  const storage = memory();
  const pocket = new Pocket(storage);
  assert.equal(pocket.describe(), 'Your pocket is empty.');
  pocket.add({ id: 'book', name: 'a paperback book' });
  pocket.add({ id: 'book', name: 'a paperback book' });
  pocket.add({ id: 'newspaper', name: 'a newspaper' });
  const again = new Pocket(storage);
  assert.equal(again.count('book'), 2);
  assert.equal(again.total, 3);
  assert.equal(again.describe(), 'In your pocket: paperback book ×2, a newspaper.');
});

const fakePlayer = () => {
  const moves = [];
  const body = {
    prop: null,
    holdProp(prop) { this.prop = prop; },
    dropProp() { const prop = this.prop; this.prop = null; return prop; },
    play(move) { moves.push(move); },
    moveLength: () => 4,
  };
  return { health: 50, body, moves };
};

test('a drink is held, drunk for a few seconds with the drinking move, then gone', () => {
  const player = fakePlayer();
  const notices = [];
  const hands = new PlayerHands({ player, pocket: new Pocket(memory()), hud: { showNotice: (t) => notices.push(t) } });
  hands.receive({ id: 'coffee', name: 'a coffee', use: 'drink', comfort: 5 }, 'cup');
  assert.equal(player.body.prop, 'cup');
  hands.update(1);
  assert.deepEqual(player.moves, ['give', 'drink']);
  hands.update(2);
  assert.equal(player.body.prop, 'cup', 'still drinking');
  hands.update(2.5);
  assert.equal(player.body.prop, null);
  assert.equal(player.health, 55);
  assert.deepEqual(notices, ['You finished a coffee.']);
  assert.equal(hands.busy, false);
});

test('a kept thing is held for a moment and then pocketed', () => {
  const player = fakePlayer();
  const pocket = new Pocket(memory());
  let shown = null;
  const hands = new PlayerHands({ player, pocket, hud: { showNotice() {}, setPocket: (p) => { shown = p.total; } } });
  hands.receive({ id: 'book', name: 'a paperback book', use: 'keep', comfort: 0 }, 'book');
  hands.update(0.6);
  assert.equal(pocket.count('book'), 0);
  hands.update(1);
  assert.equal(pocket.count('book'), 1);
  assert.equal(shown, 1);
  assert.equal(player.body.prop, null);
  assert.deepEqual(player.moves, ['give'], 'reaches out to take it, nothing else');
});
