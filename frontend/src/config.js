// Graphics presets and how many NPCs to spawn. Saved in localStorage. You can override
// them in the URL for benchmarking, e.g. ?quality=low&npcs=10&traffic=high (or &cars=20)

import { CAMERA_DEFAULTS } from './camera/thirdPersonCamera.js';
import { resolveTraffic } from './traffic/density.js';

// vehicleDetail / buildingDetail: 0 = simple, 1 = normal, 2 = full (bevels, interiors,
// balconies, window frames...). reflections: 'low' | 'medium' | 'high' (car paint and glass
// materials, and how often the sky reflection is rebuilt). animationHz: how often vehicles
// further than ~45 m from the camera get their wheels, lamps and matrices refreshed.
export const QUALITY_PRESETS = {
  low: { name: 'low', pixelRatioCap: 0.85, antialias: false, shadows: false, shadowMapSize: 512, fogFar: 170, anisotropy: 1, streetLights: 4,
    vehicleDetail: 0, buildingDetail: 0, reflections: 'low', animationHz: 15 },
  medium: { name: 'medium', pixelRatioCap: 1.0, antialias: true, shadows: true, shadowMapSize: 1024, fogFar: 240, anisotropy: 4, streetLights: 8,
    vehicleDetail: 1, buildingDetail: 1, reflections: 'medium', animationHz: 30 },
  high: { name: 'high', pixelRatioCap: 1.5, antialias: true, shadows: true, shadowMapSize: 2048, fogFar: 320, anisotropy: 8, streetLights: 12,
    vehicleDetail: 2, buildingDetail: 2, reflections: 'high', animationHz: 60 },
};

// v2: the town got bigger and busier, so older saved counts are ignored.
const STORAGE_KEY = 'humansim.settings.v2';
const DEFAULT_PEOPLE = 70;
const SIGNAL_POLICIES = ['fixed', 'actuated', 'learned'];
// Shipped resident actors (frontend/public/models). See AI_RESEARCH.md for how each was trained.
export const RESIDENT_MODELS = {
  default: { file: 'residents-ppo.json', label: 'Default: shipped actor' },
  mappo: { file: 'residents-ppo-mappo.json', label: 'MAPPO, one layout (round 6)' },
  curriculum: { file: 'residents-ppo-curriculum.json', label: 'MAPPO, curriculum (round 7)' },
  randomised: { file: 'residents-ppo-randomised.json', label: 'MAPPO, domain randomised (round 7)' },
  v4: { file: 'residents-ppo-v4.json', label: 'SB3 PPO, personality (round 4)' },
  memory: { file: 'residents-ppo-memory.json', label: 'SB3 PPO, memory (round 3)' },
  society: { file: 'residents-ppo-society.json', label: 'MAPPO, multi-objective society (round 8, experimental)' },
  family: { file: 'residents-ppo-family.json', label: 'MAPPO, family choices (experimental)', family: true },
  choices: { file: 'residents-ppo-choices.json', label: 'From-scratch MAPPO, resident choices (experimental)', family: true, minimumSchema: 7 },
  community: { file: 'residents-ppo-community.json', label: 'From-scratch MAPPO, community choices (meetups, answers your invitations)', family: true, minimumSchema: 8 },
  // British-town family actors, 7 December 2026 (docs/RESULTS_TRIPS.md, docs/OVERNIGHT_RESULTS_V3.md).
  familyBest: { file: 'residents-ppo-family-best.json', label: 'Family MAPPO: trips carry on + child wellbeing (best so far)', family: true, minimumSchema: 6 },
  familyPickups: { file: 'residents-ppo-family-pickups.json', label: 'Family MAPPO: trips carry on, short training (does school runs)', family: true, minimumSchema: 6 },
  familyCollect: { file: 'residents-ppo-family-collect.json', label: 'Family MAPPO: collects children from school (confirmed, 3 seeds)', family: true, minimumSchema: 6 },
  familyOvernight: { file: 'residents-ppo-family-overnight.json', label: 'Family MAPPO: overnight run, before trips (overeats)', family: true, minimumSchema: 6 },
};
const DISPATCH = ['coordinated', 'nearest', 'broadcast'];
const TALK_DEFAULTS = 2;

function settingNumber(value, min, max, fallback) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(max, value))
    : fallback;
}

export function loadSettings() {
  let stored = {};
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') ?? {};
  } catch {
    stored = {};
  }
  const params = new URLSearchParams(location.search);
  const qualityName = params.get('quality') ?? stored.quality ?? 'medium';
  const npcCount = Number(params.get('npcs') ?? stored.npcCount ?? DEFAULT_PEOPLE);
  const traffic = resolveTraffic(params, stored);
  const signalPolicy = params.get('signals') ?? stored.signalPolicy;
  const residentModel = params.get('model') ?? stored.residentModel;
  const dispatchStrategy = params.get('dispatch') ?? stored.dispatchStrategy;
  return {
    ...traffic, // trafficDensity, carCount (moving vehicles), parkedCount
    quality: Object.hasOwn(QUALITY_PRESETS, qualityName) ? QUALITY_PRESETS[qualityName] : QUALITY_PRESETS.medium,
    sensitivityX: settingNumber(stored.sensitivityX, 0.2, 3, CAMERA_DEFAULTS.sensitivityX),
    sensitivityY: settingNumber(stored.sensitivityY, 0.2, 3, CAMERA_DEFAULTS.sensitivityY),
    cameraDistance: settingNumber(stored.cameraDistance, 2.2, 12, CAMERA_DEFAULTS.cameraDistance),
    invertY: stored.invertY === true,
    cameraFollow: stored.cameraFollow !== false, // swing the camera behind you while moving
    audioVolume: settingNumber(stored.audioVolume, 0, 1, 0.8),
    showFps: stored.showFps !== false,
    residentController: 'learned',
    signalPolicy: SIGNAL_POLICIES.includes(signalPolicy) ? signalPolicy : 'learned',
    residentModel: Object.hasOwn(RESIDENT_MODELS, residentModel) ? residentModel : 'default',
    dispatchStrategy: DISPATCH.includes(dispatchStrategy) ? dispatchStrategy : 'coordinated',
    townEvents: stored.townEvents !== false,
    decisionSeconds: settingNumber(stored.decisionSeconds, 1, 12, 4),
    // Residents talk and speak aloud by default. Saves from before talkDefaults 2 had both off
    // (talking was off by default and voices were easily left off), so those start on again once.
    speakAloud: stored.talkDefaults !== TALK_DEFAULTS || stored.speakAloud !== false, // O toggles
    localModel: params.has('llm') || stored.talkDefaults !== TALK_DEFAULTS || stored.localModel !== false, // L toggles; needs Ollama
    talkDefaults: TALK_DEFAULTS,
    npcCount: Math.round(settingNumber(npcCount, 0, 120, DEFAULT_PEOPLE)),
  };
}

export function saveSettings(settings) {
  try {
    const { carCount, parkedCount, ...saved } = settings; // the density preset decides these
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...saved, quality: settings.quality.name }));
  } catch {
    // Keep the in-session settings usable when storage is disabled.
  }
}
