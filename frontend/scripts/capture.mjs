// Screenshots of the running game for the docs, taken in a headless Chromium browser over the
// DevTools protocol (no extra dependencies). Start the dev server first (npm run dev), then:
//
//   node scripts/capture.mjs [http://localhost:5173/] [../docs/media]
//
// Uses a throwaway browser profile. WebGL runs on SwiftShader (software), so the frame rate in
// these captures says nothing about real performance.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const url = process.argv[2] ?? 'http://localhost:5173/';
const out = resolve(process.argv[3] ?? '../docs/media');
const PORT = 9333;
const BROWSERS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];
const browser = process.env.CHROME ?? BROWSERS.find((p) => existsSync(p));
if (!browser) throw new Error('No Chromium browser found; set CHROME to its path.');
mkdirSync(out, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const proc = spawn(browser, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'humansim-capture-'))}`,
  '--window-size=1280,800', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-first-run', '--mute-audio', 'about:blank'], { stdio: 'ignore' });

async function target() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* not up yet */ }
    await sleep(200);
  }
  throw new Error('browser did not start');
}

const ws = new WebSocket(await target());
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let nextId = 1;
const waiting = new Map();
ws.addEventListener('message', (e) => {
  const msg = JSON.parse(e.data);
  if (msg.id && waiting.has(msg.id)) {
    waiting.get(msg.id)(msg);
    waiting.delete(msg.id);
  }
});
const send = (method, params = {}) => new Promise((res, rej) => {
  const id = nextId++;
  waiting.set(id, (msg) => (msg.error ? rej(new Error(`${method}: ${msg.error.message}`)) : res(msg.result)));
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
const key = async (code, text) => {
  for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, code, key: text, text: type === 'keyDown' ? text : undefined });
};
const shot = async (name) => {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(out, name), Buffer.from(data, 'base64'));
  console.log('saved', join(out, name));
};
const tab = (name) => evaluate(`document.querySelector('[data-tab="${name}"]').click()`);

try {
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  // ?demo skips the title screen; ?capture exposes window.__shots so the camera can be placed.
  await send('Page.navigate', { url: `${url}${url.includes('?') ? '&' : '?'}demo&capture` });
  for (let i = 0; i < 180 && !(await evaluate(`Boolean(window.__shots) && document.body.classList.contains('demo')`).catch(() => false)); i++) await sleep(1000);
  await sleep(5000);
  // Keep tour mode (it hides the title screen) but stop it moving the camera.
  await evaluate(`__shots.demo.update = () => {}; __shots.demo.focus = null; document.querySelector('.demo-caption')?.classList.add('hidden'); true`);

  // Stand in front of a building, looking back at its entrance from across the pavement.
  const place = (x, z, yaw, pitch, distance) => evaluate(`(() => {
    const s = __shots;
    if (s.inspector.open) s.inspector.toggle();
    s.inspector.following = false;
    s.player.position.set(${x}, s.heightAt(${x}, ${z}), ${z});
    s.settings.cameraDistance = ${distance};
    Object.assign(s.view, { yaw: ${yaw}, pitch: ${pitch}, distance: ${distance}, currentDistance: ${distance}, initialised: false });
    return true; })()`);
  const building = (name, back, pitch, distance) => evaluate(`(() => {
    const b = __shots.layout.buildings.find((b) => b.name.startsWith(${JSON.stringify(name)}));
    const dx = b.entrance.x - b.x, dz = b.entrance.z - b.z, n = Math.hypot(dx, dz);
    return { x: b.entrance.x + dx / n * ${back}, z: b.entrance.z + dz / n * ${back}, yaw: Math.atan2(dx, dz) };
  })()`).then((p) => place(p.x, p.z, p.yaw, pitch, distance));
  if (process.argv[4] === 'vehicles') {
    // Parked vehicles: stand at a kerbside slot holding a car of each special type, then a few others.
    const slots = await evaluate(`(() => {
      const f = __shots.traffic.fleet;
      const out = [];
      const seen = new Set();
      for (const want of ['ambulance', 'police', 'taxi', 'delivery_van', 'small_van', 'sports', 'pickup', 'luxury', 'suv', 'sedan', 'hatchback']) {
        const slot = f.listSlots().find((s) => s.vehicleId && f.getVehicle(s.vehicleId)?.type === want);
        if (slot && !seen.has(slot.id)) { seen.add(slot.id); out.push({ type: want, x: slot.x, z: slot.z, heading: slot.heading }); }
      }
      return out; })()`);
    console.log('parked types found:', slots.map((s) => s.type).join(', '));
    for (const s of slots.slice(0, 5)) {
      await place(s.x, s.z, s.heading + Math.PI / 2, 0.3, 9);
      await sleep(5000);
      await shot(`round8-vehicle-${s.type.replace('_', '-')}.png`);
    }
    await place(0, 0, 0.6, 0.55, 45);
    await sleep(6000);
    await shot('round8-traffic.png');
  } else {
  const views = [
    ['round8-shops.png', 'Palm Threads', 4, 0.2, 20],
    ['round8-market.png', 'Sunset Market', 4, 0.2, 18],
    ['round8-cafe.png', 'Coral Bean', 4, 0.18, 16],
    ['round8-restaurant.png', 'Pelican Grill', 4, 0.2, 18],
    ['round8-office.png', 'Azure Tower', 5, 0.42, 30],
    ['round8-apartments.png', 'Tidewater Apartments', 4, 0.3, 22],
    ['round8-homes.png', '11 Tamarind Court', 4, 0.25, 20],
    ['round8-police.png', 'Bayside Police Station', 4, 0.25, 22],
    ['round8-community-centre.png', 'Bayside Community Centre', 4, 0.25, 22],
  ];
  for (const [file, name, back, pitch, distance] of views) {
    await building(name, back, pitch, distance);
    await sleep(5000);
    await shot(file);
  }
  await place(-120, -120, 0.8, 0.95, 90);
  await sleep(6000);
  await shot('round8-overview.png');

  // Round 8 events, then the inspector on the resident with the most relationships.
  for (const kind of ['lost property', 'host', 'illness']) await evaluate(`document.querySelector('[data-scenario="${kind}"]').click()`);
  await sleep(4000);
  await evaluate(`(() => {
    const s = __shots;
    s.settings.cameraDistance = 6;
    Object.assign(s.view, { pitch: 0.28, initialised: false });
    const people = s.director.people;
    let best = 0;
    people.forEach((p, i) => { if (Object.keys(p.resident.relationships).length > Object.keys(people[best].resident.relationships).length) best = i; });
    s.inspector.index = best;
    if (!s.inspector.open) s.inspector.toggle();
    s.inspector.following = true;
    return best; })()`);
  for (const [name, file] of [['Mind', 'round8-inspector-mind.png'], ['Ties', 'round8-inspector-ties.png'], ['Decision', 'round8-inspector-decision.png'], ['Town', 'round8-inspector-town-events.png']]) {
    await tab(name);
    await sleep(4000);
    await shot(file);
    console.log(`--- ${name}\n${await evaluate(`document.querySelector('#resident-inspector pre')?.textContent.slice(0, 700)`)}`);
  }
  await evaluate(`__shots.inspector.toggle(); document.getElementById('pause-menu').showModal?.() ?? document.getElementById('pause-menu').classList.remove('hidden'); document.querySelector('select[name=residentModel]').value = 'society'; true`);
  await sleep(2500);
  await shot('round8-settings-menu.png');
  }
} finally {
  ws.close();
  proc.kill();
}
