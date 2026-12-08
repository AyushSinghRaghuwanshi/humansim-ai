import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrestFine, deliveryPay, racePay, formatCash } from '../src/economy/rules.js';

test('an arrest fine grows with stars but never takes more than you have', () => {
  assert.equal(arrestFine(1000, 1), 90);
  assert.ok(arrestFine(1000, 4) > arrestFine(1000, 1));
  assert.equal(arrestFine(30, 5), 30);
  assert.equal(arrestFine(0, 3), 0);
});

test('longer deliveries pay more, and a quick one earns a tip', () => {
  assert.ok(deliveryPay(350, 0) > deliveryPay(150, 0));
  assert.ok(deliveryPay(200, 60) > deliveryPay(200, 5));
});

test('a faster race pays more', () => {
  assert.ok(racePay(30) > racePay(5));
  assert.equal(racePay(-3), racePay(0));
});

test('cash is shown as an arcade counter in pounds and pence', () => {
  assert.equal(formatCash(150), '£000150.00');
  assert.equal(formatCash(46.8), '£000046.80');
  assert.equal(formatCash(-5), '£000000.00');
});
