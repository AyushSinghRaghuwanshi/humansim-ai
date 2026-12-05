// Per-vehicle driving style, drawn deterministically from the vehicle id so the same car
// always drives the same way. Every value is bounded, so no profile can make a car unsafe:
// collision prevention (the gap check in traffic.js) applies on top of all of them.

import { seededRandom } from '../world/random.js';

export const PROFILE_BOUNDS = {
  preferredSpeed: [7.6, 10.6], // m/s cruising on a clear road (27-38 km/h)
  acceleration: [2.2, 4.2], // how briskly speed closes on the target (1/s)
  braking: [11, 16], // ditto when slowing (1/s)
  followGap: [1.2, 3.2], // extra metres kept to the vehicle in front, bumper to bumper
  reactionDelay: [0.35, 1.25], // seconds before moving off once the way is clear
  patience: [1.8, 6.5], // seconds stuck before sounding the horn
};

// FNV-1a: a stable 32-bit hash of the id string.
export function hashString(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

const lerp = ([a, b], t) => a + (b - a) * t;

// type: a VEHICLE_TYPES key. Heavy vehicles accelerate more gently; emergency crews and
// taxis are a little more assertive (but still within the bounds).
export function driverProfile(vehicleId, type = 'sedan') {
  const rand = seededRandom(hashString(String(vehicleId)) ^ 0x5bd1e995);
  // One underlying "assertiveness" trait links the values a bit, plus individual noise.
  const trait = rand();
  const mix = (noise) => Math.min(1, Math.max(0, 0.6 * trait + 0.4 * noise));
  const heavy = type === 'delivery_van' || type === 'ambulance' || type === 'pickup';
  const brisk = type === 'taxi' || type === 'sports' || type === 'police';
  let speed = mix(rand()), accel = mix(rand());
  if (heavy) { speed *= 0.7; accel *= 0.45; }
  if (brisk) { speed = Math.min(1, speed + 0.15); accel = Math.min(1, accel + 0.2); }
  return {
    preferredSpeed: lerp(PROFILE_BOUNDS.preferredSpeed, speed),
    acceleration: lerp(PROFILE_BOUNDS.acceleration, accel),
    braking: lerp(PROFILE_BOUNDS.braking, mix(rand())),
    followGap: lerp(PROFILE_BOUNDS.followGap, 1 - mix(rand())), // assertive drivers follow closer
    reactionDelay: lerp(PROFILE_BOUNDS.reactionDelay, rand()),
    patience: lerp(PROFILE_BOUNDS.patience, 1 - mix(rand())),
  };
}
