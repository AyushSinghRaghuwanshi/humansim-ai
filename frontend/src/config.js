// Graphics presets and how many NPCs to spawn. Saved in localStorage. You can override
// them in the URL for benchmarking, e.g. ?quality=low&npcs=10&cars=20

export const QUALITY_PRESETS = {
  low: { name: 'low', pixelRatioCap: 0.85, antialias: false, shadows: false, shadowMapSize: 512, fogFar: 170, anisotropy: 1, streetLights: 4 },
  medium: { name: 'medium', pixelRatioCap: 1.0, antialias: true, shadows: true, shadowMapSize: 1024, fogFar: 240, anisotropy: 4, streetLights: 8 },
  high: { name: 'high', pixelRatioCap: 1.5, antialias: true, shadows: true, shadowMapSize: 2048, fogFar: 320, anisotropy: 8, streetLights: 12 },
};

// v2: the town got bigger and busier, so older saved counts are ignored.
const STORAGE_KEY = 'humansim.settings.v2';
const DEFAULT_PEOPLE = 70;
const DEFAULT_CARS = 22;

export function loadSettings() {
  let stored = {};
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
  } catch {
    stored = {};
  }
  const params = new URLSearchParams(location.search);
  const qualityName = params.get('quality') ?? stored.quality ?? 'medium';
  const npcCount = Number(params.get('npcs') ?? stored.npcCount ?? DEFAULT_PEOPLE);
  const carCount = Number(params.get('cars') ?? stored.carCount ?? DEFAULT_CARS);
  return {
    carCount: Math.max(0, Math.min(60, Number.isFinite(carCount) ? carCount : DEFAULT_CARS)),
    quality: QUALITY_PRESETS[qualityName] ?? QUALITY_PRESETS.medium,
    npcCount: Math.max(0, Math.min(120, Number.isFinite(npcCount) ? npcCount : DEFAULT_PEOPLE)),
  };
}

export function saveSettings(settings) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ quality: settings.quality.name, npcCount: settings.npcCount, carCount: settings.carCount }));
}
