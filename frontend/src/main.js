import * as THREE from 'three';
import './styles.css';
import './world/grade.js';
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
import { Companions } from './characters/companions.js';
import { GameplayInput } from './player/gameplayInput.js';
import { PauseMenu } from './ui/pauseMenu.js';
import { Player } from './player/player.js';
import { chooseOpeningSpot } from './player/openingSpot.js';
import { ThirdPersonCamera } from './camera/thirdPersonCamera.js';
import { NavGraph } from './nav/navGraph.js';
import { Wanderers, outfitsFor } from './npc/wanderers.js';
import { ResidentDirector } from './npc/residentDirector.js';
import { speak } from './npc/dialogue.js';
import { naturalVoice, sentences } from './npc/naturalVoice.js';
import { Conversations } from './npc/conversations.js';
import { PushToTalk } from './player/pushToTalk.js';
import { withPlayerPriority } from './npc/modelGate.js';
import { PlayerChat } from './npc/playerChat.js';
import { createChatTrace } from './npc/chatTrace.js';
import { PlayerTurn } from './npc/playerTurn.js';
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
import { mappedParking } from './traffic/mappedParking.js';
import { PostFx } from './world/postfx.js';
import { StreetLights } from './world/streetLights.js';
import { Wallet } from './economy/wallet.js';
import { PlayerHands, Pocket } from './economy/inventory.js';
import { Gesture } from './characters/gestures.js';
import { Pickups } from './economy/pickups.js';
import { Police } from './police/police.js';
import { Missions } from './missions/missions.js';
import { BonnetSmoke, Breakables, Shake, Sparks } from './world/impacts.js';
import { checkInterior, checkRingDrive, visualPreview } from './world/visualPreview.js';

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
  const townName = new URLSearchParams(location.search).get('town');
  const cityFile = townName === 'coventry' ? 'city_layout_coventry.json'
    : townName === 'coastal' ? 'city_layout.json' : 'city_layout_uk.json';
  const response = await fetch(`${import.meta.env.BASE_URL}city/${cityFile}`);
  if (!response.ok) throw new Error(`${cityFile}: HTTP ${response.status}`);
  const layout = await response.json();
  const mappedTown = layout.source?.provider === 'OpenStreetMap';
  document.getElementById('map-credit').hidden = !mappedTown;

  const npcOutfits = outfitsFor(settings.npcCount, 7, PLAYER_OUTFIT);
  hud.setLoading('Getting everyone dressed…');
  // Every look is loaded up front: thrown-out drivers, bounty targets and the police can
  // appear at any time.
  await preloadOutfits([PLAYER_OUTFIT, ...OUTFITS, ...POLICE_OUTFITS, ...Object.values(CHILD_OUTFITS)]);

  const city = buildCity(layout, scene, quality);
  const collision = new CollisionWorld(city.colliders, layout.half_extent);
  const playerCollision = new CollisionWorld(city.playerColliders, layout.half_extent, 16, { bounded: false });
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
  const companions = new Companions(scene, npcs.people); // dogs and pregnancy bumps: looks only
  const director = new ResidentDirector(town, npcs.people, settings, dayNight);
  town.residentDirector = director;
  const modelUrl = (key) => `${import.meta.env.BASE_URL}models/${RESIDENT_MODELS[key].file}`;
  const loadResidentModel = (key) => {
    const { label, family, minimumSchema } = RESIDENT_MODELS[key];
    return director.loadPolicy(modelUrl(key), label, family, minimumSchema);
  };
  let loadedModel = settings.residentModel;
  await loadResidentModel(loadedModel);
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
  const sameMeetup = (a, b) => {
    const group = director.meetups?.membership.get(a.id);
    return group != null && group === director.meetups.membership.get(b.id);
  };
  const conversations = new Conversations({ world: director.world, family: director.family,
    rand: seededRandom(512), requireModel: true, together: sameMeetup });
  director.conversations = conversations;
  const genderOf = (r) => director.family.people[r.id]?.gender ?? null;
  // The vehicle graph requires a Cartesian road grid. Imported streets use the real walking graph.
  const trafficLayout = mappedTown ? { ...layout, roads: [] } : layout;
  const traffic = new Traffic(scene, trafficLayout, mappedTown ? 0 : settings.carCount, quality.shadows,
    () => npcs.createTrafficDriver(), 99, {
      signalPolicy: settings.signalPolicy === 'learned' ? 'actuated' : settings.signalPolicy,
      parked: mappedTown ? 0 : settings.parkedCount,
      emergencies: !mappedTown,
      playerParking: mappedTown ? mappedParking(layout, opening.node, playerCollision) : null,
      quality,
    });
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
      loadResidentModel(loadedModel);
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
  const minimap = new Minimap(document.querySelector('#minimap canvas'), layout, document.querySelector('#minimap .north'), city.roads);
  // Crash feel: sparks, camera shake, jolted cars, lamp posts that fall over (world/impacts.js).
  const impacts = { sparks: new Sparks(scene), shake: new Shake(), breakables: new Breakables(scene, city.lamps, layout.sidewalk_height) };
  const bonnetSmoke = new BonnetSmoke(scene);
  const driving = new Driving({ player, traffic, npcs, fights, collision: playerCollision,
    heightAt: city.heightAt, roadHeightAt: city.roadHeightAt, hud, sounds, impacts });
  const wallet = new Wallet(hud);
  const pocket = new Pocket();
  hud.setPocket(pocket);
  const hands = new PlayerHands({ player, pocket, hud });
  const interiors = new Interiors({ town, director, player, view, hud, wallet, childWalkers, hands, fade: document.getElementById('interior-fade') });
  const streetLights = new StreetLights(scene, layout, quality.streetLights);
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
    : interiors.mode ? interiors.nearbyTalker()
      : npcs.nearest(player.position, 2.6, (p) => p.standing && ['wander', 'watch', 'patrol', 'companion'].includes(p.state));

  const postFx = new PostFx(renderer, scene, camera, quality);
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    postFx.setSize(window.innerWidth, window.innerHeight);
  });

  // Face-to-face conversation (E to say hello, hold R to speak): the resident replies as
  // themself through the local model (see playerChat.js). The player's turn goes ahead of the
  // residents' own model work (modelGate.js), and the resident stops and faces the player while
  // listening, thinking and answering.
  const chat = new PlayerChat({ world: director.world, family: director.family });
  const chatTrace = createChatTrace();
  const turns = new PlayerTurn();
  window.__humansimChat = chat;
  if (settings.localModel) chat.warmUp();
  const talkFailure = (status, name) => ({
    'timed out': `${name} took too long to answer. Try again.`,
    unreachable: "Can't reach the local model. Is Ollama running?",
    'rejected output': `${name} couldn't find the words. Try again.`,
  }[status] ?? `The local model gave no usable answer (${status}). Try again.`);
  const inEarshot = (npc) => !player.down && !player.arrested && !driving.driving
    && (npc.indoor ? interiors.canTalk(npc) : !interiors.mode && !interiors.transition
      && npc.visible && ['wander', 'companion'].includes(npc.state)
      && Math.hypot(npc.position.x - player.position.x, npc.position.z - player.position.z) < 4);
  const cancelTalk = () => {
    if (typingTo) closeSayBox();
    pushToTalk.cancel();
    if (!turns.current) return;
    turns.cancel();
    hud.showPlayerDialogue('');
  };
  const beginTalk = (npc) => {
    cancelTalk();
    if (settings.speakAloud && naturalVoice.ready) naturalVoice.context();
    const turn = turns.begin(npc);
    npc.playerConversation = true;
    turn.signal.addEventListener('abort', () => npc.releasePlayerConversation(), { once: true });
    return turn;
  };
  const active = (turn) => turns.current === turn && playing && inEarshot(turn.resident);
  const finishTalk = (turn) => {
    if (turns.current !== turn) return;
    turn.resident.releasePlayerConversation();
    turns.end(turn);
  };
  // Said once a session, so a silent reply is never a mystery.
  let voiceHintShown = false;
  let noVoiceShown = false;
  const noVoice = () => {
    if (noVoiceShown) return;
    noVoiceShown = true;
    hud.showNotice('No resident voice could be played on this computer (see scripts/setup-voice.ps1).');
  };
  const converse = async (npc, said, trace, turn, order = null) => {
    if (!active(turn)) return;
    if (!settings.localModel) {
      hud.showNotice('Press L to enable local resident dialogue.');
      finishTalk(turn);
      return;
    }
    const r = npc.resident;
    hud.showPlayerDialogue(`${npc.name} is thinking…`, { heard: said });
    let speechDone = Promise.resolve();
    const onLine = (line) => {
      trace?.('line_ready', line);
      if (!active(turn)) return;
      const reply = `${npc.name}: ${line}`;
      hud.showPlayerDialogue(settings.speakAloud ? 'Preparing voice…' : '', { heard: said, reply });
      if (!settings.speakAloud) {
        if (!voiceHintShown) hud.showNotice('Resident voices are off. Press O to hear them.');
        voiceHintShown = true;
        return;
      }
      speechDone = new Promise((resolve) => {
        const voice = new AbortController();
        const signal = AbortSignal.any([voice.signal, turn.signal]);
        const finish = () => {
          clearTimeout(timer);
          signal.removeEventListener('abort', finish);
          if (active(turn)) {
            npc.body.setTalking(false);
            hud.showPlayerDialogue('', { heard: said, reply });
          }
          resolve();
        };
        // Long enough for every sentence to be made and heard, even when the voice is slow (on a
        // busy laptop the natural voice can take 20 s or more for one sentence).
        const timer = setTimeout(() => {
          trace?.('audio_error', 'Playback timed out');
          voice.abort();
        }, 15_000 + sentences(line).length * 25_000);
        signal.addEventListener('abort', finish, { once: true });
        const voiced = speak(line, r, {
          gender: npc.staff ? npc.person.gender : genderOf(r), localOnly: true, signal,
          onStart(engine) {
            if (!active(turn)) return;
            trace?.('audio_start', engine);
            npc.body.setTalking(true);
            hud.showPlayerDialogue(`${npc.name} is speaking…`, { heard: said, reply });
          },
          onEnd(error) {
            if (signal.aborted) return;
            trace?.(error ? 'audio_error' : 'audio_end', error);
            if (error) noVoice();
            finish();
          },
        });
        if (voiced === false) {
          trace?.('audio_error', 'No local voice');
          noVoice();
          finish();
        }
      });
    };
    const walking = npc.state === 'companion';
    const venue = npc.indoor ? interiors.conversation(npc) : null;
    // Whether a sale can go ahead is a shop rule (open, in stock, enough cash), settled before the
    // shopkeeper says anything about it.
    const decideOrder = venue?.staff ? async (id) => interiors.quote(id) : null;
    // A schema 9 resident model answers a walk invitation itself (it was trained to); the
    // resident's words are then written to match its answer.
    const decideInvitation = !venue && !walking && director.meetups?.commit ? () => director.answerPlayer(r) : null;
    const reply = await withPlayerPriority(() => chat.reply(r, said, {
      doing: npc.staff ? `working as a ${r.occupation}` : npc.person?.doing ?? npc.doing,
      hour: dayNight.hours, raining: director.events.raining, walking, onLine, trace, signal: turn.signal, venue,
      decideInvitation, decideOrder, ordered: order?.id ?? null,
    }));
    if (!active(turn)) return;
    if (!reply) {
      finishTalk(turn);
      hud.showPlayerDialogue(talkFailure(chat.status, npc.name), { heard: said, seconds: 5 });
      return;
    }
    await speechDone;
    if (!active(turn)) return;
    if (reply.gesture) await gesture(npc, reply.gesture, turn);
    if (!active(turn)) return;
    finishTalk(turn);
    const actions = {
      walk_with_them: () => {
        // With a schema 9 resident model the walk lasts as long as the resident agreed to (it knows
        // they are walking with you); otherwise a few minutes.
        const agreed = director.meetups?.player.walking(r);
        if (!npc.walkWith(agreed ? 3600 : 240)) return null;
        npc.keepWalking = agreed ? () => director.meetups.player.walking(r) : null;
        // When the walk ends, for whatever reason, the resident model learns they are free again.
        npc.onStopWalking = (doing) => {
          director.meetups?.player.end(r.id);
          if (doing === 'went on their way') hud.showNotice(`${npc.name} headed off on their own.`);
        };
        return 'walking with you';
      },
      stop_walking_with_them: () => (npc.stopWalkingWith('said goodbye'), 'going their own way'),
      wait_here: () => (npc.stopWalkingWith('waiting for you'), npc.holdConversation(60), 'waiting here'),
      leave: () => (npc.walkAway(), 'walking off'),
    };
    if (venue) {
      if (reply.order && !interiors.startOrder(npc, reply.order)) hud.showNotice('The order could not be placed.');
    } else if (reply.action) actions[reply.action]?.();
    hud.showPlayerDialogue('', { heard: said, reply: `${npc.name}: ${reply.line}`, seconds: 5 });
  };
  // A gesture the resident agreed to in conversation: the resident steps in to the right distance,
  // both face each other and make it together (see characters/gestures.js), then step apart.
  let together = null;
  const gesture = async (npc, kind, turn) => {
    if (Math.hypot(npc.position.x - player.position.x, npc.position.z - player.position.z) > 3) return;
    const resident = {
      body: npc.body, position: npc.position,
      face: (yaw) => { npc.targetHeading = npc.heading = yaw; npc.body.object3d.rotation.y = yaw; },
    };
    together = new Gesture(kind, { body: player.body, position: player.position, face: (yaw) => { player.heading = yaw; } }, resident);
    const current = together;
    const stop = () => current.end();
    turn.signal.addEventListener('abort', stop, { once: true });
    await current.finished;
    turn.signal.removeEventListener('abort', stop);
    if (together === current) together = null;
  };
  // Each frame, before the two bodies are moved and posed.
  const stepGesture = (dt) => {
    if (together && !together.update(dt)) together = null;
  };
  // While a gesture is under way the player stands still, and the two may touch.
  const apart = (colliders) => (together ? colliders.filter((c) => !together.isPartner(c)) : colliders);

  const talkTo = (npc) => converse(npc, null, chatTrace?.(npc.name, 'greeting'), beginTalk(npc));
  // Typing to a resident (Enter): the resident stops and waits while you type.
  const sayBox = document.getElementById('say-box');
  const sayInput = document.getElementById('say-input');
  let typingTo = null;
  const closeSayBox = () => {
    sayBox.hidden = true;
    sayInput.blur();
    const npc = typingTo;
    typingTo = null;
    return npc;
  };
  const openSayBox = (npc) => {
    const turn = beginTalk(npc);
    typingTo = { npc, turn };
    input.keys.clear(); // stop walking while typing
    sayBox.querySelector('span').textContent = npc.name;
    sayInput.value = '';
    sayBox.hidden = false;
    hud.showPlayerDialogue(`${npc.name} is listening…`);
    setTimeout(() => sayInput.focus(), 0);
  };
  // Keys typed here are words, not game controls.
  sayInput.addEventListener('keydown', (event) => event.stopPropagation());
  sayInput.addEventListener('keyup', (event) => event.stopPropagation());
  sayBox.addEventListener('submit', (event) => {
    event.preventDefault();
    const said = sayInput.value.trim();
    const typing = closeSayBox();
    if (!typing) return;
    if (!said) { cancelTalk(); return; }
    converse(typing.npc, said, chatTrace?.(typing.npc.name, 'typed'), typing.turn);
  });
  sayInput.addEventListener('keydown', (event) => {
    if (event.code !== 'Escape') return;
    event.preventDefault();
    if (closeSayBox()) cancelTalk();
  });
  sayInput.addEventListener('blur', () => { if (typingTo && !sayBox.hidden) setTimeout(() => { if (typingTo) sayInput.focus(); }, 0); });
  const pushToTalk = new PushToTalk({
    trace: chatTrace,
    onStatus(text, turn) {
      if (active(turn)) hud.showPlayerDialogue(text);
    },
    onFailure(text, turn) {
      if (!active(turn)) return;
      hud.showPlayerDialogue(text, { seconds: 5 });
      finishTalk(turn);
    },
    onQuestion: converse,
  });
  window.addEventListener('keyup', (event) => { if (event.code === 'KeyR') pushToTalk.stop(); });
  window.addEventListener('blur', cancelTalk);
  document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) cancelTalk(); });

  window.addEventListener('keydown', (e) => {
    if (!playing || e.repeat) return;
    if (interiors.transition) return;
    if (interiors.mode) {
      if (e.code === 'KeyE') {
        const actor = nearbyTalker();
        if (interiors.atExit) { cancelTalk(); interiors.interact(); }
        else if (actor) talkTo(actor);
        return;
      }
      if (e.code === 'KeyF') {
        const actor = interiors.nearbyTalker(true);
        const offer = interiors.offer(actor);
        if (!offer) return;
        converse(actor, `I'd like ${offer.name}, please.`, chatTrace?.(actor.name, 'counter order'), beginTalk(actor), offer);
        return;
      }
      if (!['KeyH', 'KeyL', 'KeyO', 'KeyP', 'KeyR', 'KeyT', 'Enter'].includes(e.code)) return;
    }
    switch (e.code) {
      case 'KeyP':
        hud.showNotice(pocket.describe());
        break;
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
      case 'Enter':
      case 'NumpadEnter': {
        if (typingTo) break;
        if (!settings.localModel) {
          hud.showNotice('Press L to enable local resident dialogue.');
          break;
        }
        const npc = nearbyTalker();
        if ((npc?.residentEnabled || npc?.indoor) && inEarshot(npc)) openSayBox(npc);
        else hud.showNotice('Move closer to a resident to say something.');
        break;
      }
      case 'KeyR': {
        if (!settings.localModel) {
          hud.showNotice('Press L to enable local resident dialogue.');
          break;
        }
        const npc = nearbyTalker();
        if ((npc?.residentEnabled || npc?.indoor) && inEarshot(npc)) {
          const turn = beginTalk(npc);
          hud.showPlayerDialogue('Opening microphone…');
          pushToTalk.start(npc, turn);
        }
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
          cancelTalk();
          break;
        }
        const npc = nearbyTalker();
        if (!npc) {
          driving.toggle();
          break;
        }
        director.greet(npc);
        // Someone who can't hold a conversation right now (wary after a fight, say) still answers.
        if (!npc.residentEnabled || !inEarshot(npc)) {
          if (npc.state === 'wander') npc.chat();
          hud.showDialogue(npc.name, npc.greeting(fights.stars), 'scripted');
          break;
        }
        talkTo(npc);
        break;
      }
      case 'KeyO':
        settings.speakAloud = !settings.speakAloud;
        saveSettings(settings);
        hud.showNotice(`Resident voices ${settings.speakAloud ? 'on' : 'off'}`);
        break;
      case 'KeyL':
        settings.localModel = !settings.localModel;
        if (settings.localModel) chat.warmUp();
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
  const smoke = import.meta.env.DEV && benchParams.has('smoke');
  const smokeInterior = smoke && benchParams.get('smoke') === 'interior';
  const smokeRing = smoke && benchParams.get('smoke') === 'ring';
  const bench = benchParams.has('bench') ? new Benchmark({ settings, director, renderer, params: benchParams }) : null;
  const benchFocus = bench ? player.position.clone() : null;
  const preview = visualPreview({ layout, camera, dayNight, city, player, interiors, streetLights, traffic, companions });
  if ((smoke || preview) && (await traffic.visuals?.distantReady) === false) {
    throw new Error('The comparison could not load the distant vehicle models.');
  }
  if (smoke || preview) await traffic.visuals?.mintReady;
  if (preview) hud.start.classList.add('hidden');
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
  let smokeFrames = 0;
  const smokeFrame = () => {
    if (smoke && ++smokeFrames === 4) {
      renderer.setAnimationLoop(null);
      console.info('HumanSim gameplay smoke ready');
    }
  };
  const stats = { fps: 0, frameMs: 0, drawCalls: 0, triangles: 0 };
  hud.setLoading(null);
  // Handy from the dev-tools console, and used for benchmarking.
  window.__humansim = {
    stats, settings, layout, dayNight, player, camera: view, npcs, fights, traffic, driving, postFx, renderer,
    police, missions, wallet, pickups, director, inspector, interiors, childWalkers,
  };

  // Development only: a handle for debugging and screenshots from the console.
  if (import.meta.env.DEV) window.humansim = { traffic, player, view, director, camera, npcs, police, renderer, scene, settings, impacts, driving, city };
  if (preview) {
    await preview(renderer, () => postFx.render(dayNight.nightFactor));
    return;
  }
  if (smokeInterior) checkInterior(interiors);
  if (smokeRing) checkRingDrive({ layout, city, player, driving, traffic });
  renderer.setAnimationLoop((now) => {
    renderer.info.reset();
    const elapsed = lastFrame == null ? 0 : (now - lastFrame) / 1000;
    lastFrame = now;
    const dt = Math.min(elapsed, 0.05);
    if (turns.current && (!active(turns.current) || !settings.localModel)) cancelTalk();
    if (playing) interiors.updateFade(dt);
    if (interiors.mode) {
      view.follow(null);
      view.lookBack = false;
      if (playing) {
        const room = interiors.mode;
        dayNight.advanceClock(dt);
        director.planFocus = room.outside;
        director.update(dt, dayNight.hours);
        npcs.update(dt, room.streetObserver, false, quality.fogFar, room.outside);
        childWalkers.update(dt, room.outside);
        stepGesture(dt);
        interiors.update(dt);
        hands.update(dt);
        player.update(dt, view.facingYaw, room.collision, () => 0, apart(room.people.colliders()), !interiors.transition && !together);
        hud.setClock(dayNight.clockString, dayNight.hours < 6 || dayNight.hours >= 20);
        hud.setHealth(player.health);
      }
      view.update(dt, player.position);
      hud.setPrompt(playing ? interiors.prompt() : null);
      hud.update(dt);
      renderer.render(interiors.mode.scene, camera);
      smokeFrame();
      return;
    }
    let jobPrompt = null;
    view.lookBack = input.keys.has('KeyC');
    if (playing && !driving.driving) {
      stepGesture(dt);
      hands.update(dt);
      player.update(dt, view.facingYaw, playerCollision, city.heightAt, apart([...npcs.colliders(), ...traffic.colliders()]),
        !inspector.following && !interiors.transition && !together);
    }
    const carPrompt = playing ? driving.update(dt) : null;
    // The loop: half way through an outbound tunnel you are carried to the matching tunnel on
    // the far side of town, still facing the same way, and drive back in.
    const travelling = driving.driving ? driving.car.position : player.position;
    const jump = city.loopJump(travelling.x, travelling.z);
    if (jump) {
      for (const moved of new Set([travelling, player.position])) { moved.x += jump.dx; moved.z += jump.dz; }
      camera.position.x += jump.dx;
      camera.position.z += jump.dz;
    }
    if (city.loopGlow) city.loopGlow.color.copy(scene.fog.color).multiplyScalar(1.25);
    city.updatePlants(dt, driving.driving
      ? [{ x: driving.car.position.x, z: driving.car.position.z, speed: Math.abs(driving.car.speed) }] : []);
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
          if (settings.speakAloud && !turns.current) speak(line.text, speaker, { gender: genderOf(speaker), queue: true, localOnly: true });
        },
      });
      npcs.update(dt, player, camera, quality.fogFar, focus);
      companions.update(dt);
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
      dayNight.update(dt, player.position, city, director.events.raining);
      streetLights.update(dt, player.position, dayNight.nightFactor);
      signalHeads.update();
      rain.update(dt, director.events.raining, camera.position);
      hud.update(dt);
    }

    const simMs = performance.now() - simStart;
    const near = playing ? nearbyTalker() : null;
    const doorPrompt = playing && !driving.driving && !player.down && !player.arrested ? interiors.prompt() : null;
    hud.setPrompt(jobPrompt ?? doorPrompt ?? (near && playing
      ? `E  talk to ${near.name}${near.residentEnabled ? '  ·  Enter to type  ·  Hold R to speak' : ''}` : carPrompt));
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
    city.updateVisualDetail(camera.position);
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
    smokeFrame();
  });
}

start().catch((err) => {
  console.error(err);
  const box = document.getElementById('error');
  box.textContent = `Couldn't start: ${err.message}`;
  box.classList.remove('hidden');
});
