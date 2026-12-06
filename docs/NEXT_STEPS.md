# What is left (handover, 6 December 2026)

A complete list of open work, in priority order, for whoever picks the project up next.
`PROJECT_STATUS.md` stays the authoritative record of what is done; update it as items land.

## Resident decision audit, 6 December 2026

**WORLD RULE** means a starting condition, constraint, observation or consequence that applies
regardless of the controller. **DECISION RULE** means code selects an intention, target, time,
reply or continuation on a resident's behalf. A validator may reject an impossible choice.
It must not substitute a scripted intention. If no eligible model can decide, leave the choice
pending. The requirements here supersede the earlier proposal to ship rule teachers or
procedural choices as fallbacks. Historical baselines may be reproduced in research.

| Classification | Where | Behaviour |
|---|---|---|
| WORLD RULE | `family.js` / `simulation/family.py`: `makePerson`, `formHouseholds`, `compatible` | Seeded ages, names, orientation and pre-existing households can initialise a world. Orientation and consent constrain who can enter a relationship. Starting households must not stand in for relationships formed during the episode. |
| DECISION RULE | Same files: `attraction`, `fit`; `FamilyDecisions.crush` / `crush`; `RelationshipChoices.affair_match` | The chemistry, age and temperament formula drives crush growth, partner rankings and eligibility cutoffs. Age and compatibility constraints can remain, and attraction scores may be observations. Choosing a person and assigning how strongly to pursue them belong to a model. |
| WORLD RULE | `family.js` / `family.py`: `pair`, `moveTo` / `move_to`, `setStatus` / `set_status`, `breakUp` / `break_up`, `update` / `advance` | Apply accepted commitments, household membership, changing satisfaction, fatigue, conflict, scheduled birth or adoption completion, and the effects of a split. Enforce mutual consent and expiry. |
| DECISION RULE | Same files: `moveIn`, `freeHome`, `set_status`, `breakUp` / `break_up`, `wedding` | Code picks who moves where, the new household after a split, surname changes and which friends are invited. Choosing a household or guests is separate from checking that there is space. |
| DECISION RULE | `family.js`: `hourly`, `askOut`, `stage`, `maybeAffair`, `watchAffairs`, `discover`, `births` | Automatic asking and replying, progressing commitments, arguing or leaving, starting an affair, informing the betrayed partner, forgiving or splitting, pairing after discovery, and electing to start a pregnancy or adoption. Legacy browser path. |
| WORLD RULE | `family.js` / `family_choices.py`: `watchAffairs` / `advance`, `discover`; `familyDecisions.js` / `family_decisions.py`: `pickupDue`, `atPlace`, partner observation | Sight and location determine which encounters a resident can know about. Observing can affect beliefs and feelings. Passing on the information, forgiving, and acting on it remain choices. The school timetable, arrival, and whether care reaches a child are environmental facts. |
| DECISION RULE | `family.js` / `family.py`: `applyPlans` / `apply_plans`, `secretMeeting` | Injects school runs, picks which adult is responsible, sets family tea and date nights, assigns meeting locations and creates promises. A timetable or due obligation is world state. A resident must still decide whether, when and where to go, and whether to accept an invitation. |
| DECISION RULE | `familyDecisions.js` / `family_decisions.py`: `teacher`, `assign`, `careTarget` / `care_target`; `family_choices.py`: `teacher`, `choose` | Teacher thresholds select family actions. After a learned high-level action, code still selects a specific target or venue for childcare, an invitation, partner time, avoiding an ex or a secret meeting. Those selections need explicit model outputs. |
| DECISION RULE | `residentDirector.js` / `environments/social_town.py`, `resident_town.py`; `society.js` / `residents.py`: `ruleWithReason` / `rule`; `social.js` / `social.py`: `socialRuleWithReason` / `social_rule` | Missing-model fallback, alternating learned/rule seats, rules-only/legacy mode, teacher decisions and urgent thresholds choose whether to eat, rest, help, avoid, work, socialise, shop or continue. Keep historical experiment controls outside the final game path. |
| DECISION RULE | `society.js` / `residents.py`: `assign`, `target`, meal and alternative ranking; `social.js` / `social.py`: `assign`, `checkTarget` / `check_target` | Chooses which person, meal, work location, shop or park to visit and when to replan. Needs and availability can inform the model. Commitment bookkeeping cannot refuse a valid change of mind on the resident's behalf. |
| WORLD RULE | `society.js` / `residents.py`: `senses` / `perceive`, `observe`, `noticeClosures` / `notice_closures`, `advance` / `activity_effects`; `openingHours.js` / `opening_hours.py`; navigation and motion modules | Clock, advertised hours, perception, pathfinding to an already-chosen goal, movement, hunger, fatigue, earned progress and physical effects. Computing possible destinations is safe when the model selects among them. |
| DECISION RULE | `plans.js` / `simulation/plans.py`: `proceduralPlan` / `procedural_plan`, `reconcile`, `partnerFor` / `partner_for`; planner and `commitToPlans` / `commit_to_plans` | Procedural agendas and chosen invitees, automatic reciprocation, assuming a meeting is agreed, and the local LLM fallback. Keep grounded plan proposals and validation. Every affected resident chooses whether to commit. |
| DECISION RULE | `conversations.js`: `update`, `start`, `tone`, template utterances; `dialogue.js`: `composeLine`; `playerQuestions.js`: keyword answer and greeting fallback | Code selects who talks, whether to join, topic, tone, words and facts to divulge. Validated local model output may choose them. Evidence lookup, line playback, and consequences after a chosen utterance are world rules. A UI message when the model is unavailable is not a resident reply. |
| DECISION RULE | `society.js` / `residents.py`: `shareWarning` / `share_warning`, `shareClosure` / `share_closure`, `interact`; `social.js` / `social.py`: `decide`, `callOut` / `call_out`, `askForHelp` / `ask_for_help`, `chat`, `gossip`, `apologise`, `keepOrBreakPromises` / `keep_or_break_promises` | Automatically selects warning recipients, asking for help, what to reveal, apologising and cancelling meetings. Hand-written moral option scores in `morality.js` / `morality.py` decide several of these. Retain actual health restored, appraisals, reliability and whether an attended meeting kept a promise. |
| DECISION RULE | `socialEvents.js` / `social_events.py`; gathering handling in `townEvents.js` / `events.py` | Host selection, invitations, attendance decisions, spreading the invitation, and keeping, handing in or returning found property. Event occurrence, illness, shifts moving, lost objects and invitations reaching a listener are environmental. |
| DECISION RULE | `wanderers.js`: `goSomewhere`, `think`, `takeHit`, `witness`, `arrive`, `pairUp`, `greeting`; `combat/rules.js`; `driving.js`: reaction on release | Scripted wandering and stopping, going indoors or to a bench, starting chats, choosing to flee, confront, report or fight after a hit or vehicle takeover. Keep animation, injury, knockdown, hand contact and physics. |
| DECISION RULE | `traffic/residentTrips.js` / `simulation/travel.py`: `shouldDrive` / `should_drive`, `start`; `childWalkers.js`: `childDestination` | Travel time estimates are observations. Driving versus walking, choosing a car/slot, when a child leaves for school and when to head home are choices. Traffic-signal compliance, available slots and rendering the resulting walk are world mechanics. |
| WORLD RULE | `reflection.js`, save and observation modules | Filter established evidence, validate a local model's opinions, maintain bounded histories, decay stale beliefs, persist results. A validated opinion or model-chosen plan can inform a new decision. |
| DECISION RULE | `training/train_family.py`, `train_social.py`, `train_residents.py`, `curriculum.py`, `environments/social_town.py` | Demonstrations, scripted teacher actions and imitation checkpoints shape current training. Preserve the cloned run for comparison. Add pure MAPPO using independently staged environments and no teacher queries. |
| WORLD RULE | `openingHours.*`, `interiors.js`, `collision.js`, `traffic/traffic.js` physics, `world/impacts.js`, police arrest eligibility and scenario initialisation | Hours, collisions, vehicle damage, eligibility, schedules and spaces are constraints. Geometry and rendering implement outcomes without choosing a resident's intention. Specialised actors need separate decisions where they choose a response, e.g. officer dispatch, pursuit and emergency trips. |

The table records the initial audit. The live controller now pauses when a model is missing,
speaking requires a local model, and the live planner no longer generates procedural agendas
or writes automatic commitments for other residents. Automatic romance decisions and the
rule-selected car-trip entry point are disconnected from the live director. The older Python
and browser rules remain available to reproduce the previous studies. Targets within
high-level actions were subsequently implemented in the experimental schema 7 path. Python and
the browser share an action catalogue and a fixture that selects the second available meal
destination. The catalogue describes up to three feasible targets per action, and the actor
chooses among them. Legacy actors still use their original target assignment. Schema 7 pauses
the scripted hosting, gathering and lost-property choices. Household moves, detailed commitments,
some conversational disclosures, combat reactions, transport mode and children’s own travel
decisions still need model outputs. Schema 8 adds model-selected invitations and
join or decline choices, along with venue closing behaviour and target context.
Its training and held-out evaluations are prepared. See [project status](../PROJECT_STATUS.md)
for the live default and [community experiment](COMMUNITY_EXPERIMENT.md) for the next study.

## Ground rules from the brief (still in force)

- Zero cost and local: no paid APIs, no cloud inference. Ollama (`qwen2.5:1.5b`) is the LLM.
- Never fabricate results. Pre-register hypotheses in `docs/HYPOTHESES_V2.md` before an
  evaluation; report negative results; use held-out seeds/layouts and paired tests (bootstrap CI,
  sign-flip permutation p), as in `evaluation/evaluate_curriculum.py`.
- Ask the owner before committing, pushing, downloading models or assets, or launching long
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
7. Replace the rule decisions in `family.js` with learned or local-model decisions.
   Keep historical rule actors for reproducing the earlier experiments. In the live game,
   show when a model is unavailable and leave its decisions pending.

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
