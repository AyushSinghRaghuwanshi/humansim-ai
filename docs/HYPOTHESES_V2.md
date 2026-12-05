# Round 2 hypotheses (written before the held-out evaluation)

Written on 5 December 2026, after the closure mechanics were built and smoke-tested with the
hand-written rules, and before any round-2 policy was evaluated on the held-out seeds below.

Held-out evaluation: 12 paired episodes per layout (seeds 9001–9012), on the training layout
and on an unseen generated layout (city seed 42). Training used other seeds. Each episode is
12 residents for one simulated day (360 decisions). The episode, not the resident, is the unit
of analysis, because residents in one town are not independent.

- **H1 (RQ3, memory).** PPO trained with the memory features gets fewer wasted trips to shut
  cafés and a higher mean return than the same PPO trained with those features masked.
- **H2 (RQ3, ablation).** Masking memory at test time on the memory-trained policy raises
  wasted trips. If it does not, the policy is not using memory, and we report that.
- **H3 (RQ4, cooperation).** A mixed reward (half own, half town mean) makes the deliberate
  Inform action more frequent and more often useful than the individual reward does. This
  comparison holds training budget and architecture fixed.
- **H4 (RQ6, generalisation).** The H1 ordering holds on the unseen layout.

We test paired differences with a bootstrap 95% confidence interval and a sign-flip
permutation test over episodes. We report Cohen's dz. No correction for multiple comparisons
is planned, so the four hypotheses are reported separately and read as exploratory.

## Revision after the first evaluation (documented deviation)

The first evaluation (seeds 9001–9012, kept in `experiments/v2a_evaluation.json`) did not support
H1–H3. Its action mix showed why. Closures always hit some resident's usual café, so PPO learned
a shortcut that needs no memory: eat somewhere other than the usual café (Eat elsewhere 15% of
decisions, Eat 3%). Eating was also free, so PPO ate about 15 times a day. That is a flaw in the
task, not evidence about memory.

Reward revision 5 changes three things and nothing else:
- closures are drawn uniformly from all 31 cafés;
- each meal costs 0.05;
- a wasted trip costs 0.1.

H1–H4 are unchanged. The revised policies are evaluated on fresh held-out seeds 9101–9112, which
were not used in the first round. Both rounds are reported.
