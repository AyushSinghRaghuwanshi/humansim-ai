// Traffic density presets: how many vehicles drive round town and how many sit parked at the
// kerb. Plain data and numbers, so it runs in Node tests.
//
// URL overrides: ?traffic=low|medium|high|experimental picks a preset, ?cars=N still sets the
// number of moving vehicles directly (it wins over the preset), ?parked=N the parked ones.

export const TRAFFIC_DENSITY = {
  low: { name: 'low', label: 'Low', moving: 30, parked: 20 },
  medium: { name: 'medium', label: 'Medium', moving: 45, parked: 30 },
  high: { name: 'high', label: 'High', moving: 60, parked: 36 },
  experimental: { name: 'experimental', label: 'Experimental', moving: 80, parked: 40 },
};
export const DEFAULT_DENSITY = 'medium';
export const MAX_MOVING = 100;
export const MAX_PARKED = 40;

const count = (value, max) => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(Math.max(0, Math.min(max, n))) : null;
};

// params: URLSearchParams (or anything with get()); stored: the saved settings object.
// Returns { trafficDensity, carCount, parkedCount }.
export function resolveTraffic(params, stored = {}) {
  const asked = params?.get?.('traffic') ?? stored.trafficDensity;
  const preset = TRAFFIC_DENSITY[Object.hasOwn(TRAFFIC_DENSITY, asked) ? asked : DEFAULT_DENSITY];
  // ?cars= is an explicit override for this visit only; saved settings keep just the preset
  // (older saves had a bare car count, which the presets replace).
  const urlCars = count(params?.get?.('cars'), MAX_MOVING);
  const urlParked = count(params?.get?.('parked'), MAX_PARKED);
  return {
    trafficDensity: preset.name,
    carCount: urlCars ?? preset.moving,
    parkedCount: urlParked ?? preset.parked,
  };
}
