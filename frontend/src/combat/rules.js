// The numbers behind fighting, kept free of three.js so they can be unit-tested in Node.

export const PLAYER_MAX_HEALTH = 100;
export const NPC_MAX_HEALTH = 100;
export const PUNCH_DAMAGE = 26; // four punches put someone down
export const NPC_PUNCH_DAMAGE = 9;
export const PUNCH_REACH = 1.5; // metres from the puncher's centre
export const PUNCH_ARC = Math.PI / 3; // ±60° in front counts as a hit
export const KO_SECONDS = 12; // how long a knocked-out person stays down
export const MAX_STARS = 5;

// Heat is how much trouble the player is in. Stars are what the HUD shows.
export const HEAT_PER_HIT = 0.3;
export const HEAT_PER_KNOCKOUT = 0.8;
export const HEAT_COOL_DELAY = 20; // seconds of good behaviour before it starts to fade
export const HEAT_COOL_RATE = 0.06; // per second once it does

export function starsFor(heat) {
  return Math.max(0, Math.min(MAX_STARS, Math.ceil(heat - 1e-9)));
}

export function coolHeat(heat, quietFor, dt) {
  if (quietFor < HEAT_COOL_DELAY) return heat;
  return Math.max(0, heat - HEAT_COOL_RATE * dt);
}

// Is `target` inside the swing of someone at `from` facing `heading` (radians, 0 = +Z)?
export function inPunchRange(from, heading, target, reach = PUNCH_REACH, arc = PUNCH_ARC) {
  const dx = target.x - from.x, dz = target.z - from.z;
  const dist = Math.hypot(dx, dz);
  if (dist > reach) return false;
  if (dist < 0.35) return true;
  const diff = Math.atan2(dx, dz) - heading;
  return Math.abs(Math.atan2(Math.sin(diff), Math.cos(diff))) <= arc;
}

// How someone reacts to violence. `bravery` is 0..1, `distance` in metres, `stars` 0..5,
// `victim` is true for the person who was hit. Only the victim ever fights back; bystanders
// run or stand and watch, so nobody attacks the player out of the blue.
// Returns 'fight', 'flee', 'watch' or 'ignore'.
export function reactionTo({ bravery, distance, stars, victim, health }) {
  if (victim) {
    if (health < 35) return 'flee';
    return bravery > 0.62 ? 'fight' : 'flee';
  }
  if (distance > 22) return 'ignore';
  // The worse the player's reputation, the fewer people stick around.
  const nerve = bravery - stars * 0.08;
  if (nerve > 0.45 && distance > 5) return 'watch';
  return 'flee';
}
