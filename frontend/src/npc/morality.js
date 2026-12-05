// Moral preferences and appraisal (round 8). Mirrors simulation/morality.py; the shared fixture
// tests/fixtures/morality_fixture.json checks the two agree.
//
// A small hand-designed utility model, not a claim about how people reason. Each resident weighs
// ten considerations differently; a choice is a softmax over weighted considerations, so similar
// people usually, but not always, choose alike, and nobody automatically takes the most
// altruistic option. Universal simulation constraints are enforced by the simulator, never chosen.

export const VALUES = ['harm', 'fairness', 'honesty', 'empathy', 'reciprocity', 'responsibility',
  'self_interest', 'community', 'promises', 'reputation'];
export const CONSTRAINTS = [
  'no physical harm to another resident',
  'no taking property from a person',
  'messages only carry what the speaker actually remembers or believes',
];
const BASE = {
  harm: [0.30, { 3: 0.35, 6: 0.25 }],
  fairness: [0.25, { 3: 0.40, 1: 0.20 }],
  honesty: [0.25, { 1: 0.45, 3: 0.15 }],
  empathy: [0.15, { 6: 0.70 }],
  reciprocity: [0.25, { 3: 0.30, 2: 0.25 }],
  responsibility: [0.20, { 1: 0.60 }],
  self_interest: [0.25, { 4: 0.35, 3: -0.30, 7: 0.20 }],
  community: [0.15, { 2: 0.35, 3: 0.30 }],
  promises: [0.25, { 1: 0.50 }],
  reputation: [0.15, { 4: 0.35, 2: 0.30 }],
};
const SPREAD = 0.15;
export const TEMPERATURE = 0.12;
const clip = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
// Python's round() rounds half to even; profiles are stored to 4 places, so match it.
const round4 = (x) => {
  const scaled = x * 1e4;
  const floor = Math.floor(scaled);
  const diff = scaled - floor;
  const r = Math.abs(diff - 0.5) < 1e-9 ? (floor % 2 === 0 ? floor : floor + 1) : Math.round(scaled);
  return r / 1e4;
};

export function moralProfile(traits, rand) {
  const out = {};
  for (const value of VALUES) {
    const [base, terms] = BASE[value];
    let weight = base;
    for (const [i, coef] of Object.entries(terms)) weight += coef * traits[Number(i)];
    out[value] = round4(clip(weight + (rand() * 2 - 1) * SPREAD, 0.05, 1));
  }
  return out;
}

export function utility(profile, option) {
  let total = 0;
  for (const v of VALUES) total += profile[v] * (option.effects[v] ?? 0);
  return total;
}

export function choose(profile, options, rand, temperature = TEMPERATURE) {
  const scores = options.map((o) => utility(profile, o) / temperature);
  const top = Math.max(...scores);
  const weights = scores.map((s) => Math.exp(s - top));
  const total = weights.reduce((a, b) => a + b, 0);
  const probs = weights.map((w) => w / total);
  const pick = rand();
  let acc = 0;
  for (let i = 0; i < options.length; i++) {
    acc += probs[i];
    if (pick < acc) return { option: options[i], probs };
  }
  return { option: options[options.length - 1], probs };
}

export function appraise(profile, option) {
  let guilt = 0;
  let satisfaction = 0;
  for (const [v, e] of Object.entries(option.effects)) {
    if (v !== 'self_interest' && e < -0.25 && profile[v] > 0.45) guilt += profile[v] * -e;
    if (e > 0.25 && profile[v] > 0.45) satisfaction += profile[v] * e;
  }
  return { guilt: round4(clip(guilt * 0.5)), satisfaction: round4(clip(satisfaction * 0.4)) };
}

const opt = (name, effects) => ({ name, effects });

export function lostProperty(value, ownerKnown, ownerFriendship, witnessed, detourCost) {
  const seen = witnessed ? 1 : 0.2;
  const named = ownerKnown ? 1 : 0.6;
  return [
    opt('return it', { honesty: 0.35, harm: 0.3 * value * named, empathy: 0.2 * value, fairness: 0.2,
      reciprocity: 0.4 * ownerFriendship, self_interest: -(0.5 + 0.8 * detourCost), reputation: 0.4 * seen, community: 0.1 }),
    opt('hand it to the police', { honesty: 0.35, harm: 0.2 * value, responsibility: 0.25, fairness: 0.15,
      self_interest: -(0.4 + 0.5 * detourCost), reputation: 0.2 * seen }),
    opt('keep it', { honesty: -0.5, harm: -0.4 * value, fairness: -0.3, self_interest: 0.5 + 1.0 * value,
      reputation: -0.8 * seen, community: -0.2, reciprocity: -0.4 * ownerFriendship }),
    opt('leave it', { harm: -0.15 * value, responsibility: -0.15, self_interest: 0.3 }),
  ];
}

export function shareFood(ownHunger, otherHunger, friendship, owed) {
  return [
    opt('share', { empathy: 0.8 * otherHunger, fairness: 0.3, reciprocity: 0.2 + 0.5 * owed,
      self_interest: -(0.3 + ownHunger), reputation: 0.1 + 0.2 * friendship }),
    opt('keep', { self_interest: 0.3 + 0.8 * ownHunger, empathy: -0.4 * otherHunger, reciprocity: -0.5 * owed }),
  ];
}

export function keepPromise(tiredness, hunger, friendship, partnerWaiting) {
  const cost = Math.max(tiredness, hunger);
  return [
    opt('go as promised', { promises: 0.6, reciprocity: 0.2 + 0.4 * friendship, responsibility: 0.2,
      self_interest: -(0.3 + 1.2 * cost), reputation: 0.2 }),
    opt('cancel', { promises: -0.6, harm: partnerWaiting ? -0.2 : -0.05, self_interest: 0.2 + cost,
      reciprocity: -0.3 * friendship, reputation: -0.3 }),
  ];
}

export function helpOrWork(need, onShift, friendship, othersHelping, busy = 0.2) {
  const share = othersHelping ? 0.5 : 1;
  return [
    opt('help', { empathy: 0.7 * need * share, harm: 0.3 * need * share, community: 0.2, reciprocity: 0.6 * friendship,
      responsibility: onShift ? -0.5 : 0, self_interest: -(0.5 + busy), reputation: 0.15 }),
    opt('carry on', { self_interest: 0.5 + 0.5 * busy, responsibility: onShift ? 0.6 : 0.3,
      harm: othersHelping ? -0.1 : -0.3 * need, empathy: -0.2 * need }),
  ];
}

export const DILEMMAS = { 'lost property': lostProperty, 'share food': shareFood, 'keep a promise': keepPromise, 'help or work': helpOrWork };
