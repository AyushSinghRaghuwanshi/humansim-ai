# Overnight family policy results, physical scale 0.25

Training and evaluation used commit a805838: needs revision 3 with the physical term at
scale 0.25 and the waiting-at-school rule. The scale was chosen from three pilots before
this run (docs/DECISIONS.md). Hunger in the tables is the final 06:00 sample. Each
controller played both British layouts, seeds 42 and 77, across the ten registered
world seeds with 20 residents for three game days.

## Summary

- H27 supported pooled and in every training seed: children are alone 4.5 fewer hours
  than with the family-masked actor.
- H28 reversed pooled: learned residents made no school pickups in any seed; the masked
  actor made 0.18 and the archived rules 2.15. The waiting-at-school rule did not teach it.
- H29 supported pooled and in every seed: child wellbeing 0.83 against 0.42 for the rules.
- H30 supported pooled (+83 partner minutes against masked), clearly only in seed 7.
- Hunger is no longer a failure. The learned residents now overeat: 12.1 meals per
  resident day pooled (masked 9.3, rules 4.5), against 5.5 in the 3M-step pilot. Longer
  training pushed meals past the 3-6 target used to choose the scale. Time spent very
  hungry is 11% against 19% under the rules.
- Partner time is lower than under the archived rules in every seed.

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
| Hours alone per child | masked | 25.91 | 30.39 | -4.475 [-5.987, -2.75] | 0.0050 | 10 | H27 Supported |
| Hours alone per child | archived rules | 27.39 | 37.35 | -9.952 [-14.69, -6.406] | 0.0031 | 9 | Descriptive |
| School pickups | masked | 0 | 0.1833 | -0.1833 [-0.3, -0.06667] | 0.0275 | 10 | H28 Reversed |
| School pickups | archived rules | 0 | 2.15 | -2.15 [-3.15, -1.2] | 0.0083 | 10 | Descriptive |
| Episode-average child wellbeing | masked | 0.8267 | 0.6033 | +0.2234 [+0.1821, +0.2605] | 0.0016 | 10 | Descriptive |
| Episode-average child wellbeing | archived rules | 0.8259 | 0.4178 | +0.4081 [+0.3797, +0.4379] | 0.0041 | 9 | H29 Supported |
| Partner minutes per resident | masked | 830.7 | 747.4 | +83.33 [+29.18, +136.9] | 0.0166 | 10 | H30 Supported |
| Partner minutes per resident | archived rules | 830.7 | 1127 | -296.2 [-401.4, -186.3] | 0.0030 | 10 | Descriptive |
| Hunger at final 06:00 sample | masked | 0.3512 | 0.3839 | -0.03273 [-0.03793, -0.02714] | 0.0020 | 10 | Descriptive |
| Hunger at final 06:00 sample | archived rules | 0.3512 | 0.5701 | -0.2189 [-0.2276, -0.2096] | 0.0023 | 10 | Descriptive |
| Social objective | masked | 19.05 | 17.07 | +1.986 [+1.245, +2.711] | 0.0027 | 10 | Descriptive |
| Social objective | archived rules | 19.05 | 4.4 | +14.65 [+13.06, +16.05] | 0.0016 | 10 | Descriptive |

## Training seed 7

| Metric | Contrast | Learned mean | Comparator mean | Difference [95% CI] | p | Episode pairs | Hypothesis |
|---|---|---:|---:|---:|---:|---:|---|
| Hours alone per child | masked | 22.47 | 25.4 | -2.933 [-4.373, -1.692] | 0.0016 | 10 | H27 Supported |
| Hours alone per child | archived rules | 23.74 | 37.35 | -13.6 [-18.39, -9.687] | 0.0047 | 9 | Descriptive |
| School pickups | masked | 0 | 0.05 | -0.05 [-0.15, +0] | 1.0000 | 10 | H28 Inconclusive |
| School pickups | archived rules | 0 | 2.15 | -2.15 [-3.101, -1.2] | 0.0082 | 10 | Descriptive |
| Episode-average child wellbeing | masked | 0.8768 | 0.7232 | +0.1536 [+0.1208, +0.1908] | 0.0023 | 10 | Descriptive |
| Episode-average child wellbeing | archived rules | 0.8749 | 0.4178 | +0.4571 [+0.4266, +0.4918] | 0.0052 | 9 | H29 Supported |
| Partner minutes per resident | masked | 877.9 | 754 | +123.9 [+52.38, +193.8] | 0.0214 | 10 | H30 Supported |
| Partner minutes per resident | archived rules | 877.9 | 1127 | -249 [-342.9, -146.4] | 0.0032 | 10 | Descriptive |
| Hunger at final 06:00 sample | masked | 0.3754 | 0.4271 | -0.05174 [-0.06296, -0.04014] | 0.0019 | 10 | Descriptive |
| Hunger at final 06:00 sample | archived rules | 0.3754 | 0.5701 | -0.1948 [-0.2038, -0.1844] | 0.0020 | 10 | Descriptive |
| Social objective | masked | 17.9 | 15.42 | +2.473 [+1.604, +3.365] | 0.0019 | 10 | Descriptive |
| Social objective | archived rules | 17.9 | 4.4 | +13.5 [+12.11, +14.75] | 0.0025 | 10 | Descriptive |

## Training seed 11

| Metric | Contrast | Learned mean | Comparator mean | Difference [95% CI] | p | Episode pairs | Hypothesis |
|---|---|---:|---:|---:|---:|---:|---|
| Hours alone per child | masked | 33.71 | 41.87 | -8.164 [-10.26, -5.827] | 0.0016 | 10 | H27 Supported |
| Hours alone per child | archived rules | 35.67 | 37.35 | -1.678 [-6.671, +2.029] | 0.6526 | 9 | Descriptive |
| School pickups | masked | 0 | 0 | +0 [+0, +0] | 1.0000 | 10 | H28 Unsupported (zero mean difference) |
| School pickups | archived rules | 0 | 2.15 | -2.15 [-3.15, -1.2] | 0.0064 | 10 | Descriptive |
| Episode-average child wellbeing | masked | 0.724 | 0.3639 | +0.36 [+0.3019, +0.4111] | 0.0021 | 10 | Descriptive |
| Episode-average child wellbeing | archived rules | 0.7252 | 0.4178 | +0.3074 [+0.278, +0.335] | 0.0036 | 9 | H29 Supported |
| Partner minutes per resident | masked | 571.1 | 513.8 | +57.22 [-26.38, +146.6] | 0.2689 | 10 | H30 Inconclusive |
| Partner minutes per resident | archived rules | 571.1 | 1127 | -555.8 [-706.7, -404.6] | 0.0014 | 10 | Descriptive |
| Hunger at final 06:00 sample | masked | 0.3347 | 0.3619 | -0.02728 [-0.04218, -0.01351] | 0.0027 | 10 | Descriptive |
| Hunger at final 06:00 sample | archived rules | 0.3347 | 0.5701 | -0.2355 [-0.2466, -0.2226] | 0.0015 | 10 | Descriptive |
| Social objective | masked | 23.3 | 26.11 | -2.81 [-3.847, -1.744] | 0.0037 | 10 | Descriptive |
| Social objective | archived rules | 23.3 | 4.4 | +18.9 [+17.26, +20.47] | 0.0017 | 10 | Descriptive |

## Training seed 13

| Metric | Contrast | Learned mean | Comparator mean | Difference [95% CI] | p | Episode pairs | Hypothesis |
|---|---|---:|---:|---:|---:|---:|---|
| Hours alone per child | masked | 21.56 | 23.89 | -2.328 [-4.583, +0.08637] | 0.0973 | 10 | H27 Inconclusive |
| Hours alone per child | archived rules | 22.77 | 37.35 | -14.58 [-18.99, -11.25] | 0.0038 | 9 | Descriptive |
| School pickups | masked | 0 | 0.5 | -0.5 [-0.9, -0.15] | 0.0641 | 10 | H28 Inconclusive |
| School pickups | archived rules | 0 | 2.15 | -2.15 [-3.15, -1.2] | 0.0076 | 10 | Descriptive |
| Episode-average child wellbeing | masked | 0.8794 | 0.7226 | +0.1567 [+0.1085, +0.2018] | 0.0025 | 10 | Descriptive |
| Episode-average child wellbeing | archived rules | 0.8776 | 0.4178 | +0.4598 [+0.4257, +0.4941] | 0.0057 | 9 | H29 Supported |
| Partner minutes per resident | masked | 1043 | 974.3 | +68.9 [-31.54, +185.5] | 0.3132 | 10 | H30 Inconclusive |
| Partner minutes per resident | archived rules | 1043 | 1127 | -83.66 [-187.8, +20.19] | 0.1768 | 10 | Descriptive |
| Hunger at final 06:00 sample | masked | 0.3435 | 0.3627 | -0.01919 [-0.03105, -0.00528] | 0.0297 | 10 | Descriptive |
| Hunger at final 06:00 sample | archived rules | 0.3435 | 0.5701 | -0.2266 [-0.2392, -0.2142] | 0.0026 | 10 | Descriptive |
| Social objective | masked | 15.96 | 9.66 | +6.297 [+5.02, +7.611] | 0.0016 | 10 | Descriptive |
| Social objective | archived rules | 15.96 | 4.4 | +11.56 [+9.627, +13.33] | 0.0025 | 10 | Descriptive |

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
