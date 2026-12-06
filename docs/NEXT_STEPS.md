# What is left (handover, 6 December 2026)

A complete list of open work, in priority order, for whoever picks the project up next.
`PROJECT_STATUS.md` stays the authoritative record of what is done; update it as items land.

## Ground rules from the brief (still in force)

- Zero cost and local: no paid APIs, no cloud inference. Ollama (`qwen2.5:1.5b`) is the LLM.
- Never fabricate results. Pre-register hypotheses in `docs/HYPOTHESES_V2.md` before an
  evaluation; report negative results; use held-out seeds/layouts and paired tests (bootstrap CI,
  sign-flip permutation p), as in `evaluation/evaluate_curriculum.py`.
- Ask the owner before pushing, before downloading models or assets, and before launching long
  training runs. Check and record the licence of every new asset in `ASSET_LICENSES.md`.
- Python and the browser must agree: any new observation feature or world rule goes into both,
  with a shared fixture test (see `tests/fixtures/social_fixture.json`, checked by `frontend/tests/social.test.js`).
- New observation features are appended (schemas only grow), so older actors keep loading.

## State of the repository

- Branch `feature/community-intelligence`, also fast-forwarded to `main` at `40199b7`.
- Uncommitted edits in `frontend/src/traffic/driving.js` (one hunk in `updateTakeover`),
  `frontend/src/characters/people.js` and `frontend/tests/controls.test.js` belong to an
  unfinished car-takeover animation change by someone else. They were deliberately left out of
  recent commits. Finish or discard them on purpose.
- Run: `npm --prefix frontend run dev` (http://localhost:5173), `npm test --prefix frontend`,
  `.venv/Scripts/python -m pytest`, `npm run build --prefix frontend`.

## 1. Owner's direction: learned behaviour instead of hand-written social rules

The owner wants residents to *learn* social and family behaviour, not follow scripts. Today:

| Behaviour | Now | Where |
|---|---|---|
| Moment-to-moment activity (eat, work, rest, socialise, help...) | Learned (shared MAPPO actor, schema 3/4) | `training/`, `residentPolicy.js` |
| Asking out, accepting, moving in, marrying, babies, rows, splits | Rules + seeded randomness | `frontend/src/npc/family.js` |
| Starting an affair, a witness telling, forgiving | Rules + moral weights | `family.js`, `morality.js` |
| School runs, family tea, date nights | Plan slots written by rules, carried out by the learned actor | `family.js applyPlans` |
| Resident conversations | Templates or LLM (validated); effects fixed in code | `conversations.js` |

Plan:
1. **Port the family layer to Python** (`simulation/family.py`), keeping the *world dynamics*
   (how satisfaction responds to time together, conflict, stress; pregnancy timing) as
   environment rules, and turning every *decision* into something an agent chooses. Add a JS↔Python
   parity fixture like the round 8 social fixture.
2. **Schema 5 observation** (append only): partner nearby / distance, partner's believed mood,
   couple satisfaction as the resident perceives it, child needs pick-up / at home alone, crush
   nearby, ex nearby, household obligation due, being asked out. Mirror in
   `environments/social_town.py` and `frontend/src/npc/social.js`.
3. **New actions** (append to `ACTIONS4`): *spend time with partner*, *care for child*,
   *ask out*, *accept / decline*, *keep away from*. Commitments (move in, marry) can be joint
   actions: both partners must choose them within a window.
4. **Rewards from needs, not scripts**: belonging (loneliness), partner satisfaction, child
   wellbeing (a child's needs decay unless cared for), stress from conflict, guilt from broken
   promises (the round 8 appraisal machinery already exists). No reward for "getting married"
   itself; the interesting question is whether stable partnerships emerge.
5. **Train** with the existing from-scratch MAPPO (`training/mappo.py`), BC warm start from the
   current rules (as in round 4), then PPO. Curriculum from `training/curriculum.py`.
6. **Pre-register H22+** before evaluating, for example: learned caregivers do the school run
   at least as often as the rules; masking the family features lowers partner time and child
   wellbeing (ablation); learned residents keep date-night promises more than rules; affairs are
   rarer when guilt is in the reward. Report whatever happens.
7. Replace the rule decisions in `family.js` with the learned actor's outputs; keep the rules as
   the teacher and as the fallback when no model loads (label which is which in the inspector).

Optional, more ambitious: learn pairwise compatibility from interaction outcomes (a small model
predicting conversation tone / friendship change from both residents' traits and history) instead
of the hand-written `attraction()` formula.

## 2. Voice chat with residents (agreed with the owner)

Walk up to a resident, hold a push-to-talk key (**R** is free), speak; they answer in their own
voice from what they actually know.

- Speech to text: Whisper in the browser via transformers.js (Apache-2.0) with
  `Xenova/whisper-tiny.en` (~40 MB) or `whisper-base.en` (~75 MB), MIT weights, run in a Web
  Worker so the frame loop doesn't stall. **Ask the owner before the first download.**
- Reply: Ollama, prompt built from `groundedFacts` (`dialogue.js`), the family layer and
  `conversationFacts` (`conversations.js`), plus the resident's tie with the player. Validate like
  `validateConversation` (no invented people, must answer from known facts or say they don't
  know); fall back to `composeLine`.
- Speech out: `speak()` in `dialogue.js` already picks British, gender-matched voices.
- Evaluate: extend `evaluation/evaluate_dialogue.mjs` with typed player questions (transcription
  accuracy on recorded clips, grounded-answer rate, latency).

## 3. Memory and reflection (Generative-Agents style, LLM)

Each night the LLM turns a resident's episodes (`minds[id].history`) into a few structured,
validated opinions ("thinks Jack is unreliable", ids and a score, not free text) stored as
beliefs; retrieval feeds conversations, voice chat and day plans. Measure: do opinions match the
ground truth of what happened (promises kept/broken, help given)?

## 4. Opening hours

Per kind, UK-style: shops 09:00–17:30, cafés 07:00–16:00, restaurants 12:00–22:00, pubs
11:00–23:00, some places shut on a weekday. Both Python and JS; an observation feature "usual
place open now" (append to the schema) so the policy learns hours rather than being told; signs
and lights on buildings; residents plan around them; the LLM planner gets the hours.

## 5. Enterable buildings

Every building enterable: on entry, load a procedural interior for its kind (shop with shelves
and a till, café/restaurant tables, pub bar, home rooms, office desks) as an instanced room, with
the residents who are `indoors` at that place shown inside. Keep it cheap (one interior at a
time). Doors, a fade, and the camera handled indoors.

## 6. Children as visible people

Rocketbox (the current avatars) has adults only. Find free child avatars under a licence that
allows redistribution (CC0/CC-BY/MIT), check it, record it in `ASSET_LICENSES.md`, then make
children walking agents with a school routine (they exist today only as data in `family.js`).

## 7. A British-looking town (owner's decision first)

The town is 1980s-Miami style (palms, pastel facades, Miami-sounding names). A UK look means new
place names, terraced houses, a pub, a chippy, a corner shop, no palms. It changes the shared
layout (`scripts/export_city`), so Python tests and fixtures need regenerating.

## 8. Smaller open items

- Car damage is tracked (`car.damage`) but not shown: add bonnet smoke / dents.
- Residents still never drive: the fleet API (`fleet.js`: `claimVehicle`, `parkVehicle`) is
  ready for a walk-or-drive choice.
- Nobody has played the new crash effects, camera auto-follow, families or voices at the
  keyboard; tune from a real session (`thirdPersonCamera.js` FOLLOW_AFTER / FOLLOW_RATE).
- Check the GitHub Pages deploy of `main` actually ran.
- A full-screen FPS benchmark in a normal browser tab (current numbers are from an embedded pane).
- The 1.5B model's conversations pass the validator 65% of the time
  (`experiments/conversation_evaluation.json`); a larger local model or few-shot examples could
  raise that. Measure, don't assume.
