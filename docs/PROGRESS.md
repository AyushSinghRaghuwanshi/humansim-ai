# Progress

Read this first when resuming in a new conversation, then `DECISIONS.md`.

## Update, 2026-12-05 (final pass): bigger town, crowds, police, money and jobs

* Town: 400 m square, 5×5 roads, 162 buildings, two parks, Bayside Police Station
  (`python -m scripts.export_city`; Python layout tests updated and passing). (D-018)
* Crowd: 70 townsfolk by default (`?npcs=` up to 120), kept near you; 7 more Rocketbox
  outfits (office, delivery, construction, 3 police). Measured in the browser pane: 21
  people within 30 m and 60 FPS (16.6 ms, the screen's refresh limit) with 78 people and
  22 cars on medium.
* Police: 8 officers on patrol; chase, handcuffs, station, fine. Checked in the pane: punched
  someone 10 m from an officer, the chase started, the officer grabbed the player in about
  2.5 s, and the player ended up at the station fined $50 with no stars. (D-019)
* Money: counter under the stars; knocked-out people drop their cash (checked: $18 dropped
  and collected). Jobs at pink markers, all three checked passing in the pane: delivery
  +$133, race +$323, bounty +$250.
* Camera: no click needed; the cursor turns the view, the screen edge keeps it turning, and
  C looks behind (checked with synthetic mouse events).
* Light: softer daylight; working street lights at night. (D-020)
* Tests: 9/9 JS (4 new money tests), Python layout tests pass, production build succeeds.
* Not done: police cars (officers are on foot only); jobs are scripted and simple; the race
  wasn't driven by hand end to end (checkpoints were checked by moving the car).

## Update, 2026-12-05 (late night): driving, realistic people, realistic visuals

* Drive any car: walk up, press G (get out with G). W/S throttle and brake/reverse, A/D
  steer, Space handbrake, speedometer under the stars. Taking an occupied car throws the
  driver out; they fight or run, and it raises your wanted level. Run people over above
  about 11 km/h. Parked cars rejoin traffic after 25 s when you're far away. (D-016)
* People are now realistic Microsoft Rocketbox characters (MIT) with motion-captured idle,
  walk, run, sit, talk and cheer; punches, flinches and falls are posed in code. Shift runs
  (player about 4.6 m/s, walking about 2.3 m/s measured). (D-015)
* Photo-textured asphalt and paving (Poly Haven CC0), sky lighting via an environment map,
  night glow on lamps and headlights, exposure 0.85. (D-017)
* Fixed: the picture was washed out white because the glow pass caught the bright sky.
* Checked in the browser pane (2026-12-05): getting in and out, driver ejection and
  dialogue, speedometer, running, a punch landing (health bar, shout, one star), day and
  night views, all 36 FBX files valid. Tests 5/5 pass; production build succeeds.
* Measured in the in-app browser pane, medium preset: about 78 FPS (12.8 ms) with 20 people
  and 10 cars, 83 to 97 FPS with 12 people. That's down from about 142 FPS with the old
  low-poly people. Not yet measured in a normal browser window.
* Next: slim the 37 MB of clips; tune the procedural punch pose; bench seat height check.

## Update, 2026-12-05 (night): traffic, routines, fairer fights

* Fix: people no longer seem to attack out of nowhere. A plain click doesn't punch any more
  (F, or hold right mouse and click); only the person you hit fights back; victims shout
  (D-013). Unit test enforces "bystanders never fight".
* Cars: 10 by default (`?cars=`), right-hand traffic, turning, U-turns at the edge, queueing,
  one car per junction at a time, stop for pedestrians and the player, horn if you block
  them, headlights at night, shown on the minimap. Two draw calls in total.
* Daily routines: people go into shops, offices and homes for a while, sit on park benches,
  chat in pairs, and mostly head home between 22:00 and 06:00.
* Measured (751×622 pane, Intel iGPU, medium, 20 people + 10 cars): 142–144 FPS, ~310–330
  draw calls. In a 34 s check every car kept moving (no gridlock).

## Update, 2026-12-05 (evening): fighting and the neon HUD

* Melee combat: punch with click or F (auto-aims at the nearest person in front), health
  for everyone, knockouts (12 s, then they get up), the player can be knocked out and
  respawns at the café. A 0–5 star heat level rises with violence and cools after 20 s.
* Townsfolk react by bravery and your heat: victims fight back or run; bystanders within
  22 m run, stand and watch, or join in. They remember being hit and say so when you talk
  to them. All hand-written rules (labelled "scripted for now"); D-012 explains why it
  feeds the research.
* New HUD in an original 80s-Miami style: synthwave title screen, outlined clock, health
  bar, stars, round minimap that turns with the camera (people shown by state), district
  names, subtitle dialogue, knocked-out screen, red hurt flash. OFL fonts via npm.
* Synthesised punch sounds (Web Audio, no files).
* Client unit tests for the combat rules (`npm test`, 5 passing); added to CI.
* Measured in the 751×622 pane, Intel iGPU, medium, 30 people: 140–143 FPS calm and
  138–142 during a fight (144 Hz cap), ~430 draw calls.
* Known gaps: the pack has no run or fall clip (running is a fast walk; falling is a code
  topple), no police yet, the camera pulls in tight under shop awnings.

## Update, 2026-12-05 (later the same day)

* Town is now ~50 buildings lining every street (was 18 on lawns). Buildings are merged per
  material and signs use one atlas.
* (Superseded by D-015, now Rocketbox) Characters were rigged, animated people (19 CC0 outfits by Quaternius), repainted per
  person, with adult proportions. The procedural figure is gone.
* All code comments rewritten in plain language.
* Measured in the 751×622 browser pane on the Intel iGPU, after warm-up: medium/12 NPCs
  144 FPS (222 draws), medium/30 135 FPS (440 draws), high/30 86–100 FPS, low/12 144 FPS.
  Very first frames after the pane is shown run at ~30 FPS.
* Still to do: Python NPC simulation (next), real run animation, ambient audio, interiors.

## Status earlier on 2026-12-05

**Phase 1 (architecture & feasibility): done.**
**Phase 2 (playable 3D vertical slice): playable; asset upgrade pending.**

### Done

* Hardware measured; feasibility assessed (`docs/ARCHITECTURE.md`).
* Stack installed and verified on this laptop (`python -m scripts.check_stack`).
* Repository structure, pinned `pyproject.toml`, full `requirements-lock.txt`, `.gitignore`,
  GitHub Actions CI (pytest on Windows + Ubuntu, layout drift check, frontend build),
  Windows setup script.
* Research plan with pre-registered hypotheses H1–H5 (`docs/RESEARCH_PLAN.md`).
* `simulation/city`: seeded city generator (240 m × 240 m, 18 buildings, park, 300+ props),
  pedestrian nav graph (368 nodes / 419 edges, A*), Pydantic schema, JSON export.
* 3D client (Three.js 0.187, Vite 8): textured art-deco buildings with shopfronts, awnings,
  lit signs; roads with markings and zebra crossings; raised sidewalks with curbs; lawns, park
  with plaza and benches; instanced palms, trees, bushes, streetlights; beach and ocean;
  physically based sky, moving sun with shadows, day-night cycle with lit windows, light pools
  and stars; procedural animated humanoid player (idle/walk/run/talk blending); smooth
  third-person camera with wall avoidance (pointer lock or drag-look fallback); collision
  (spatial grid, AABB + circles, curb steps); 3 placeholder NPCs walking the nav graph (A*),
  pausing at destinations, giving way, talking when you press E; HUD with clock, FPS, draw
  calls; quality presets low/medium/high; adjustable NPC count.

### Measured results (real, 2026-12-05)

| Check | Result |
|---|---|
| `pytest` | 44 passed (layout invariants across 5 seeds, nav connectivity, reachability, JSON round-trip) |
| `npm run build` | succeeds (609 kB JS, 157 kB gzip; mostly three.js) |
| PettingZoo `parallel_api_test` | passed (Gymnasium 1.4.0, PettingZoo 1.28.0) |
| SB3 PPO probe (CartPole, 2×64, CPU) | ≈1,240 env-steps/s incl. updates — an upper bound, not a city-sim number |
| Batched policy inference, 30 agents | 0.29 ms per batch |
| Client FPS, 751×622 pane, **Intel UHD iGPU** (browser did not use the RTX 2050) | low/3 NPCs 144 · medium/3 144 · high/3 141 · medium/30 144 · high/30 143 FPS (144 Hz vsync cap). Draw calls 50 / 223 / 219 / 386 / 388. Startup frame ≈30 FPS during shader compilation. |

Limitations of the FPS numbers: small viewport, vsync-capped (so true headroom unknown), one
viewpoint, integrated GPU. **Still to measure:** full-screen 1080p, worst-case viewpoints, and
with the browser assigned to the RTX 2050 (Windows Settings › Display › Graphics).

### Known issues / next steps

1. **Characters are procedural placeholders** (D-007). Next: download CC0 rigged humanoids +
   animation clips (Quaternius / Kenney), verify licences, record in `ASSET_LICENSES.md`,
   convert if needed, swap into `characters/` with `AnimationMixer`. Needs user OK for downloads.
2. ~20 draw calls per character → characters must be skinned single meshes before 30+ NPCs.
3. No ambient audio yet (needs licensed CC0 sounds).
4. No building interiors yet; entrances are destination zones only.
5. NPCs are scripted wanderers. **Phase 3** replaces them: Python NPC state (identity,
   personality, needs, emotions, memory, relationships), perception, rule-based baseline
   (Model A), FastAPI WebSocket server streaming snapshots to the client.

## Phase checklist

- [x] Phase 1 — Architecture & feasibility
- [~] Phase 2 — Playable vertical slice (playable; real character models + audio outstanding)
- [ ] Phase 3 — Autonomous simulation (Python) + rule-based baseline + WebSocket link
- [ ] Phase 4 — Gymnasium/PettingZoo env, rewards, first PPO
- [ ] Phase 5 — Shared-policy multi-agent, personality, memory
- [ ] Phase 6 — Integration, dashboard, persistence
- [ ] Phase 7 — Experiments, ablations, benchmarks
- [ ] Phase 8 — Optional (local LLM dialogue, image perception)
- [ ] Phase 9 — Portfolio release
