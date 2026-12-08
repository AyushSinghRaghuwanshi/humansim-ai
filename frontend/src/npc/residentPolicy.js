import { ACTIONS, OBSERVATIONS, POLICY_SCHEMA, REWARD_REVISION } from './society.js';
import { ACTIONS4, OBSERVATIONS4, POLICY_SCHEMA4, REWARD_REVISION4 } from './social.js';
import { ACTIONS5, ACTIONS6, OBSERVATIONS5, POLICY_SCHEMA5, REWARD_REVISION5, OBSERVATIONS6,
  POLICY_SCHEMA6, REWARD_REVISION6 } from './familyDecisions.js';
import { ACTIONS7, OBSERVATIONS7, POLICY_SCHEMA7, REWARD_REVISION7 } from './decisionCatalogue.js';
import { ACTIONS8, OBSERVATIONS8, POLICY_SCHEMA8, REWARD_REVISION8 } from './community.js';

export const EXPLANATION_GROUPS = {
  Personality: Array.from({ length: 8 }, (_, i) => i),
  Emotions: Array.from({ length: 8 }, (_, i) => i + 12),
  'Social context': [20, 21, 22, 23, 56],
  Memory: [24, 25, 53, 54],
  'Day plan': Array.from({ length: 9 }, (_, i) => i + 57),
  // Schema 4 (round 8)
  'Moral preferences': Array.from({ length: 6 }, (_, i) => i + 66),
  'Beliefs about others': [73, 74, 75],
  'Obligations and gratitude': [76, 77, 78],
  Feelings: [79, 80, 81],
  Family: OBSERVATIONS5.slice(OBSERVATIONS4.length).map((_, i) => OBSERVATIONS4.length + i),
  'Opening hours': [OBSERVATIONS5.length],
  'Family choices': OBSERVATIONS6.slice(OBSERVATIONS5.length + 1).map((_, i) => OBSERVATIONS5.length + 1 + i),
  'Available targets': OBSERVATIONS7.slice(OBSERVATIONS6.length).map((_, i) => OBSERVATIONS6.length + i),
  'Meetups and venues': OBSERVATIONS8.slice(OBSERVATIONS7.length).map((_, i) => OBSERVATIONS7.length + i),
};
// Sensitivity sweeps the inspector shows: one input varied, everything else held at its current value.
export const SWEEPS = [
  { feature: 'fatigue', action: 'Rest' },
  { feature: 'hunger', action: 'Eat' },
  { feature: 'loneliness', action: 'Socialise' },
  { feature: 'fear', action: 'Avoid' },
  { feature: 'need severity nearby', action: 'Help' },
  { feature: 'belief: friend unwell', action: 'Check on' },
  { feature: 'child needs pickup', action: 'Care for child' },
];
export const SWEEP_VALUES = [0, 0.25, 0.5, 0.75, 1];
const prefix = (actual, expected) => Array.isArray(actual) && actual.length > 0 && actual.length <= expected.length &&
  actual.every((value, i) => value === expected[i]);

// Older schemas are prefixes of the current one: a schema 1 actor reads the first 51 features
// and can choose only the first 12 actions. A current-schema actor must match exactly.
export class ResidentPolicy {
  constructor(actor) {
    const version = actor?.version;
    const exact = {
      [POLICY_SCHEMA]: [REWARD_REVISION, OBSERVATIONS.length, ACTIONS.length],
      [POLICY_SCHEMA4]: [REWARD_REVISION4, OBSERVATIONS4.length, ACTIONS4.length],
      [POLICY_SCHEMA5]: [REWARD_REVISION5, OBSERVATIONS5.length, ACTIONS5.length],
      [POLICY_SCHEMA6]: [REWARD_REVISION6, OBSERVATIONS6.length, ACTIONS6.length],
      [POLICY_SCHEMA7]: [REWARD_REVISION7, OBSERVATIONS7.length, ACTIONS7.length],
      [POLICY_SCHEMA8]: [REWARD_REVISION8, OBSERVATIONS8.length, ACTIONS8.length],
    }[version];
    if (!Number.isInteger(version) || version < 1 || version > POLICY_SCHEMA8 || !Number.isInteger(actor.steps) || actor.steps < 0 ||
        !prefix(actor.actions, ACTIONS8) || !prefix(actor.features, OBSERVATIONS8) ||
        (exact && (actor.reward_revision !== exact[0] || actor.features.length !== exact[1] || actor.actions.length !== exact[2])) ||
        !Array.isArray(actor.layers) || actor.layers.length < 1 || actor.layers.length > 5 ||
        !Array.isArray(actor.mask) || !actor.mask.every((i) => Number.isInteger(i) && i >= 0 && i < actor.features.length)) {
      throw new Error('Resident policy schema does not match the game');
    }
    this.version = version;
    this.inputs = actor.features.length;
    this.outputs = actor.actions.length;
    let inputs = this.inputs;
    this.layers = actor.layers.map(({ weights, bias, activation }, i) => {
      const last = i === actor.layers.length - 1;
      if (!Array.isArray(bias) || bias.length === 0 || bias.length > 128 || !bias.every(Number.isFinite) ||
          (last && bias.length !== this.outputs) || activation !== (last ? 'linear' : 'tanh') ||
          !Array.isArray(weights) || weights.length !== bias.length ||
          !weights.every((row) => Array.isArray(row) && row.length === inputs && row.every(Number.isFinite))) {
        throw new Error('Invalid resident actor weights');
      }
      const layer = { weights: weights.map((row) => Float32Array.from(row)), bias: Float32Array.from(bias), activation };
      inputs = bias.length;
      return layer;
    });
    this.mask = new Set(actor.mask);
    this.steps = actor.steps;
    this.variant = actor.variant;
    this.teamWeight = actor.team_weight ?? 0;
    this.familyNeedsRevision = actor.family_needs_revision ?? null;
    this.commitTrips = actor.commit_trips === true;
    this.collectChildren = actor.collect_children === true;
  }

  batch(observations, available = null) {
    let values = observations.map((row) => row.slice(0, this.inputs).map((value, i) => this.mask.has(i) ? 0.5 : value));
    for (const { weights, bias, activation } of this.layers) {
      values = values.map((row) => weights.map((weightsForOutput, i) => {
        let sum = bias[i];
        for (let j = 0; j < row.length; j++) sum += row[j] * weightsForOutput[j];
        return activation === 'tanh' ? Math.tanh(sum) : sum;
      }));
    }
    return values.map((logits, i) => {
      const safe = available ? logits.map((value, index) => available[i][index] ? value : -Infinity) : logits;
      const max = Math.max(...safe);
      const weights = safe.map((x) => Math.exp(x - max));
      const total = weights.reduce((a, b) => a + b, 0);
      return weights.map((value) => value / total);
    });
  }

  explain(observation, available = null) {
    const fatigue = OBSERVATIONS8.indexOf('fatigue');
    const rested = observation.slice();
    const tired = observation.slice();
    rested[fatigue] = 0.15;
    tired[fatigue] = 0.85;
    const labels = Object.keys(EXPLANATION_GROUPS);
    const perturbations = labels.map((label) => {
      const input = observation.slice();
      for (const index of EXPLANATION_GROUPS[label]) if (index < this.inputs) input[index] = 0.5;
      return input;
    });
    const inputs = [observation, rested, tired, ...perturbations];
    const [before, lowFatigue, highFatigue, ...ablations] = this.batch(inputs, available && inputs.map(() => available));
    return { before, lowFatigue, highFatigue,
      ablations: labels.filter((label) => EXPLANATION_GROUPS[label].some((i) => i < this.inputs))
        .map((label) => ({ label, probabilities: ablations[labels.indexOf(label)] })) };
  }

  // Probability of `action` as one input is varied over SWEEP_VALUES, others held fixed.
  sweep(observation, feature, action, available = null) {
    const index = OBSERVATIONS8.indexOf(feature);
    const a = ACTIONS8.indexOf(action);
    if (index < 0 || index >= this.inputs || a < 0 || a >= this.outputs) return null;
    const rows = SWEEP_VALUES.map((value) => {
      const input = observation.slice();
      input[index] = value;
      return input;
    });
    return this.batch(rows, available && rows.map(() => available)).map((p) => p[a]);
  }
}

export function sampleAction(probabilities, random) {
  let threshold = random();
  let lastAvailable = 0;
  for (const [i, probability] of probabilities.entries()) {
    if (probability <= 0) continue;
    lastAvailable = i;
    threshold -= probability;
    if (threshold < 0) return i;
  }
  return lastAvailable;
}
