import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

test('the close vehicle shells have four matching wheel anchors and lamp positions', async () => {
  const file = new URL('../public/assets/vehicles/traffic.glbpack', import.meta.url);
  const bytes = Uint8Array.from(gunzipSync(await readFile(file)));
  const { scene } = await new GLTFLoader().parseAsync(bytes.buffer, '');
  for (const type of ['sedan', 'hatchback', 'suv', 'sports']) {
    const close = scene.getObjectByName(`${type}_close`);
    const distant = scene.getObjectByName(type);
    assert.ok(close.geometry.index.count < distant.geometry.index.count);
    assert.ok(close.geometry.getAttribute('_paintmask'));
    const { wheels, lights } = close.userData;
    assert.equal(wheels.length, 4);
    assert.ok(wheels.every(({ radius, width, y, front, z }) =>
      radius > 0.18 && width > 0.1 && Math.abs(y - radius) < 0.03 && front === (z > 0)));
    assert.ok(lights.head.every(({ z }) => z > 0));
    assert.ok(lights.tail.every(({ z }) => z < 0));
  }
});
