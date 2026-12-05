# HumanSim AI

**An Autonomous Multi-Agent Human Behaviour and Urban Intelligence Simulator**

A playable third-person 3D neighbourhood whose residents are driven by a parameter-shared
reinforcement-learning policy conditioned on personality, needs, emotions, memory and social
relationships, with a rule-based baseline, ablations and explainability tooling to test
whether that is actually better.

> **Status: Phase 2 vertical slice.** The city, the player, the day-night cycle and melee
> fighting are playable, with traffic and daily routines. NPCs are currently **hand-written
> rules** (they shop, sit in the park, chat, go home at night, and run, watch or fight back if
> you hit them). Nothing here is trained yet. See [`docs/PROGRESS.md`](docs/PROGRESS.md).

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
| Mouse | look all the way round (no click needed; hold the cursor at the screen edge to keep turning) · wheel zoom · **C** look behind |
| F (or hold right mouse + left click) | punch |
| E | talk to a nearby person · start a job at a pink marker (deliveries, street race, bounty) |
| G | get in / out of the nearest car · in a car: **W/S** throttle, brake, reverse · **A/D** steer · **Space** handbrake |
| T | time speed ×1 / ×10 / ×60 · **N** skip 3 hours |
| 1 2 3 | quality low / medium / high |
| [ ] | fewer / more NPCs |
| H | toggle help |

Benchmark overrides: `http://localhost:5173/?quality=high&npcs=30&cars=20`.

**In the town:** hit an officer, or anyone with an officer nearby, and the police come after
you on foot; get caught and you're cuffed, taken to the station and fined. A car will lose
them. Knocked-out people drop their cash. Earn money at the pink markers: deliveries from
the café, a street race (bring a car) and bounties from the police station.

## Useful commands

```powershell
python -m pytest                       # tests
cd frontend; npm test                  # client rule tests (Node's built-in runner)
python -m scripts.export_city --seed 7 # regenerate the shared city layout
python -m scripts.check_stack          # verify the ML stack + quick throughput probe
```

## Architecture in one paragraph

A Python process owns the world: city layout, navigation, NPC state, perception and the
decision policy. The Three.js client renders it and sends player intents over WebSockets
(from Phase 3). The same simulation code is wrapped as a headless Gymnasium/PettingZoo
environment for PPO training, so learnt behaviour is exactly what runs in the game. The RL
policy picks *high-level* actions (seek food, socialise, help, avoid…), and deterministic
navigation and animation execute them. Details: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Documentation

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
* **Mouse look doesn't capture.** Some embedded browsers block pointer lock; click-and-drag
  to look instead.

## Licence

Code: MIT (see `LICENSE`). People from Microsoft Rocketbox (MIT), textures from Poly Haven (CC0). Full list of third-party assets in `ASSET_LICENSES.md`.
