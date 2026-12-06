import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { CAMERA_DEFAULTS, ThirdPersonCamera } from '../src/camera/thirdPersonCamera.js';

const make = (settings = {}) => new ThirdPersonCamera(new PerspectiveCamera(), [], () => 0, { ...CAMERA_DEFAULTS, ...settings });
const behind = (heading) => Math.atan2(Math.sin(heading + Math.PI), Math.cos(heading + Math.PI));
const gap = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const run = (view, seconds, { heading, strength = 1, look = null } = {}) => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    if (look) view.look(look, 0);
    view.follow(heading, strength);
    view.update(1 / 60, new Vector3());
  }
};

test('while moving, the camera swings round behind the direction of travel', () => {
  const view = make();
  view.yaw = 0;
  run(view, 4, { heading: 1.2 });
  assert.ok(gap(view.yaw, behind(1.2)) < 0.05, `yaw ${view.yaw} should be behind heading 1.2`);
});

test('moving the mouse wins: no follow while looking, and for a moment after', () => {
  const view = make();
  view.yaw = 0;
  run(view, 1, { heading: 1.2, look: 3 });
  const looked = view.yaw;
  run(view, 0.8, { heading: 1.2 });
  assert.ok(gap(view.yaw, looked) < 0.05, 'still where the player put it shortly after');
  run(view, 4, { heading: 1.2 });
  assert.ok(gap(view.yaw, behind(1.2)) < 0.1, 'then it settles behind again');
});

test('standing still, looking back (C), or the setting off: the camera stays put', () => {
  for (const [settings, opts, setup] of [[{}, { heading: 1.2, strength: 0 }], [{ cameraFollow: false }, { heading: 1.2 }], [{}, { heading: 1.2 }, (v) => { v.lookBack = true; }]]) {
    const view = make(settings);
    view.yaw = 0;
    setup?.(view);
    run(view, 3, opts);
    assert.ok(Math.abs(view.yaw) < 1e-9);
  }
});
