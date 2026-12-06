import test from 'node:test';
import assert from 'node:assert/strict';
import { backgroundFetch, backgroundRequests, ModelBusy, withPlayerPriority } from '../src/npc/modelGate.js';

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
