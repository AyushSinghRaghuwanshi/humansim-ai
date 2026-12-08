# HumanSim AI

**A playable town whose residents and traffic are run by trained AI: multi-agent RL, a local
LLM planner and learned traffic signals, all running in the browser.**

▶ **[Play it in your browser](https://ayushsinghraghuwanshi.github.io/humansim-ai/)**, or
**[watch the hands-free AI tour](https://ayushsinghraghuwanshi.github.io/humansim-ai/?demo)**.
No install is needed; the policies are small networks run in plain JavaScript.

For local research, `?town=coventry` loads an OpenStreetMap-derived pedestrian
layout for a held-out real town. [Coventry layout and licence](docs/COVENTRY.md)

![The British town from above, on High graphics](docs/media/town-aerial.jpg)

| | | |
|---|---|---|
| ![A parent walks their dog to a crossing](docs/media/town-street-dog.jpg) | ![A bookshop interior](docs/media/town-bookshop.jpg) | ![A school classroom](docs/media/town-school.jpg) |
| ![The town hospital](docs/media/town-hospital.jpg) | ![A pub interior](docs/media/town-pub.jpg) | ![The resident inspector showing the trained policy's live choice](docs/media/resident-decision.jpg) |

Every shop, café and pub has its own interior. Prices are in pounds, and shopkeepers
fetch and hand over what you buy. Residents answer what you say, can join you for a
walk, shake hands or hug, and decide all of this through their trained policy.

## What the AI does

| Layer | Method | Where |
|---|---|---|
| Resident decisions every 4 s | Parameter-shared PPO policy over a 66-feature observation (needs, emotions, personality, memories, relationships, day plan), warm-started by behaviour cloning | `training/`, `frontend/src/npc/residentPolicy.js` |
| Day plans | Local LLM (Qwen 2.5 1.5B via Ollama) proposes a resident's day as JSON. A grounding validator rejects unknown activities, invented people and bad times. An unavailable model leaves the proposal pending | `simulation/plans.py`, `frontend/src/npc/plans.js` |
| Cooperation | From-scratch PPO in PyTorch with a centralised (MAPPO) or local (IPPO) critic | `training/mappo.py` |
| Memory | Residents remember shut cafés, first-hand or by word of mouth, with trust and decay | `simulation/residents.py` |
| Traffic lights | Per-junction controller: fixed timer, max-pressure, or PPO trained in a calibrated queueing model and tested inside the real game traffic | `environments/junction.py`, `frontend/src/traffic/signals.js` |
| Dialogue | Grounded lines from the resident's own state; optional LLM rephrasing, validated for grounding against a 48-scenario benchmark | `frontend/src/npc/dialogue.js`, `evaluation/evaluate_dialogue.mjs` |
| Generalisation | Curriculum and domain randomisation over random layouts, populations, closures and events | `training/curriculum.py`, `simulation/events.py` |
| Town events | Community gatherings, illness, shift changes, café closures and rain, acting only through what residents can perceive | `simulation/events.py`, `frontend/src/npc/townEvents.js` |
| Police dispatch | Coordinated planner: k-medoids patrol zones and exact officer–incident assignment over walking distance | `frontend/src/police/dispatch.js` |
| Family life | Households, British names, couples, children, crushes, weddings, babies, splits and affairs that witnesses can reveal, as seeded rules acting through plans | `frontend/src/npc/family.js` |
| Family decisions | From-scratch MAPPO (29 actions: childcare, school runs, partner time, meals, invitations) trained for 18M decisions per seed on British layouts; chosen trips carry on until arrival | `training/train_family.py`, `frontend/src/npc/familyDecisions.js` |
| Communities | Learned invitations and meetups at real venues, with hunger in the reward and repeat places | `frontend/src/npc/community.js`, [docs/COMMUNITY_EXPERIMENT.md](docs/COMMUNITY_EXPERIMENT.md) |
| Conversations | Residents talk to each other about what they actually know; optional local LLM with a grounding validator; British voices | `frontend/src/npc/conversations.js` |
| Explainability | Inspector with decision reasons, feature-group ablations, input sweeps, relationship graph and town timeline | `frontend/src/ui/residentInspector.js` |

Cars stop on red and decide on amber by stopping distance. Pedestrians wait for the walk
phase. The safety timings sit outside every policy, so no controller can show two greens.

## Results (held-out seeds, paired tests, pre-registered hypotheses)

Every number below is in `experiments/`. Hypotheses were written in
[docs/HYPOTHESES_V2.md](docs/HYPOTHESES_V2.md) before evaluation, and negative results are kept.

| Question | Result |
|---|---|
| Does memory help? (round 2) | Memory cut wasted trips to shut cafés by 57% on the training layout and 65% on an unseen layout (p = 0.002) |
| Does imitation fix exploration? (round 4) | PPO never discovered work or company; a behaviour-cloning warm start gave 0.99 of a shift worked and 46 min of company a day |
| Does the policy use its day plan? (H10, H11) | Yes: plan adherence +0.16 with procedural plans and +0.21 with LLM plans, which it never saw in training (p ≈ 0.007) |
| How reliable is the 1.5B LLM planner? | 89.6% valid JSON, 86.5% usable plans, 0.07 invented people per plan, 10.5 s per plan locally |
| Does a centralised critic help coordination? (H13) | **No.** MAPPO and IPPO tied on planned meetups (p = 0.42 training layout, p = 1.0 unseen) |
| What does fine-tuning do to imitation? | Library PPO (SB3) dropped plan adherence from 0.65 to 0.30 and stopped socialising; conservative from-scratch PPO kept 0.65 and improved team return |
| Traffic lights in the real game traffic | Max-pressure cut delay per junction from 5.7–7.8 s (fixed timer) to 2.5–4.2 s, with zero red-light entries. A PPO controller (imitation, then RL) matched max-pressure (p = 0.21) and transferred to the game with no loss, but didn't beat it |
| Do domain randomisation and a curriculum help on unseen towns? (round 7) | Randomisation raised plan adherence on unseen layouts by +0.010 (p = 0.0005); the curriculum was slightly *worse* than plain randomisation (−0.004, p = 0.04). Gains are small because the fixed-layout policy already generalised. Helping ill residents did not emerge (rules 27%, learned ≈ 0%) |
| Does coordinated police dispatch beat nearest-officer? (round 7b) | Yes, under heavy load: responses 76 s faster [55, 99] and 33 points more incidents reached within 4 minutes (20 paired seeds, p = 0.0001) |
| Is LLM dialogue grounded? | Raw 1.5B replies kept the key fact only 16.7% of the time. With the grounding validator, 95% of what players see is grounded (median latency 766 ms) |
| Can a 1.5B LLM write grounded resident conversations? | 65% of its conversations pass the grounding validator (40 cases); the rest fall back to templates. Median 1.35 s locally |
| Do learned parents look after their children? (H35–H37, 3 seeds × 18M decisions) | Yes, against hand-written rules: 7.2 school pickups vs 5.1, children wait 2.6 h vs 5.2 h at school, child wellbeing 0.88 vs 0.36, and 13 fewer hours home alone (all p < 0.01). Meals stay normal (4.75 a day). Partner time fell against the masked control (H30 reversed) |
| Do residents form communities? (H33–H41) | Invitations alone added lasting friendships (+4.5, p = 0.008) but no regular meetups and hungrier residents. Committed meetups with hunger in the reward fixed both: about 206 meetup attendances a week, and time starving fell from 34% to 6%. Residents still accept the player's invitation 99.9% of the time whatever their hunger (H41 not supported) |
| Browser performance | 120 residents at 45 FPS on an integrated GPU; the policy batch costs 0.81 ms per frame. Rendering, not AI, sets the frame time (101 FPS at low quality) |

![Learned parents against hand-written rules](docs/media/results-families.png)

Full write-ups, including the failures and their diagnoses, are in [AI_RESEARCH.md](AI_RESEARCH.md),
[docs/RESULTS_TRIPS.md](docs/RESULTS_TRIPS.md) and [docs/COMMUNITY_EXPERIMENT.md](docs/COMMUNITY_EXPERIMENT.md).

```mermaid
flowchart LR
  LLM[Local LLM day planner<br/>Qwen 2.5 1.5B] -->|JSON plan| V[Grounding validator]
  V -->|current slot| O[66-feature observation]
  S[Needs, emotions, memory,<br/>relationships, perception] --> O
  O --> A[Shared PPO actor<br/>2x32 tanh, JSON weights]
  A -->|action every 4 s| W[Town simulation<br/>Python and browser mirror]
  W --> S
  T[Signal controller<br/>timer / max-pressure / PPO] --> C[Cars and pedestrians]
  C --> W
```

## Quick start (Windows, PowerShell)

Requirements: Python 3.12, Node.js 20+ (tested on 24), Git.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup_windows.ps1
```

This creates a venv at `C:\venvs\humansim`, installs CPU PyTorch and the project, generates the
city, installs the frontend and runs the tests. Then:

```powershell
cd frontend; npm run dev
```

Open <http://localhost:5173>.

### Optional: local LLM

Everything works without a language model. To let residents near the camera have their days
planned, and their lines rephrased, by a local model:

```powershell
ollama pull qwen2.5:3b
```

Residents use it by default (**L** turns it off and on). Everything uses this one model, so
Ollama never has to swap models before a resident can answer you. Residents speak aloud by default too (**O**
turns voices off and on). Ollama accepts requests from `localhost` pages by default. For
the GitHub Pages site, start Ollama with
`$env:OLLAMA_ORIGINS="https://ayushsinghraghuwanshi.github.io"`. The model runs on your own
machine and no data leaves it. The resident inspector (**I**) shows whose plan came from the
LLM, and how closely they followed it.

### British town, interiors and voice

The browser opens the British town by default. Add `?town=coastal` to load the earlier layout
used in the published benchmarks. Choose **MAPPO, family choices (experimental)** in the
pause menu or add `?model=family` to try the family policy.

At a door, **E** enters an open building and leaves it again from the interior door.
For local voice chat, install frontend dependencies and run
`powershell -ExecutionPolicy Bypass -File scripts/setup-whisper.ps1` from the repository root
(Whisper base.en, about 79 MB; add `-Model tiny.en` for the smaller, less accurate model).
Hold **R** near a resident, speak, and release, or press **Enter** to type to them instead.
Transcription runs in the browser. After granting microphone permission, release the key and
hold it again to start a recording.

### Controls

| Key | Action |
|---|---|
| W A S D / arrows | move · **Shift** run |
| Mouse | look freely after capture · wheel zoom · **C** look behind |
| Left click or F | punch |
| E | talk, start a job at a pink marker, or enter / exit a car |
| G | enter or exit the nearest car · an occupied car's driver is pulled out first · **W/S** throttle and brake · **A/D** steer · **Space** handbrake |
| T | time speed ×1 / ×10 / ×60 · **N** skip 3 hours |
| 1 2 3 | quality low / medium / high |
| [ ] | fewer / more NPCs |
| H | toggle help |
| I · J / K · V · U | open the resident inspector · select previous/next resident · toggle follow · next inspector tab (Resident, Decision, Ties, Town) |
| Page Up / Down | scroll the resident inspector |
| Escape | pause and release the mouse · **Resume** recaptures it |

In the pause menu, **Resident AI** selects the controller and decision interval. The inspector
shows the current activity, history, policy probabilities, inputs, latency and counterfactuals.
Resident state is saved in the current browser profile. Police and mission actors keep their
specialised gameplay controllers.

The pause menu also selects the resident model (round 6 MAPPO, curriculum, randomised and
older actors), the police dispatch strategy, and town events, with buttons to trigger a
gathering, an illness, a shift change, a café closure or rain.

Traffic density presets (pause menu or `?traffic=low|medium|high|experimental`): about 30, 45,
60 or 80 moving vehicles plus 20–40 parked at kerbside slots. `?cars=N` still sets the number of
moving vehicles directly and `?parked=N` the parked ones. Vehicles live in a fleet registry
(`frontend/src/traffic/fleet.js`) with stable ids, owners and parking slots.

Benchmark overrides: `http://localhost:5173/?quality=high&npcs=30&traffic=high`. Benchmark mode,
`?bench=run1&npcs=70&quality=medium&controller=learned`, measures 20 s after a 5 s warm-up
and leaves the result in `window.__bench`.

**In the town:** hit an officer, or anyone with an officer nearby, and the police come after
you on foot. An officer can cuff you after landing at least three punches and more hits
than you landed on that officer. Arrests take you to the station and cost a fine.
Knocked-out people drop their cash. Earn money at the pink markers: deliveries from the café,
a street race (bring a car) and bounties from the police station.

## Useful commands

```powershell
python -m pytest                       # tests
npm test --prefix frontend             # client tests (Node's built-in runner)
python -m scripts.export_city --seed 7 # regenerate the shared city layout
python -m scripts.check_stack          # verify the ML stack + quick throughput probe
python -m training.train_residents --profile smoke --variant conditioned --seed 7
node evaluation/benchmark_actor.mjs    # time the shipped JS actor outside the renderer
bash scripts/train_curriculum.sh       # round 7: curriculum and randomised training (CPU, 6 runs in parallel)
python -m evaluation.evaluate_curriculum  # round 7 evaluation on unseen layouts
node evaluation/benchmark_dispatch.mjs # police dispatch strategies, 20 paired seeds
node evaluation/evaluate_dialogue.mjs  # 48-scenario dialogue benchmark (needs Ollama)
```

Run an optional local inference API and open its interactive [API docs](http://127.0.0.1:8000/docs).

```powershell
python -m uvicorn backend.resident_api:app --host 127.0.0.1 --port 8000
```

## Architecture in one paragraph

Python owns headless simulation, perception, navigation, rewards, training and evaluation.
PettingZoo, NetworkX, NumPy, PyTorch, Stable-Baselines3 and TensorBoard provide the research
stack. FastAPI serves the exported policy for Python inference. Three.js owns the playable
world and can run the same actor weights locally for static hosting. The Python and browser
runtimes use the same city layout and observation contract. [Architecture](docs/ARCHITECTURE.md) · [Training and evaluation](AI_RESEARCH.md)

## Documentation

- [Round 8 screenshots](docs/ROUND8_SCREENSHOTS.md): residents' minds, lost property, the new model option, and the distinct building designs, captured from the running game.

* [Project status and desktop acceptance](PROJECT_STATUS.md)
* [AI research status](AI_RESEARCH.md)
* [Architecture & feasibility](docs/ARCHITECTURE.md)
* [Research plan & hypotheses](docs/RESEARCH_PLAN.md)
* [Decision log](docs/DECISIONS.md)
* [CV bullets and interview notes](docs/CV_AND_INTERVIEW.md)
* [Progress](docs/PROGRESS.md)
* [Asset licences](ASSET_LICENSES.md)

## Troubleshooting

* **`pip` fails with `ModuleNotFoundError: pip._internal...` or "path too long".** Windows
  limits paths to 260 characters. Keep the venv at a short path (the setup script uses
  `C:\venvs\humansim`), or enable long paths as administrator:
  `New-ItemProperty -Path HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem -Name LongPathsEnabled -Value 1 -PropertyType DWORD -Force`
  and restart.
* **Low FPS on a laptop with a discrete GPU.** Browsers often run on the integrated GPU.
  In Windows Settings › System › Display › Graphics, set your browser to *High performance*,
  then restart the browser. The HUD shows FPS and draw calls; press `1` for the low preset.
* **Blank page / "Failed to start: city_layout.json".** Run `python -m scripts.export_city`
  from the repo root, or check that `frontend/public/city/city_layout.json` exists.
* **Mouse look doesn't capture.** Open the game directly in a desktop browser and click
  **Hit the streets** or **Resume**. Embedded previews may block pointer lock. The pause menu
  includes horizontal and vertical sensitivity, inverted Y, camera distance, graphics quality,
  pedestrian count, effects volume and the performance display.

## Licence

Code: MIT (see `LICENSE`). People from Microsoft Rocketbox (MIT), textures from Poly Haven (CC0). Full list of third-party assets in `ASSET_LICENSES.md`.
