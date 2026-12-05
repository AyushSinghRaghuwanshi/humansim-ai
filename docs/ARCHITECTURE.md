# HumanSim AI — Architecture & Feasibility

## 1. Measured hardware (2026-12-05)

| Component | Value (measured with `nvidia-smi` / WMI) |
|---|---|
| CPU | Intel Core i5-12450H — 8 cores (4P + 4E), 12 threads |
| GPU | NVIDIA GeForce RTX 2050, 4 GB VRAM, driver 610.91 |
| RAM | 15.6 GB |
| OS | Windows 11 Home |
| Python | 3.12.10 (3.14 also installed — **not used**: several ML wheels lag new Python releases) |
| Node | 24.14.0 / npm 11.9.0 |

## 2. Feasibility verdict

| Concern | Assessment |
|---|---|
| RL training | **Feasible on CPU.** Policies are 2×64/2×128 MLPs over ~100-dim vectors with ~12 discrete actions. Cost is dominated by the Python simulation step, not the network, so the GPU barely helps; CPU PyTorch is used (smaller install, no CUDA/driver coupling). Throughput must be measured in Phase 4 before sizing experiments. |
| Multi-agent | Parameter-shared PPO: every agent is one slot of a vectorised env, so 20 agents ≈ 20 envs for a single network. Fits easily in RAM. |
| 3D client | RTX 2050 is an entry-level discrete GPU (roughly GTX 1650 class). A 240 m city with ~20 buildings, instanced props, one shadow-casting light and 15–30 skinned characters is realistic at 30–60 FPS on *medium*; *low* disables shadows and lowers resolution. **To be measured, not assumed.** |
| Inference in game | 30 agents × 2 decisions/s × MLP forward (<0.1 ms batched) is negligible. ONNX Runtime is optional and only adopted if measured latency justifies it. |
| Colab | Optional for long seeds sweeps; the training code must checkpoint every N steps and resume, because free sessions are pre-emptible. |
| Local LLM | Deferred (Phase 8). 4 GB VRAM restricts us to ~1–3B quantised models; procedural dialogue is the default and the game never depends on an LLM. |

Known environment issue: **Windows long paths are disabled** (`LongPathsEnabled = 0`) and deep project paths break `pip` inside a venv. Keep the venv at a short path (e.g. `C:\venvs\humansim`) or enable long paths (admin, see README troubleshooting).

## 3. Resident architecture

Python generates the city layout and owns the headless resident world. PettingZoo applies
every resident's action in one tick using Python perception and NetworkX navigation.
The SB3 adapter creates a rollout slot per resident and resets the entire town together.
Training and evaluation run without a Node process. The FastAPI service can score a batch
of observations with the exported policy for experiments and external clients.

The browser owns gameplay state. Its resident director samples the exported actor in a batch and assigns
high-level goals to pedestrians. The existing movement and collision system advances avatars
and passes their positions back to the director. Both runtimes use the same layout and policy
contract. Headless movement traverses the graph with simplified motion. Body state, needs,
relationships and the clock are local. Town saves are
versioned browser-local records. Police, mission and combat reactions retain the original
controllers. See [project status](../PROJECT_STATUS.md) for outstanding checks.

The orbit camera and input controller are independent of the resident simulation. Only acquired pointer
lock enables gameplay input. The player and vehicle modes share orbit orientation, with different
follow distances. Padded world-space bounds for buildings, awnings and props limit the orbit
without tracing the rendered meshes.

### Earlier server design

The diagram and design notes below record the original proposal for a future server-backed
deployment. The current single-player implementation uses the browser architecture above.

```mermaid
flowchart TB
  subgraph Client["3D client (browser) — Three.js + Vite"]
    R[Renderer · day-night · instancing] --- P[Player controller + 3rd-person camera]
    R --- I[Interpolated NPC avatars]
    D[AI inspection dashboard]
  end
  subgraph Server["Python process"]
    WS[FastAPI WebSocket gateway<br/>Pydantic message schemas]
    SIM[Authoritative world simulation<br/>fixed 10–20 Hz tick]
    PER[Perception: FOV, range, line of sight, hearing<br/>spatial hash]
    MIND[NPC state: needs · emotions · personality · memory · relationships]
    POL[Shared policy: PPO MLP, batched 1–5 Hz<br/>or rule-based fallback]
    NAV[Deterministic A* navigation + steering]
    DB[(SQLite: world saves, memories, events)]
  end
  subgraph Research["Offline research"]
    ENV[Gymnasium / PettingZoo ParallelEnv<br/>headless, no rendering]
    TR[SB3 PPO training · curriculum · checkpoints]
    EV[Evaluation · ablations · XAI]
    ML[(MLflow + TensorBoard)]
  end
  P -- player input --> WS
  WS -- world snapshots / deltas --> I
  WS --> D
  WS <--> SIM
  SIM --> PER --> MIND --> POL --> NAV --> SIM
  SIM <--> DB
  SIM -. same code .- ENV
  ENV --> TR --> ML
  TR -- checkpoint --> POL
  EV --> ML
```

Key properties:

1. **One simulation, two front-ends.** The headless training environment wraps the *same* simulation classes used by the live server, so behaviour learnt in training is the behaviour seen in the game.
2. **Server-authoritative.** The client only renders and sends intents. Player actions (talk, give item) are validated by the simulation.
3. **Shared world geometry.** `simulation/city/layout.py` generates `city_layout.json`; the client renders it and the simulation navigates it. There is one coordinate system (below).
4. **Hierarchical control.** The RL policy picks a *high-level action* (seek food, socialise, help, avoid…); deterministic navigation/animation executes it. The policy never drives limbs.
5. **Fallback.** If no checkpoint loads, NPCs run the rule-based utility controller (Model A), and the dashboard shows the controller type for each NPC.

## 4. Coordinate system & timing

* Metres; X east, Z south, Y up (Three.js convention). Origin = city centre.
* Simulation: fixed timestep (target 10–20 Hz). Decisions: 1–5 Hz, batched across NPCs.
* Rendering: independent (`requestAnimationFrame`), NPC transforms interpolated between snapshots.
* Clock: simulation time is authoritative from Phase 3; the client currently runs its own clock (24 real minutes per in-game day, ×10/×60 with `T`).

## 5. Repository layout

```
humansim-ai/
  simulation/      authoritative world model (city layout, nav, later: NPC state, perception, events)
  agents/          controllers: rule-based baseline, learned-policy wrapper
  environments/    Gymnasium + PettingZoo wrappers around simulation/
  training/        PPO training entry points, curriculum, checkpointing
  evaluation/      metrics, experiments, ablations, XAI
  backend/         FastAPI + WebSocket server, SQLite persistence
  frontend/        Three.js client (Vite)
  configs/         YAML experiment / sim configs
  models/          exported checkpoints (git-ignored except small release models)
  experiments/     MLflow runs, result tables (git-ignored raw runs)
  notebooks/       Colab training notebook
  tests/           pytest
  docs/            architecture, research plan, decisions, progress
  scripts/         Windows setup + utility scripts
```
