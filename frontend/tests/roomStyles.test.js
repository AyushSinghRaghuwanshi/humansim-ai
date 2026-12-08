import test from 'node:test';
import assert from 'node:assert/strict';
import { roomStyle, roomTheme, themeFittings } from '../src/world/roomStyles.js';

test('a shop gets an interior that suits its name', () => {
  assert.equal(roomTheme('shop', 'Albion Books'), 'books');
  assert.equal(roomTheme('shop', 'Bramley Pharmacy 2'), 'pharmacy');
  assert.equal(roomTheme('shop', 'Beech Florist'), 'florist');
  assert.equal(roomTheme('shop', 'Chapel Lane Corner Shop'), 'general');
  assert.equal(roomTheme('market', 'Bramley Market'), 'supermarket');
  assert.equal(roomTheme('restaurant', 'Bramley Tandoori'), 'spice');
  assert.equal(roomTheme('pub', 'The Crown'), 'pub');
});

test('two cafés on the same street are coloured differently, and each always the same way', () => {
  const look = (id, name) => roomStyle('cafe', { id, name });
  const styles = Array.from({ length: 8 }, (_, i) => look(`b${i}`, `Bramley Café ${i + 1}`));
  assert.ok(new Set(styles.map((s) => s.lower)).size > 2);
  assert.equal(look('b1', 'Bramley Café 2').lower, styles[1].lower);
});

test('theme fittings only block walking along the back wall, behind the staff spots', () => {
  const kinds = { shop: ['Books', 'Records', 'Pharmacy', 'Bakery', 'Barber', 'Hardware', 'Phones', 'Fashion', 'Florist', 'Jewellers', 'Toys', 'Bikes', 'Corner Shop'],
    market: ['Market'], cafe: ['Café'], pub: ['Pub'], restaurant: ['Tandoori', 'Trattoria', 'Diner', 'Bistro'],
    home: ['House'], apartment: ['Flat'], office: ['Offices'], school: ['School'], community_centre: ['Centre'], police: ['Police'] };
  for (const [kind, names] of Object.entries(kinds)) for (const name of names) {
    const pieces = [];
    themeFittings(roomStyle(kind, { id: name, name }), (x, z, width, depth, height, colour, collision = true) =>
      pieces.push({ x, z, width, depth, height, colour, collision }));
    assert.ok(pieces.length > 0, `${kind} ${name} has fittings`);
    for (const p of pieces) {
      assert.ok(Number.isFinite(p.x + p.z + p.width + p.depth + p.height), `${kind} ${name}: finite size`);
      if (p.collision) assert.ok(p.z + p.depth / 2 <= -4.5 && p.x + p.width / 2 <= 2.3, `${kind} ${name}: solid piece at ${p.x}, ${p.z}`);
    }
  }
});
