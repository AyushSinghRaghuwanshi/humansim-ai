// Gestures two people make together: the resident steps to the right distance, both face each
// other and share one gesture clock, and in a hug the resident steps back afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Gesture, GESTURES, envelope } from '../src/characters/gestures.js';

const side = (x, z) => {
  const s = { body: { gesture: null, forcedSpeed: null }, position: new THREE.Vector3(x, 0, z), yaw: null };
  s.face = (yaw) => { s.yaw = yaw; };
  return s;
};
const run = (g, until) => {
  const seen = [];
  for (let i = 0; i < 2000 && g.update(1 / 30); i++) seen.push(until(g));
  return seen;
};

for (const kind of ['handshake', 'hug']) {
  test(`a ${kind}: the resident walks in to arm's length, both face each other, and both share one clock`, () => {
    const player = side(0, 0);
    const resident = side(1.6, 0.2);
    const g = new Gesture(kind, player, resident);
    let gapAtAct = null;
    let walked = false;
    run(g, (x) => {
      if (resident.body.forcedSpeed > 0) walked = true;
      if (x.phase === 'act' && gapAtAct == null) {
        gapAtAct = x.distance;
        assert.equal(Math.abs(player.yaw - resident.yaw + Math.PI) < 1e-9 || Math.abs(resident.yaw - player.yaw - Math.PI) < 1e-9, true);
        assert.equal(player.body.gesture.t, resident.body.gesture.t);
        assert.equal(player.body.gesture.kind, kind);
      }
    });
    assert.ok(walked, 'the legs walk while stepping in');
    const spec = GESTURES[kind];
    assert.ok(Math.abs(gapAtAct - Math.hypot(spec.gap, spec.side ?? 0)) < 0.03, `gap ${gapAtAct}`);
    assert.equal(player.body.gesture, null);
    assert.equal(resident.body.forcedSpeed, null);
  });
}

test('after a hug the resident steps back out of the embrace, walking backwards', () => {
  const resident = side(1, 0);
  const g = new Gesture('hug', side(0, 0), resident);
  let backwards = false;
  run(g, () => { if (resident.body.forcedSpeed < 0) backwards = true; });
  assert.ok(backwards);
  assert.ok(g.distance > 0.7, `ends ${g.distance} apart`);
});

test('a wave needs no stepping, and a cut-short gesture lets both go at once', async () => {
  const resident = side(2, 0);
  const g = new Gesture('wave', side(0, 0), resident);
  g.update(1 / 30);
  assert.equal(g.phase, 'act');
  assert.equal(resident.position.x, 2);
  g.end();
  await g.finished;
  assert.equal(resident.body.gesture, null);
  assert.equal(g.update(1 / 30), false);
});

test('a gesture eases in and out rather than snapping', () => {
  assert.equal(envelope(0, 0.2, 0.2), 0);
  assert.equal(envelope(0.5, 0.2, 0.2), 1);
  assert.equal(envelope(1, 0.2, 0.2), 0);
  assert.ok(envelope(0.1, 0.2, 0.2) > 0 && envelope(0.1, 0.2, 0.2) < 1);
});
