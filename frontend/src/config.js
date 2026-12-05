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
  return {
    carCount: Math.round(settingNumber(carCount, 0, 60, DEFAULT_CARS)),
    quality: Object.hasOwn(QUALITY_PRESETS, qualityName) ? QUALITY_PRESETS[qualityName] : QUALITY_PRESETS.medium,
    sensitivityX: settingNumber(stored.sensitivityX, 0.2, 3, CAMERA_DEFAULTS.sensitivityX),
    sensitivityY: settingNumber(stored.sensitivityY, 0.2, 3, CAMERA_DEFAULTS.sensitivityY),
    cameraDistance: settingNumber(stored.cameraDistance, 2.2, 12, CAMERA_DEFAULTS.cameraDistance),
    invertY: stored.invertY === true,
    audioVolume: settingNumber(stored.audioVolume, 0, 1, 0.8),
    showFps: stored.showFps !== false,
    residentController: CONTROLLERS.includes(stored.residentController) ? stored.residentController : 'compare',
    signalPolicy: SIGNAL_POLICIES.includes(signalPolicy) ? signalPolicy : 'learned',
    decisionSeconds: settingNumber(stored.decisionSeconds, 1, 12, 4),
    voice: stored.voice === true, // browser speech for residents, off by default
    localModel: stored.localModel === true, // optional Ollama rephrasing, off by default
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
