# Three-seed results with trips that carry on

Training and evaluation used commit ad030ba: needs revision 3 at physical scale 0.25,
the waiting-at-school rule and `--commit-trips`, which the evaluator applies to all three
controllers. Seeds 7, 11 and 13 trained from scratch for 18M decisions each. Layouts 42
and 77 (British), world seeds 10201-10210, 20 residents, three game days. The generated
tables label the pickup contrast against the masked actor H28; for this run it is H31.

## Summary

- H31 reversed: 0.02 school pickups pooled against 1.13 for the masked actor. The 3M-step
  pilot made 1.65; longer training lost the behaviour in all three seeds.
- H27 reversed: children of learned residents are alone 2.5 hours more than with the
  masked actor, though 15.6 hours fewer than under the archived rules.
- H29 supported: child wellbeing 0.88 against 0.42 under the rules (0.69 masked).
- H30 supported against the masked actor (+375 minutes). Partner time also exceeds the
  rules (1840 against 1127 minutes), which the earlier runs did not.
- Meals per resident day fell from 12.1 to 7.1 (rules 4.5). Time very hungry is 10%
  against 19% under the rules.

## Probable cause of the lost school run

The needs reward pays the change in child wellbeing. The changes over an episode sum to
the final wellbeing minus the first, so a dip that is recovered later costs almost
nothing. A child left waiting at school loses wellbeing, but an evening at home restores
it. The reward therefore gives the school run little lasting value. This explanation
has not yet been tested.

Differences are learned minus comparator. The report pairs layouts by world seed and
averages paired layouts and training seeds within each world seed for pooled tests.
The bootstrap and sign-flip tests use world seeds as units. Intervals describe the
held-out episodes for these trained actors. Missing child outcomes drop only the
affected layout pair. No multiplicity correction was applied.

Training seed 7 completed 18,000,000 resident decisions.

Training seed 11 completed 18,000,000 resident decisions.

Training seed 13 completed 18,002,880 resident decisions.

## All three training seeds pooled

| Metric | Contrast | Learned mean | Comparator mean | Difference [95% CI] | p | Episode pairs | Hypothesis |
|---|---|---:|---:|---:|---:|---:|---|
| Hours alone per child | masked | 19.98 | 17.52 | +2.464 [+1.39, +3.552] | 0.0051 | 10 | H27 Reversed |
| Hours alone per child | archived rules | 21.77 | 37.35 | -15.57 [-19.65, -12.62] | 0.0031 | 9 | Descriptive |
| School pickups | masked | 0.01667 | 1.133 | -1.117 [-1.667, -0.5667] | 0.0137 | 10 | H28 Reversed |
| School pickups | archived rules | 0.01667 | 2.15 | -2.133 [-3.133, -1.183] | 0.0083 | 10 | Descriptive |
| Episode-average child wellbeing | masked | 0.8927 | 0.6888 | +0.2038 [+0.1478, +0.2504] | 0.0016 | 10 | Descriptive |
| Episode-average child wellbeing | archived rules | 0.8849 | 0.4178 | +0.4671 [+0.4321, +0.5067] | 0.0041 | 9 | H29 Supported |
| Partner minutes per resident | masked | 1840 | 1466 | +374.5 [+299.5, +456.4] | 0.0018 | 10 | H30 Supported |
| Partner minutes per resident | archived rules | 1840 | 1127 | +713.2 [+600, +848.7] | 0.0017 | 10 | Descriptive |
| Hunger at final 06:00 sample | masked | 0.3477 | 0.4822 | -0.1345 [-0.146, -0.1233] | 0.0020 | 10 | Descriptive |
| Hunger at final 06:00 sample | archived rules | 0.3477 | 0.5701 | -0.2224 [-0.2286, -0.2162] | 0.0023 | 10 | Descriptive |
| Social objective | masked | -0.3109 | -0.2726 | -0.03829 [-0.08919, -0.003454] | 0.0711 | 10 | Descriptive |
| Social objective | archived rules | -0.3109 | 4.4 | -4.711 [-5.335, -4.087] | 0.0016 | 10 | Descriptive |

## Training seed 7

| Metric | Contrast | Learned mean | Comparator mean | Difference [95% CI] | p | Episode pairs | Hypothesis |
|---|---|---:|---:|---:|---:|---:|---|
| Hours alone per child | masked | 18.5 | 18.93 | -0.4304 [-1.813, +1] | 0.5304 | 10 | H27 Inconclusive |
| Hours alone per child | archived rules | 20.28 | 37.35 | -17.07 [-21.18, -13.9] | 0.0047 | 9 | Descriptive |
| School pickups | masked | 0.05 | 0.1 | -0.05 [-0.15, +0] | 1.0000 | 10 | H28 Inconclusive |
| School pickups | archived rules | 0.05 | 2.15 | -2.1 [-3.1, -1.199] | 0.0082 | 10 | Descriptive |
| Episode-average child wellbeing | masked | 0.9044 | 0.6339 | +0.2705 [+0.2017, +0.327] | 0.0023 | 10 | Descriptive |
| Episode-average child wellbeing | archived rules | 0.8975 | 0.4178 | +0.4797 [+0.4415, +0.5212] | 0.0052 | 9 | H29 Supported |
| Partner minutes per resident | masked | 1885 | 1315 | +570.1 [+492.7, +663.1] | 0.0018 | 10 | H30 Supported |
| Partner minutes per resident | archived rules | 1885 | 1127 | +758.2 [+646.5, +886] | 0.0018 | 10 | Descriptive |
| Hunger at final 06:00 sample | masked | 0.3606 | 0.5012 | -0.1407 [-0.159, -0.1243] | 0.0019 | 10 | Descriptive |
| Hunger at final 06:00 sample | archived rules | 0.3606 | 0.5701 | -0.2095 [-0.2175, -0.2025] | 0.0020 | 10 | Descriptive |
| Social objective | masked | -0.3126 | -0.3063 | -0.006264 [-0.04816, +0.02867] | 0.7841 | 10 | Descriptive |
| Social objective | archived rules | -0.3126 | 4.4 | -4.713 [-5.353, -4.07] | 0.0025 | 10 | Descriptive |

## Training seed 11

| Metric | Contrast | Learned mean | Comparator mean | Difference [95% CI] | p | Episode pairs | Hypothesis |
|---|---|---:|---:|---:|---:|---:|---|
| Hours alone per child | masked | 21.53 | 15.93 | +5.595 [+3.418, +7.911] | 0.0016 | 10 | H27 Reversed |
| Hours alone per child | archived rules | 23.73 | 37.35 | -13.61 [-17.05, -10.93] | 0.0041 | 9 | Descriptive |
| School pickups | masked | 0 | 1.4 | -1.4 [-2.2, -0.65] | 0.0154 | 10 | H28 Reversed |
| School pickups | archived rules | 0 | 2.15 | -2.15 [-3.15, -1.2] | 0.0064 | 10 | Descriptive |
| Episode-average child wellbeing | masked | 0.8834 | 0.5832 | +0.3003 [+0.2148, +0.3704] | 0.0021 | 10 | Descriptive |
| Episode-average child wellbeing | archived rules | 0.8735 | 0.4178 | +0.4557 [+0.4192, +0.4942] | 0.0036 | 9 | H29 Supported |
| Partner minutes per resident | masked | 1885 | 1582 | +303.7 [+210.5, +402.9] | 0.0027 | 10 | H30 Supported |
| Partner minutes per resident | archived rules | 1885 | 1127 | +758.5 [+634.3, +893.3] | 0.0014 | 10 | Descriptive |
| Hunger at final 06:00 sample | masked | 0.3399 | 0.5049 | -0.165 [-0.1762, -0.1522] | 0.0027 | 10 | Descriptive |
| Hunger at final 06:00 sample | archived rules | 0.3399 | 0.5701 | -0.2302 [-0.2369, -0.2227] | 0.0015 | 10 | Descriptive |
| Social objective | masked | -0.3069 | -0.2217 | -0.08528 [-0.2281, +0.00473] | 0.1552 | 10 | Descriptive |
| Social objective | archived rules | -0.3069 | 4.4 | -4.707 [-5.345, -4.073] | 0.0017 | 10 | Descriptive |

## Training seed 13

| Metric | Contrast | Learned mean | Comparator mean | Difference [95% CI] | p | Episode pairs | Hypothesis |
|---|---|---:|---:|---:|---:|---:|---|
| Hours alone per child | masked | 19.92 | 17.69 | +2.227 [+1.365, +3.045] | 0.0040 | 10 | H27 Reversed |
| Hours alone per child | archived rules | 21.31 | 37.35 | -16.04 [-20.94, -12.57] | 0.0038 | 9 | Descriptive |
| School pickups | masked | 0 | 1.9 | -1.9 [-2.8, -1] | 0.0158 | 10 | H28 Reversed |
| School pickups | archived rules | 0 | 2.15 | -2.15 [-3.15, -1.2] | 0.0076 | 10 | Descriptive |
| Episode-average child wellbeing | masked | 0.8902 | 0.8494 | +0.04078 [+0.02009, +0.06094] | 0.0066 | 10 | Descriptive |
| Episode-average child wellbeing | archived rules | 0.8837 | 0.4178 | +0.4659 [+0.4319, +0.5036] | 0.0057 | 9 | H29 Supported |
| Partner minutes per resident | masked | 1750 | 1500 | +249.8 [+159.4, +332.1] | 0.0045 | 10 | H30 Supported |
| Partner minutes per resident | archived rules | 1750 | 1127 | +622.7 [+507.8, +767.7] | 0.0023 | 10 | Descriptive |
| Hunger at final 06:00 sample | masked | 0.3428 | 0.4406 | -0.09779 [-0.1079, -0.0869] | 0.0015 | 10 | Descriptive |
| Hunger at final 06:00 sample | archived rules | 0.3428 | 0.5701 | -0.2273 [-0.2342, -0.2209] | 0.0026 | 10 | Descriptive |
| Social objective | masked | -0.3132 | -0.2899 | -0.02333 [-0.0607, +0.009912] | 0.2768 | 10 | Descriptive |
| Social objective | archived rules | -0.3132 | 4.4 | -4.713 [-5.356, -4.087] | 0.0025 | 10 | Descriptive |

## Development and verification

- Integrated the schema 7 target-selection actor and recorded H31–H32.
- Added whole-episode nutrition metrics. The original environment was used for the pilot replay.
- Added schema 8 invitations, explicit participation, venue context and closing effects in Python and JavaScript.
- Imported Coventry as an attributed, pedestrian-only held-out town.
- See PROJECT_STATUS.md for local verification.

## Prepared community experiment

These are the commands prepared for a later authorised run.

```powershell
foreach ($trainingSeed in 7, 11, 13) {
    .\.venv\Scripts\python.exe -m training.train_family --communities --from-scratch --days 7 --steps 2000000 --seed $trainingSeed --run-dir experiments/runs/communities
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    .\.venv\Scripts\python.exe -m training.train_family --choose-targets --from-scratch --days 7 --steps 2000000 --seed $trainingSeed --run-dir experiments/runs/communities
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
.\.venv\Scripts\python.exe -m evaluation.evaluate_communities --runs experiments/runs/communities --coventry frontend/public/city/city_layout_coventry.json
```

## Child wellbeing level charge trial (seed 7, 18M decisions)

Registered in docs/HYPOTHESES_V2.md before training. Commit cb0f737, `--commit-trips`,
scale 0.25, `HUMANSIM_CHILD_LEVEL=0.02`. Same layouts, world seeds and evaluator.

| Controller | Pickups | Child wellbeing | Child alone h | Partner min | Meals/day | Very hungry |
|---|---:|---:|---:|---:|---:|---:|
| learned | 0.05 | 0.93 | 16.4 | 1777 | 5.5 | 13% |
| masked | 2.90 | 0.94 | 8.9 | 1302 | 0.6 | 66% |
| archived rules | 2.15 | 0.42 | 37.4 | 1127 | 4.5 | 19% |

The trial fails its go criterion (at least 1.0 pickups and above masked): 0.05 pickups,
-2.85 against masked [-4.15, -1.50], p = 0.015. The three-seed run was not started.
Meals (5.5 a day) and partner time (+650 minutes against the rules) are the best so far.
The masked actor's pickups come with near-starvation (0.6 meals a day), so they are
incidental rather than care.

Child wellbeing averages 0.93 without any pickups, so the level charge rarely bites.
After 18:00 a child no longer counts as waiting at school and recovers at home whether
or not anyone collected them. Not collecting a child therefore costs at most 165 minutes
at the waiting rate. The reward fix cannot work while the world caps that cost.

## Children wait at school until collected (seed 7, 18M decisions)

Registered in docs/HYPOTHESES_V2.md before training. Commit 2b5cf68, `--commit-trips
--collect-children`, scale 0.25, `HUMANSIM_CHILD_LEVEL=0.02`. Same layouts, world seeds
and evaluator. The rule applies to all three controllers.

| Controller | Pickups | Waiting at school h | Child wellbeing | Child alone h | Partner min | Meals/day | Very hungry |
|---|---:|---:|---:|---:|---:|---:|---:|
| learned | 7.20 | 2.38 | 0.88 | 21.9 | 1467 | 4.6 | 19% |
| masked | 7.20 | 3.37 | 0.91 | 8.9 | 2523 | 0.0 | 90% |
| archived rules | 5.10 | 5.22 | 0.36 | 34.7 | 1113 | 4.5 | 19% |

Against the archived rules, the learned residents make more pickups (+2.10 [1.15, 3.25],
p = 0.008). Children wait 2.6 fewer hours at school (p = 0.008), have higher wellbeing
(+0.52, p = 0.005) and spend 11 fewer hours alone (p = 0.004). Partner time rises by
354 minutes (p = 0.003). Meals and time very hungry match the rules.

The registered go criterion is not met as written. Pickups equal the masked actor's,
7.20 each, so the difference is zero. Both appear to collect every due child: a ceiling
the criterion did not anticipate. The masked actor does not eat at all (0.0 meals a day,
90% of the time very hungry), so it is not a usable policy. Its pickups are not
evidence that family features are irrelevant. Learned children wait 0.73 fewer hours
than masked children (p = 0.015). The three-seed run was not started automatically
because the criterion failed as written.

## Three-seed confirmation of the collect rule (7 December 2026)

Training seeds 7, 11 and 13 each ran to 18 million decisions with `--commit-trips --collect-children`
and `HUMANSIM_CHILD_LEVEL=0.02`. The seed 7 actor is the trial above; seeds 11 and 13 are new.
H35–H37 were registered after seeing seed 7. Seeds 11 and 13 are the out-of-sample test.
Paired over episode seeds 10201–10210 after averaging British layouts 42 and 77 and the three training seeds.

| Measure | Learned | Masked | Rules | Learned − rules [95% CI], p | Learned − masked [95% CI], p |
|---|---:|---:|---:|---|---|
| School pickups | 7.20 | 7.20 | 5.10 | +2.10 [+1.10, +3.20], 0.008 | 0.00 (ceiling) |
| Waiting at school h | 2.63 | 3.38 | 5.22 | −2.59 [−3.45, −1.66], 0.008 | −0.75 [−1.31, −0.30], 0.016 |
| Child wellbeing | 0.88 | 0.91 | 0.36 | +0.53 [+0.50, +0.55], 0.003 | −0.02 [−0.04, −0.01], 0.025 |
| Child alone h | 21.2 | 8.8 | 34.7 | −13.5 [−19.1, −9.7], 0.005 | +12.5 [+9.7, +15.2], 0.004 |
| Partner minutes | 1458 | 2356 | 1113 | +345 [+244, +454], 0.002 | −898 [−1052, −748], 0.002 |
| Meals per resident-day | 4.75 | 0.02 | 4.53 | +0.22 [−0.24, +0.78], 0.47 | — |
| Time very hungry | 15% | 90% | 19% | −3 pts [−5, −1], 0.009 | — |

- **H35 supported:** more pickups than the rules.
- **H36 supported:** less waiting than the rules.
- **H37 supported:** less waiting than masked.
- **H29 supported again:** child wellbeing well above the rules.
- **H30 reversed:** partner time is lower than masked, because the masked actor never leaves
  to eat. It starves (90% of the time very hungry), so it spends the day at home.
  Against the rules, partner time is higher.

All three seeds agree. Each makes 7.2 pickups, with 2.3–2.4 h of waiting and 4.4–5.2 meals a day.
The seed 11 actor (fewest waiting hours, least hunger) is in the game as `?model=familyCollect`.
Raw results: `experiments/results/collect-3seed-evaluation-{7,11,13}.json`.
