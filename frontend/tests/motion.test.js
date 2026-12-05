import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyLanguage, chooseFall, chooseStagger, fallCurve, movementProfile } from '../src/characters/motion.js';
import { seededRandom } from '../src/world/random.js';

test('each resident keeps one bounded, seeded movement profile, and residents differ', () => {
  const a = movementProfile(seededRandom(1)), again = movementProfile(seededRandom(1)), b = movementProfile(seededRandom(2));
  assert.deepEqual(a, again);
  assert.notDeepEqual(a, b);
  for (let seed = 0; seed < 200; seed++) {
    const p = movementProfile(seededRandom(seed), Array.from({ length: 8 }, () => (seed % 7) / 6));
    assert.ok(p.walkScale > 0.8 && p.walkScale < 1.2);
    assert.ok(p.turnRate >= 4.5 && p.turnRate <= 10);
    assert.ok(p.reactionDelay > 0.05 && p.reactionDelay < 0.6);
  }
});

test('falls follow the push: forward, backward and both sides', () => {
  const profile = movementProfile(seededRandom(3));
  const rand = seededRandom(4);
  // Facing +z (heading 0); the character's left is +x.
  assert.equal(chooseFall({ x: 0, z: 1 }, 0, 0, profile, rand).direction, 'forward');
  assert.equal(chooseFall({ x: 0, z: -1 }, 0, 0, profile, rand).direction, 'backward');
  assert.equal(chooseFall({ x: 1, z: 0 }, 0, 0, profile, rand).direction, 'left');
  assert.equal(chooseFall({ x: -1, z: 0 }, 0, 0, profile, rand).direction, 'right');
  // Turned to face +x, a push along +x is now a push in the back.
  assert.equal(chooseFall({ x: 1, z: 0 }, Math.PI / 2, 0, profile, rand).direction, 'forward');
  // A runner pushed gently from the side still pitches forward.
  assert.equal(chooseFall({ x: 0.3, z: -0.1 }, 0, 6, profile, rand).direction, 'forward');
});

test('falls vary between knockdowns and settle without bouncing back up', () => {
  const profile = movementProfile(seededRandom(5));
  const rand = seededRandom(6);
  const falls = Array.from({ length: 12 }, () => chooseFall({ x: 0, z: -1 }, 0, 0, profile, rand));
  assert.ok(new Set(falls.map((f) => f.armVariant)).size > 1);
  assert.ok(new Set(falls.map((f) => f.twist.toFixed(3))).size === falls.length);
  const fall = falls[0];
  let previous = 0, peak = 0;
  for (let t = 0; t <= 4; t += 1 / 60) {
    const { tip } = fallCurve(fall, t);
    assert.ok(tip >= 0 && tip <= 1);
    peak = Math.max(peak, tip);
    if (t > fall.stumbleTime + fall.dropTime + 0.05) assert.ok(tip >= previous - 1e-9); // settles, no bounce
    previous = tip;
  }
  assert.ok(fallCurve(fall, 4).done);
  assert.ok(Math.abs(fallCurve(fall, 4).tip - fall.restLean) < 0.01 && peak <= 1);
});

test('stronger hits stagger people with poor balance more often', () => {
  const steady = { ...movementProfile(seededRandom(7)), balance: 0.9 };
  const shaky = { ...movementProfile(seededRandom(7)), balance: 0.3 };
  const count = (profile, strength) => Array.from({ length: 300 }, (_, i) =>
    chooseStagger({ x: 0, z: -1 }, 0, strength, profile, seededRandom(i))).filter(Boolean).length;
  assert.ok(count(shaky, 0.8) > count(steady, 0.8));
  assert.ok(count(shaky, 0.8) > count(shaky, 0.3));
});

test('body language reflects fatigue, sadness and fear but stays subtle', () => {
  const profile = movementProfile(seededRandom(8));
  const calm = bodyLanguage(profile, { fatigue: 0, sadness: 0, fear: 0 });
  const tired = bodyLanguage(profile, { fatigue: 1, sadness: 0.8, fear: 0.6 });
  assert.ok(tired.spineLean > calm.spineLean && tired.headPitch > calm.headPitch && tired.shrug > calm.shrug);
  assert.ok(tired.speedScale < calm.speedScale && tired.speedScale >= 0.7);
  assert.ok(Math.abs(tired.spineLean) < 0.4);
});
