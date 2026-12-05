// How each person moves, and how they fall. Everything here is plain numbers, with no Three.js,
// so it can be tested in Node.
//
// This is procedural animation: seeded parameters plus hand-written pose curves. It involves no
// learned motion model and no physics engine. A ragdoll was considered. The Rocketbox rig has no
// collision shapes or joint limits, and the town has no physics world, so a Rapier ragdoll would
// add a large dependency for a few seconds of motion. See DECISIONS.md, D-022.

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// Bounded, seeded variation. One resident keeps the same gait for the whole session.
export function movementProfile(rand, traits = null) {
  const r = () => rand();
  // When a resident profile exists, personality nudges the body: confident and conscientious
  // people walk a little taller and quicker, neurotic people react sooner and look around more.
  const [openness = 0.5, conscientious = 0.5, extravert = 0.5, , neurotic = 0.5, courage = 0.5] = traits ?? [];
  return {
    walkScale: lerp(0.86, 1.14, r()) + (conscientious - 0.5) * 0.08,
    runScale: lerp(0.88, 1.12, r()),
    acceleration: lerp(3.5, 7.5, r()),
    turnRate: lerp(4.5, 10, r()),
    posture: lerp(-0.05, 0.1, r()) - (courage - 0.5) * 0.06, // forward lean of the upper back, radians
    armSwing: lerp(0.7, 1.25, r()) + (extravert - 0.5) * 0.2,
    idleSway: lerp(0.4, 1.2, r()),
    gestureRate: lerp(0.3, 1.2, r()) * (0.7 + extravert * 0.6),
    personalSpace: lerp(0.7, 1.5, r()) * (1.2 - extravert * 0.4),
    reactionDelay: lerp(0.12, 0.45, r()) * (1.2 - neurotic * 0.4),
    endurance: lerp(0.5, 1, r()),
    balance: lerp(0.3, 0.9, r()),
    vigilance: clamp(lerp(0.2, 0.8, r()) + (neurotic - 0.5) * 0.4 + (openness - 0.5) * 0.1, 0, 1),
    side: r() < 0.5 ? -1 : 1, // which way they tend to twist when they go down
  };
}

// Posture from the body's state: fatigue slumps, sadness drops the head, fear raises the
// shoulders and keeps the head moving, confidence straightens the back. Values stay small:
// subtle tells read as more believable than constant theatre.
export function bodyLanguage(profile, { fatigue = 0, sadness = 0, fear = 0, confidence = 0.6, happiness = 0.5 } = {}) {
  return {
    spineLean: profile.posture + fatigue * 0.12 + sadness * 0.06 - (confidence - 0.6) * 0.08,
    headPitch: sadness * 0.22 + fatigue * 0.1 - happiness * 0.04,
    shrug: fear * 0.25,
    glanceRate: (profile.vigilance + fear) * 0.35,
    speedScale: clamp(1 - fatigue * 0.25 + (happiness - 0.5) * 0.08, 0.7, 1.1),
  };
}

// Pick how a hit person goes down. `impulse` is the push direction in world space, `facing` the
// character's heading (radians, 0 = +z) and `speed` how fast they were moving.
export function chooseFall(impulse, facing, speed, profile, rand) {
  // Impulse in the character's frame: +z forward, +x to their left.
  const sin = Math.sin(-facing), cos = Math.cos(-facing);
  const localX = impulse.x * cos + impulse.z * sin;
  const localZ = -impulse.x * sin + impulse.z * cos;
  // Running bodies carry momentum forwards.
  const carryZ = localZ + speed * 0.25;
  const angle = Math.atan2(localX, carryZ);
  const abs = Math.abs(angle);
  const direction = abs < Math.PI / 4 ? 'forward' : abs > (3 * Math.PI) / 4 ? 'backward' : angle > 0 ? 'left' : 'right';
  const stumbleSteps = Math.round(clamp((1 - profile.balance) * 2 + speed * 0.4 + rand() * 1.2, 0, 3));
  return {
    direction,
    // Where the feet end up after stumbling, in the character's frame.
    stumble: { x: Math.sin(angle) * stumbleSteps * 0.35, z: Math.cos(angle) * stumbleSteps * 0.35 },
    stumbleTime: 0.12 + stumbleSteps * 0.16,
    dropTime: lerp(0.45, 0.7, rand()),
    twist: (rand() - 0.5) * 0.7 + profile.side * 0.15, // no two bodies land square
    armVariant: Math.floor(rand() * 3), // brace, flail or protect
    armAsymmetry: lerp(0.3, 1, rand()),
    restLean: lerp(0.85, 1, rand()), // how flat they end up
    headTurn: (rand() - 0.5) * 0.9,
    kneeBend: rand() * 0.5,
  };
}

// A hit that doesn't floor someone may still rock them. Returns null, or a stagger the body can
// play: a step or two backwards, arms out for balance.
export function chooseStagger(impulse, facing, strength, profile, rand) {
  if (strength * (1.2 - profile.balance) < 0.25 + rand() * 0.2) return null;
  const fall = chooseFall(impulse, facing, 0, profile, rand);
  return { ...fall, length: 0.55 + fall.stumbleTime };
}

// Where the falling body is at time `t` seconds, as a rotation about its feet. Gravity eases the
// tip in (t²); a small damped settle at the end stops it looking like a plank hitting the floor.
export function fallCurve(fall, t) {
  const stumble = clamp(t / fall.stumbleTime, 0, 1);
  const drop = clamp((t - fall.stumbleTime) / fall.dropTime, 0, 1);
  const tipped = drop * drop;
  const settle = drop >= 1 ? Math.exp(-(t - fall.stumbleTime - fall.dropTime) * 9) * 0.06 : 0;
  return { stumble: 1 - (1 - stumble) ** 2, tip: clamp(tipped * fall.restLean - settle, 0, 1), done: drop >= 1 && settle < 0.002 };
}
