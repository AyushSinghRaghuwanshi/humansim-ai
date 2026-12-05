import * as THREE from 'three';
import './styles.css';
import { loadSettings, saveSettings, QUALITY_PRESETS } from './config.js';
import { setAnisotropy, seededRandom } from './world/textures.js';
import { buildCity } from './world/city.js';
import { DayNight } from './world/dayNight.js';
import { CollisionWorld } from './world/collision.js';
import { preloadOutfits, OUTFITS, POLICE_OUTFITS } from './characters/people.js';
import { Player } from './player/player.js';
import { ThirdPersonCamera } from './camera/thirdPersonCamera.js';
import { NavGraph } from './nav/navGraph.js';
import { Wanderers, outfitsFor } from './npc/wanderers.js';
import { Hud } from './ui/hud.js';
import { Minimap, districtAt } from './ui/minimap.js';
import { Sounds } from './ui/sounds.js';
import { Fights } from './combat/fights.js';
import { Traffic } from './traffic/traffic.js';
import { Driving } from './traffic/driving.js';
import { PostFx } from './world/postfx.js';
import { StreetLights } from './world/streetLights.js';
import { Wallet } from './economy/wallet.js';
import { Pickups } from './economy/pickups.js';
import { Police } from './police/police.js';
import { Missions } from './missions/missions.js';

const PLAYER_OUTFIT = 'Male_Adult_01';
const TIME_SPEEDS = [1, 10, 60];
const OFFICERS = 8;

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

  const npcOutfits = outfitsFor(settings.npcCount, 7, PLAYER_OUTFIT);
  hud.setLoading('Getting everyone dressed…');
  // Every look is loaded up front: thrown-out drivers, bounty targets and the police can
  // appear at any time.
  await preloadOutfits([PLAYER_OUTFIT, ...OUTFITS, ...POLICE_OUTFITS]);
  hud.setLoading(null);

  const city = buildCity(layout, scene, quality);
  const collision = new CollisionWorld(city.colliders, layout.half_extent);
  const dayNight = new DayNight(scene, renderer, quality);
  const nav = new NavGraph(layout);
  // Benches people can sit on; the seat is a hand's width in front of the bench's middle.
  const benches = layout.props.filter((p) => p.kind === 'bench').map((p) => ({
    ...p, seatX: p.x + Math.sin(p.rotation) * 0.1, seatZ: p.z + Math.cos(p.rotation) * 0.1, taken: null,
  }));
  const town = {
    scene, layout, nav, collision, heightAt: city.heightAt,
    hours: () => dayNight.hours,
    freeBench(pos, within) {
      let best = null, bestDist = within;
      for (const b of benches) {
        const d = Math.hypot(b.x - pos.x, b.z - pos.z);
        if (!b.taken && d < bestDist) { best = b; bestDist = d; }
      }
      return best;
    },
  };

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
  const traffic = new Traffic(scene, layout, settings.carCount, quality.shadows);
  const view = new ThirdPersonCamera(camera, renderer.domElement, city.cameraBlockers);
  const cafeBuilding = layout.buildings.find((b) => b.id === cafe.building);
  if (cafeBuilding) view.yaw = Math.atan2(door.x - cafeBuilding.x, door.z - cafeBuilding.z) + 1.2; // camera out over the street, looking along the pavement
  const sounds = new Sounds();
  const fights = new Fights(player, npcs, hud, sounds);
  const minimap = new Minimap(document.querySelector('#minimap canvas'), layout, document.querySelector('#minimap .north'));
  const driving = new Driving({ player, traffic, npcs, fights, collision, heightAt: city.heightAt, hud, sounds });
  const streetLights = new StreetLights(scene, layout, quality.streetLights);
  const wallet = new Wallet(hud);
  const pickups = new Pickups(scene, wallet, sounds, hud);
  town.dropCash = (where, amount) => pickups.drop(where, amount);
  const rand = seededRandom(99);
  const police = new Police({
    town, npcs, player, fights, hud, sounds, driving, wallet, count: OFFICERS, castShadow: quality.shadows, rand,
  });
  fights.onRespawn = () => {
    police.wanted = false;
    police.standDown();
  };
  const missions = new Missions({ town, player, driving, npcs, wallet, hud, sounds, police, castShadow: quality.shadows, rand });
  let district = null;
  let playing = false;

  const postFx = new PostFx(renderer, scene, camera, quality);
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    postFx.setSize(window.innerWidth, window.innerHeight);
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
        settings.npcCount = THREE.MathUtils.clamp(settings.npcCount + (e.code === 'BracketRight' ? 10 : -10), 0, 120);
        saveSettings(settings);
        location.reload();
        break;
      case 'KeyG':
        if (playing && !e.repeat) {
          driving.toggle();
          view.setDriving(driving.driving);
        }
        break;
      case 'KeyE': {
        if (!playing || e.repeat || missions.interact()) break;
        if (driving.driving) break;
        const npc = npcs.nearest(player.position, 2.6, (p) => p.state === 'wander' || p.state === 'watch' || p.state === 'patrol');
        if (npc && !player.down && !player.arrested) {
          const line = npc.greeting(fights.stars);
          if (npc.state === 'wander') npc.chat();
          hud.showDialogue(npc.name, line, 'scripted for now');
        }
        break;
      }
      case 'KeyF':
        if (playing && !e.repeat && !driving.driving) fights.punch(view.yaw);
        break;
    }
  });

  hud.button.addEventListener('click', () => {
    hud.start.classList.add('hidden');
    sounds.unlock();
    playing = true;
    view.active = true;
    document.body.classList.add('playing');
    if (district) hud.showArea(district);
    Promise.resolve(renderer.domElement.requestPointerLock?.()).catch(() => {});
  });
  // Punching has to be deliberate: F, or hold the right mouse button to raise your fists and
  // left-click. A plain left click only ever moves the camera, so you can't hit someone by
  // accident while looking around.
  let fistsUp = false;
  renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
  renderer.domElement.addEventListener('mousedown', (e) => {
    if (e.button === 2) fistsUp = true;
    if (e.button === 0 && fistsUp && playing && !driving.driving) fights.punch(view.yaw);
  });
  window.addEventListener('mouseup', (e) => { if (e.button === 2) fistsUp = false; });

  const clock = new THREE.Clock();
  const stats = { fps: 0, frameMs: 0, drawCalls: 0, triangles: 0 };
  // Handy from the dev-tools console, and used for benchmarking.
  window.__humansim = {
    stats, settings, layout, dayNight, player, camera: view, npcs, fights, traffic, driving, postFx, renderer,
    police, missions, wallet, pickups,
  };

  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    if (!driving.driving) player.update(dt, view.yaw, collision, city.heightAt, [...npcs.colliders(), ...traffic.colliders()]);
    const carPrompt = playing ? driving.update(dt, view.yaw) : null;
    npcs.update(dt, player, camera, quality.fogFar);
    police.update(dt);
    const jobPrompt = playing ? missions.update(dt) : null;
    pickups.update(dt, driving.driving ? driving.car.position : player.position, !player.down && !player.arrested);
    const walkers = npcs.walkers();
    if (!driving.driving) walkers.push({ x: player.position.x, z: player.position.z });
    for (const car of traffic.update(dt, walkers, dayNight.nightFactor, player.position)) {
      if (car.position.distanceTo(player.position) < 30) sounds.horn();
    }
    fights.update(dt);
    view.update(dt, driving.driving ? driving.car.position : player.position, driving.driving ? driving.car.heading : null);
    dayNight.update(dt, player.position, city);
    streetLights.update(dt, player.position, dayNight.nightFactor);
    hud.update(dt);

    const near = player.down || player.arrested || driving.driving ? null
      : npcs.nearest(player.position, 2.6, (p) => p.state === 'wander' || p.state === 'watch' || p.state === 'patrol');
    hud.setPrompt(jobPrompt ?? (near && playing ? `E  talk to ${near.name}` : carPrompt));
    hud.setHealth(player.health);
    hud.setStars(fights.stars);
    minimap.draw(player.position, player.heading, view.yaw,
      npcs.people.filter((p) => p.visible).map((p) => ({ x: p.position.x, z: p.position.z, state: p.state, police: Boolean(p.police) })),
      traffic.cars, missions.markers(), pickups.spots);
    const here = districtAt(layout, player.position.x, player.position.z);
    if (here && here !== district) {
      district = here;
      if (playing) hud.showArea(here);
    }
    postFx.render(dayNight.nightFactor);

    if (hud.tickFps(dt)) {
      Object.assign(stats, {
        fps: hud.fps, frameMs: hud.frameMs, drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
      });
      hud.setStats({ quality: quality.name, npcCount: npcs.people.length, carCount: settings.carCount, timeScale: dayNight.timeScale, ...stats });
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
