# HumanSim AI research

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
