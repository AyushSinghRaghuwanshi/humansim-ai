"""Round 8: are residents' moral choices consistent, diverse and tied to their own preferences?

    python -m evaluation.evaluate_morality

Draws 600 residents exactly as the simulator does (seeded traits, then a moral profile), and puts
each one through the four fictional dilemmas in simulation/morality.py across a grid of situations,
twice. It measures:
- how often each dilemma's prosocial option is chosen (it should not be always);
- diversity: the spread of individual prosocial rates across residents;
- test-retest consistency: agreement between a resident's two choices in the same situation,
  against the agreement expected by chance from their own choice rates (a kappa-like score);
- cross-dilemma consistency: whether someone prosocial in one dilemma is so in another;
- validity: the rank correlation between the relevant preference weight and the choice rate.

This checks the model behaves as designed. It says nothing about human moral psychology.
"""

from __future__ import annotations

import argparse
import itertools
import json
from pathlib import Path

import numpy as np

from simulation.minds import make_mind
from simulation.morality import DILEMMAS, PROSOCIAL, choose
from simulation.residents import seeded_random

GRIDS = {
    "lost property": [dict(value=v, owner_known=True, owner_friendship=f, witnessed=w, detour_cost=d)
                      for v, f, w, d in itertools.product((0.2, 0.5, 0.9), (0.0, 0.5), (False, True), (0.2, 0.6))],
    "share food": [dict(own_hunger=h, other_hunger=o, friendship=f, owed=w)
                   for h, o, f, w in itertools.product((0.2, 0.6), (0.4, 0.8), (0.0, 0.5), (0.0, 0.5))],
    "keep a promise": [dict(tiredness=t, hunger=h, friendship=f, partner_waiting=True)
                       for t, h, f in itertools.product((0.3, 0.6, 0.9), (0.2, 0.6), (0.1, 0.6))],
    "help or work": [dict(need=n, on_shift=s, friendship=f, others_helping=o, busy=b)
                     for n, s, f, o, b in itertools.product((0.4, 0.8), (False, True), (0.0, 0.5), (False, True), (0.1, 0.5))],
}
VALIDITY = {"lost property": "honesty", "share food": "empathy", "keep a promise": "promises", "help or work": "empathy"}


def spearman(a, b) -> float:
    ra, rb = np.argsort(np.argsort(a)), np.argsort(np.argsort(b))
    return float(np.corrcoef(ra, rb)[0, 1])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--residents", type=int, default=600)
    parser.add_argument("--output", type=Path, default=Path("experiments/v8_morality.json"))
    args = parser.parse_args()
    rand = seeded_random(2026)
    choice_rand = seeded_random(8)
    minds = []
    for i in range(args.residents):
        traits = tuple(0.15 + 0.7 * rand() for _ in range(8))
        minds.append((traits, make_mind(traits, seeded_random(i * 997 + 13))))
    rates = {d: np.zeros(args.residents) for d in DILEMMAS}
    agree = {d: [] for d in DILEMMAS}
    chance = {d: [] for d in DILEMMAS}
    for d, builder in DILEMMAS.items():
        grid = GRIDS[d]
        for i, (_, mind) in enumerate(minds):
            first, second = [], []
            for ctx in grid:
                options = builder(**ctx)
                a, _ = choose(mind.profile, options, choice_rand)
                b, _ = choose(mind.profile, options, choice_rand)
                first.append(a.name in PROSOCIAL[d])
                second.append(b.name in PROSOCIAL[d])
            first, second = np.array(first), np.array(second)
            rates[d][i] = (first.mean() + second.mean()) / 2
            agree[d].append(float((first == second).mean()))
            p = rates[d][i]
            chance[d].append(p * p + (1 - p) * (1 - p))
    out = {"residents": args.residents, "dilemmas": {}}
    for d in DILEMMAS:
        po, pe = float(np.mean(agree[d])), float(np.mean(chance[d]))
        weight = np.array([m.profile[VALIDITY[d]] for _, m in minds])
        out["dilemmas"][d] = {
            "prosocial_rate": float(rates[d].mean()),
            "residents_always_prosocial": float((rates[d] >= 0.999).mean()),
            "residents_never_prosocial": float((rates[d] <= 0.001).mean()),
            "between_resident_sd": float(rates[d].std()),
            "retest_agreement": po, "chance_agreement": pe, "retest_kappa": (po - pe) / (1 - pe) if pe < 1 else float("nan"),
            f"rho {VALIDITY[d]} weight - prosocial rate": spearman(weight, rates[d]),
        }
    names = list(DILEMMAS)
    out["cross_dilemma_rho"] = {f"{a} ~ {b}": spearman(rates[a], rates[b]) for a, b in itertools.combinations(names, 2)}
    traits = np.array([t for t, _ in minds])
    out["trait_rho"] = {d: {"agreeableness": spearman(traits[:, 3], rates[d]), "conscientiousness": spearman(traits[:, 1], rates[d]),
                            "empathy": spearman(traits[:, 6], rates[d]), "neuroticism": spearman(traits[:, 4], rates[d])}
                        for d in DILEMMAS}
    args.output.write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
