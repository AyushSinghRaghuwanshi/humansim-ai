import { ACTIONS, OBSERVATIONS, POLICY_SCHEMA, REWARD_REVISION } from './society.js';

export const EXPLANATION_GROUPS = {
  Personality: Array.from({ length: 8 }, (_, i) => i),
  Emotions: Array.from({ length: 8 }, (_, i) => i + 12),
  'Social context': [20, 21, 22, 23],
  Memory: [24, 25],
};
const same = (actual, expected) => Array.isArray(actual) && actual.length === expected.length &&
  actual.every((value, i) => value === expected[i]);

export class ResidentPolicy {
  constructor(actor) {
    if (actor?.version !== POLICY_SCHEMA || actor.reward_revision !== REWARD_REVISION || !Number.isInteger(actor.steps) || actor.steps < 1 || !same(actor.actions, ACTIONS) || !same(actor.features, OBSERVATIONS) ||
        !Array.isArray(actor.layers) || actor.layers.length < 1 || actor.layers.length > 5 ||
        !Array.isArray(actor.mask) || !actor.mask.every((i) => Number.isInteger(i) && i >= 0 && i < OBSERVATIONS.length)) {
      throw new Error('Resident policy schema does not match the game');
    }
    let inputs = OBSERVATIONS.length;
    this.layers = actor.layers.map(({ weights, bias, activation }, i) => {
      const last = i === actor.layers.length - 1;
      if (!Array.isArray(bias) || bias.length === 0 || bias.length > 128 || !bias.every(Number.isFinite) ||
          (last && bias.length !== ACTIONS.length) || activation !== (last ? 'linear' : 'tanh') ||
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
  }

  batch(observations) {
    let values = observations.map((row) => row.map((value, i) => this.mask.has(i) ? 0.5 : value));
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
      for (const index of EXPLANATION_GROUPS[label]) input[index] = 0.5;
      return input;
    });
    const [before, lowFatigue, highFatigue, ...ablations] = this.batch([observation, rested, tired, ...perturbations]);
    return { before, lowFatigue, highFatigue, ablations: labels.map((label, i) => ({ label, probabilities: ablations[i] })) };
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
