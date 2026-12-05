import { ACTIONS, OBSERVATIONS, POLICY_SCHEMA, REWARD_REVISION } from './society.js';

export const EXPLANATION_GROUPS = {
  Personality: Array.from({ length: 8 }, (_, i) => i),
  Emotions: Array.from({ length: 8 }, (_, i) => i + 12),
  'Social context': [20, 21, 22, 23, 56],
  Memory: [24, 25, 53, 54],
  'Day plan': Array.from({ length: 9 }, (_, i) => i + 57),
};
// Sensitivity sweeps the inspector shows: one input varied, everything else held at its current value.
export const SWEEPS = [
  { feature: 'fatigue', action: 'Rest' },
  { feature: 'hunger', action: 'Eat' },
  { feature: 'loneliness', action: 'Socialise' },
  { feature: 'fear', action: 'Avoid' },
];
export const SWEEP_VALUES = [0, 0.25, 0.5, 0.75, 1];
const prefix = (actual, expected) => Array.isArray(actual) && actual.length > 0 && actual.length <= expected.length &&
  actual.every((value, i) => value === expected[i]);

// Older schemas are prefixes of the current one: a schema 1 actor reads the first 51 features
// and can choose only the first 12 actions. A current-schema actor must match exactly.
export class ResidentPolicy {
  constructor(actor) {
    const version = actor?.version;
    if (!Number.isInteger(version) || version < 1 || version > POLICY_SCHEMA || !Number.isInteger(actor.steps) || actor.steps < 1 ||
        !prefix(actor.actions, ACTIONS) || !prefix(actor.features, OBSERVATIONS) ||
        (version === POLICY_SCHEMA && (actor.reward_revision !== REWARD_REVISION || actor.features.length !== OBSERVATIONS.length ||
          actor.actions.length !== ACTIONS.length)) ||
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
  }

  batch(observations) {
    let values = observations.map((row) => row.slice(0, this.inputs).map((value, i) => this.mask.has(i) ? 0.5 : value));
    for (const { weights, bias, activation } of this.layers) {
      values = values.map((row) => weights.map((weightsForOutput, i) => {
        let sum = bias[i];
        for (let j = 0; j < row.length; j++) sum += row[j] * weightsForOutput[j];
        return activation === 'tanh' ? Math.tanh(sum) : sum;
      }));
    }
    return values.map((logits) => {
      const max = Math.max(...logits);
      const weights = logits.map((x) => Math.exp(x - max));
      const total = weights.reduce((a, b) => a + b, 0);
      return weights.map((value) => value / total);
    });
  }

  explain(observation) {
    const fatigue = OBSERVATIONS.indexOf('fatigue');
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
    const [before, lowFatigue, highFatigue, ...ablations] = this.batch([observation, rested, tired, ...perturbations]);
    return { before, lowFatigue, highFatigue,
      ablations: labels.filter((label) => EXPLANATION_GROUPS[label].some((i) => i < this.inputs))
        .map((label) => ({ label, probabilities: ablations[labels.indexOf(label)] })) };
  }

  // Probability of `action` as one input is varied over SWEEP_VALUES, others held fixed.
  sweep(observation, feature, action) {
    const index = OBSERVATIONS.indexOf(feature);
    const a = ACTIONS.indexOf(action);
    if (index < 0 || index >= this.inputs || a < 0 || a >= this.outputs) return null;
    const rows = SWEEP_VALUES.map((value) => {
      const input = observation.slice();
      input[index] = value;
      return input;
    });
    return this.batch(rows).map((p) => p[a]);
  }
}

export function sampleAction(probabilities, random) {
  let threshold = random();
  for (const [i, probability] of probabilities.entries()) {
    threshold -= probability;
    if (threshold < 0) return i;
  }
  return probabilities.length - 1;
}
