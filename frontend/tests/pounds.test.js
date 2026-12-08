// The town is in England: every amount of money the player sees or hears is in pounds and pence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DOLLARS, formatCash, formatPrice, spokenMoney } from '../src/economy/rules.js';
import { catalogue } from '../src/economy/shopCatalogue.js';
import { checkChatLine } from '../src/npc/playerChat.js';
import { validateModelReply } from '../src/npc/dialogue.js';

const root = new URL('../', import.meta.url);
const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  return entry.isDirectory() ? files(path) : /\.(js|html)$/.test(entry.name) ? [path] : [];
});

test('no player-facing money text in the game is written in dollars', () => {
  const sources = [...files(new URL('src', root).pathname.replace(/^\/([A-Za-z]:)/, '$1')), new URL('index.html', root).pathname.replace(/^\/([A-Za-z]:)/, '$1')];
  assert.ok(sources.length > 50, 'the whole frontend is scanned');
  const found = [];
  for (const path of sources) {
    readFileSync(path, 'utf8').split('\n').forEach((line, i) => {
      // A "$" written before an amount or an interpolated amount, or the word dollars / USD in text.
      if (/\$\$\{|[\s'"`>(+-]\$\d|\bdollars?\b|\bUSD\b/i.test(line) && !/DOLLARS|dollars;|never say dollars|used dollars|Never say dollars/i.test(line)) {
        found.push(`${path}:${i + 1}: ${line.trim()}`);
      }
    });
  }
  assert.deepEqual(found, []);
});

test('prices are written and said in pounds and pence, at British prices', () => {
  assert.equal(formatPrice(3), '£3');
  assert.equal(formatPrice(3.2), '£3.20');
  assert.equal(formatPrice(0.6), '60p');
  assert.equal(formatCash(1234.5), '£001234.50');
  assert.equal(spokenMoney('That is £3.20, and the book is £9. Only £1 left.'), 'That is 3 pounds 20, and the book is 9 pounds. Only 1 pound left.');
  const prices = Object.fromEntries([...catalogue('cafe'), ...catalogue('shop', 'Old Mill Books')].map((item) => [item.id, item.price]));
  assert.ok(prices.coffee >= 2.5 && prices.coffee <= 4, 'a coffee is about £3');
  assert.ok(prices.book >= 7 && prices.book <= 12, 'a paperback is about £9');
});

test('a resident who talks in dollars is asked again', () => {
  assert.ok(DOLLARS.test('That will be $3.'));
  assert.ok(DOLLARS.test('Three dollars, please.'));
  assert.ok(!DOLLARS.test('That is three pounds twenty.'));
  const names = new Set();
  const allowed = new Set();
  assert.match(checkChatLine('That will be five dollars, thanks.', { names, allowed }), /pounds and pence/);
  assert.equal(checkChatLine('That will be five pounds, thanks.', { names, allowed }), null);
  assert.equal(validateModelReply({ line: 'Coffee is two bucks here.', intent: 'chat' }, []), null);
});
