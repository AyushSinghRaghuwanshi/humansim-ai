# Overnight family policy results

The overnight training and evaluation used commit efd4e78, before the nutrition
and community changes. Hunger in these files is the final 06:00 sample. Each
controller played both British layouts, seeds 42 and 77, across the ten registered
world seeds with 20 residents for three game days.

Differences are learned minus comparator. The report pairs layouts by world seed and
averages paired layouts and training seeds within each world seed for pooled tests.
The bootstrap and sign-flip tests use world seeds as units. Intervals describe the
held-out episodes for these trained actors. Missing child outcomes drop only the
affected layout pair. No multiplicity correction was applied.

Training seed 7 completed 18,000,000 resident decisions.

Training seed 11 completed 18,000,000 resident decisions.

Training seed 13 completed 18,002,880 resident decisions.

## Nutrition failure

The overnight models starve residents. On British layout 42, world seed 10201,
the seed-7 actor averaged 0.9278 hunger and spent 84.52% of the episode above
0.9 hunger. It completed 0.15 eating sessions per resident-day. The archived
rules reached 4.85 sessions per resident-day, with mean hunger 0.6008 and
19.55% of time above 0.9. The earlier meal-arrival counter gives 0.45 versus
13.95 meals per resident over the three days. The session count also recognizes
shopping and eating at an already-reached destination when hunger decreases.

The diagnostic replay covered each overnight actor on British layout 42, world
seeds 10201, 10203 and 10205, for three days per episode.

| Controller | Eating sessions per resident-day | Episode-average hunger | Time above 0.9 hunger | Parents at home | Hours alone per child | School pickups per episode |
|---|---:|---:|---:|---:|---:|---:|
| Archived rules | 4.555 | 0.5869 | 19.07% | 37.60% | 33.79 | 2.333 |
| Overnight seed 7 | 0.172 | 0.9232 | 83.34% | 47.86% | 15.98 | 0 |
| Overnight seed 11 | 0.194 | 0.9185 | 82.46% | 45.07% | 18.12 | 0 |
| Overnight seed 13 | 0.144 | 0.9307 | 84.85% | 42.57% | 21.01 | 0 |

[Raw nutrition replay](../experiments/overnight_nutrition_diagnostic.json)

The child outcomes reflect a trade-off. Parents were at home for 49.38% of
sampled resident time in this learned replay versus 36.08% under the archived
rules. All three overnight actors made zero school pickups in the full evaluation.
The original reward replacement counted family and social needs and omitted direct
physical needs. The old childcare results therefore cannot establish that residents
learned a balanced daily routine. [Pilot protocol](HYPOTHESES_V2.md#physical-needs-pilot-registered-7-december-2026)

## Physical needs pilot

On 7 December the revised schema 6 reward added changes in hunger, fatigue,
energy and health to the original family and social terms. Seed 7 trained from
scratch for 3,006,720 decisions in 26 minutes 24 seconds. The evaluation used
20 residents for three game days on British layouts 42 and 77, with ten paired
world seeds. Positive differences below mean the pilot measured higher.

| Outcome | Pilot | Archived rules | Paired difference [95% CI] | p | Pairs |
|---|---:|---:|---:|---:|---:|
| Eating sessions per resident-day | 16.98 | 4.435 | +12.54 [+12.19, +12.89] | 0.0024 | 10 |
| Episode-average hunger | 0.2766 | 0.5743 | −0.2977 [−0.3082, −0.2869] | 0.0012 | 10 |
| Time above 0.9 hunger | 6.00% | 19.11% | −13.10 pp [−14.15, −12.18] | 0.0023 | 10 |
| Hours alone per child | 62.97 | 37.929 | +25.04 [+24.35, +25.76] | 0.0053 | 9 |
| School pickups per episode | 0 | 2.30 | −2.30 [−3.30, −1.30] | 0.0075 | 10 |
| Episode-average child wellbeing | 0.1523 | 0.4416 | −0.2892 [−0.3168, −0.2624] | 0.0037 | 9 |

**H35 missed the normal meal-frequency target.** In the same three layout-42
episodes as the seed-7 overnight diagnostic, mean hunger fell from 0.9232 to
0.3130 and time above 0.9 fell from 83.34% to 8.90%. Eating rose from 0.172
to 15.71 sessions per day in those episodes. These are matched descriptive
results from three previously inspected seeds. An eating session counts the
start of hunger relief at a destination, including shopping.

**H36 reversed.** Children spent about 25 additional hours alone over 72 hours
and the pilot completed zero school pickups. Masking the family observations
yielded 63.21 hours alone and 0.05 pickups per episode, close to the unmasked
results. This single-seed pilot reduced sustained hunger, overshot the meal
frequency target and lost the earlier childcare gains. The long run remains
on hold. [Full pilot evaluation](../experiments/family_physical_pilot_evaluation.json)

## All three training seeds pooled

| Metric | Contrast | Learned mean | Comparator mean | Difference [95% CI] | p | Episode pairs | Hypothesis |
|---|---|---:|---:|---:|---:|---:|---|
| Hours alone per child | masked | 17.76 | 43.57 | -25.8 [-29.78, -20.88] | 0.0015 | 10 | H27 Supported |
| Hours alone per child | archived rules | 18.89 | 37.93 | -19.04 [-22.18, -16.21] | 0.0031 | 9 | Descriptive |
| School pickups | masked | 0 | 0.06667 | -0.06667 [-0.1333, +0] | 0.2446 | 10 | H28 Inconclusive |
| School pickups | archived rules | 0 | 2.3 | -2.3 [-3.3, -1.3] | 0.0083 | 10 | Descriptive |
| Episode-average child wellbeing | masked | 0.9272 | 0.349 | +0.5782 [+0.5218, +0.624] | 0.0016 | 10 | Descriptive |
| Episode-average child wellbeing | archived rules | 0.9264 | 0.4416 | +0.4848 [+0.4558, +0.514] | 0.0041 | 9 | H29 Supported |
| Partner minutes per resident | masked | 1027 | 846.7 | +180.3 [+78.89, +278.6] | 0.0119 | 10 | H30 Supported |
| Partner minutes per resident | archived rules | 1027 | 1120 | -92.65 [-179.8, -8.266] | 0.0792 | 10 | Descriptive |
| Hunger at final 06:00 sample | masked | 0.9922 | 0.9931 | -0.0008935 [-0.004992, +0.00334] | 0.7048 | 10 | Descriptive |
| Hunger at final 06:00 sample | archived rules | 0.9922 | 0.9519 | +0.04032 [+0.02933, +0.05209] | 0.0023 | 10 | Descriptive |
| Social objective | masked | 21.96 | 26.1 | -4.149 [-5.317, -2.998] | 0.0027 | 10 | Descriptive |
| Social objective | archived rules | 21.96 | 4.444 | +17.51 [+16.1, +18.87] | 0.0016 | 10 | Descriptive |

## Training seed 7

| Metric | Contrast | Learned mean | Comparator mean | Difference [95% CI] | p | Episode pairs | Hypothesis |
|---|---|---:|---:|---:|---:|---:|---|
| Hours alone per child | masked | 16.81 | 46.94 | -30.12 [-35.38, -23.46] | 0.0016 | 10 | H27 Supported |
| Hours alone per child | archived rules | 17.75 | 37.93 | -20.18 [-22.61, -17.77] | 0.0047 | 9 | Descriptive |
| School pickups | masked | 0 | 0 | +0 [+0, +0] | 1.0000 | 10 | H28 Unsupported (zero mean difference) |
| School pickups | archived rules | 0 | 2.3 | -2.3 [-3.3, -1.3] | 0.0082 | 10 | Descriptive |
| Episode-average child wellbeing | masked | 0.9069 | 0.3033 | +0.6036 [+0.5224, +0.6696] | 0.0023 | 10 | Descriptive |
| Episode-average child wellbeing | archived rules | 0.9109 | 0.4416 | +0.4693 [+0.4453, +0.4941] | 0.0052 | 9 | H29 Supported |
| Partner minutes per resident | masked | 1039 | 937.7 | +101.4 [-68.81, +250.5] | 0.2632 | 10 | H30 Inconclusive |
| Partner minutes per resident | archived rules | 1039 | 1120 | -80.42 [-192.8, +34.96] | 0.2099 | 10 | Descriptive |
| Hunger at final 06:00 sample | masked | 0.9888 | 0.9932 | -0.004454 [-0.0124, +0.004997] | 0.3668 | 10 | Descriptive |
| Hunger at final 06:00 sample | archived rules | 0.9888 | 0.9519 | +0.03692 [+0.02725, +0.04741] | 0.0020 | 10 | Descriptive |
| Social objective | masked | 20.5 | 25.2 | -4.699 [-6.197, -3.091] | 0.0032 | 10 | Descriptive |
| Social objective | archived rules | 20.5 | 4.444 | +16.06 [+14.42, +17.69] | 0.0025 | 10 | Descriptive |

## Training seed 11

| Metric | Contrast | Learned mean | Comparator mean | Difference [95% CI] | p | Episode pairs | Hypothesis |
|---|---|---:|---:|---:|---:|---:|---|
| Hours alone per child | masked | 17.22 | 43.7 | -26.48 [-31.15, -20.29] | 0.0016 | 10 | H27 Supported |
| Hours alone per child | archived rules | 18.32 | 37.93 | -19.61 [-22.99, -16.3] | 0.0041 | 9 | Descriptive |
| School pickups | masked | 0 | 0 | +0 [+0, +0] | 1.0000 | 10 | H28 Unsupported (zero mean difference) |
| School pickups | archived rules | 0 | 2.3 | -2.3 [-3.3, -1.3] | 0.0064 | 10 | Descriptive |
| Episode-average child wellbeing | masked | 0.9279 | 0.3055 | +0.6225 [+0.551, +0.6766] | 0.0021 | 10 | Descriptive |
| Episode-average child wellbeing | archived rules | 0.9252 | 0.4416 | +0.4835 [+0.4526, +0.5155] | 0.0036 | 9 | H29 Supported |
| Partner minutes per resident | masked | 1032 | 881 | +150.9 [+33.58, +250.2] | 0.0428 | 10 | H30 Supported |
| Partner minutes per resident | archived rules | 1032 | 1120 | -87.7 [-172.9, -0.4185] | 0.0990 | 10 | Descriptive |
| Hunger at final 06:00 sample | masked | 0.9943 | 0.9948 | -0.00045 [-0.006966, +0.005651] | 0.8828 | 10 | Descriptive |
| Hunger at final 06:00 sample | archived rules | 0.9943 | 0.9519 | +0.04245 [+0.02998, +0.0551] | 0.0015 | 10 | Descriptive |
| Social objective | masked | 22.98 | 27.64 | -4.661 [-5.765, -3.506] | 0.0015 | 10 | Descriptive |
| Social objective | archived rules | 22.98 | 4.444 | +18.53 [+17.15, +19.9] | 0.0017 | 10 | Descriptive |

## Training seed 13

| Metric | Contrast | Learned mean | Comparator mean | Difference [95% CI] | p | Episode pairs | Hypothesis |
|---|---|---:|---:|---:|---:|---:|---|
| Hours alone per child | masked | 19.25 | 40.06 | -20.81 [-23.65, -17.67] | 0.0019 | 10 | H27 Supported |
| Hours alone per child | archived rules | 20.59 | 37.93 | -17.34 [-21.17, -14.03] | 0.0038 | 9 | Descriptive |
| School pickups | masked | 0 | 0.2 | -0.2 [-0.4, +0] | 0.2462 | 10 | H28 Inconclusive |
| School pickups | archived rules | 0 | 2.3 | -2.3 [-3.3, -1.3] | 0.0076 | 10 | Descriptive |
| Episode-average child wellbeing | masked | 0.9467 | 0.4382 | +0.5086 [+0.4705, +0.5463] | 0.0025 | 10 | Descriptive |
| Episode-average child wellbeing | archived rules | 0.9433 | 0.4416 | +0.5016 [+0.4664, +0.5369] | 0.0057 | 9 | H29 Supported |
| Partner minutes per resident | masked | 1010 | 721.3 | +288.4 [+178, +397.5] | 0.0042 | 10 | H30 Supported |
| Partner minutes per resident | archived rules | 1010 | 1120 | -109.8 [-200.9, -15.99] | 0.0570 | 10 | Descriptive |
| Hunger at final 06:00 sample | masked | 0.9935 | 0.9912 | +0.002224 [-0.006232, +0.009266] | 0.6162 | 10 | Descriptive |
| Hunger at final 06:00 sample | archived rules | 0.9935 | 0.9519 | +0.0416 [+0.02833, +0.05532] | 0.0026 | 10 | Descriptive |
| Social objective | masked | 22.38 | 25.47 | -3.087 [-4.312, -2.019] | 0.0016 | 10 | Descriptive |
| Social objective | archived rules | 22.38 | 4.444 | +17.94 [+16.69, +19.18] | 0.0025 | 10 | Descriptive |

## Development and verification

- Integrated the schema 7 target-selection actor and recorded H31–H32.
- Added whole-episode nutrition metrics. The original environment was used for the pilot replay.
- Added schema 8 invitations, explicit participation, venue context and closing effects in Python and JavaScript.
- Imported Coventry as an attributed, pedestrian-only held-out town.
- 121 frontend tests and 81 Python tests passed. The Vite build succeeded. The local server served the Coventry page, derived layout and attribution; the desktop browser host was unavailable.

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
