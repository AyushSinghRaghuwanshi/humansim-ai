# CV bullets and interview notes

Every number here comes from a file in `experiments/` or a section of
[AI_RESEARCH.md](../AI_RESEARCH.md). Negative results are included on purpose: they are what make
the positive ones credible.

## CV bullets (pick 3–5)

- **Multi-agent RL in a browser game.** Built HumanSim AI, a Three.js town whose residents are
  driven by a parameter-sharing PPO policy (PettingZoo + PyTorch), trained headless in Python and
  run live in JavaScript. Browser and PyTorch outputs agree to within 1e-6. A 70-resident batch
  infers in under 1 ms.
- **Memory-dependent decisions.** Designed a café-closure task where closures can only be known
  through first-hand or reported memories. The memory-aware policy made 57% fewer wasted trips
  than an identical policy trained without memory features (65% on an unseen town), and masking
  memory at test time removed most of the benefit (p ≤ 0.023, paired bootstrap).
- **Reward engineering and debugging.**
  - Found and fixed a reward exploit: PPO stayed home and starved for a better scalar return.
  - Found and fixed a memory-free shortcut: closures only hit usual cafés, and eating was free.
  - Diagnosed that PPO could not discover working or socialising. A behaviour-cloning warm start
    fixed it: 0 to 0.99 of a work shift completed.
- **LLM planning, RL execution.** A local LLM (Qwen 2.5 1.5B, Ollama) writes residents' day
  plans behind a validator with a procedural fallback. 86.5% of its plans are usable, and it
  invents 0.07 people per plan. The RL policy follows these plans though it never saw LLM plans
  in training (p = 0.007).
- **Learned traffic control.** Trained a PPO traffic-signal controller with a behaviour-cloning
  start and a safety layer outside the policy:
  - 46% less delay than fixed timers (p = 0.0001);
  - on a par with a max-pressure baseline;
  - transfers unchanged into the game, with zero red-light entries.
- **Multi-agent coordination.** A coordinated police dispatch planner (k-medoids patrol zones
  plus exact assignment) answers incidents 76 s faster than a nearest-officer rule under heavy
  load, and handles 33 points more of them within 4 minutes (20 paired seeds, p = 0.0001).
- **Evaluation discipline.** Seven rounds with pre-registered hypotheses, held-out layouts and
  seeds, paired bootstrap CIs, permutation tests and effect sizes. Null results are reported as
  such, including MAPPO vs IPPO (no significant difference) and learned helping (did not emerge).
- **Conversation quality.** Built a reproducible 48-scenario benchmark with automatic scoring.
  It showed the 1.5B model dropped the key fact from 83% of its replies. A grounding check in
  the validator raised grounded replies from 18% to 95% of what players see.

## Interview notes

**Why reinforcement learning?** The residents' trade-offs (hunger vs work vs company vs
avoiding shut cafés) are hard to hand-tune, and the rules have measurable weaknesses: they
reach more places but leave residents hungrier (round 1). RL optimises the trade-off against
a stated reward. Rules stay where they are better or safer: the traffic safety layer, the
plan layer's commitments, and the fallback when no model loads.

**Why PPO?** It is stable with discrete actions and shared parameters, and it works with a
small MLP that can be exported to JSON for the browser. Its clipping matters for fine-tuning
a cloned policy: the conservative from-scratch PPO (low learning rate, critic-only first
update) kept the imitated behaviour that an SB3 fine-tune destroyed (round 5).

**Parameter sharing.** One actor network serves every resident. Each resident sees its own
observation (66 features: personality, needs, emotions, social context, memory, time,
distances, day plan) and gets its own reward. Personality enters as input features, so one
network produces different behaviour per resident.

**The multi-agent environment.** A PettingZoo ParallelEnv: all residents act every 4
simulated minutes. Perception has a range, a field of view and building occlusion. Routing
uses the game's own walking graph. The same town JSON and observation schema are used in
Python and JavaScript, and shared fixtures test that both sides compute identical plans.

**Observations and rewards.** Observations are normalised to [0, 1] and versioned (schema 3);
older actors still load because schemas only append. The reward combines need reduction, a
continuing cost for unmet needs, work progress, social contact, plan adherence and meetups,
minus travel, hazards and wasted trips. Each revision is numbered (now 9) and documented.

**How reward exploits were found.** By comparing final health and hunger rather than return,
and by reading action distributions. A higher return with zero health exposed the "stay home"
exploit. An action mix of "always eat elsewhere" exposed the closure shortcut.

**How memory and personality affect decisions.** Through measured ablations, not stories:
- masking the memory features at test time increases wasted trips (round 2);
- personality rewards produce small but significant trait–outcome correlations (round 4);
- the in-game inspector shows live counterfactuals, setting a feature group to neutral or
  sweeping one input, and says when an input has no measurable effect.

**How cooperation is evaluated.** With matched incident scenarios and counts of helping, and
with informing as an explicit action. The honest result: learned helping did not emerge.
- In round 2, the chance to inform came up in only 1.4% of resident-days.
- In round 7, residents taken ill were helped 27% of the time under the rules, but almost
  never under the learned policies.
- The coordination study that did succeed is the police dispatcher, which is planning rather
  than learning.

**Python models running in JavaScript.** The actor is exported as JSON, with layer weights,
the feature and action names, the schema version and a reference input/output pair. The
browser checks the schema and recomputes the reference output: the parity test requires
agreement within 1e-6. Inference is plain JavaScript (a 2×32 MLP), with no ML runtime.

**Training/deployment consistency.**
- Schema version and reward revision are embedded in the model, and the game refuses a
  mismatched current-schema model.
- Shared fixtures (plans) are generated in Python and checked in JavaScript.
- The same town file serves both sides.
- The signal controller is benchmarked inside the game's own traffic code headless.

**Why some features stay rule-based.**
- Safety: amber, all-red and minimum-green timings for traffic lights.
- Commitments: finishing a meal once started.
- Rarely triggered behaviours where RL had too little signal: informing.
- Rain responses, which are presentation.
Every part of the inspector is labelled learned, rules, procedural or LLM.

**Running on a laptop.** CPU-only PyTorch and small MLPs. A resident training run takes about
2–5 minutes; the 6–9-run studies run in parallel processes. Inference costs well under a
millisecond per frame. The LLM is optional, off the main loop, queued one request at a time,
cached, and has a fallback.

**What failed and what was learned.**
- Personality rewards alone changed nothing for three rounds. The diagnosis was exploration;
  imitation fixed it.
- The SB3 fine-tune erased the imitated plan-following.
- A centralised critic (MAPPO) did not beat independent critics (IPPO).
- Curriculum and domain randomisation gave only tiny gains, because the fixed-layout policy
  already generalised.
- The 1.5B LLM's raw dialogue was mostly ungrounded.
- In-game LLM calls silently failed in real browsers because of an unbound `fetch`; the mocked
  tests had hidden it.
