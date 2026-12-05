import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildingPlan, baysFor, frontBays, entranceOffset, shopCategory, FACADE_GROUPS, SHOP_KINDS, UPPER_FLOOR_FROM,
} from '../src/world/buildingStyle.js';

const layout = JSON.parse(readFileSync(new URL('../public/city/city_layout.json', import.meta.url)));
const FACING = { s: 0, n: Math.PI, e: Math.PI / 2, w: -Math.PI / 2 };

test('building plans are deterministic and keep each building inside its layout height', () => {
  layout.buildings.forEach((b, i) => {
    const a = buildingPlan(b, i), c = buildingPlan(b, i);
    for (const key of ['group', 'variant', 'roof', 'rise', 'wallHeight', 'floors', 'roofColour', 'balconies']) assert.deepEqual(a[key], c[key]);
    assert.ok(a.variant < FACADE_GROUPS[a.group].variants);
    assert.ok(Math.abs(a.wallHeight + a.rise - b.height) < 1e-9, 'roof sits within the layout height');
    assert.ok(a.floorHeight > 2.4 && a.floorHeight < 4.5, `${b.id} floor height ${a.floorHeight}`);
    if (a.group === 'shop') assert.ok(a.wallHeight >= UPPER_FLOOR_FROM + 2.5, 'upper windows fit under the roof');
  });
});

test('kinds get distinct architecture and streets are varied', () => {
  const plans = layout.buildings.map((b, i) => ({ b, p: buildingPlan(b, i) }));
  const homes = plans.filter(({ b }) => b.kind === 'home');
  const roofs = new Set(homes.map(({ p }) => p.roof));
  assert.ok(roofs.has('gable') && roofs.has('hip'), 'homes have pitched and hipped roofs');
  assert.ok(new Set(homes.map(({ p }) => p.roofColour)).size >= 3);
  assert.ok(plans.filter(({ b }) => b.kind === 'apartment').every(({ p }) => p.balconies));
  assert.equal(new Set(plans.filter(({ b }) => b.kind === 'apartment').map(({ p }) => p.balconies)).size > 1, true);
  for (const { b, p } of plans) {
    if (b.kind === 'office') assert.equal(p.group, 'office');
    if (SHOP_KINDS.has(b.kind)) assert.ok(p.group === 'shop' || p.group === 'shopPlain');
    if (b.kind === 'police' || b.kind === 'community_centre') assert.equal(p.group, 'civic');
  }
  assert.equal(plans.find(({ b }) => b.kind === 'community_centre').p.roof, 'lantern');
});

test('bays split walls evenly, and street fronts centre a bay on the door', () => {
  for (const len of [3, 7.9, 12, 16, 17.5, 24.8]) {
    const bays = baysFor(len, 4);
    assert.ok(Math.abs(bays.count * bays.width - len) < 1e-9);
    const front = frontBays(len, 4);
    assert.equal(front.count % 2, 1);
    assert.ok(Math.abs(front.count * front.width - len) < 1e-9);
  }
  layout.buildings.forEach((b) => {
    const x = entranceOffset(b, FACING[b.facing]);
    const wide = b.facing === 'n' || b.facing === 's' ? b.width : b.depth;
    assert.ok(Math.abs(x) <= wide / 2 - 1.2, `${b.id} door stays on the facade`);
  });
});

test('shops get generic category words for their blade signs', () => {
  assert.equal(shopCategory({ kind: 'shop', name: 'Flamingo Pharmacy' }), 'Pharmacy');
  assert.equal(shopCategory({ kind: 'shop', name: 'Seaside Hardware' }), 'Hardware');
  assert.equal(shopCategory({ kind: 'cafe', name: 'Coral Bean Café' }), 'Coffee');
  assert.equal(shopCategory({ kind: 'market', name: 'Harbourside Grocers' }), 'Grocer');
  assert.equal(shopCategory({ kind: 'home', name: '11 Tamarind Court' }), null);
  layout.buildings.forEach((b, i) => {
    if (SHOP_KINDS.has(b.kind)) assert.match(shopCategory(b, i), /^[A-Z][\p{L} ]+$/u);
  });
});
