// Render the dev comparison cameras in a disposable Chromium process.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const [label, town = 'british'] = process.argv.slice(2);
const smoke = ['smoke', 'interior', 'ring'].includes(label);
if ((!smoke && !['before', 'after'].includes(label)) || !['british', 'coventry', 'coastal'].includes(town)) {
  throw new Error('Usage: node frontend/scripts/visual-comparison.mjs before|after|smoke|interior|ring [british|coventry|coastal]');
}
const browser = process.env.CHROME ?? [
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium',
].find(existsSync);
if (!browser) throw new Error('Set CHROME to the Chromium executable.');
const profile = await mkdtemp(join(tmpdir(), 'humansim-visuals-'));
const url = new URL(process.env.HUMANSIM_URL ?? 'http://127.0.0.1:5173/');
url.search = new URLSearchParams(smoke ? { smoke: label } : { visuals: label, quality: process.env.HUMANSIM_QUALITY ?? 'medium', npcs: 8 });
if (town !== 'british') url.searchParams.set('town', town);
const views = ['street', 'aerial', 'edge', 'night', 'cafe'];
// Extra cameras for the current renderer; 'car' is only taken where a close-detail car is parked.
if (label === 'after') views.push('downtown', 'tunnel', 'hospital', 'dog', 'pregnant', 'car', 'parked');
if (label === 'after') views.push(...['cafe2', 'pub', 'restaurant', 'shop', 'shop2', 'market', 'school', 'home'].map((room) => `room-${room}`));
const files = views.map((name) =>
  new URL(`../../docs/visuals/${town}-${label}-${name}.jpg`, import.meta.url));
const started = Date.now();
const chrome = spawn(browser, [
  '--headless=new', `--user-data-dir=${profile}`, '--window-size=1152,720', '--force-device-scale-factor=1',
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-first-run', '--disable-background-networking',
  '--enable-logging=stderr', url.href,
], { stdio: ['ignore', 'ignore', 'pipe'] });
const errors = [];
let openingError;
let smokeReady = false;
chrome.on('error', (error) => { openingError = error; });
chrome.stderr.on('data', (data) => {
  for (const line of data.toString().split('\n')) {
    if (/CONSOLE.*(Error|Uncaught|failed)/i.test(line)) errors.push(line.trim());
    if (line.includes('HumanSim gameplay smoke ready')) smokeReady = true;
  }
});
try {
  const deadline = started + Number(process.env.HUMANSIM_CAPTURE_SECONDS ?? 55) * 1000;
  while (Date.now() < deadline) {
    if (openingError) throw openingError;
    if (chrome.exitCode !== null) throw new Error(`Chromium exited with ${chrome.exitCode}`);
    if (errors.length) throw new Error(`${town} ${label}: browser console reported errors`);
    const ready = smoke ? smokeReady : (await Promise.all(files.map((file) => stat(file).catch(() => null))))
      .every((file) => file?.size > 0 && file.mtimeMs >= started);
    if (ready) break;
    await delay(500);
  }
  if (Date.now() >= deadline) throw new Error(`${town} ${label}: timed out waiting for frames`);
  console.log(`${town} ${label}: ${smoke ? 'four gameplay frames, no console errors' : `saved ${files.length} frames`}`);
} finally {
  chrome.kill();
  if (errors.length) console.error(errors.join('\n'));
  // Chrome can briefly hold files open as its child processes exit.
  await delay(500);
  await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }).catch(() => {});
}
