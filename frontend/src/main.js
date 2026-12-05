import * as THREE from 'three';
import './styles.css';
import { loadSettings, saveSettings, QUALITY_PRESETS } from './config.js';
import { setAnisotropy, seededRandom } from './world/textures.js';
import { buildCity } from './world/city.js';
import { DayNight } from './world/dayNight.js';
import { CollisionWorld } from './world/collision.js';
import { preloadOutfits } from './characters/people.js';
import { Player } from './player/player.js';
import { ThirdPersonCamera } from './camera/thirdPersonCamera.js';
import { NavGraph } from './nav/navGraph.js';
import { Wanderers, outfitsFor } from './npc/wanderers.js';
import { Hud } from './ui/hud.js';

const PLAYER_OUTFIT = 'Casual2_Male';
const TIME_SPEEDS = [1, 10, 60];

async function start() {
  const settings = loadSettings();
  const quality = settings.quality;
  setAnisotropy(quality.anisotropy);
  const hud = new Hud();

  const renderer = new THREE.WebGLRenderer({ antialias: quality.antialias, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.pixelRatioCap));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = quality.shadows;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  document.getElementById('app').appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 5000);

  hud.setLoading('Loading the town…');
  const response = await fetch(`${import.meta.env.BASE_URL}city/city_layout.json`);
  if (!response.ok) throw new Error(`city_layout.json: HTTP ${response.status}`);
  const layout = await response.json();

  const npcOutfits = outfitsFor(settings.npcCount, 7);
  hud.setLoading('Getting everyone dressed…');
  await preloadOutfits([PLAYER_OUTFIT, ...npcOutfits]);
  hud.setLoading(null);

  const city = buildCity(layout, scene, quality);
  const collision = new CollisionWorld(city.colliders, layout.half_extent);
  const dayNight = new DayNight(scene, renderer, quality);
  const nav = new NavGraph(layout);
  const town = { scene, layout, nav, heightAt: city.heightAt };

  // Start on the pavement outside a café.
  const cafe = layout.destinations.find((d) => d.name.includes('Café')) ?? layout.destinations[0];
  const door = layout.nav_nodes[cafe.node];
  const player = new Player(scene, {
    position: new THREE.Vector3(door.x, layout.sidewalk_height, door.z),
    outfit: PLAYER_OUTFIT,
    rand: seededRandom(1),
    castShadow: quality.shadows,
  });
  const npcs = new Wanderers(town, npcOutfits, quality.shadows);
  const view = new ThirdPersonCamera(camera, renderer.domElement, city.cameraBlockers);
  const cafeBuilding = layout.buildings.find((b) => b.id === cafe.building);
  if (cafeBuilding) view.yaw = Math.atan2(door.x - cafeBuilding.x, door.z - cafeBuilding.z) + 2.3;

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  window.addEventListener('keydown', (e) => {
    switch (e.code) {
      case 'KeyH':
        hud.toggleHelp();
        break;
      case 'KeyT':
        dayNight.timeScale = TIME_SPEEDS[(TIME_SPEEDS.indexOf(dayNight.timeScale) + 1) % TIME_SPEEDS.length];
        break;
      case 'KeyN':
        dayNight.hours = (dayNight.hours + 3) % 24;
        break;
      case 'Digit1':
      case 'Digit2':
      case 'Digit3':
        // Antialiasing and shadow maps need a fresh WebGL context, so reload.
        settings.quality = Object.values(QUALITY_PRESETS)[Number(e.code.slice(-1)) - 1];
        saveSettings(settings);
        location.reload();
        break;
      case 'BracketLeft':
      case 'BracketRight':
        settings.npcCount = THREE.MathUtils.clamp(settings.npcCount + (e.code === 'BracketRight' ? 3 : -3), 0, 60);
        saveSettings(settings);
        location.reload();
        break;
      case 'KeyE': {
        const npc = npcs.nearest(player.position, 2.6);
        if (npc) {
          const line = `Hey there! Can't stop long, I'm ${npc.doing}.`;
          npc.chat();
          hud.showDialogue(npc.name, line, 'scripted for now');
        }
        break;
      }
    }
  });

  hud.start.addEventListener('click', () => {
    hud.start.classList.add('hidden');
    Promise.resolve(renderer.domElement.requestPointerLock?.()).catch(() => {});
  });

  const clock = new THREE.Clock();
  const stats = { fps: 0, frameMs: 0, drawCalls: 0, triangles: 0 };
  // Handy from the dev-tools console, and used for benchmarking.
  window.__humansim = { stats, settings, layout, dayNight, player, camera: view, npcs };

  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    player.update(dt, view.yaw, collision, city.heightAt, npcs.colliders());
    npcs.update(dt, player);
    view.update(dt, player.position);
    dayNight.update(dt, player.position, city);
    hud.update(dt);

    const near = npcs.nearest(player.position, 2.6);
    hud.setPrompt(near ? `E: talk to ${near.name}` : null);
    renderer.render(scene, camera);

    if (hud.tickFps(dt)) {
      Object.assign(stats, {
        fps: hud.fps, frameMs: hud.frameMs, drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
      });
      hud.setStats({ quality: quality.name, npcCount: settings.npcCount, timeScale: dayNight.timeScale, ...stats });
    }
    hud.setClock(dayNight.clockString, dayNight.nightFactor > 0.5);
  });
}

start().catch((err) => {
  console.error(err);
  const box = document.getElementById('error');
  box.textContent = `Couldn't start: ${err.message}`;
  box.classList.remove('hidden');
});
