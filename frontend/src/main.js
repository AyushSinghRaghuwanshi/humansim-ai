import * as THREE from 'three';
import './styles.css';
import { loadSettings, saveSettings, QUALITY_PRESETS, RESIDENT_MODELS } from './config.js';
import { Rain } from './world/rain.js';
import { setAnisotropy, seededRandom } from './world/textures.js';
import { buildCity } from './world/city.js';
import { Interiors } from './world/interiors.js';
import { BusinessSigns } from './world/businessSigns.js';
import { DayNight } from './world/dayNight.js';
import { CollisionWorld } from './world/collision.js';
import { preloadOutfits, OUTFITS, POLICE_OUTFITS, CHILD_OUTFITS } from './characters/people.js';
import { ChildWalkers } from './npc/childWalkers.js';
import { GameplayInput } from './player/gameplayInput.js';
import { PauseMenu } from './ui/pauseMenu.js';
import { Player } from './player/player.js';
import { chooseOpeningSpot } from './player/openingSpot.js';
import { ThirdPersonCamera } from './camera/thirdPersonCamera.js';
import { NavGraph } from './nav/navGraph.js';
import { Wanderers, outfitsFor } from './npc/wanderers.js';
import { ResidentDirector } from './npc/residentDirector.js';
import { buildPrompt, groundedFacts, LocalVoice, speak, speechStyle } from './npc/dialogue.js';
import { Conversations } from './npc/conversations.js';
import { answerPlayerQuestion } from './npc/playerQuestions.js';
import { PushToTalk } from './player/pushToTalk.js';
import { withPlayerPriority } from './npc/modelGate.js';
import { ResidentInspector } from './ui/residentInspector.js';
import { Hud } from './ui/hud.js';
import { Minimap, districtAt } from './ui/minimap.js';
import { Sounds } from './ui/sounds.js';
import { Fights } from './combat/fights.js';
import { Traffic } from './traffic/traffic.js';
import { learnedPolicy } from './traffic/signals.js';
import { SignalVisuals } from './traffic/signalVisuals.js';
import { DemoTour } from './ui/demoTour.js';
import { Benchmark } from './ui/benchmark.js';
import { Driving } from './traffic/driving.js';
import { PostFx } from './world/postfx.js';
import { StreetLights } from './world/streetLights.js';
import { Wallet } from './economy/wallet.js';
import { Pickups } from './economy/pickups.js';
import { Police } from './police/police.js';
import { Missions } from './missions/missions.js';
import { BonnetSmoke, Breakables, Shake, Sparks } from './world/impacts.js';

const PLAYER_OUTFIT = 'Male_Adult_01';
const TIME_SPEEDS = [1, 10, 60];
const OFFICERS = 8;

async function start() {
  const settings = loadSettings();
  const quality = settings.quality;
  setAnisotropy(quality.anisotropy);
  const hud = new Hud();

  const renderer = new THREE.WebGLRenderer({ antialias: quality.antialias, powerPreference: 'high-performance' });
  renderer.info.autoReset = false;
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
  const cityFile = new URLSearchParams(location.search).get('town') === 'coastal' ? 'city_layout.json' : 'city_layout_uk.json';
  const response = await fetch(`${import.meta.env.BASE_URL}city/${cityFile}`);
  if (!response.ok) throw new Error(`${cityFile}: HTTP ${response.status}`);
  const layout = await response.json();

  const npcOutfits = outfitsFor(settings.npcCount, 7, PLAYER_OUTFIT);
  hud.setLoading('Getting everyone dressed…');
  // Every look is loaded up front: thrown-out drivers, bounty targets and the police can
  // appear at any time.
  await preloadOutfits([PLAYER_OUTFIT, ...OUTFITS, ...POLICE_OUTFITS, ...Object.values(CHILD_OUTFITS)]);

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

  let started = false;
  let playing = false;
  const input = new GameplayInput(renderer.domElement, {
    onCapture(captured) {
      playing = captured;
      view.lookBack = false;
      document.body.classList.toggle('captured', captured);
      if (captured) {
        pauseMenu.hide();
        if (district) hud.showArea(district);
      } else if (started) {
        player.velocity.set(0, 0, 0);
        saveSettings(settings);
        director.save();
        pauseMenu.show();
      }
    },
    onLook: (dx, dy) => view.look(dx, dy),
    onError: (message) => pauseMenu.show(message),
  });

  const npcs = new Wanderers(town, npcOutfits, quality.shadows);
  const director = new ResidentDirector(town, npcs.people, settings, dayNight);
  town.residentDirector = director;
  const modelUrl = (key) => `${import.meta.env.BASE_URL}models/${RESIDENT_MODELS[key].file}`;
  let loadedModel = settings.residentModel;
  await director.loadPolicy(modelUrl(loadedModel), RESIDENT_MODELS[loadedModel].label, RESIDENT_MODELS[loadedModel].family);
  director.update(0, dayNight.hours);

  const cafe = layout.destinations.find((d) => d.name.includes('Café')) ?? layout.destinations[0];
  const pedestrians = settings.residentController === 'legacy' ? []
    : director.people.filter((person) => person.visible).map((person) => person.position);
  const opening = chooseOpeningSpot(layout, cafe, pedestrians, director.world.map);
  const { x, z } = opening.node;
  const player = new Player(scene, {
    keys: input.keys,
    position: new THREE.Vector3(x, city.heightAt(x, z), z),
    outfit: PLAYER_OUTFIT,
    rand: seededRandom(1),
    castShadow: quality.shadows,
  });
  const inspector = new ResidentInspector(director);
  const businessSigns = new BusinessSigns(scene, director.world, layout);
  const childWalkers = new ChildWalkers(town, director.family, director.familyDecisions, quality.shadows);
  // Residents talking to each other (npc/conversations.js); you overhear them within earshot.
  const conversations = new Conversations({ world: director.world, family: director.family,
    rand: seededRandom(512), requireModel: true });
  director.conversations = conversations;
  const genderOf = (r) => director.family.people[r.id]?.gender ?? null;
  const traffic = new Traffic(scene, layout, settings.carCount, quality.shadows, () => npcs.createTrafficDriver(), 99,
    { signalPolicy: settings.signalPolicy === 'learned' ? 'actuated' : settings.signalPolicy, parked: settings.parkedCount, quality });
  town.signals = traffic.signals;
  const signalHeads = new SignalVisuals(scene, traffic.signals, city.heightAt);
  // The learned controller loads in the background; until then (or if it's missing) the
  // junctions run the max-pressure heuristic.
  let learnedSignals = null;
  fetch(`${import.meta.env.BASE_URL}models/signals-ppo.json`).then((r) => (r.ok ? r.json() : null))
    .then((model) => {
      learnedSignals = model ? learnedPolicy(model) : null;
      if (learnedSignals && settings.signalPolicy === 'learned') traffic.signals.setPolicy(learnedSignals);
    }).catch(() => { learnedSignals = null; });
  const applySignalPolicy = () => traffic.signals.setPolicy(settings.signalPolicy === 'learned' ? learnedSignals ?? 'actuated' : settings.signalPolicy);
  const view = new ThirdPersonCamera(camera, city.cameraBlockers, city.heightAt, settings);
  view.yaw = opening.yaw;
  const sounds = new Sounds();
  let applyServices = () => {}; // set once the police exist
  const applyLiveSettings = () => {
    applySignalPolicy();
    applyServices();
    if (settings.residentModel !== loadedModel) {
      loadedModel = settings.residentModel;
      director.loadPolicy(modelUrl(loadedModel), RESIDENT_MODELS[loadedModel].label, RESIDENT_MODELS[loadedModel].family);
    }
    sounds.setVolume(settings.audioVolume);
    hud.stats.classList.toggle('hidden', !settings.showFps);
  };
  function reloadSettings() {
    director.save();
    saveSettings(settings);
    const url = new URL(location.href);
    url.searchParams.delete('quality');
    url.searchParams.delete('npcs');
    for (const key of ['traffic', 'cars', 'parked']) url.searchParams.delete(key);
    location.replace(url.href);
  }
  const startScenario = (kind) => {
    if (settings.residentController === 'legacy') return null;
    const entry = kind === 'gathering' ? director.events.startGathering({ soon: true }) : director.events.trigger(kind);
    return entry?.text ?? null;
  };
  const pauseMenu = new PauseMenu(settings, { resume: () => input.capture(), applyLive: applyLiveSettings, reload: reloadSettings, scenario: startScenario });
  applyLiveSettings();
  const fights = new Fights(player, npcs, hud, sounds);
  const minimap = new Minimap(document.querySelector('#minimap canvas'), layout, document.querySelector('#minimap .north'));
  // Crash feel: sparks, camera shake, jolted cars, lamp posts that fall over (world/impacts.js).
  const impacts = { sparks: new Sparks(scene), shake: new Shake(), breakables: new Breakables(scene, city.lamps, layout.sidewalk_height) };
  const bonnetSmoke = new BonnetSmoke(scene);
  const driving = new Driving({ player, traffic, npcs, fights, collision, heightAt: city.heightAt, hud, sounds, impacts });
  const interiors = new Interiors({ town, director, player, view, hud, fade: document.getElementById('interior-fade') });
  const streetLights = new StreetLights(scene, layout, quality.streetLights);
  const wallet = new Wallet(hud);
  const pickups = new Pickups(scene, wallet, sounds, hud);
  town.dropCash = (where, amount) => pickups.drop(where, amount);
  const rand = seededRandom(99);
  const police = new Police({
    town, npcs, player, fights, hud, sounds, driving, wallet, count: OFFICERS, castShadow: quality.shadows, rand,
  });
  police.incidents = () => (settings.residentController === 'legacy' ? [] : director.events.incidents());
  applyServices = () => { police.strategy = settings.dispatchStrategy; };
  inspector.police = police;
  applyServices();
  const rain = new Rain(scene, quality);
  fights.onRespawn = () => {
    police.wanted = false;
    police.standDown();
  };
  const missions = new Missions({ town, player, driving, npcs, wallet, hud, sounds, police, castShadow: quality.shadows, rand });
  let district = null;

  const nearbyTalker = () => player.down || player.arrested || driving.driving ? null
    : npcs.nearest(player.position, 2.6, (p) => p.standing && (p.state === 'wander' || p.state === 'watch' || p.state === 'patrol'));

  const postFx = new PostFx(renderer, scene, camera, quality);
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    postFx.setSize(window.innerWidth, window.innerHeight);
  });

  // Grounded procedural dialogue, optionally rephrased by a local model when one answers in time.
  // Talking to someone is the player's request, so it goes ahead of the residents' own model work
  // (see modelGate.js) and is given time to answer.
  const voice = new LocalVoice({ fetcher: (...args) => globalThis.fetch(...args), timeoutMs: 20_000 });
  const talkFailure = (status, name) => ({
    busy: `${name} is still thinking…`,
    'timed out': `${name} took too long to answer. Try again.`,
    unreachable: "Can't reach the local model. Is Ollama running?",
    'rejected output': `${name} couldn't find the words. Try again.`,
  }[status] ?? `The local model gave no usable answer (${status}). Try again.`);
  const talkTo = async (npc) => {
    const r = npc.resident;
    const style = speechStyle(r.traits);
    const facts = groundedFacts(r, director.world, (id) => director.people[id]?.name.split(' ')[0] ?? 'someone');
    if (!settings.localModel) {
      hud.showNotice('Press L to enable local resident dialogue.');
      return;
    }
    const mood = { happiness: r.happiness, fear: r.fear, stress: r.stress, fatigue: r.fatigue };
    const key = `${r.id}:${JSON.stringify(facts)}:${Math.round(r.happiness * 4)}`;
    const prompt = buildPrompt({ name: npc.name, occupation: r.occupation, doing: npc.doing, style, facts, mood });
    hud.showNotice(`${npc.name} is thinking…`);
    const reply = await withPlayerPriority(async () => {
      const first = await voice.rephrase(key, prompt, facts);
      // A reply that fails the grounding checks gets one more try.
      return first ?? (voice.status === 'rejected output' ? voice.rephrase(`${key}#retry`, prompt, facts) : null);
    });
    if (nearbyTalker() !== npc) return;
    if (!reply) {
      hud.showNotice(talkFailure(voice.status, npc.name));
      return;
    }
    hud.showDialogue(npc.name, reply.line, `local LLM · ${reply.intent}`);
    if (settings.voice) speak(reply.line, r, { gender: genderOf(r), localOnly: true });
  };
  window.__humansimVoice = voice;
  const pushToTalk = new PushToTalk({
    onStatus: (text) => hud.showNotice(text),
    async onQuestion(npc, question) {
      if (!playing || nearbyTalker() !== npc) return;
      const r = npc.resident;
      const context = { resident: r, world: director.world, family: director.family, doing: npc.doing,
        raining: director.events.raining, hour: dayNight.hours, stars: fights.stars };
      hud.showNotice(`You: “${question}” · ${npc.name} is thinking…`);
      const answer = await withPlayerPriority(() => answerPlayerQuestion(question, context, { useModel: settings.localModel }));
      if (!playing || nearbyTalker() !== npc) return;
      if (!answer.line) {
        hud.showNotice(answer.source);
        return;
      }
      hud.showDialogue(npc.name, answer.line, answer.source);
      speak(answer.line, r, { gender: genderOf(r), localOnly: true });
    },
  });
  window.addEventListener('keyup', (event) => { if (event.code === 'KeyR') pushToTalk.stop(); });
  window.addEventListener('blur', () => pushToTalk.cancel());
  document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) pushToTalk.cancel(); });

  window.addEventListener('keydown', (e) => {
    if (!playing || e.repeat) return;
    if (interiors.mode || interiors.transition) {
      if (e.code === 'KeyE') interiors.interact();
      if (e.code === 'KeyH') hud.toggleHelp();
      return;
    }
    switch (e.code) {
      case 'KeyI':
        inspector.toggle();
        break;
      case 'KeyJ':
      case 'KeyK':
        inspector.select(e.code === 'KeyJ' ? -1 : 1);
        break;
      case 'KeyV':
        inspector.follow();
        break;
      case 'KeyU':
        inspector.nextTab();
        break;
      case 'PageUp':
      case 'PageDown':
        if (inspector.open) {
          e.preventDefault();
          inspector.content.scrollBy(0, e.code === 'PageUp' ? -180 : 180);
        }
        break;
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
        reloadSettings();
        break;
      case 'BracketLeft':
      case 'BracketRight':
        settings.npcCount = THREE.MathUtils.clamp(settings.npcCount + (e.code === 'BracketRight' ? 10 : -10), 0, 120);
        reloadSettings();
        break;
      case 'KeyG':
        driving.toggle();
        break;
      case 'KeyR': {
        if (!settings.localModel) {
          hud.showNotice('Press L to enable local resident dialogue.');
          break;
        }
        const npc = nearbyTalker();
        if (npc?.residentEnabled) pushToTalk.start(npc);
        else hud.showNotice('Move closer to a resident to ask a question.');
        break;
      }
      case 'KeyE': {
        if (player.down || player.arrested) break;
        const giver = missions.nearGiver();
        if (giver?.kind === 'race' && !driving.driving && driving.nearestCar()) {
          driving.toggle();
          break;
        }
        if (missions.interact()) break;
        if (!driving.driving && interiors.interact()) {
          pushToTalk.cancel();
          break;
        }
        const npc = nearbyTalker();
        if (!npc) {
          driving.toggle();
          break;
        }
        director.greet(npc);
        if (npc.state === 'wander') npc.chat();
        if (!npc.residentEnabled) {
          hud.showDialogue(npc.name, npc.greeting(fights.stars), 'scripted');
          break;
        }
        talkTo(npc);
        break;
      }
      case 'KeyO':
        settings.voice = !settings.voice;
        saveSettings(settings);
        hud.showNotice(`Resident voices ${settings.voice ? 'on' : 'off'}`);
        break;
      case 'KeyL':
        settings.localModel = !settings.localModel;
        saveSettings(settings);
        hud.showNotice(settings.localModel ? 'Local model on (needs Ollama at localhost:11434)' : 'Local model off');
        break;
      case 'KeyF':
        if (!driving.driving && !inspector.following) fights.punch(view.facingYaw);
        break;
    }
  });

  // The hands-free tour for visitors (?demo or the "Watch the AI" button).
  const demo = new DemoTour({ inspector, director, traffic, view });
  const demoButton = document.getElementById('demo-start');
  demoButton.addEventListener('click', () => { demo.start(); sounds.unlock(); });
  if (new URLSearchParams(location.search).has('demo')) demo.start();
  // ?bench: fixed camera, hands-free performance measurement (ui/benchmark.js).
  const benchParams = new URLSearchParams(location.search);
  const bench = benchParams.has('bench') ? new Benchmark({ settings, director, renderer, params: benchParams }) : null;
  const benchFocus = bench ? player.position.clone() : null;
  // ?capture: expose a few objects so scripts/capture.mjs can place the camera for doc screenshots.
  if (benchParams.has('capture')) window.__shots = { view, player, inspector, director, demo, traffic, settings, layout, heightAt: city.heightAt };
  const endDemo = (event) => {
    if (!demo.active || event.target === demoButton) return;
    demo.end();
  };
  window.addEventListener('keydown', endDemo, true);
  window.addEventListener('pointerdown', endDemo, true);

  hud.button.addEventListener('click', () => {
    started = true;
    hud.start.classList.add('hidden');
    document.body.classList.add('playing');
    input.capture();
    sounds.unlock();
  });
  renderer.domElement.addEventListener('wheel', (event) => {
    if (!playing) return;
    event.preventDefault();
    const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1;
    settings.cameraDistance = THREE.MathUtils.clamp(settings.cameraDistance + event.deltaY * scale * 0.004, 2.2, 12);
  }, { passive: false });
  renderer.domElement.addEventListener('mousedown', (e) => {
    if (playing && e.button === 0 && !driving.driving && !inspector.following && !interiors.mode && !interiors.transition) {
      fights.punch(view.facingYaw);
    }
  });

  let lastFrame;
  const stats = { fps: 0, frameMs: 0, drawCalls: 0, triangles: 0 };
  hud.setLoading(null);
  // Handy from the dev-tools console, and used for benchmarking.
  window.__humansim = {
    stats, settings, layout, dayNight, player, camera: view, npcs, fights, traffic, driving, postFx, renderer,
    police, missions, wallet, pickups, director, inspector, interiors, childWalkers,
  };

  // Development only: a handle for debugging and screenshots from the console.
  if (import.meta.env.DEV) window.humansim = { traffic, player, view, director, camera, npcs, police, renderer, scene, settings, impacts, driving, city };
  renderer.setAnimationLoop((now) => {
    renderer.info.reset();
    const elapsed = lastFrame == null ? 0 : (now - lastFrame) / 1000;
    lastFrame = now;
    const dt = Math.min(elapsed, 0.05);
    if (playing) interiors.updateFade(dt);
    if (interiors.mode) {
      view.follow(null);
      view.lookBack = false;
      if (playing) player.update(dt, view.facingYaw, interiors.mode.collision, () => 0, [], !interiors.transition);
      view.update(dt, player.position);
      hud.setPrompt(playing ? interiors.prompt() : null);
      hud.update(dt);
      renderer.render(interiors.mode.scene, camera);
      return;
    }
    let jobPrompt = null;
    view.lookBack = input.keys.has('KeyC');
    if (playing && !driving.driving) {
      player.update(dt, view.facingYaw, collision, city.heightAt, [...npcs.colliders(), ...traffic.colliders()],
        !inspector.following && !interiors.transition);
    }
    const carPrompt = playing ? driving.update(dt) : null;
    const inCar = driving.driving && !driving.takeover;
    view.setDriving(inCar && !inspector.following);
    // Camera auto-follow behind the direction of travel (camera/thirdPersonCamera.js).
    if (inspector.following || demo.focus || bench || !playing) view.follow(null);
    else if (inCar) view.follow(driving.car.heading, Math.abs(driving.car.speed) / 6);
    else {
      const speed = Math.hypot(player.velocity.x, player.velocity.z);
      const along = Math.cos(player.heading - (view.yaw + Math.PI)); // 1 = walking away from the camera
      view.follow(player.heading, Math.min(1, speed / 3) * THREE.MathUtils.clamp(along + 0.2, 0, 1));
    }
    demo.update(dt);
    if (bench) view.yaw += dt * 0.1;
    const focus = benchFocus ?? demo.focus ?? (inspector.following ? inspector.person.position
      : (inCar ? driving.car.position : player.position));
    view.update(dt, focus);
    impacts.shake.apply(camera, dt);
    impacts.sparks.update(dt);
    bonnetSmoke.update(dt, traffic.cars, focus);
    impacts.breakables.update(dt, focus);
    director.planFocus = focus;

    const simStart = performance.now();
    if (!started || playing) {
      director.update(dt, dayNight.hours);
      businessSigns.update();
      childWalkers.update(dt, focus);
      conversations.update(dt, focus, {
        raining: director.events.raining, useModel: settings.localModel,
        listener: driving.driving ? driving.car.position : player.position,
        onLine: (convo, replaced, line, speaker) => {
          if (!line) return;
          const tag = `overheard · ${convo.by}${convo.topic !== 'small talk' ? '' : ' · small talk'}`;
          hud.showDialogue(director.family.name(speaker.id), line.text, tag);
          if (settings.voice) speak(line.text, speaker, { gender: genderOf(speaker), queue: true, localOnly: true });
        },
      });
      npcs.update(dt, player, camera, quality.fogFar, focus);
      police.update(dt);
      jobPrompt = playing ? missions.update(dt) : null;
      pickups.update(dt, driving.driving ? driving.car.position : player.position, !player.down && !player.arrested);
      const walkers = npcs.walkers();
      walkers.push(...childWalkers.crossingWalkers());
      if (!driving.driving) walkers.push({ x: player.position.x, z: player.position.z });
      for (const car of traffic.update(dt, walkers, dayNight.nightFactor, player.position, focus)) {
        if (car.position.distanceTo(player.position) < 30) sounds.horn();
      }
      fights.update(dt);
      dayNight.update(dt, player.position, city);
      streetLights.update(dt, player.position, dayNight.nightFactor);
      signalHeads.update();
      rain.update(dt, director.events.raining, camera.position);
      hud.update(dt);
    }

    const simMs = performance.now() - simStart;
    const near = playing ? nearbyTalker() : null;
    const doorPrompt = playing && !driving.driving && !player.down && !player.arrested ? interiors.prompt() : null;
    hud.setPrompt(jobPrompt ?? doorPrompt ?? (near && playing
      ? `E  talk to ${near.name}${near.residentEnabled ? '  ·  Hold R to speak' : ''}` : carPrompt));
    inspector.update(dt);
    hud.setHealth(player.health);
    hud.setStars(fights.stars);
    minimap.draw(player.position, player.heading, view.facingYaw,
      npcs.people.filter((p) => p.visible).map((p) => ({ x: p.position.x, z: p.position.z, state: p.state, police: Boolean(p.police) })),
      traffic.cars, missions.markers(), pickups.spots);
    const here = districtAt(layout, player.position.x, player.position.z);
    if (here && here !== district) {
      district = here;
      if (playing) hud.showArea(here);
    }
    const renderStart = performance.now();
    postFx.render(dayNight.nightFactor);
    bench?.frame(elapsed, simMs, performance.now() - renderStart);
    // Dev only: window.__capture = 'name.jpg' saves this frame to docs/media (see vite.config.js).
    if (import.meta.env.DEV && window.__capture) {
      const name = window.__capture;
      window.__capture = null;
      renderer.domElement.toBlob((blob) => fetch(`/__capture?name=${name}`, { method: 'POST', body: blob }), 'image/jpeg', 0.86);
    }

    if (elapsed > 0 && elapsed < 1 && hud.tickFps(elapsed, renderer.info.render)) {
      Object.assign(stats, {
        fps: hud.fps, frameMs: hud.frameMs, drawCalls: hud.drawCalls, triangles: hud.triangles,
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
