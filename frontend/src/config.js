// Graphics presets and how many NPCs to spawn. Saved in localStorage. You can override
// them in the URL for benchmarking, e.g. ?quality=low&npcs=10&cars=20

export const QUALITY_PRESETS = {
  low: { name: 'low', pixelRatioCap: 0.85, antialias: false, shadows: false, shadowMapSize: 512, fogFar: 170, anisotropy: 1 },
  medium: { name: 'medium', pixelRatioCap: 1.0, antialias: true, shadows: true, shadowMapSize: 1024, fogFar: 240, anisotropy: 4 },
  high: { name: 'high', pixelRatioCap: 1.5, antialias: true, shadows: true, shadowMapSize: 2048, fogFar: 320, anisotropy: 8 },
};

const STORAGE_KEY = 'humansim.settings.v1';

export function loadSettings() {
  let stored = {};
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
  } catch {
    stored = {};
  }
  const params = new URLSearchParams(location.search);
  const qualityName = params.get('quality') ?? stored.quality ?? 'medium';
  const npcCount = Number(params.get('npcs') ?? stored.npcCount ?? 12);
  const carCount = Number(params.get('cars') ?? stored.carCount ?? 10);
  return {
    carCount: Math.max(0, Math.min(40, Number.isFinite(carCount) ? carCount : 10)),
    quality: QUALITY_PRESETS[qualityName] ?? QUALITY_PRESETS.medium,
    npcCount: Math.max(0, Math.min(60, Number.isFinite(npcCount) ? npcCount : 12)),
  };
}

export function saveSettings(settings) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ quality: settings.quality.name, npcCount: settings.npcCount, carCount: settings.carCount }));
}
