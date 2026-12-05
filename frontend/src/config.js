// Graphics presets and how many NPCs to spawn. Saved in localStorage. You can override
// them in the URL for benchmarking, e.g. ?quality=low&npcs=10&cars=20

import { CAMERA_DEFAULTS } from './camera/thirdPersonCamera.js';

export const QUALITY_PRESETS = {
  low: { name: 'low', pixelRatioCap: 0.85, antialias: false, shadows: false, shadowMapSize: 512, fogFar: 170, anisotropy: 1, streetLights: 4 },
  medium: { name: 'medium', pixelRatioCap: 1.0, antialias: true, shadows: true, shadowMapSize: 1024, fogFar: 240, anisotropy: 4, streetLights: 8 },
  high: { name: 'high', pixelRatioCap: 1.5, antialias: true, shadows: true, shadowMapSize: 2048, fogFar: 320, anisotropy: 8, streetLights: 12 },
};

// v2: the town got bigger and busier, so older saved counts are ignored.
const STORAGE_KEY = 'humansim.settings.v2';
const DEFAULT_PEOPLE = 70;
const DEFAULT_CARS = 22;
const CONTROLLERS = ['learned', 'rules', 'compare', 'legacy'];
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
};
const DISPATCH = ['coordinated', 'nearest', 'broadcast'];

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
  const carCount = Number(params.get('cars') ?? stored.carCount ?? DEFAULT_CARS);
  const signalPolicy = params.get('signals') ?? stored.signalPolicy;
  const residentModel = params.get('model') ?? stored.residentModel;
  const dispatchStrategy = params.get('dispatch') ?? stored.dispatchStrategy;
  return {
    carCount: Math.round(settingNumber(carCount, 0, 60, DEFAULT_CARS)),
    quality: Object.hasOwn(QUALITY_PRESETS, qualityName) ? QUALITY_PRESETS[qualityName] : QUALITY_PRESETS.medium,
    sensitivityX: settingNumber(stored.sensitivityX, 0.2, 3, CAMERA_DEFAULTS.sensitivityX),
    sensitivityY: settingNumber(stored.sensitivityY, 0.2, 3, CAMERA_DEFAULTS.sensitivityY),
    cameraDistance: settingNumber(stored.cameraDistance, 2.2, 12, CAMERA_DEFAULTS.cameraDistance),
    invertY: stored.invertY === true,
    audioVolume: settingNumber(stored.audioVolume, 0, 1, 0.8),
    showFps: stored.showFps !== false,
    residentController: CONTROLLERS.includes(params.get('controller') ?? stored.residentController) ? params.get('controller') ?? stored.residentController : 'compare',
    signalPolicy: SIGNAL_POLICIES.includes(signalPolicy) ? signalPolicy : 'learned',
    residentModel: Object.hasOwn(RESIDENT_MODELS, residentModel) ? residentModel : 'default',
    dispatchStrategy: DISPATCH.includes(dispatchStrategy) ? dispatchStrategy : 'coordinated',
    townEvents: stored.townEvents !== false,
    decisionSeconds: settingNumber(stored.decisionSeconds, 1, 12, 4),
    voice: stored.voice === true, // browser speech for residents, off by default
    localModel: params.has('llm') || stored.localModel === true, // optional Ollama, off by default
    npcCount: Math.round(settingNumber(npcCount, 0, 120, DEFAULT_PEOPLE)),
  };
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...settings, quality: settings.quality.name }));
  } catch {
    // Keep the in-session settings usable when storage is disabled.
  }
}
