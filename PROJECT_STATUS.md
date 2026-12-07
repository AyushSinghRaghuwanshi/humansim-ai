# Project status

## 7 December 2026, family reward and nutrition

All three overnight schema 6 actors starved in the nutrition replay. Each averaged
under 0.2 eating sessions per resident-day across the three diagnostic episodes.
The family reward now includes changes in hunger, fatigue, energy and health.
The physical needs formula is shared by training and the browser inspector.
[Overnight report](docs/OVERNIGHT_RESULTS.md#nutrition-failure)

The single-seed, 3,006,720-decision pilot reduced mean hunger to 0.2766.
It averaged 16.98 eating sessions per resident-day versus 4.435 for the
archived rules. Children spent 62.97 hours alone per child versus 37.929,
and the pilot completed zero school pickups. The gate for a long run remains
unmet. [Pilot results](docs/OVERNIGHT_RESULTS.md#physical-needs-pilot)

## Local checkpoint on 6 December 2026

The working branch is `checkpoint/codex-learned-family`. The newer player conversation flow
asks the local model for a reply and for a separate action such as following, waiting or
carrying on. Automated tests cover reply handling and action validation.

Schema 7 can choose a destination or another resident as part of an action in both Python and
the browser. The shared fixture and a 432-decision MAPPO smoke run passed. The training entry
point uses a needs-only reward from random weights. The three-seed held-out study is registered
as H31–H32. The seed-7 checkpoint trained for 295,200 decisions and is available locally as
`?model=choices` for gameplay testing. The default game still uses the schema 3 actor.
[Decision audit](docs/NEXT_STEPS.md)

The schema 6 pilot's 06:00 hunger snapshot obscured the difference between controllers.
Across three 72-hour replays the archived rules averaged 4.555 eating sessions per
resident-day and the pilot averaged 0.261. Food access is unchanged. The expanded evaluator
now measures nutrition across the episode. [Nutrition diagnostic](AI_RESEARCH.md#schema-6-nutrition-diagnostic)

The three-seed target-choice study found identical pickup rates with and without
target context, and lower child wellbeing with target context. Schema 8 adds
resident-selected invitations and responses, closing effects and slot-specific
venue observations in Python and the browser. Training and seven-day network
evaluation are prepared. [Community experiment](docs/COMMUNITY_EXPERIMENT.md)

Coventry city centre is selectable with `?town=coventry`. The derived
OpenStreetMap layout loads through the Python and JavaScript tests and the local
dev server serves its asset and credits. The desktop browser host was unavailable
for an interactive check. [Coventry map and licence](docs/COVENTRY.md)

## 6 December 2026: family policy, local voice and the British town

| Feature | Status |
|---|---|
| Family simulation | Seeded households, relationship state, family plans, childcare and observations agree across Python and the browser on a shared fixture. Schema 5 appends 12 inputs and 8 actions. The family actor can choose partner time, childcare, invitations, responses, avoiding an ex, relationship commitments and breakups. Both partners must choose a commitment. |
| Family MAPPO | Experimental option in the pause menu. Behaviour cloning used 48,000 teacher decisions and PPO sampled 135,360 training decisions. On 10 held-out seeds and two layouts, it completed 1.35 more pickups per episode than the teacher (95% CI 0.70–2.00). Masking the family inputs improved partner time and child wellbeing. The default learned controller is still the established schema 3 actor. See [family evaluation](experiments/family_policy_evaluation.json). |
| Matched starts | From-scratch and imitation-start PPO each sampled 141,120 decisions with a needs-only reward and no teacher queries during PPO. From scratch had 0.40 pickups per episode and 0.001 child wellbeing. The imitation-start run had 2.95 and 0.784. The result covers one training seed. [Research report](AI_RESEARCH.md) |
| Local voice | Hold R near a resident with local dialogue enabled. Whisper Tiny English transcribes in a browser worker using the files from `scripts/setup-whisper.ps1`. Ollama selects replies from grounded facts, and speech uses installed local voices. One headless Chromium smoke test transcribed a synthetic recording correctly. |
| Nightly reflection | At night, local Ollama proposes opinions from episodes about help and kept or broken promises. Evidence validation happens before the opinions enter saved beliefs. Conversation, voice chat and the planner can retrieve them. |
| British town and opening hours | The owner confirmed the British town as the default. The previous town is available with `?town=coastal` and remains the fixture for published comparisons. The new layout has a pub, a chippy, British place names and temperate street trees. The Python and browser schedules share the same source. |
| Interiors and children | E opens a furnished procedural room at a building's entrance. The room shows the adults currently indoors at that address. Children have Rocketbox child avatars and walk to school and back on the shared navigation graph. A headless Chromium smoke test entered and exited the pub and loaded both the family policy and child walkers. |
| Vehicle features | Visible bonnet smoke on badly damaged cars. The fleet and travel estimates are available. The rule that assigned resident car trips was disconnected after the owner required model decisions. |
| Expanded family environment | Schema 6 adds opening status, mutual decisions to have or adopt children, arguments, starting an affair, disclosing it, keeping it private and forgiving. The shared fixture checks mutual parenthood decisions. A short from-scratch MAPPO smoke run completed. Full training for this action set is pending. |
| Live model failure | The game pauses resident policy decisions when inference is unavailable. The live game uses local Ollama for resident replies and has no procedural reply fallback. The audit records remaining rules inside target selection, world reactions and social events. |
| Published demo | GitHub's Pages workflow succeeded for the remote main commit `40199b7` and the published site returned HTTP 200. The development changes in this row are local. |

Open work includes the remaining decision-rule migration, a full-screen desktop performance
run, and a physical play-through of the new controls and microphone. [Decision audit](docs/NEXT_STEPS.md)

## 6 December 2026: family life, resident conversations, British voices, crashes

| Feature | Status |
|---|---|
| Households, British names by gender, couples, children, flat-shares | Implemented (`npc/family.js`), tested (7 tests), checked in the game |
| Romance over days: crushes, asking out, moving in, engagement, weddings, babies/adoption, rows, splits | Implemented as seeded rules; headless 10-day check across 3 seeds shows change without runaway (`experiments/family_dynamics.json`) |
| Affairs, witnesses, telling the partner, forgiveness or a split | Implemented; tested (discovery by the partner); seen in 1 of 3 headless seeds |
| School runs, family tea, date nights as plan slots | Implemented; carried out by the existing policy, no schema change |
| Inspector **Family** tab | Implemented and checked in the game |
| Resident-to-resident conversations (templates; optional local LLM with validator) | Implemented and tested; LLM pass rate 65% on 40 cases, the rest fall back to templates (`experiments/conversation_evaluation.json`) |
| British, gender-matched voices (V) | Implemented; depends on the voices installed in the browser/OS. Not listened to by a person yet |
| Crash feel: sparks, camera shake, cars rocking, hit cars stopping, lamp posts falling | Implemented; checked in the browser by script (post knocked over at 12 m/s, no console errors). Not yet felt by a player at the keyboard |
| Open from the request | Voice input (local Whisper), opening hours, enterable buildings, child avatars, a British-looking town (the current town is Miami-style) |

## 5 December 2026, round 8: society layer (stable checkpoint)

- **Residents now have minds.** Moral weights, feelings, beliefs about others, ties, promises and structured messages are simulated in Python and mirrored in the browser; a parity fixture checks they agree.
- **Game integration.**
  - The game runs the society layer.
  - New events: lost property, where the finder's own moral weights decide what happens, and get-togethers that residents organise themselves.
  - Minds are saved in format 2; old saves still load.
  - The inspector has a new **Mind** tab, and the Ties tab shows respect, gratitude and help counts.
- **Models.**
  - The rules controller is now the cooperative teacher.
  - The round 8 multi-objective actor is selectable but not the default. Its evaluation is mixed; details are in AI_RESEARCH.md, round 8.
- **Tests.** 77 frontend tests and the Python suite pass, and the build succeeds. In-browser check: the Mind tab and the round 8 model load with no console errors. No FPS was measured this round.
- **Open:**
  - multi-day network analysis results;
  - animation tied to personality and emotion;
  - LLM phrasing of intents;
  - community-graph view;
  - residents using cars (ownership, walk or drive): the vehicles, parking and fleet API are now merged (see the urban environment entry below), but residents don't use them yet.
  - Pushing and enabling GitHub Pages need the repository owner.

## 5 December 2026, round 7: generalisation, events, dispatch, explainability, benchmarks

| Feature (brief section) | Status |
|---|---|
| Curriculum and domain randomisation (19) | Implemented and evaluated on unseen layouts (seeds 42, 77) with 20 residents. H15 supported (randomised +0.010 plan adherence, p = 0.0005); H16 reversed (curriculum −0.004 vs randomised, p = 0.04); H17 not supported; H18 inconclusive (p = 0.064); H19 supported for randomised only. A first run had a duplicate-organiser bug; it was fixed, retrained and both runs are reported. Shipped default stays the round 6 MAPPO actor; curriculum and randomised actors are selectable |
| Town events (23): gatherings, illness, shift changes, closures, rain | Implemented in Python and the browser, acting only through existing perceptions. Tested (5 Python, 5 JS). Rain is browser-only presentation. Pause-menu buttons trigger each event |
| Learned helping of ill residents | **Did not emerge:** rules help 27% of the time, learned policies ≈ 0% |
| Public-service agents (22): coordinated police dispatch | Implemented (zones + exact assignment over walking distance) and benchmarked: H20 and H21 supported. Coordinated is the in-game default; broadcast and nearest are selectable. Officers respond to welfare checks and community events |
| Inspector and explainability (26, 27) | Implemented and checked live: Resident, Decision (reason, grouped ablations incl. day plan, input sweeps), Ties (relationship graph) and Town (event timeline) tabs, **U** cycles tabs. Rule-controlled residents show the rule's reason. Value estimate is unavailable (actor-only export) and labelled as such |
| Conversation quality (29) | 48-scenario benchmark with automatic scoring. Raw LLM grounded 16.7%; as shipped, after the validator grounding fix, 95.0%. Model-voiced share fell to 46.9% because ungrounded LLM lines now fall back to procedural ones |
| Realistic browser benchmark (32) | Done in the embedded browser pane on an integrated GPU: 120 residents at 45 FPS, policy 0.81 ms per frame. One run per configuration, small viewport; a dedicated full-screen run on other hardware is still to do |
| CV and interview material (37) | `docs/CV_AND_INTERVIEW.md`, every number tied to `experiments/` |
| README visuals | One in-game screenshot added. A GIF and an inspector screenshot are still to do (the inspector is an HTML overlay that canvas capture doesn't include) |
| Desktop play-through of falls, controls and the new events | Still needs a manual session (see Desktop acceptance) |

## 5 December 2026: urban environment (vehicles, parking, traffic behaviour, buildings)

| Feature | Status |
|---|---|
| Eleven procedural vehicle types (hatchback, sedan, SUV, sports, luxury, pickup, delivery van, small van, taxi, police, ambulance) with steering, spinning wheels, headlights at night, brake, indicator, reverse and beacon lamps | Implemented; checked in the browser by day and night |
| Traffic density presets low/medium/high/experimental (30/45/60/80 moving, 20–40 parked), `?traffic=`, `?cars=`, `?parked=` | Implemented and tested |
| Fleet registry with kerbside parking slots and an API for the resident AI (`listSlots`, `nearestFreeSlot`, `claimVehicle`, `parkVehicle`, `unparkVehicle`) | Implemented and tested headless: a parked car pulls out and drives, a moving car routes to a slot and parks. Residents don't use it yet |
| Per-vehicle driver profiles, reaction delay, indicators before turns, keep-the-junction-clear rule, emergency response trips with traffic pulling over | Implemented and tested headless (no overlapping vehicles). Note: the headless traffic dynamics changed (lane offset 1.9 m, length-aware stop lines, driver profiles), so `evaluation/benchmark_signals.mjs` gives different numbers if re-run |
| Distinct architecture for all nine building kinds | Implemented; checked in the browser |
| Density FPS | Measured in the hidden embedded pane only, where frames appear capped at about 29 FPS (`experiments/traffic_density_benchmark.json`). A run in a normal browser tab is still open |

## 5 December 2026, rounds 5–6: plans, LLM, MAPPO, traffic lights, public demo

| Feature | Status |
|---|---|
| Traffic lights obeyed by cars and pedestrians, with signal heads at every junction | Implemented and verified: tests, headless game benchmark (0 red-light entries), checked in the browser |
| Signal policies: fixed / max-pressure / learned (pause menu, `?signals=`) | Implemented and verified. Max-pressure halves delay against the timer in game traffic |
| PPO signal controller | Implemented and evaluated. Matches max-pressure (p = 0.21), doesn't beat it; transfers to the game unchanged |
| Day plans (schema 3, revision 9), identical in Python and the browser | Implemented and verified (shared fixture test) |
| LLM day planner (Qwen 2.5 1.5B, Ollama) with validator and fallback | Implemented and evaluated: 86.5% usable plans, 0.07 invented people per plan. The browser plans the residents nearest the camera when **L** is on. Verified live in the game (Vite dev server and Ollama with qwen2.5:1.5b): 4 requests, 3 plans used, 0 failed, 47 of 49 slots kept. Until this release the browser called `fetch` unbound, which throws "Illegal invocation" in real browsers, so in-game LLM dialogue and planning never worked outside the mocked tests. Both now call `globalThis.fetch`; a regression test covers it, and failed requests back off for 30 s |
| Policy follows plans, including LLM plans it never saw (H10, H11) | Verified (p ≈ 0.007) |
| SB3 fine-tune keeps the imitated plan-following | **No:** it dropped adherence to 0.30 and stopped socialising. Shipped actor is the conservative from-scratch PPO instead |
| MAPPO beats IPPO on coordination (H13) | Not supported (p = 0.42 / 1.0) |
| Shipped resident actor | Round 6 MAPPO actor, seed 7 (schema 3). v4 kept as `residents-ppo-v4.json`, memory actor as `residents-ppo-memory.json` |
| "Watch the AI" demo tour (`?demo`) | Implemented and checked in the browser |
| GitHub Pages workflow | Written (`.github/workflows/pages.yml`). Needs a push and Pages enabled with the "GitHub Actions" source |
| README overhaul with results and architecture diagram | Done. Screenshots or a GIF still to add |

## 5 December 2026, round 4: imitation warm start

| Feature | Status |
|---|---|
| Behaviour-cloning warm start (`--imitate`) | Implemented and verified: 93.7% agreement with the rules |
| Residents work and socialise under PPO | Verified: work 0.99 of a shift, about 46 min company a day (from 0) |
| Personality changes learned behaviour | Partly verified: small, significant trait–outcome effects on the training layout (AI_RESEARCH.md, round 4) |
| Memory use in the default actor | Lost in the warm-started actor; still available in `residents-ppo-memory.json` (−70% wasted trips) |
| One actor that does both | Not done. Next step: demonstrations that cover low-hunger meals, or a mixed objective |

## 5 December 2026, round 3: personality and dialogue

| Feature | Status |
|---|---|
| Personality-weighted rewards (social, work, novelty) | Experimental. Implemented and tested, but **no measured personality effect in 3 rounds**. Diagnosis: exploration (AI_RESEARCH.md, round 3) |
| Work and chatting as commitments in the plan layer (both simulators) | Implemented and verified (tests) |
| Reward revision 8 (work and company worth doing), found by a controlled diagnostic | Implemented. Shipped actor retrained; memory benefit re-verified (−70% wasted trips when unmasked) |
| Dialogue registers, mood, interest small talk | Implemented and verified: 22 distinct greetings from 30 residents, up from 10 |
| Behaviour-cloning warm start so PPO can discover work and company | Not started. Proposed next step |

Tests: 56 Python and 46 JavaScript tests pass, and the build succeeds. The shipped actor loads in the browser.

## 5 December 2026, round 2: memory, movement and dialogue

| Feature | Status |
|---|---|
| Café closures, first-hand vs reported memories with source and confidence, trust updates on verified reports (Python and browser) | Implemented and verified (tests) |
| Schema 2 PPO actor in the game; v1 actor kept and still loadable | Implemented and verified (tests, browser load) |
| Memory improves decisions (H1/H2/H4) | Verified: −57% / −65% wasted trips, see AI_RESEARCH.md |
| Learned cooperation through informing (H3) | Experimental. Not learned; opportunities too rare. Documented negative result |
| Per-resident movement profiles, body language, directional falls with stumble, settle and recovery, staggers | Implemented, unit-tested and checked in the browser; visual quality needs manual review |
| Physics ragdoll | Deferred: see DECISIONS D-022 |
| Grounded procedural dialogue that varies with personality | Implemented and verified (tests) |
| Optional local LLM (Ollama, key L) and browser voices (key O) | Implemented; LLM planning verified live with Ollama (see the planner row above); browser voices still tested with mocks only |
| Inspector: closure memories with source, meal and wasted-trip counters | Implemented; full redesign (graph, timeline, scenarios) incomplete |
| Learned traffic and police coordination, town events, curriculum, recurrent policy, conversation dataset | Not started |
| Single-tab desktop FPS benchmark | Not done: the browser pane shares the GPU with other apps |

Tests: 54 Python and 45 JavaScript tests pass, and the Vite production build succeeds.
Next action: design a cooperation task where informing is frequent and its benefit is
measurable, then build the recruiter demo mode and README.

## 5 December 2026

HumanSim runs as an existing Three.js city with desktop pointer-lock controls, persistent residents and a trained PPO actor. The browser owns the live world and runs the actor locally.

| Check | Original baseline | Current |
|---|---:|---:|
| Frontend suite | 9 passed | 31 passed |
| Python suite | 44 passed | 51 passed |
| Vite production build | Passed | Passed |
| PettingZoo Parallel API test | Research environment absent | Passed |
| Browser actor versus PyTorch export | Model absent | Probabilities agree within 0.000001 |
| Desktop rendering, physical mouse and game FPS | Unmeasured | Unmeasured |

Verified laptop hardware was an Intel Core i5-12450H with 8 cores and 12 logical processors, 15.6 GiB RAM, and an NVIDIA GeForce RTX 2050 with 4,096 MiB VRAM. The run used Python 3.12.10, Node 24.14.0, CPU PyTorch and the pinned research libraries.

## Repository audit and changes

| Area | Implementation |
|---|---|
| Controls | Browser Pointer Lock, Escape pause and explicit resume, camera-relative movement, camera collision, shared orbit across driving transitions and a settings menu. |
| City and navigation | Python generates the shared town JSON. Browser and headless residents use the same destination data and A* graph. |
| Presentation | Rocketbox skinned avatars, instanced vehicle bodywork and steering wheels, tinted glazing, running lights, road markings and drain grates, plus animation throttling and day/night lighting. [Asset licences](ASSET_LICENSES.md) |
| Existing gameplay | Mouse or keyboard punches, visible door and driver pull-out animation for occupied cars, arcade driving, police and arrests, money and pickups, delivery, race and bounty jobs. |
| Residents | Stable profiles, routines, objectives, local perception and browser-local saves. Conversations can relay first-hand hazard warnings through trusted relationships. Tests exercise how those memories affect destination choice and expire. |
| Research | Native Python resident simulation, PettingZoo, parameter-sharing PPO, TensorBoard, checkpoint and resume, JSON actor export, matched evaluation on two layouts and observation ablations. FastAPI provides optional batch inference. A separate 208-episode study investigated assistance under a controlled incident and competing hunger needs. |
| Inspector | Resident selection and follow camera, activity and memory history, controller and action labels, probability bars, batch timing and controlled observation perturbations. |

## Desktop acceptance

The browser-control host was unavailable. HTTP delivery and the automated client integration were verified. A desktop play session and visual inspection remain open.

1. At `http://localhost:5173/`, click **Hit the streets** and orbit continuously without holding a mouse button. Try standing still, turning while holding W, moving in each direction, and sprinting.
2. Walk near walls and awnings, then turn the camera in both directions. Check wall clearance, follow smoothness and recapture after **Escape** and a window switch. Try separate mouse-axis sensitivity, inverted Y and zoom.
3. Use **G** near an occupied car and watch its seated driver move through the open door. Test braking, reversing and orbiting while driving, then exit. On foot, trade punches with an officer and check that cuffs follow at least three landed hits and a lead in that exchange. Smoke-test a greeting, cash and a job marker.
4. Press **I** to open the inspector, **J/K** to select a resident and **V** to follow. Try **Compare PPO and rules** in the pause menu. Revisit a resident after a reload to check persistence.
5. Record FPS and draw calls at the same town location, graphics preset, population and car count before and after a change. The HUD averages whole-frame draw counts across rendering passes. Browser rendering performance has now been measured in the embedded pane (AI_RESEARCH.md, "Browser performance"); a full-screen run in a normal browser tab is still open.

The headless task uses simplified navigation motion and scheduled local disturbances. The live town adds Three.js movement and collision, player encounters, traffic, and specialised police and mission behaviour. Model quality and measured limitations are documented in [AI_RESEARCH.md](AI_RESEARCH.md).

## Original brief acceptance

The audit, controls, persistence, native PPO pipeline, browser inference, inspector and scientific comparisons have automated or headless evidence. The desktop control and rendering criteria still require the checks above. The cooperation benchmarks show limited learned helping, and hiding the nearby-need feature produced identical measured outcomes for the curriculum policy. Optional LLM and image-based perception features remain outside the core build.
