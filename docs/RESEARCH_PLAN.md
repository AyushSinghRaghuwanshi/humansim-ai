# Research Plan

Status: **pre-registration draft**, written before any training. Hypotheses, metrics and
comparisons are fixed here so results cannot be cherry-picked afterwards. Any later change is
recorded in `DECISIONS.md` with its reason.

## 1. Research question

Can a single parameter-shared PPO policy, conditioned on each agent's personality, needs,
emotional state, memory and social context, produce NPC behaviour that is (a) at least as
effective at meeting individual needs as a hand-tuned utility AI, (b) measurably more diverse
across personalities, and (c) more appropriate in response to unexpected events — and does it
generalise to unseen layouts and personalities?

## 2. Hypotheses

* **H1 (competence):** Model C reaches need-satisfaction and goal-completion within 10 % of, or
  above, the rule-based baseline (Model A) on the training layouts.
* **H2 (diversity):** Under identical scenarios, Model C shows higher between-personality
  behavioural divergence (Jensen–Shannon divergence of action distributions conditioned on
  trait bins) than Model B, while within-personality variance stays bounded.
* **H3 (event response):** Model C produces more context-appropriate responses to disruptions
  (helping, avoiding, investigating) than Models A and B, measured by scenario-specific success
  criteria defined before evaluation.
* **H4 (generalisation):** Performance drop of Model C on held-out city seeds and held-out
  personality vectors is smaller than Model B's.
* **H5 (ablation):** Removing memory, personality, emotion or social inputs each reduces the
  metric that input is meant to support (e.g. no memory ⇒ no avoidance of a location associated
  with a negative event).

Null results and cases where the baseline wins will be reported and analysed.

## 3. Controllers compared

| Model | Description | Inputs |
|---|---|---|
| A | Rule-based utility AI (scored needs + schedule + simple event rules) | full state |
| B | PPO, shared policy, basic observations | needs, time, distances to destinations, local events |
| C | PPO, shared policy, personality-conditioned | B + personality, emotions, memory summary, social context |

Same action space, same simulator, same evaluation scenarios and seeds, and matched
environment-step budgets for B and C.

## 4. Environment sketch (to be validated in Phase 4)

* **Agent step:** one high-level decision every 0.5–1 s of simulated time; the action runs
  until finished, interrupted, or re-evaluated (semi-MDP; tracked with a duration feature).
* **Action space (Discrete, ~12):** continue, go_home, go_work, seek_food, rest, socialise,
  visit_park, explore, help_other, avoid_area, investigate_event, share_information.
  Invalid actions masked out (or penalised if masking is not supported by the chosen SB3 setup;
  decided and documented in Phase 4).
* **Observation (Box, ~100 floats, normalised):** personality (8), physical state (5),
  emotions (8), time encoding (sin/cos), current activity one-hot, top-k perceived agents (relation
  features, distress flag, distance/bearing), perceived events (type, distance, age), destination
  distances by type, memory summary (place valence for known places, recent-event features),
  relationship summary. **Only perceived information** — tests assert no global leakage.
* **Reward (per agent):** weighted sum of need-satisfaction deltas, schedule adherence (work
  during work hours), safety (exposure to perceived danger), social terms (interaction with
  friends, helping when distressed others are perceived), small time/travel cost. Personality
  traits scale the weights (e.g. sociability scales social reward). All weights in config and
  every term logged separately for reward-hacking analysis.

## 5. Curriculum

1. Needs + navigation, 1 agent · 2. Daily schedule · 3. Social interactions (2–6 agents) ·
4. Disruptions (events) · 5. Cooperation / conflicting goals (10–20 agents) ·
6. Generalisation: held-out city seeds (`CityConfig(seed=…)`) and personalities.

## 6. Metrics (definitions finalised in Phase 4)

Episode return (and per-term breakdown) · need satisfaction (time-average of needs within
healthy band) · goal completion (scheduled activities completed / scheduled) · behavioural
diversity (action-distribution entropy, JS divergence between trait bins, route diversity) ·
event response success · social cooperation (help actions given perceived distress) ·
navigation efficiency (path length / shortest path) · decision latency (ms per batch) ·
CPU/RAM · client FPS · population scalability (sim ticks/s vs N agents).

Each reported with mean ± std (or 95 % bootstrap CI) over ≥ 5 seeds.

## 7. Explainability

Action probabilities and value estimates from the actual policy; feature-group occlusion
(zero/mean-replace a group, measure KL of the action distribution); counterfactual personality
sweeps; memory attribution (with/without a remembered event). Natural-language explanations are
always labelled as interpretation and generated from these measurements, never from an LLM's guess.

## 8. Honesty rules

No fabricated numbers, screenshots or models. Scripted, stochastic and learned behaviour are
labelled distinctly in documentation and in the dashboard. "Emergent" is only claimed for
patterns observed in logged experiments and not directly scripted.
