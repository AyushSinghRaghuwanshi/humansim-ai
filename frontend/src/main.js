// HumanSim AI — 3D client entry point (Phase 2 vertical slice).
import * as THREE from 'three';
import './styles.css';
import { loadSettings, saveSettings, QUALITY_PRESETS } from './config.js';
import { setAnisotropy } from './world/textures.js';
import { buildCity } from './world/city.js';
import { DayNight } from './world/dayNight.js';
import { CollisionWorld } from './world/collision.js';
import { Player } from './player/player.js';
import { ThirdPersonCamera } from './camera/thirdPersonCamera.js';
import { NavGraph } from './nav/navGraph.js';
import { PlaceholderNpcManager } from './npc/placeholderNpcs.js';
import { Hud } from './ui/hud.js';

async function main() {
  const settings = loadSettings();
  const q = settings.quality;
  setAnisotropy(q.anisotropy);

  const renderer = new THREE.WebGLRenderer({ antialias: q.antialias, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, q.pixelRatioCap));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = q.shadows;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  document.getElementById('app').appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 5000);

  const layout = await fetch(`${import.meta.env.BASE_URL}city/city_layout.json`).then((r) => {
    if (!r.ok) throw new Error(`city_layout.json: HTTP ${r.status}`);
    return r.json();
  });

  const city = buildCity(layout, scene, q);
  const collision = new CollisionWorld(city.colliders, layout.half_extent);
  const dayNight = new DayNight(scene, renderer, q);
  const nav = new NavGraph(layout);

  // Spawn the player on the sidewalk outside the café.
  const cafe = layout.destinations.find((d) => d.name.includes('Café')) ?? layout.destinations[0];
  const spawnNode = layout.nav_nodes[cafe.node];
  const player = new Player(scene, {
    position: new THREE.Vector3(spawnNode.x, layout.sidewalk_height, spawnNode.z),
    appearance: { skin: '#d9a47e', hair: '#2a1d15', shirt: '#f2f2f2', pants: '#3b5b8c', shoes: '#f2f2f2',
      longHair: false, skirt: false, height: 1.0, build: 1.05 },
    castShadow: q.shadows,
  });
  const npcs = new PlaceholderNpcManager(scene, layout, nav, settings.npcCount, q.shadows, city.heightAt);
  const thirdPerson = new ThirdPersonCamera(camera, renderer.domElement, city.cameraBlockers);
  const hud = new Hud();

  // Face the café door at spawn.
  const door = layout.nav_nodes[cafe.node];
  const bld = layout.buildings.find((b) => b.id === cafe.building);
  // Start looking along the street with the café on one side.
  if (bld) thirdPerson.yaw = Math.atan2(door.x - bld.x, door.z - bld.z) + 2.3;

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  const timeScales = [1, 10, 60];
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyH') hud.toggleHelp();
    if (e.code === 'KeyT') {
      const i = timeScales.indexOf(dayNight.timeScale);
      dayNight.timeScale = timeScales[(i + 1) % timeScales.length];
    }
    if (e.code === 'KeyN') dayNight.hours = (dayNight.hours + 3) % 24;
    if (['Digit1', 'Digit2', 'Digit3'].includes(e.code)) {
      settings.quality = Object.values(QUALITY_PRESETS)[Number(e.code.slice(-1)) - 1];
      saveSettings(settings);
      location.reload(); // antialias / shadow map changes need a fresh WebGL context
    }
    if (e.code === 'BracketRight' || e.code === 'BracketLeft') {
      settings.npcCount = Math.max(0, Math.min(60, settings.npcCount + (e.code === 'BracketRight' ? 3 : -3)));
      saveSettings(settings);
      location.reload();
    }
    if (e.code === 'KeyE') {
      const npc = npcs.nearest(player.position, 2.6);
      if (npc) {
        npc.interact();
        hud.showDialogue(npc.name, `Oh, hi! I'm heading out — ${npc.activity}. (Conversations arrive with the NPC mind in Phase 3.)`,
          'scripted placeholder · not AI');
      }
    }
  });

  hud.start.addEventListener('click', () => {
    hud.start.classList.add('hidden');
    Promise.resolve(renderer.domElement.requestPointerLock?.()).catch(() => {});
  });

  const clock = new THREE.Clock();
  const stats = { fps: 0, frameMs: 0, drawCalls: 0, triangles: 0 };
  window.__humansim = { stats, settings, layout, dayNight, player, camera: thirdPerson, npcs };

  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    const npcCircles = npcs.colliders();
    player.update(dt, thirdPerson.yaw, collision, city.heightAt, npcCircles);
    npcs.update(dt, player);
    thirdPerson.update(dt, player.position);
    dayNight.update(dt, player.position, city);
    hud.update(dt);

    const near = npcs.nearest(player.position, 2.6);
    hud.setPrompt(near ? `E — talk to ${near.name}` : null);

    renderer.render(scene, camera);
    if (hud.tickFps(dt)) {
      Object.assign(stats, { fps: hud.fps, frameMs: hud.frameMs, drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles });
      hud.setStats({ quality: q.name, npcCount: settings.npcCount, drawCalls: stats.drawCalls, triangles: stats.triangles, timeScale: dayNight.timeScale });
    }
    hud.setClock(dayNight.clockString, dayNight.nightFactor > 0.5);
  });
}

main().catch((err) => {
  console.error(err);
  const el = document.getElementById('error');
  el.textContent = `Failed to start: ${err.message}`;
  el.classList.remove('hidden');
});
