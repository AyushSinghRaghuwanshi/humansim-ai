# HumanSim AI

**An Autonomous Multi-Agent Human Behaviour and Urban Intelligence Simulator**

A Python multi-agent reinforcement-learning project with a playable Three.js city for
observing the trained agents. The parameter-shared PPO policy conditions decisions on
personality, needs, emotions, memory and social relationships. The research suite compares
it against scripted controllers and tests generalisation on a held-out city.

> **Status: Playable city with persistent residents and a trained PPO actor.** The browser
> can switch between learned resident decisions, resident rules, a mixed comparison and the
> original scripted controller. [Project status and desktop acceptance](PROJECT_STATUS.md)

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
| I · J / K · V | open the resident inspector · select previous/next resident · toggle follow |
| Page Up / Down | scroll the resident inspector |
| Escape | pause and release the mouse · **Resume** recaptures it |

In the pause menu, **Resident AI** selects the controller and decision interval. The inspector
shows the current activity, history, policy probabilities, inputs, latency and counterfactuals.
Resident state is saved in the current browser profile. Police and mission actors keep their
specialised gameplay controllers.

Benchmark overrides: `http://localhost:5173/?quality=high&npcs=30&cars=20`.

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

* [Project status and desktop acceptance](PROJECT_STATUS.md)
* [AI research status](AI_RESEARCH.md)
* [Architecture & feasibility](docs/ARCHITECTURE.md)
* [Research plan & hypotheses](docs/RESEARCH_PLAN.md)
* [Decision log](docs/DECISIONS.md)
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
