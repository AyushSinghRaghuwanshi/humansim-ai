import test from 'node:test';
import assert from 'node:assert/strict';
import { backgroundFetch, backgroundRequests, ModelBusy, restBackground, withPlayerPriority } from '../src/npc/modelGate.js';

test('a player question cancels background model requests and holds new ones back until answered', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
  });
  try {
    const slow = backgroundFetch('http://localhost:11434/api/generate', {});
    assert.equal(backgroundRequests(), 1);
    let blocked;
    const answer = await withPlayerPriority(async () => {
      blocked = await backgroundFetch('http://localhost:11434/api/generate', {}).catch((error) => error);
      return 'answered';
    });
    assert.equal(answer, 'answered');
    await assert.rejects(slow, ModelBusy);
    assert.ok(blocked instanceof ModelBusy);
    assert.equal(backgroundRequests(), 0);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('background requests run one at a time and the model rests after each, leaving the card to the game', async () => {
  const realFetch = globalThis.fetch;
  let release;
  globalThis.fetch = () => new Promise((resolve) => { release = () => resolve({ ok: true }); });
  restBackground(0);
  try {
    const first = backgroundFetch('http://localhost:11434/api/generate', {});
    await assert.rejects(backgroundFetch('http://localhost:11434/api/generate', {}), ModelBusy);
    await new Promise((r) => setTimeout(r, 30));
    release();
    await first;
    // It ran about 30 ms, so it rests about 60 ms before the next background request.
    await assert.rejects(backgroundFetch('http://localhost:11434/api/generate', {}), ModelBusy);
    await new Promise((r) => setTimeout(r, 120));
    const next = backgroundFetch('http://localhost:11434/api/generate', {});
    release();
    await next;
  } finally {
    globalThis.fetch = realFetch;
    restBackground(0);
  }
});
