# HumanSim AI research

## Family policy results and scoring audit (6 December 2026)

The schema 5 comparison used one training seed (7). The run took 34.4 seconds on this
machine, including 48,000 behaviour-cloning examples and 135,360 PPO resident decisions.
Each evaluation seed ran on two held-out layouts, 42 and 77. The results apply to this
checkpoint. Variation across training seeds is unknown.

| Controller | Pickups per episode | Partner minutes per resident | Final child wellbeing where children exist |
|---|---:|---:|---:|
| Rule teacher | 2.40 | 355.72 | 0.582 |
| Imitation checkpoint | 3.30 | 236.08 | 0.494 |
| MAPPO | 3.75 | 211.86 | 0.594 |
| Same MAPPO actor with family inputs masked | 1.40 | 598.02 | 0.954 |

- **H22 supported in this run.** MAPPO minus teacher was +1.35 pickups per episode
  (95% paired CI [0.70, 2.00], p = 0.0145, 10 pairs).
- **H23 reversed.** MAPPO minus masked was −386.16 partner minutes per resident
  (95% paired CI [−456.36, −313.20], p = 0.0025, 10 pairs).
- **H24 reversed.** MAPPO minus masked was −0.360 child wellbeing
  (95% paired CI [−0.421, −0.304], p = 0.0040, 9 pairs). If the two
  childless layout runs are treated as zero, the aggregate means are 0.53 and 0.86.
  The registered comparison excludes childless runs because they have no child wellbeing score.

The pickup counter and wellbeing reward measure different things. `FamilyDecisions.advance`
increases the single wellbeing score whenever a resident with an active `Care for child`
action is at the assigned destination. Staying at home with an active care action is enough
to keep recovering wellbeing. Home presence without that action slows decay from 0.001 to
0.00035 per minute. The school pickup marks a child as collected and increments a separate
counter. Missing pickup has no distinct cost in the wellbeing score, and the old scorer does
not distinguish home supervision from the child's school hours. This makes long home care
and supervision much more influential than a completed school pickup.

An instrumented replay on held-out seed 10201 and layout 42 showed the difference. The masked
actor logged 11,264 child-minutes of active home care versus 2,616 for the unmasked actor. It also
logged 15,728 child-minutes with someone home but no active care versus 9,780. It completed two
pickups versus eight. This diagnostic illustrates one trajectory from the registered comparison.

The 6.4 children per episode in every controller group is the mean of the seeded starting
households. Schema 5 has no action to choose to have or adopt a child. The Python environment
can complete an already scheduled birth, but this comparison never initiates one. The identical
counts offer no evidence about learned family formation.

Future scoring should measure supervision and specific completed care separately from location
and model decisions. Retaining the original checkpoint, scorer and JSON allows a direct replay.
Any change to the metric needs its own held-out comparison. [Family evaluation](experiments/family_policy_evaluation.json)

### Matched from-scratch and imitation-start comparison

Both schema 5 runs used seed 7, identical staged PPO curricula, equal-sized networks, and
the same needs-only reward. Each collected 141,120 decisions. From-scratch PPO took 30.1 s
and the archived imitation start took 29.1 s, excluding the cost of the archived cloning run.
No teacher was queried during either PPO run. The registered replay used the same held-out
episode seeds and layouts as H22–H24.

| Start | Pickups per episode | Partner minutes per resident | Child wellbeing where children exist | Hunger |
|---|---:|---:|---:|---:|
| Random weights | 0.40 | 9.44 | 0.001 | 0.233 |
| Archived imitation weights | 2.95 | 332.88 | 0.784 | 0.449 |

**H25 reversed.** From-scratch minus imitation start was −0.783 in child wellbeing
(95% paired CI [−0.823, −0.738], p = 0.0040, 9 pairs).
**H26 reversed.** There were −2.55 pickups per episode
(95% paired CI [−3.75, −1.30], p = 0.0146, 10 pairs).
Partner time was −323.44 minutes per resident. Hunger was lower for the from-scratch
actor by 0.216, so the difference is specific to the outcomes measured.

In a diagnostic replay of seed 10201, layout 42, the random-start actor chose partner time
on 3.9% of decisions and childcare on 5.2%. The imitation-start actor chose those actions
on 19.4% and 16.5% of decisions, respectively. These are action selections from one episode.
The study does not establish whether longer random-start training, clearer observations or
smaller initial scenarios would close the gap. The latest from-scratch checkpoint is a research
artifact and the game still uses the established default actor. [Matched evaluation](experiments/family_start_comparison.json)

The expanded schema 6 environment reuses the existing childcare rates. School provides
supervision during class, and an adult being home does not supervise a child waiting at school.
Mutual decisions schedule birth or adoption and the reward ignores the creation of a new family
record. The schema 6 changes have parity and smoke tests. The matched results above use the
original schema 5 care accounting, so no finding here tests the new scoring.

### Explicit target selection

Schema 7 gives each action up to three feasible people or places. The PyTorch actor
scores the action and target together. The simulator and browser apply the selected target
and use the same feasibility mask. A shared fixture verifies the route to a second-choice
meal venue. The three-seed run starts at random weights and uses needs-only rewards.
The initial seed-7 checkpoint recorded 295,200 training decisions and is available for local
gameplay testing. The held-out comparison is specified as H31–H32.
[Hypotheses and evaluation protocol](docs/HYPOTHESES_V2.md)

On the two held-out British layouts, the three seeds collected 295,200, 292,320
and 295,200 training decisions. **H31 was unsupported**. Both conditions averaged
0.033 pickups per episode, with a paired difference of 0 (95% CI [0, 0], p = 1).
**H32 reversed**. With target context, average child wellbeing was 0.9663 versus
0.9703 with distance and context masked. The paired difference was −0.003998
(95% CI [−0.006371, −0.001728], p = 0.0162, nine pairs). Both actors reached
about 0.913 episode-average hunger. These results establish a working choice
interface and give no evidence that this training budget teaches childcare.
[Recorded evaluation](experiments/resident_choice_evaluation.json)

### Schema 6 nutrition diagnostic

The original pilot recorded 3,006,720 decisions from training seed 7. Its evaluation
sampled final hunger at 06:00. To check whether residents could actually reach food,
we replayed three 72-hour episodes (layout 42, seeds 10201, 10203 and 10205,
20 residents each) using the original food environment. Hunger is sampled every four
simulated minutes. One eating session counts when an eating or shopping action first
reduces hunger at an available destination.

| Controller | Episode mean hunger | Time above 0.9 | Sessions per resident-day | End health | Parents home, 22:00–06:00 |
|---|---:|---:|---:|---:|---:|
| Archived rules | 0.5869 | 19.07% | 4.555 | 0.6047 | 82.06% |
| From-scratch pilot | 0.9039 | 79.36% | 0.261 | 0.0696 | 39.97% |
| Pilot with family inputs masked | 0.9138 | 81.43% | 0.194 | 0.0385 | 45.08% |

The archived controller consistently got to food despite ending each replay at 0.937–0.965
hunger. The pilot spent much of the episode above 0.9 and rarely completed an eating
session. The environment supports regular meals under the archived controller, so we
discarded the proposed home-food change. The schema 6 needs reward tracks belonging,
stress, guilt, partner satisfaction and child wellbeing. Hunger and health carry no
direct term. This is a candidate explanation for the pilot's behaviour, and the three
replays cannot establish it causally. Expanded evaluations report episode-average
hunger as well as time above 0.9 and meal frequency. Earlier evaluation files keep their
original end-of-episode meaning.
[Per-seed diagnostic](experiments/hourstown_nutrition_diagnostic.json)

### Local dialogue and reflection

The model-only player-question check answered eight of nine typed questions correctly with
Qwen 2.5 1.5B. One weather question selected an unrelated but valid fact. Nightly reflection
stored the supported helpful opinion and omitted both reliability opinions in the three-item
test. A local browser worker transcribed a single synthetic Windows recording as
“What is your name?” in 11.1 s, including first-use loading. That recording does not measure
microphone accuracy, accent coverage or warm transcription latency. [Dialogue and reflection check](experiments/player_questions_evaluation.json)

HumanSim trains one PPO policy shared by interacting residents in a headless town. The game
ships the conditioned seed-7 actor from the final experiment. Its default comparison mode
runs PPO for even-numbered residents and resident rules for the others. The pause menu can
run either controller across the town or restore the original scripted behaviour.

## Environment and policy

- The PettingZoo ParallelEnv applies a simultaneous set of resident actions per tick. An SB3
  vector adapter gives each resident a rollout slot and resets the world together. This is
  parameter-sharing PPO with individual observations and rewards.
- The actor has two 32-unit tanh layers. It receives 51 normalised features and chooses from
  12 high-level actions. Feature and action names, schema version, actor weights and a
  PyTorch reference prediction travel together in the exported model.
- The headless resident simulation, perception, reward calculation and A* routing now run
  in Python. Browser gameplay uses the same town data, observation schema and actor weights.
  Headless agents walk graph segments.
  In the actual game, the avatar controller follows those routes using existing animation,
  pedestrian separation and collision. Police, mission and combat reactions can temporarily
  own an avatar's movement. Those 3D interactions are outside the headless replay.
- Resident profiles are seeded, and bounded relationship edges and memories are persisted in
  browser storage. Memory importance decays over a virtual day. Residents see people and
  events through a range, field-of-view and building occlusion check, and hear local
  disturbances at short range. Close social or helping activity can affect both participants.
- The original NPC controller remains selectable in the game. Scientific evaluation compares
  the need-aware resident rules against both PPO variants on the shared headless world.
  Basic PPO masks personality, emotions, relationship and nearby-agent context, and memory
  features during training and evaluation.

## Reward and debugging

The final reward combines reduction of unmet needs, a continuing cost for hunger, fatigue,
low energy, poor health and loneliness, on-shift work progress, help and reciprocal social
contact, plus costs for hazard exposure, travel and abandoned routes. Eating and resting
continue until the resident has recovered enough, with an override for perceived hazards.

The initial experiment revealed a reward exploit. PPO stayed home, collected a better
scalar return and finished hungry with zero health. Adding a continuing cost removed that
apparent win but exposed a shared execution problem. Both rule and policy agents interrupted
meal and rest trips before recovering. The final design uses completion thresholds for food
and rest and allows a resident to catch their breath locally when no rest destination is
nearby. Every controller recovered to full mean end-of-day health in the final evaluation.
The intermediate rewards differ across revisions, so compare final health and activity
between revisions. [Initial results](experiments/resident_evaluation_initial.json) ·
[Continuing-cost results](experiments/resident_evaluation_continuing_cost.json)

## Final evaluation

Each entry is a mean per resident across three paired episodes of one virtual day with
12 interacting residents each. Policies trained on city seed 7 using seeds 7, 21 and 43 for
131,072 samples each. Evaluation used separate resident seeds 701, 2101 and 4301 on city
seeds 7 and 42. The latter layout was held out from training. The suite ran 42 episodes,
including four inference-time ablations of the conditioned actor.

| Layout | Controller | Return | Final hunger | Final fatigue | Destinations reached | Social benefit |
|---|---|---:|---:|---:|---:|---:|
| Training | Resident rules | -23.41 | 32.2% | 37.1% | 17.56 | 0.587 |
| Training | Basic PPO | -10.59 | 4.1% | 4.1% | 13.31 | 0 |
| Training | Conditioned PPO | -10.63 | 4.6% | 2.7% | 13.03 | 0 |
| Held-out | Resident rules | -25.79 | 29.4% | 35.6% | 16.28 | 0.248 |
| Held-out | Basic PPO | -9.65 | 3.3% | 1.9% | 7.17 | 0 |
| Held-out | Conditioned PPO | -9.68 | 1.9% | 1.9% | 7.72 | 0 |

Both PPO variants reduced hunger and fatigue and used less travel. The rules reached more
destinations, socialised more, and selected avoidance more often when exposed to a nearby
hazard. No controller recorded measurable helping benefit in this final suite. The
conditioned policy had higher action diversity than basic PPO, while neither had a clear
return advantage over the other. Each feature-group ablation changed mean return by less
than 0.04 on both layouts. These experiments show learned management of individual needs.
They leave open whether the actor can learn cooperation or make productive use of its richer
social and memory inputs. The headless evaluation contains few opportunities for sustained
contact, and the actor's return rewards keeping needs satisfied over pursuing longer
social trips.

![Evaluation of episode return, final health and destinations reached](docs/resident-evaluation.png)

Full episode data includes action mix, repeated actions, travel efficiency, threat exposure
and response, social outcomes and policy latency. [Final evaluation](experiments/resident_evaluation.json)

## Performance and inference

The final CPU runs achieved 7,049–7,531 resident decisions per second, or 441–471 shared
town ticks per second with 16 residents. Each final run took 17.4–18.6 seconds on the
tested laptop. A resumed checkpoint advanced from 131,072 to 132,096 training samples.
The exported actor is about 66 kB. In a Node benchmark with 70 simulated residents, the
same inference code used by the browser took 0.25 ms median and 0.37 ms at the 95th
percentile per batch. The Node process used 60.3 MiB RSS during this run. These figures
measure headless inference and training. Desktop WebGL frame rate and physical-input
acceptance remain open. [Training runs](experiments/resident_training.json) ·
[Inference measurements](experiments/resident_inference.json)

Press **I** in the game to inspect a resident and **V** to follow them. The inspector shows
the sampled action, the current committed activity, all predicted probabilities, and how
the probabilities change when fatigue or groups of features are held at controlled values.
A missing or incompatible model falls back to resident rules while leaving gameplay active.

## Reproduce

Use Python 3.12 and the pinned dependencies from the Windows setup script. Install
Matplotlib 3.11.2 to regenerate the figure. Node 24 is needed for the browser build and
the JavaScript actor benchmark.

```powershell
python -m pip install matplotlib==3.11.2
foreach ($variant in @('basic', 'conditioned')) {
  foreach ($seed in @(7, 21, 43)) {
    python -m training.train_residents --profile laptop --steps 131072 --run-dir experiments/runs/final --variant $variant --seed $seed
  }
}
python -m evaluation.evaluate_residents --runs experiments/runs/final
python -m evaluation.plot_residents
node evaluation/benchmark_actor.mjs
```

`--profile smoke` runs a short CPU test, `--profile laptop` is the standard local
configuration, and `--profile extended` runs 524,288 samples. The extended config
can run in an optional Colab CPU session with a compatible Python version.
The trainer saves checkpoints and TensorBoard events under `experiments/runs`.
Use `--resume <checkpoint.zip>` with the same profile and variant to continue training.
Pass `--export frontend/public/models/residents-ppo.json` to replace the game's
actor explicitly. The game's normal startup requires Node and the frontend dependencies.

## Native Python replay

The native Python environment completed a smoke run of 8,448 samples. A replay of the
original 42 evaluation episodes reproduced returns, health, goals, travel and social outcomes
within floating-point roundoff. Timings in that replay are recorded separately because it ran
alongside the smoke run. [Native Python evaluation](experiments/resident_evaluation_python.json)

The optional FastAPI service at `backend.resident_api:app` publishes the feature and action
contract at `/health` and scores batches at `/v1/residents/decisions`. Its probabilities
match the exported PyTorch reference to within 0.000001 in the API regression test.

## Controlled cooperation experiment

Four groups of three residents begin near each other on city sidewalks. One resident in
each group has a competing hunger need. An incident reduces another resident's health at
decision four, and a matched control uses the same initial state without that change.
Residents use the existing `Help`, `Seek help`, and other actions. The metric counts health
actually restored to another resident. An action selection by itself earns no aid credit.

The experiment compares the scripted rules, the deployed town PPO, a scenario-trained PPO,
and a curriculum that varies the incident onset during training and rewards actual health
transferred. Both scenario-trained approaches used 49,152 samples per seed for seeds 7, 21
and 43. Evaluation kept the incident timing fixed for every policy. Across both layouts and
both conditions, the suite ran 208 episodes, including the ablation that hides the nearby
need feature from the curriculum policy.

| Controller | Direct aid per recipient, training city | Direct aid per recipient, held-out city | Recipients reaching 74% health, held-out city |
|---|---:|---:|---:|
| Resident rules | 0.027 | 0.000 | 0.0% |
| Deployed town PPO | 0.021 | 0.022 | 12.5% |
| Assistance PPO | 0.004 | 0.004 | 0.0% |
| Assistance curriculum PPO | 0.009 | 0.015 | 6.3% |
| Curriculum PPO with nearby need hidden | 0.009 | 0.015 | 6.3% |

Every no-incident control recorded zero direct aid. The curriculum increased aid relative
to the scenario-trained policy, while the deployed town policy still delivered more on the
held-out city. The first scenario-trained policy saw a nearby need on about 24 of 224
helper decisions per held-out incident episode and chose `Help` on about one third of one
decision per episode under those conditions. Nearby-need availability was sparse, and the
curriculum ablation produced identical measured outcomes. These runs show limited
generalisation of helping and offer no positive evidence that the curriculum actor learned
to use the nearby-need feature. The game continues to ship the town policy.

![Direct aid and recovery after a local incident](docs/resident-assistance.png)

[Episode-level cooperation results](experiments/resident_assistance.json)

```powershell
foreach ($seed in @(7, 21, 43)) {
  python -m training.train_residents --scenario assistance --profile smoke --steps 49152 --seed $seed
  python -m training.train_residents --scenario assistance --assistance-credit 10 --profile smoke --steps 49152 --seed $seed
}
python -m evaluation.evaluate_assistance
python -m evaluation.plot_assistance
```

Residents can also relay recent first-hand warnings during a conversation. The recipient
uses its trust in the speaker to weight the warning, which can redirect a food trip and
expires with simulated time. A reported warning preserves its source and cannot be passed
off as a fresh observation. This is a simulation mechanism. The Python and browser tests
verify that it changes destination selection and expires. The current 42-episode replay
matched the earlier return, goal, health, social, assistance, hunger, fatigue and action
entropy outcomes. [Current full-day replay](experiments/resident_evaluation_current.json)

## Round 2: memory under service closures, and cooperation (5 December 2026)

Pre-registered hypotheses and the one documented deviation are in
[docs/HYPOTHESES_V2.md](docs/HYPOTHESES_V2.md). The raw per-episode data is in
`experiments/v2_evaluation.json`. The first, superseded round is in `experiments/v2a_evaluation.json`.

**Task.** Cafés now close for 6–10 hours at a time. A resident only learns about a closure by
seeing the door (within 8 m) or by being told. Each memory is tagged as first-hand or reported
by a named source, and it decays over about 8 hours. A report later found to be wrong lowers
trust in its source; one found to be right raises it. Schema 2 appends four observations to
schema 1:
- remembered closure of the usual meal place;
- heard closure of the usual meal place;
- distance to an open alternative;
- whether someone nearby is heading to a café this resident knows is shut.

It also appends two actions, Eat elsewhere and Inform. Closure status is not observable
except through memory.

**Training.** Parameter-sharing PPO, 2×32 tanh, 16 residents, 262,144 samples per run. That is
3 variants × 3 seeds (7, 21, 43). The 9 runs train in parallel on the laptop CPU in about
4 min 45 s of wall time, at about 1,030 samples/s per run.

**Evaluation.** 12 paired held-out episodes (seeds 9101–9112) on the training layout and on an
unseen generated layout. Each episode is 12 residents for 24 simulated hours, played through
the exported JSON actors. The episode is the unit of analysis. For PPO, each episode's value is
averaged over the three training seeds. Tests use a paired bootstrap 95% CI, a sign-flip
permutation p and Cohen's dz.

| Wasted trips to a shut café, per resident per day | Training layout | Unseen layout |
|---|---:|---:|
| Rules without memory | 0.743 | 0.924 |
| Rules with memory | 0.014 | 0.014 |
| PPO v1 (schema 1 baseline) | 0.174 | 0.146 |
| PPO trained without memory features | 0.102 | 0.127 |
| PPO with memory, memory masked at test | 0.109 | 0.167 |
| **PPO with memory** | **0.044** | **0.044** |

| Paired comparison (PPO with memory minus …) | Layout | Wasted trips, 95% CI | Return, 95% CI |
|---|---|---|---|
| … PPO trained without memory (H1) | training | −0.058 [−0.100, −0.025], p=0.002 | +0.92 [+0.61, +1.31], p<0.001 |
| | unseen | −0.083 [−0.125, −0.049], p=0.002 | +1.39 [+0.96, +1.85], p<0.001 |
| … itself with memory masked (H2) | training | −0.065 [−0.116, −0.021], p=0.023 | +1.07 [+0.87, +1.28], p<0.001 |
| | unseen | −0.123 [−0.169, −0.076], p=0.002 | +1.35 [+1.18, +1.53], p<0.001 |
| … hand-written rules with memory (RQ1) | training | +0.030 [−0.002, +0.062] | +14.2 [+13.8, +14.7] |
| … PPO v1 baseline (RQ2) | training | −0.130 [−0.234, −0.044] | +2.35 [+1.80, +2.94] |

**Findings.**
- **H1, H2 and H4 are supported.** With memory, PPO makes 57% fewer wasted trips than the same
  architecture trained without memory features on the training layout, and 65% fewer on the
  unseen layout. Masking memory at test time removes most of the benefit, so the policy really
  uses those inputs.
- **Learning beats the rules.** PPO's return is far above the memory-aware rules, mainly
  because hunger stays lower. The rules are nearly perfect at avoiding shut cafés, but they
  meet needs worse.
- **H3 is not supported.** No team-reward or individual-reward policy ever informed another
  resident in evaluation. The memory-aware rules took the opportunity in only about 1.4% of
  resident-days, so the chance to inform is too rare for a mixed reward to make a difference.
  PPO picks Inform in 10–13% of decisions while it has no target, which makes it a no-op that
  behaves like Continue. This is a known gap. The next step is a task where informing is
  frequent and its benefit is directly measurable.
- **The deviation is documented.** The first round (seeds 9001–9012) found no memory effect.
  The action mix showed a shortcut that needed no memory: closures only hit usual cafés, so
  PPO always ate elsewhere, and eating was free. Reward revision 5 fixed the task (closures
  drawn uniformly, a meal price of 0.05, a cost of 0.1 for a wasted trip). Both rounds are kept.

**Limitations.** These are 12 episodes per layout with no correction for multiple
comparisons. The simulator is stylised. The memory features are hand-engineered
retrievals, not learned recurrent state. A GRU policy was not needed to show the effect
and was not trained.

**Deployment.** The conditioned seed-7 actor ships as `frontend/public/models/residents-ppo.json`.
It is 71 KB, and in Node 24 a 70-resident batch takes 0.39 ms median and 0.88 ms at p95. The
schema 1 actor still ships as `residents-ppo-v1.json`. Browser and Python loaders accept older
prefix schemas, and PyTorch/browser parity tests pass for the shipped actor.

## Round 3: personality-conditioned rewards (5 December 2026), a negative result with a diagnosis

**Question (RQ5).** If each resident's rewards are weighted by their own personality, does one
shared policy behave differently for different people? The weights:
- social contact by extraversion;
- work by conscientiousness;
- new places by openness.

The hypotheses (H5 and H6) and both deviations are in [docs/HYPOTHESES_V2.md](docs/HYPOTHESES_V2.md).
Raw data is in `experiments/v3a_diversity.json`, `v3b_diversity.json` and `v3_diversity.json`.

**Result: H5 is not supported in any of three rounds.** Correlations between traits and
behaviour stayed near zero (|ρ| < 0.15, no paired difference from shared rewards). Pairwise
behavioural divergence was *lower* with personality rewards. The one consistent effect was
more new places visited: +0.32 to +0.94 per resident-day, p ≤ 0.001 in every round. H6 holds:
hunger stays at about 0.05, against 0.33 for the rules.

**What the three rounds found.**

| Round | Change | What we learned |
|---|---|---|
| 3a | Personality weights on social, work and novelty rewards | No effect. An exploratory outcome measure showed PPO completes **no work and gains no company at all**, while the rules complete 0.95 of a shift and socialise for 84–106 min a day. You cannot weight a behaviour that never happens. |
| 3b | Work and chatting made commitments in the plan layer | No change. A diagnostic showed the policy gives Work a 0.15% probability during shift hours: it avoids work on purpose. |
| 3c | Work progress ×10 and company ×8, after a controlled check | A controlled check with the rules showed the old reward made working cost 5.3 return and socialising 4.3, so PPO had been right. After rescaling, working is worth +2.7 to +3.0 and socialising +0.2 to +2.3 for the rules. PPO **still** never discovers them. |

**Conclusion.** The remaining barrier is exploration, not incentive. To be paid for work, a
policy must pick Work during its shift, walk there and stay for hours. Being paid for company
needs two residents to choose Socialise next to each other at the same moment. Neither happens
often enough under random exploration for PPO to learn from it. The planned next step is
imitation of the rule controller (behaviour cloning), which does work and socialise, followed by
PPO fine-tuning with the revision 8 rewards.

**Memory still works under revision 8.** Masking memory on the shipped revision 8 actors raises
wasted trips from 0.042 to 0.137 per resident-day (paired difference −0.095, 95% CI [−0.146, −0.049],
p = 0.003, 12 episodes × 3 seeds; `experiments/v3c_memory_check.json`).

**Shipped actor.** Revision 8, shared rewards, seed 7 (`experiments/runs/v3c/conditioned-7`),
chosen by the pre-set seed rule in D-020. Personality rewards are not shipped because they made
residents *less* varied, not more.

**Compute.** Rounds 2 and 3 used 27 PPO runs of 262,144 samples each, about 2 h 20 min of CPU in
total. Training ran in parallel, so wall time was about 25 minutes. That exceeds the brief's
initial two-hour budget by about 20 CPU-minutes, and it is recorded here.

## Round 4: imitation warm start (5 December 2026)

Each run behaviour-clones 131,072 rule decisions (93.7% top-1 agreement), then trains 262,144 PPO
samples under reward revision 8. Shared and personality rewards each use seeds 7, 21 and 43.
Evaluation uses held-out seeds 9601–9612; raw data is in `experiments/v4_diversity.json`.

| Per resident per day (training layout) | Rules | Imitation only | PPO, shared rewards | PPO, personality rewards |
|---|---:|---:|---:|---:|
| Work completed (share of shift) | 0.98 | 0.96 | 0.98 | 0.99 |
| Minutes socialising | 95 | 92 | 0.4 | 46 |
| End-of-day hunger | 0.33 | 0.34 | 0.08 | 0.08 |
| New places visited | 6.6 | 6.7 | 3.2 | 4.7 |

- **H7 supported.** Warm-started PPO completes about 0.97–0.99 of a shift, against zero for
  every cold-started run in round 3. Exploration was the barrier.
- **H9 supported.** PPO improves on imitation: end-of-day hunger falls from 0.34 to 0.08 with
  work unchanged. It trades away about half the rules' socialising.
- **H8 partly supported.** Personality rewards minus shared rewards, as a paired difference in
  the trait–outcome rank correlation:
  - extraversion with company gained: +0.10 [+0.05, +0.16], p = 0.006 on the training layout;
    +0.06 [+0.00, +0.11], p = 0.07 on the unseen layout;
  - conscientiousness with work completed: +0.06 [+0.02, +0.11], p = 0.02 on the training
    layout; not significant on the unseen layout.

  The absolute correlations are small (ρ ≈ 0.1): personality nudges behaviour rather than
  defining it.
- **Shared rewards drop company.** With shared rewards PPO stops socialising (0.4 min a day),
  because company is worth little to an average resident. With personality rewards, outgoing
  residents value it, and the town keeps about 46 min a day.
- **Trade-off: memory use is lost.** For the warm-started personality actors, masking memory no
  longer changes wasted trips: 0.27 with memory against 0.25 masked, p = 0.69
  (`experiments/v4_memory_check.json`). The round 3 actor's −70% is not reproduced. The likely
  cause is that the imitated rules only use memory to choose another café once hunger is
  high, while PPO learned to eat earlier and never met those states in the demonstrations.
  Next step: a mixed objective, or demonstrations that cover low-hunger meals.

**Shipped.** The default game actor is the warm-started personality model, seed 7
(`residents-ppo.json`), chosen because residents now work, socialise and differ by
personality. The round 3 memory actor ships alongside as `residents-ppo-memory.json`, which
keeps the memory result reproducible. See D-025.

## Round 5: day plans and an LLM planner (5 December 2026)

**Setup.** Residents get a day plan: ordered slots of work, eat, socialise, shop, explore, rest
or home, optionally naming a person to meet. Plans come from two planners:
- a seeded procedural planner, which is identical in Python and the browser (a shared fixture
  test checks this);
- Qwen 2.5 1.5B running locally through Ollama.

The policy sees the current slot as 9 extra inputs (schema 3). Reward revision 9 adds a small
bonus for doing what the plan says and for meeting the named person. LLM output is untrusted:
a validator keeps only known activities, people the resident knows, ordered times and plans
that book at least half the day's work. Anything else falls back to the procedural plan.
Design: D-028. Hypotheses H10–H12 were written before evaluation.

**The LLM planner** (96 requests, one per resident across 8 held-out episodes; cached in
`experiments/llm_plans.json`):

| Valid JSON | Usable plans | Slots kept | Invented people per plan | Work booked (share of the day's work) | Median latency (RTX 2050) |
|---|---|---|---|---|---|
| 89.6% | 86.5% | 92.5% | 0.07 | 81% | 10.5 s |

The first pass reported 62.5% valid JSON. Every failure was a reply cut off by my own
600-token limit, not malformed output from the model. The 36 affected plans were regenerated
with a 1,500-token cap; the note is kept in the cache file. LLM plans rarely invite anyone
(0.15 planned meetups per resident against 1.2 for procedural plans), so meetups under LLM
plans are not informative.

**Results** (seeds 9501–9508, training layout; paired sign-flip tests have a floor of
p ≈ 0.008 with 8 episodes):

| Controller, procedural plans | Plan adherence | Planned meetups achieved | Hunger | Work completed | Company gained |
|---|---|---|---|---|---|
| Rules, plan-aware | 0.65 | 0.08 | 0.29 | 0.92 | 0.47 |
| Rules, ignoring the plan | 0.26 | 0 | 0.35 | 0.97 | 0.57 |
| SB3 PPO v5 | 0.30 | 0 | 0.10 | 0.91 | 0 |
| SB3 PPO v5, plan inputs masked | 0.14 | 0 | 0.04 | 0.09 | 0 |
| PPO v4 (no plans in training) | 0.25 | 0.02 | 0.09 | 0.995 | 0.29 |
| Conservative PPO (round 6 MAPPO actor) | **0.65** | **0.09** | 0.29 | 0.91 | 0.34 |
| Conservative PPO, plan inputs masked | 0.16 | 0 | 0.04 | 0.03 | 0 |

- **H10 supported.** With procedural plans, v5 follows its plan more with the plan visible
  (+0.16, 95% CI [+0.15, +0.17], p = 0.007).
- **H11 supported.** The same holds for LLM plans, which the policy never saw in training:
  +0.21 [+0.19, +0.23], p = 0.007. Under LLM plans v5 adheres even more (0.40) than under
  procedural ones, because LLM plans have fewer, longer slots.
- **H12 supported as registered, with a cost.** Hunger is +0.010 [+0.004, +0.017] against v4,
  inside the 0.05 margin. But v5 stopped socialising entirely (company −0.29) and completed a
  little less work (−0.08).

**What went wrong with SB3 v5.** Imitation taught the plan-aware rules (95.5% agreement). The
SB3 fine-tune then traded plan-following and company for lower hunger, which the reward
values more. Plan adherence fell from 0.65 to 0.30. The conservative from-scratch PPO of
round 6 starts from the same imitation actor (learning rate 1e-4, critic-only first update)
and keeps the behaviour:
- adherence 0.65 under procedural plans and 0.56 under LLM plans, against 0.16 and 0.18 when
  its plan inputs are masked (exploratory, p ≈ 0.008);
- it is the shipped actor.

Masking also shows the plan inputs carry the work routine: without them, work drops to 0.03.

**Honest limits.**
- 8 episodes and one layout.
- Adherence counts heading to the planned activity as following it.
- Meetups stay rare for every controller (at most 0.09 of 1.2 planned per resident-day).
- The plan bonus is part of the reward, so adherence is partly what is being optimised. The
  masked controls show the policy reads the plan; they don't show plans make days "better".

## Round 6: MAPPO vs IPPO (5 December 2026), a negative result

**Setup** (`training/mappo.py`, a from-scratch PyTorch PPO; D-029). MAPPO and IPPO differ only
in the critic:
- MAPPO's critic sees the resident, the town's mean observation and the planned partner's
  observation;
- IPPO's critic sees only the resident.

Both start from the round 5 imitation actor and use team weight 0.5, personality rewards,
procedural plans, 262,144 decisions and seeds 7, 21 and 43. Evaluation uses seeds 9701–9712 on
both layouts (`experiments/v6_mappo_evaluation.json`).

| Layout | Meetups (MAPPO / IPPO) | MAPPO − IPPO | p | Hunger (MAPPO / IPPO) |
|---|---|---|---|---|
| Training | 0.120 / 0.093 | +0.028 [−0.019, +0.079] | 0.42 | 0.283 / 0.285 |
| Unseen (seed 42) | 0.062 / 0.065 | −0.002 [−0.028, +0.021] | 1.0 | 0.293 / 0.291 |

- **H13 not supported.** A centralised critic gave no measurable coordination benefit.
- **H14 supported.** Hunger was no worse.

Both fine-tunes stayed close to the imitation start (meetups 0.125, adherence 0.65). With
this budget and a conservative learning rate, the critic had little room to matter; the
planned-partner signal may need a much longer run. Both still improved team return over the
imitation start (−4.9 and −4.3 against −6.8 on the training layout), mainly by lowering
hunger.

## Traffic signals: a learned controller vs a timer and max-pressure (5 December 2026)

This study is exploratory: the comparison was not pre-registered. Every junction runs one
controller, which only decides when to end a green; the safety timings are enforced around it
(D-026). The PPO controller is trained in `environments/junction.py`, a single-junction
queueing model calibrated to the game (D-027), then run unchanged in the game's own traffic
code, headless (`evaluation/benchmark_signals.mjs`).

**Training history.**
1. The first PPO learned never to switch: it held every green to the 60 s maximum. Cause: the
   environment skipped the seconds without a decision, so a "switch" step bundled ten seconds
   of waiting under one discount. The fix was fixed one-second steps.
2. After the fix, PPO roughly tied the fixed timer, still far behind max-pressure (+1,443
   person-seconds per episode, p < 0.001). This is the same exploration problem the
   residents had.
3. Behaviour-cloning max-pressure (200,000 decisions, 100% agreement), then 1M PPO steps per
   seed (seeds 7, 21, 43).

**Queueing model** (60 held-out episodes of 10 minutes, with randomised demand, splits,
platoons and pedestrians; `experiments/signals_evaluation.json`):

| Controller | Person-seconds waiting per episode | Car wait per car | Pedestrian wait |
|---|---|---|---|
| Fixed 20 s timer | 3,409 | 41.8 s | 9.6 s |
| Max-pressure | 1,838 | 19.7 s | 6.2 s |
| Imitation only | 1,838 | 19.7 s | 6.2 s |
| PPO (imitation + 1M steps, mean of 3 seeds) | 1,829 | 19.6 s | 6.1 s |

- PPO vs the timer: −1,580 person-seconds [−2,148, −1,085], p < 0.001, a 46% cut.
- PPO vs max-pressure: −8.8 [−22.1, +1.1], p = 0.21, no significant difference.

One seed moved off the heuristic (seed 21, 1,811); the other two stayed on it.

**In the real game traffic** (10 seeds × 10 minutes per setting; cars only, because
pedestrians belong to the resident simulation; `experiments/signals_game.json`):

| Cars | Fixed timer | Max-pressure | Learned (shipped, seed 7) |
|---|---|---|---|
| 22 | 6.25 s delay per junction, 74 cars/min | 2.46 s, 94 cars/min | 2.46 s, 94 cars/min |
| 40 | 6.83 s, 129 cars/min | 3.17 s, 159 cars/min | 3.17 s, 159 cars/min |
| 60 | 7.78 s, 180 cars/min | 4.35 s, 217 cars/min | 4.35 s, 217 cars/min |

No car entered a junction on red under any controller. The shipped network makes the same
decisions as max-pressure in the game, so the transfer is lossless, but it adds nothing over
the heuristic. In short, the learned controller matches a strong hand-designed baseline and
halves delay against the timer. Beating max-pressure would need either:
- information it lacks, such as upstream platoons or neighbouring junctions (coordinated
  multi-junction control);
- or an objective it doesn't optimise, such as fairness across axes or emissions.

## Town events (5 December 2026)

There are four reusable scenarios rather than a list of missions (`simulation/events.py` and
`frontend/src/npc/townEvents.js`). Each one acts only through things residents already
perceive, so a trained policy meets them with no new inputs or rewards:

| Event | What happens | What decides the response |
|---|---|---|
| Community gathering | Residents near the venue and two organisers hear first-hand; others hear in conversation. A keen resident who is free adds it to their day plan, leaving early enough to walk there. | Hearing: procedural. Joining: a rule on extraversion + loneliness. Going: the resident's controller following its plan. |
| Resident taken ill | Health drops to 0.45; nearby residents see someone needing help. | The resident's controller (help or not); the police dispatcher sends a welfare check. |
| Moved shift | A shift moves by 0.5–1.5 h and that resident's plan is redrawn. | Procedural replanning. |
| Rain (game only) | Visible rain; outdoor plans are rained off. | A rule; presentation. |

Café closures, the existing service interruption, appear in the same timeline. In the game the
pause menu can start any event, and the inspector's Town tab shows each event's outcome: who
heard, who came, who helped, and when the police arrived.

Walking takes simulated time: at 1.45 m per simulated minute, 200 m takes over two hours. The
first version gave only 30–60 minutes' notice, and almost nobody could reach a gathering in
time. Notice is now 1.5–2.5 hours, and a joiner's plan slot starts when they need to set off.

## Round 7b: police dispatch as multi-agent resource allocation (5 December 2026)

Pre-registered as H20–H21. Fictional and non-violent: the incidents are welfare checks and a
presence at gatherings. Movement is deterministic (shortest walking paths); the strategies
differ only in who is sent and where idle officers patrol.

| Strategy | What it does |
|---|---|
| Broadcast (the game's original rule) | Every idle officer within 180 m answers. |
| Nearest | The nearest idle officer answers, in arrival order. |
| Coordinated (planner) | Officers patrol their own k-medoids zone of the walking graph; idle officers are matched to waiting incidents by exact minimum-cost assignment on walking distance. |

8 officers, 1,200 s, 20 paired incident streams per load (`experiments/dispatch_benchmark.json`):

| Incident every 20 s | Response | Done within 240 s | Redundant sends | Town within 60 m of a free officer | Officer time busy |
|---|---|---|---|---|---|
| Broadcast | 277 s | 30% | 0.12 per incident | 2.6% | 95% |
| Nearest | 223 s | 44% | 0 | 6.4% | 86% |
| **Coordinated** | **147 s** | **78%** | 0 | **8.0%** | 83% |

| Incident every 45 s | Response | Done within 240 s | Redundant sends | Coverage | Busy |
|---|---|---|---|---|---|
| Broadcast | 139 s | 80% | 0.70 | 13.9% | 67% |
| Nearest | 90 s | 96% | 0 | 27.6% | 34% |
| **Coordinated** | **85 s** | **97%** | 0 | **29.8%** | 33% |

- **H20 supported.** Under heavy load the planner answers 76 s faster than the nearest-officer
  rule [−99, −55], p = 0.0001, and completes 33 points more incidents in time. At light load
  the difference is not significant (−4.7 s, p = 0.22). Assignment matters when incidents
  compete for officers.
- **H21 supported, small.** Zone patrols cover 2.2 [1.2, 3.2] and 1.7 [0.5, 3.1] points more of
  the town than random beats (p = 0.001, 0.008).
- The original broadcast rule sends 0.7 extra officers per incident at light load and is the
  worst on every measure. The game now uses the coordinated planner by default; all three are
  selectable in the pause menu.

The coordinator is planning, not learning. A learned allocator would have to beat an exact
assignment on the same information, and this setting gives it little room to do so.

## Conversation quality (5 December 2026)

`evaluation/evaluate_dialogue.mjs` uses a fixed dataset, `evaluation/dialogue_scenarios.json`.
It has 48 scenarios built with the game's own code, stratified by what the resident knows:
- a closure seen first-hand;
- a closure heard from a named person;
- recent trouble;
- needs only;
- nothing notable.

Each scenario was run twice through the game's unchanged prompt and settings. Scoring is
automatic and written in the script's header:
- valid JSON;
- the game validator's verdict;
- grounding (the key fact mentioned);
- attribution (the source named);
- unsupported claims (a place, person, closure or trouble with no fact behind it);
- relevance;
- a register check for persona;
- latency.

| 96 replies | Procedural | Qwen 2.5 1.5B, raw | As shipped (LLM if accepted, else procedural) |
|---|---|---|---|
| Valid JSON | n/a | 96.9% | n/a |
| Accepted by the validator | n/a | 46.9% (96.9% before the grounding check) | n/a |
| Mentions the key fact (closure or trouble) | 96.7% | 16.7% | 95.0% |
| Names the source when it was told | 92.9% | 21.4% | 67.9% |
| Replies with an unsupported claim | 0% | 1.0% | 1.0% |
| Relevant to a fact or current activity | 95.8% | 26.0% | 68.8% |
| Register check passed | 93.8% | 63.5% | 76.0% |
| Latency, median / p90 | instant | 766 / 1,803 ms | n/a |

**Finding and fix.** The 1.5B model rarely invents anything (1%), but it leaves out the one
thing that matters in most replies: a pleasant greeting with no mention of the shut café. The
original validator only rejected invented closures, so 97% of these replies reached players.

The validator now also requires the reply to name a known closed café and to mention known
trouble. Otherwise the procedural line is used. This raised grounding in what players see from
18% to 95%, while the model still voices 47% of lines.

Attribution of reported facts stays below the procedural line (68% vs 93%), so a further check
could require the source's name.

**Bug in the first scoring run.** Places were first matched by their first word, so "Coral Bean
Café 6" counted as also mentioning "Coral Bean Café 3". That reported 38% of procedural lines
as unsupported, which is impossible by construction. Full-name matching fixed it, and saved
replies were rescored (`--rescore`) without new model calls.

## Round 7: curriculum and domain randomisation (5 December 2026)

Pre-registered as H15–H19 in [docs/HYPOTHESES_V2.md](docs/HYPOTHESES_V2.md).
- **Training** (`training/curriculum.py`) uses the round 6 learner unchanged: MAPPO with a
  central critic and team weight 0.5, starting from the round 5 imitation actor, 262,144
  decisions, seeds 7, 21 and 43.
- **Fixed** is the round 6 actors: one layout, 12 residents.
- **Randomised** draws every variation in every episode:
  - six generated training layouts;
  - 8, 12 or 16 residents;
  - random initial needs;
  - lonely starts;
  - existing friendships;
  - shifts moved by up to an hour;
  - closures;
  - all town events.
- **Curriculum** adds these in seven equal stages:
  1. needs;
  2. plans;
  3. social;
  4. memory;
  5. illness;
  6. gatherings and moved shifts;
  7. other layouts and sizes.
- **Speed:** each run takes about 2 minutes on the laptop CPU.
- **Evaluation** (`evaluation/evaluate_curriculum.py`) uses held-out seeds 9801–9812, with
  every event on:
  - unseen: layouts 42 and 77, never trained on, with 20 residents, a size never trained on;
  - home: the training layout with 12 residents.

| Unseen layouts, 20 residents | Plan adherence | Meetups | Hunger | Wasted trips | Gathering attendance | Ill residents helped |
|---|---|---|---|---|---|---|
| Rules | 0.638 | 0.127 | 0.310 | 0.027 | 38% | 27% |
| Imitation start | 0.629 | 0.094 | 0.318 | 0.040 | 30% | 0% |
| Fixed (round 6 MAPPO) | 0.640 | 0.069 | 0.291 | 0.057 | 28% | 0% |
| Randomised | 0.649 | 0.053 | 0.311 | 0.042 | 28% | 0% |
| Curriculum | 0.646 | 0.062 | 0.304 | 0.058 | 30% | 1% |

| Hypothesis | Result | Verdict |
|---|---|---|
| H15 randomised > fixed, plan adherence (unseen) | +0.010 [+0.007, +0.013], p = 0.0005 | Supported, but about 1 point |
| H16 curriculum > randomised, plan adherence (unseen) | −0.004 [−0.007, −0.001], p = 0.04 | Not supported (reversed) |
| H17 randomised > fixed, gathering attendance (unseen) | +0.002 [−0.030, +0.036], p = 0.90 | Not supported |
| H18 masking memory raises the curriculum actor's wasted trips (home) | +0.042 [+0.007, +0.076], p = 0.064 | Inconclusive: the CI excludes 0, the permutation test does not reach 0.05 |
| H19 hunger no more than 0.05 above fixed (home) | randomised +0.024 [+0.015, +0.033]; curriculum +0.004 [−0.008, +0.015] | Supported for both |

**What this shows.**
- The fixed actor already generalised: on unseen layouts with a never-seen population, its
  plan adherence (0.640) equals the home value (0.651) to within a point. Randomisation and
  curriculum had almost no gap to close.
- The curriculum ordering is not robust. A first run, made before a bug in gathering
  organisers was fixed (the same resident could be drawn twice), gave the curriculum a
  +0.003 edge over randomised (p = 0.016). After the fix and retraining, the sign flipped.
  The first run's JSON was overwritten by the rerun; its numbers are recorded only here.
- Learned helping is still absent. Under the rules, 27% of ill residents are helped; under any
  learned actor, about none are. The help reward is real but rare, and every learned policy
  started from an imitation of rules that seldom fire Help. This is the same gap as round 2's
  informing, so cooperation remains the project's main open problem.
- Event responses come from the plan layer. Gathering attendance is set by who adds the
  gathering to their plan (a rule) and whether they can walk there in time. All controllers
  land at 28–38%.

The round 6 actor stays the default. The seed 7 curriculum and randomised actors ship as
options in the pause menu (`residents-ppo-curriculum.json`, `residents-ppo-randomised.json`).

## Browser performance (5 December 2026)

Benchmark mode (`?bench=<label>&npcs=&quality=&controller=&llm`) warms up for 5 s, then
measures 20 s on a fixed slow camera pan and writes the result to `window.__bench`. Results
are in `experiments/browser_benchmark.json`. Hardware: 12 logical CPUs, 16 GB, Intel UHD
Graphics (integrated, ANGLE/D3D11), viewport 751×622, 22 cars, town events on.

| Configuration | FPS mean | 1% low | Frame p50 / p95 (ms) | Sim CPU (ms) | Render CPU (ms) | Policy batch (ms) | Draw calls | JS heap (MB) |
|---|---|---|---|---|---|---|---|---|
| 30 residents, medium, learned | 54.1 | 19.8 | 20.7 / 21.0 | 1.64 | 3.33 | 0.42 | 180 | 145 |
| 70 residents, medium, learned | 52.8 | 28.8 | 20.7 / 27.6 | 2.26 | 4.89 | 0.67 | 197 | 146 |
| 120 residents, medium, learned | 45.4 | 28.2 | 20.8 / 27.8 | 3.24 | 7.29 | 0.81 | 294 | 300 |
| 70 residents, medium, rules | 51.7 | 33.5 | 20.7 / 21.0 | 2.21 | 3.62 | n/a | 153 | 143 |
| 70 residents, low, learned | 101.0 | 42.2 | 7.1 / 14.0 | 1.72 | 3.39 | 0.63 | 109 | 146 |
| 70 residents, high, learned | 37.2 | 8.8 | 27.7 / 34.7 | 3.31 | 4.69 | 0.74 | 134 | 270 |
| 70 residents, medium, learned, LLM on | 46.7 | 16.4 | 20.8 / 27.8 | 2.49 | 5.73 | 0.65 | 252 | 148 |

**What this shows.**
- The learned policy is cheap: a batch for 120 residents costs 0.81 ms, against a 16.7 ms
  budget at 60 FPS. The learned and rule controllers at 70 residents are within 1.1 FPS of
  each other, which is within the noise of a single run.
- Frame time is set by rendering on this integrated GPU, not by the AI. At medium quality the
  median frame sits at about 20.7 ms whatever the population, which points to a frame cap in
  the embedded browser pane; low quality reaches 101 FPS with the same simulation.
- Simulation CPU grows roughly linearly with population (1.6 ms at 30, 3.2 ms at 120).

**Caveats.** One run per configuration, no repeats. Run in the desktop app's embedded browser
pane rather than a dedicated full-screen tab, at a small viewport; full-HD numbers on this GPU
will be lower. GPU time isn't measured separately ("render CPU" is the CPU cost of submitting a
frame). Draw calls vary with what the camera sees and how many speech bubbles are up, so the LLM
run's higher count (252 vs 197) is not attributed to the model itself. In the LLM run the model was enabled, but the benchmark doesn't
count how many requests completed in the 20 s window; LLM calls are asynchronous and off the
frame loop.

## Round 8: a society layer, cooperation and moral preferences (5 December 2026)

Code: `simulation/morality.py`, `simulation/minds.py`, `simulation/social.py`, `simulation/social_events.py`,
`environments/social_town.py`, `training/train_social.py`, browser mirror in `frontend/src/npc/social.js`,
`morality.js` and `socialEvents.js` (parity fixture `tests/fixtures/social_fixture.json`).

**Why cooperation was about 0** (`experiments/v8_cooperation_diagnosis.json`, episodes 9901–9908):
- Help opportunities were not rare (3–4 per resident per day).
- Helping was not under-rewarded per step either.
- The round 5 imitation start had P(help | opportunity) = 0.0003: plain imitation erased the rare Help class.
- In the rules, the commitment layer vetoed 65% of help choices.
- Warnings were never delivered (0 per episode). This was a mechanism bug: talking needed 3 m, and the fix is an 8 m call range.

**What was built.**
- **Minds.** Each resident has its own state, persistent across days:
  - moral weights over 10 considerations, derived from personality plus individual spread;
  - feelings after a choice: guilt, gratitude, satisfaction and disappointment (a simple appraisal, not a claim of experience);
  - directional ties: respect, gratitude, reliability, help in both directions, kept and broken promises;
  - beliefs about others (unwell, where they are, what they know), formed only from sight or messages;
  - commitments, structured messages (warn, ask help, invite, thank, apologise, share), and episodes.
- **Shared policy.** All residents use one network: 82 inputs (16 new) and 15 actions (adds Check on).
- **Moral choices.** These are a softmax over weighted considerations. Universal constraints (no harm, no taking property, no false messages) are enforced by the simulator, not chosen.
- **Reputation.** It spreads only through conversation.
- **New events.** Lost property, where the finder's own moral weights decide what happens, and get-togethers that residents organise themselves. Timeline labels say which events are scripted and which are resident-initiated.

**Moral model** (`experiments/v8_morality.json`, 600 residents):
- Residents are not uniformly altruistic. Prosocial rates are 0.92 for lost property and 0.80 for sharing food, with nobody always selfish and 25% / 14% always prosocial.
- Choices correlate with personality as designed (agreeableness rho 0.32–0.50) and across dilemmas (rho 0.50–0.86).
- **Negative:** retest agreement beyond chance is weak (lost property kappa 0.10), so individual choices are mostly noise around a high base rate.

**Training** (3 seeds each, 262,144 decisions per PPO run, CPU):
- Imitation of the cooperative teacher, plain or class-balanced.
- PPO from the balanced start with three rewards: individual, team weight 0.5, and multi-objective (personality-weighted objectives plus a team term).

**Evaluation** (`experiments/v8_society_evaluation.json`, held-out episodes 10001–10012, paired, bootstrap CI, permutation p, no multiple-comparison correction):

| Test | Difference [95% CI] | p |
|---|---|---|
| P1 helped share, multi-objective − round 6 MAPPO, home | +0.04 [−0.06, +0.13] | 0.57 |
| P1 same, unseen layouts | +0.11 [+0.05, +0.17] | 0.008 |
| P2 helped share, multi-objective − round 7 rules, home | +0.45 [+0.34, +0.57] | 0.0006 |
| P3 useful warnings, multi-objective − round 6 MAPPO | +0.09 [+0.06, +0.12] | 0.0008 |
| P4 helped share, with beliefs − perception only | +0.07 [+0.01, +0.14] | 0.12 |
| P5 wasted trips, memory masked − unmasked | −0.01 [−0.05, +0.02] | 0.93 |
| P6 town wellbeing, multi-objective − individual | −0.001 [−0.009, +0.007] | 0.82 |
| balanced − plain imitation, helped share | +0.09 [+0.01, +0.18] | 0.09 |

**Reading the evaluation:**
- Round 8 policies cooperate and pass on warnings, which round 6 and 7 did not (assists 0.04 vs 0.00).
- Against round 6 MAPPO, the helping gain is clear only on unseen layouts.
- **Negative:** round 6 MAPPO has fewer unwell minutes (343 vs 518 at home) despite giving no aid. It looks like those residents go home and rest sooner. More helping did not mean faster recovery.
- Beliefs make a measurable difference for the teacher on unseen layouts (helped share 0.71 vs 0.44). For the learned policy the evidence is weak (p = 0.12).
- **Memory benefit not recovered:** masking memory inputs changes nothing measurable (P5).
- The team reward did not beat the individual reward (credit test p = 0.28). The multi-objective reward was the best PPO variant, but not significantly.
- Because of all this, the round 8 actor ships as a selectable model ("MAPPO, multi-objective society (round 8, experimental)"), **not** the default.

**Not done this round:**
- Multi-day social network analysis: `evaluation/evaluate_multiday.py` is written but its results are not in yet.
- Personality-driven animation, LLM phrasing of intents, a community-graph view, and integrating vehicles and ownership into resident decisions.

## Family life, resident conversations and crashes (6 December 2026)

**Family life** (`frontend/src/npc/family.js`, browser only). Residents now live in households:
couples (dating, living together, engaged, married), children, single parents and young
flat-sharers. Names are British and follow the avatar's gender; married couples share a
surname. Over days of town time, crushes grow on attractive friends (attraction = seeded
chemistry, age fit and similar temperament, zero when orientations don't fit), people ask each
other out and are accepted or turned down, couples move in, get engaged and marry (friends get
the wedding in their plans), have or adopt babies, row and split up. A couple's satisfaction
drifts towards a level set by how well suited they are, less conflict and stress, with day-to-day
noise. An affair needs an unhappy couple, mutual attraction and a resident whose own moral
weights put little on honesty and promises; it is discovered only when the partner sees the
lovers, or a friend who saw them decides (by loyalty and honesty) to tell. Households get school
runs, family tea and date nights as plan slots, so the RL policy carries them out without any new
observation feature: every trained actor still loads.

These are hand-written rules with seeded randomness, and the timescale is compressed (a
pregnancy lasts two game days). `evaluation/simulate_family.mjs` checks that the dynamics are
neither frozen nor runaway (60 residents, 10 days, 3 seeds, `experiments/family_dynamics.json`):
couples 23 → 24–25 per seed, 1–2 splits, 0–1 births, 4–8 engagements; one seed had two affairs,
both discovered. An earlier version saturated satisfaction at 100% within a day and married
everyone; the fixed-point model replaced it. No research claim rests on this layer.

**Resident conversations** (`frontend/src/npc/conversations.js`). When two residents stop to
chat near the camera, the opener brings up something they actually know: their own family news
from the last day, a café they remember is shut, a friend they believe is unwell, their
children, how their day is going, or the rain. Template lines are British English. With the
local LLM on, the model gets the same facts with ids and must reply with JSON naming the fact it
talks about; the validator rejects unknown topics, dropped facts, invented residents and badly
formed exchanges, and the template conversation stands. What a conversation changes is fixed in
code (the listener hears the news as an episode, the tone nudges friendship and conflict); the
model only picks the topic, the tone and the words. You overhear conversations within 14 m, as
subtitles and, with voices on (V), spoken in British voices that match the speaker's gender where
the system has one.

LLM conversations, Qwen 2.5 1.5B, `evaluation/evaluate_conversations.mjs`
(`experiments/conversation_evaluation.json`), pairs and facts from the game's own layers:

| Run | n | Passed validator | Topic was a fact, when passed | Median latency |
|---|---|---|---|---|
| 1: strict topic ids | 30 | 37% | 45% | 1.24 s |
| 2: labels mapped to ids ("nothing in particular" → small talk) | 30 | 83% | 24% | 1.27 s |
| 3: prompt asks A to raise an item | 30 | 60% | 50% | 1.30 s |
| 4 (shipped): run 3 + longer token limit | 40 | 65% | 42% | 1.35 s |

The main failure in run 1 was the model naming an option by its label instead of its id. In run
3, truncated JSON appeared; a longer limit removed it. Samples are small and the model samples at
temperature 0.8, so differences of ±15 points between runs are within noise. Rejected replies
fall back to templates, so what players hear is always grounded.

**Crashes** (`frontend/src/world/impacts.js`). Hard hits throw sparks from the bumper, shake the
camera and rock the car on its suspension; a vehicle that is hit rocks too and its driver stops
for a few seconds. Lamp posts topple when a car hits one above 4.5 m/s (a rod pivoting about its
base, with a small bounce), stop blocking, and come back after two minutes when nobody is
watching. Checked in the browser: at 12 m/s the car knocked a post down, slowed to 9.4 m/s, and
the post settled flat across the road.
