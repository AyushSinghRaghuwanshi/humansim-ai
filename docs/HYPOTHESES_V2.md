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

## Round 3: personality-conditioned rewards (written before training)

Reward revision 6 adds an option to weight each resident's rewards by their own personality:
- social contact by extraversion (×0.4 to ×2.0);
- work progress by conscientiousness (×0.3 to ×1.7);
- a first visit of the day to a place by openness (up to 0.25).

The policy and its observations are unchanged.

- **H5 (RQ5, diversity).** Compared with the shipped round-2 policy, the personality-reward
  policy shows stronger rank correlations, within an episode, between:
  - extraversion and the share of Socialise decisions;
  - conscientiousness and the share of Work decisions;
  - openness and the number of new places visited.

  It also shows higher pairwise Jensen-Shannon divergence between residents' action
  distributions.
- **H6 (no collapse).** Wellbeing does not fall apart. Mean end-of-day hunger stays below the
  hand-written rules' level.

Evaluation uses fresh held-out seeds 9201–9212 on both layouts. The unit of analysis is the
episode, and tests use a paired bootstrap and a sign-flip permutation test.

### Round 3 result and revision (documented deviation)

On seeds 9201–9212, H5 was **not supported**. Personality-weighted rewards did not raise any
pre-registered trait-to-behaviour correlation, and they lowered the divergence between
residents.

An exploratory outcome measure, added afterwards and labelled as such, showed why. Both PPO
versions completed no work and gained no company at all, while the rules completed 0.84 of a
shift and socialised for about 58 minutes. Personality weights cannot scale a behaviour that
never happens.

The likely cause is execution, not reward. Meals and rest are commitments in the plan layer.
Work and socialising were not, so a stochastic policy sampling every 4 minutes almost never
stayed at work long enough to finish.

Revision 7 makes both commitments. A resident at work during their shift stays until the job
is done unless hunger, fatigue or health becomes urgent, and a chat lasts up to 30 minutes.
Both reward settings (shared and personality) are retrained with 3 seeds each and evaluated on
fresh seeds 9301–9312, with H5 and H6 unchanged.

### Round 3b result and revision 8 (second documented deviation)

On seeds 9301–9312, revision 7 changed nothing: PPO still completed no work and gained no
company. A diagnostic found the trained policy gave Work only a 0.15% probability during shift
hours, so it was actively avoiding work, not failing to stay. A controlled check with the rules
confirmed the cause. Under revisions 5–7, the rules scored higher if they never worked (+5.3
return) or never socialised (+4.3). PPO was optimising the reward correctly, and the reward
said that work and company were not worth their cost in hunger and rest.

Revision 8 scales work progress ×10 and company gained ×8, in both modes, keeping the
personality weights. With the same rules check, working is now worth +2.7 (shared rewards) or
+3.0 (personality rewards), and socialising +0.2 or +2.3. Revision 7's commitments stay.

Both settings are retrained (3 seeds each) and evaluated on fresh seeds 9401–9412. H5 and H6
are unchanged. This exceeds the initial two-hour CPU training budget by about 20 CPU-minutes.

## Round 4: imitation warm start (written before training)

Each run first behaviour-clones 131,072 rule decisions, then trains 262,144 PPO samples with
reward revision 8. Shared and personality rewards each get seeds 7, 21 and 43. Evaluation uses
fresh seeds 9601–9612 on both layouts.

- **H7 (exploration).** Warm-started PPO completes work and gains company. Mean work completed
  is at least 0.5 of a shift per resident-day (the rules manage about 0.95).
- **H8 (personality).** With warm starts, personality rewards give higher outcome correlations
  than shared rewards, for extraversion with company gained and for conscientiousness with
  work completed.
- **H9 (PPO adds value).** PPO fine-tuning beats imitation alone on hunger, while keeping work
  and company above zero.

The memory benefit is checked again on the shipped actor.

## Round 5: day plans and an LLM planner (written before evaluation)

Training finished before these were written, but no evaluation episode had been run. Schema 3
appends 9 plan features. Reward revision 9 adds a small bonus for doing what the plan says
(0.004 per minute) and for meeting the planned companion (0.5). Each run behaviour-clones
131,072 decisions of the plan-aware rules, then trains 262,144 PPO samples with personality
rewards. Seeds are 7, 21 and 43.

Evaluation uses held-out seeds 9501–9508 on the training layout. Every controller plays three
plan conditions: no plan, procedural plans, and plans written by Qwen 2.5 1.5B through Ollama.
LLM plans are cached in experiments/llm_plans.json; one that fails validation is replaced by the
procedural plan, as in the game.

- **H10 (the policy uses the plan).** With procedural plans, the v5 policy follows its plan
  more than the same policy with the plan features masked at test time.
- **H11 (it transfers to LLM plans).** H10 also holds under LLM plans, which the policy never
  saw in training.
- **H12 (no cost to wellbeing).** With procedural plans, v5's mean hunger is no more than 0.05
  above the v4 personality actor, which has no plans.

The following are reported without a hypothesis:
- planned meetups achieved;
- for the LLM: valid JSON rate, usable-plan rate, invented people per plan, latency.

## Round 6: MAPPO vs IPPO (written before training)

These are trained with a from-scratch PPO in training/mappo.py, with procedural plans,
personality rewards and team weight 0.5. Both start from the round 5 imitation actor, and they
differ only in the critic. MAPPO's critic sees the town's mean observation and the planned
partner's observation; IPPO's sees only the resident's own observation. Each gets 262,144
decisions and seeds 7, 21 and 43. Evaluation uses held-out seeds 9701–9712 on the training
layout and on the unseen layout.

- **H13 (coordination).** MAPPO achieves more planned meetups than IPPO.
- **H14 (no free lunch check).** MAPPO's mean hunger is no worse than IPPO's by more than 0.05.

The following are reported without a hypothesis:
- informs, useful informs and team return;
- the SB3 round 5 actor, as a reference.

## Round 7: curriculum and domain randomisation (written before training)

Three conditions, each starting from the round 5 imitation actor, trained with the round 6
MAPPO code (centralised critic, team weight 0.5) for 262,144 decisions, seeds 7, 21 and 43:

- **fixed:** the round 6 MAPPO actors as trained. One layout, 12 residents, procedural plans
  and café closures throughout.
- **randomised:** every episode is drawn from the full set of variations from the first update:
  - one of six generated training layouts;
  - 8, 12 or 16 residents;
  - random start hour and initial needs;
  - pre-existing friendships;
  - shifts moved by up to an hour;
  - closures;
  - town events: a community gathering, a resident taken ill, a moved shift.
- **curriculum:** the same variations, introduced in seven stages over training (section 19 of
  the brief):
  1. needs only;
  2. + day plans;
  3. + more lonely starts;
  4. + closures (memory);
  5. + residents taken ill (helping);
  6. + gatherings and moved shifts;
  7. + other layouts and population sizes.

Evaluation uses held-out seeds 9801–9812. Each episode has every event switched on and runs
under two conditions:
- **unseen:** layouts generated from seeds 42 and 77 (never trained on), with 20 residents
  (a size never trained on);
- **home:** the original training layout with 12 residents.

- **H15 (generalisation).** On the unseen condition, the randomised actor achieves higher plan
  adherence than the fixed actor.
- **H16 (ordering).** On the unseen condition, the curriculum actor achieves higher plan
  adherence than the randomised actor.
- **H17 (event response).** On the unseen condition, gathering attendance (informed residents
  present at the venue during the gathering) is higher for the randomised actor than for the
  fixed actor.
- **H18 (memory kept).** The curriculum actor wastes more trips to shut cafés when its memory
  features are masked at test time than when they are not (it still uses memory).
- **H19 (no cost to wellbeing).** Neither the randomised nor the curriculum actor has mean hunger
  more than 0.05 above the fixed actor on the home condition.

The following are reported without a hypothesis:
- meetups;
- minutes until an ill resident is helped;
- informs;
- team return;
- the rules and the imitation start, for reference.

## Round 7b: police dispatch (written before the full benchmark)

evaluation/benchmark_dispatch.mjs compares three strategies on the game's walking graph:
- **broadcast:** the game's original rule;
- **nearest:** a nearest-officer rule;
- **coordinated:** a planner with k-medoids patrol zones and exact assignment on walking distance.

Each run has 8 officers and lasts 1,200 s, over 20 paired incident streams. There are two loads:
one incident every 45 s, and one every 20 s. A 2-seed, 300-second smoke test was run first, to
check the code, and is not counted.

- **H20 (response under load).** At one incident every 20 s, the coordinated planner's mean
  response time is lower than the nearest-officer rule's.
- **H21 (coverage).** At both loads, coordinated zone patrols leave a larger share of the town
  within 60 m of a free officer than the nearest-officer rule's random beats.

The following are reported without a hypothesis:
- completion within 240 s;
- redundant assignments, which are zero by construction for nearest and coordinated, so only
  the broadcast comparison is informative;
- utilisation.

## Family policy (schema 5, registered before evaluation)

Compare the family teacher, the behaviour-cloning checkpoint, the MAPPO actor and that same
actor with its family observations set to 0.5. Use the same starting state within each comparison.
Report bootstrap 95% intervals and two-sided sign-flip permutation p-values by paired episode.
Use ten held-out episode seeds, 10201–10210, on both held-out layouts, seeds 42 and 77, with 20
residents and three simulated days per episode. Average the two layouts within each episode
before calculating intervals. Use the first trained family seed (7) for this comparison and
report that training-seed limitation. A short smoke run will check the machinery separately.

- **H22.** The MAPPO policy completes at least as many school pickups per episode as the family teacher.
  Report the paired difference and its interval. An interval crossing zero is inconclusive.
- **H23.** The MAPPO policy spends more minutes with a partner than the same policy with family
  observations masked at inference.
- **H24.** The MAPPO policy yields higher end-of-episode child wellbeing than the
  same policy with family observations masked at inference.

Also report the number of children, school pickups, partner minutes, hunger and social reward
for every controller. If an episode has no children, exclude it from the child wellbeing
comparison and report the paired sample count. A marriage carries no direct reward.

## Player questions and reflection checks

The first local voice check uses a Windows-synthesised recording of “What is your name?”.
Report its transcript and wall time. Treat it as a smoke test with one input.
The typed dialogue check covers nine questions, including unknown facts. Score
the displayed answer against the expected fact or an explicit lack of knowledge. In one
controlled evening, record one kept promise, one broken promise and one act of help, then
compare each stored belief and score with that evidence. Report missing opinions separately
from scores that disagree with the evidence.

## Matched family training starts (registered before the runs)

Train schema 5 twice with training seed 7 and the same PPO budget, model size, needs-only
reward, staged curriculum and two-day training episodes. One actor starts from random
weights. The other uses the archived 48,000-example imitation checkpoint. Neither run
queries a teacher during PPO. Evaluate both on the same layouts and episode seeds as H22–H24.
Keep the schema 5 scoring and layouts fixed so the initial weights are the experimental
difference. The revised school supervision accounting belongs to the expanded schema 6
environment and is outside this comparison.

- **H25.** The from-scratch policy achieves higher final child wellbeing than the
  imitation-start policy. Compare the means where children exist and report paired intervals.
- **H26.** The from-scratch policy completes more pickups per episode than the
  imitation-start policy.

Also report partner minutes, hunger and the measured social objective. No result establishes
a general advantage across training seeds from this single-seed comparison.

## Expanded family policy from scratch (registered 6 December 2026, before the long run is evaluated)

Background. A check of the schema 5 results found that the coastal training towns have no
opening hours (all 22 food places open at 02:00) and no school, so under the archived rules
children were home alone for 53 of 72 hours and 63% of the night. In the British town with
opening hours and school supervision (`HoursTown`, schema 6), parents are at home at night
(children alone at night about 1%), and the archived rules leave children alone 31–36 hours
outside school with 1–5 school pickups in three days. These are decisions, not world faults,
so they leave room for a learned policy. Earlier H22–H26 results were obtained in the coastal
towns and are not compared with what follows.

Train `training/train_family.py --expanded --from-scratch` (no teacher queries, needs-only
reward) with training seed 7. A 3M-step pilot checks that the learning curve rises; the
registered run is the longer run that follows it. Evaluate on layouts 42 and 77 (British
theme), seeds 10201–10210, three-day episodes, 20 residents, with
`evaluation/evaluate_family.py --expanded`. Child wellbeing is averaged over the episode;
hours alone exclude school hours. Paired bootstrap 95% intervals and sign-flip permutation p.

- **H27.** Children of learned residents spend fewer hours home alone than with the same actor
  with its family features masked.
- **H28.** Learned residents complete more school pickups than the same actor masked.
- **H29.** Child wellbeing averaged over the episode is higher with learned residents than
  with the archived rules.
- **H30.** Learned residents spend more minutes with a partner than the same actor masked.

Also report hunger and the social objective, so that gains for children that cost the
residents' own needs are visible. One training seed: no claim of an advantage across seeds.

### Three-seed overnight extension

Recorded while the runs were training and before any overnight evaluation. Checkpoint
`efd4e78` trains seeds 7, 11 and 13 independently from scratch with a target of
18 million resident decisions each. Report actual decisions when the checkpoints
finish. Evaluation keeps the H27–H30 outcomes, layouts and episode seeds above.
The original evaluator records hunger at the final 06:00 sample.

Report each training seed and a pooled result. For the pooled test, average paired
layout outcomes within each training seed, then average the three training seeds
within each world seed. Pair child outcomes only where both controllers have a value
on the same layout. Bootstrap and sign-flip tests use the world seed as the unit
for the per-seed and pooled comparisons. Read an interval crossing zero or a
permutation p-value of at least 0.05 as inconclusive. A zero mean difference
provides no support for a directional hypothesis. Record reversed outcomes.

## Resident target choice (schema 7, registered before training and evaluation)

Train three independent from-scratch MAPPO actors with seeds 7, 21 and 43.
Use a target of 288,000 decisions per seed, with the final batch bounded by the
300,000-decision limit. The curriculum starts with short episodes near school pickup
time and shifts to ordinary days, town events and varied British layouts. No
demonstrations are used. The reward measures changes in resident and child needs.

Evaluate each actor with and without the distance and context inputs attached to
individual candidate targets. The ablation sets these inputs to 0.5 and preserves
which actions are available. Both conditions use the same world rules, layouts
42 and 77, held-out seeds 10201–10210 and 20 residents for two simulated days
starting at 06:00. Average training seeds and layouts within each held-out seed
before computing paired bootstrap intervals and sign-flip permutation tests.

- **H31.** The actor given the target information completes more school pickups.
- **H32.** The actor given the target information achieves higher child wellbeing
  averaged over the episode.

Also report hours children spend home alone, partner minutes, hunger and child counts.
This tests whether observations help target selection. It does not compare training
from scratch against imitation or establish that the policy learned long-term planning.

## British town nutrition diagnostic

The original schema 6 pilot was checked on British layout 42, world seeds 10201,
10203 and 10205, with 20 residents for 72 hours starting at 06:00. Its reported
hunger came from the final 06:00 sample. Hunger rises overnight, including during
sleep, so the final value alone cannot establish whether a controller missed meals.

Replay the seed-7 pilot, its masked copy and the archived rules in the original
food environment on those same diagnostic seeds. Record hunger averaged across
resident-steps, the share of resident time strictly above 0.9, and eating sessions
per resident-day. A session begins when an eating or shopping action first lowers
hunger at its destination. Also record end health and the 22:00–06:00 parent home
share. Use the original food world for H31–H32. The three replayed seeds remain
exploratory and are unsuitable for a new held-out claim.

## Learned communities (registered before training or evaluation)

Compare schema 8 (resident-selected invitations and meetups plus target context) with
the schema 7 explicit-target control. Train both from scratch with seeds 7, 11 and 13,
the same needs-only reward, a budget of 2 million resident decisions per actor,
and up to seven-day episodes. Report the actual number of decisions collected.
During evaluation both actors run in the schema 8 environment. The control reads
its original prefix and can choose only its original actions. This is an end-to-end
comparison of the additions. It cannot distinguish the effects of invitations,
venue observations and the change to indoor access during training.

Use layout seeds 42 and 77, episode seeds 12101–12108, seven simulated days from
06:00 and 20 residents. Compare paired outcomes by episode seed after averaging
the two layouts and three training seeds within each episode. Report paired
bootstrap 95% intervals and sign-flip permutation p-values. Report Coventry
separately if the real town is available. It remains outside the training layouts.

- **H33.** Schema 8 has more friendship edges from day six that persist through day seven.
- **H34.** Schema 8 has higher reciprocity on day seven.

Report day-seven friendship edges, clustering, communities and isolated residents.
Also report residents who attend a meetup at the same venue on at least two
different days, along with episode-average hunger. A recurring-meetup count alone
does not establish that residents formed a lasting community.

## Physical needs pilot (registered 7 December 2026)

An exploratory overnight nutrition replay covers British layout 42 and the previously
inspected world seeds 10201, 10203 and 10205. Replay each overnight actor (training
seeds 7, 11 and 13) and the archived rules for three game days with 20 residents.
Report eating sessions, sustained hunger and parent presence. The replay is a
diagnostic on already inspected conditions and carries no confirmatory hypothesis.

Train one schema 6 actor from scratch with seed 7 and a target of 3,000,000 resident
decisions, using the established British curriculum. The new reward adds changes
in physical wellbeing to the existing family and social terms. Physical wellbeing
is health plus half of energy, minus twice hunger and half of fatigue. The two
rest-related signals share one unit of weight. The world and action space stay fixed.

Evaluate the resulting checkpoint with `evaluation.evaluate_family --expanded`.
Use British layouts 42 and 77, world seeds 10201–10210, 20 residents and three game
days starting at 06:00. Pair layout outcomes within each world seed. Report eating
sessions per resident-day, episode-average hunger, time above 0.9 hunger, child-alone
hours, school pickups, end health and end hunger. The archived rules are the reference
controller. Include the masked comparison as a diagnostic.

- **H35.** The pilot sustains about four to five eating sessions per resident-day and
  has lower episode-average hunger than the overnight actor in the matched diagnostic.
- **H36.** Children spend fewer hours alone under the pilot than under the archived rules.

Report 95% paired bootstrap intervals and sign-flip p-values for the matched
comparisons. Report school pickups separately to show any childcare trade-off.
This is a single-training-seed pilot. Normal eating and the childcare gains are
the gate for considering a longer run.

## Trips that carry on (registered before the pilot and the three-seed run)

Commit after a805838 adds `--commit-trips`. Same reward (needs revision 3, scale 0.25),
layouts, world seeds and tests as the three-seed extension. A 3M-step seed 7 pilot is a
go/no-go check only: proceed to seeds 7, 11 and 13 at 18M decisions if the learned actor
makes at least one school pickup on the held-out episodes.

- **H31.** Learned residents complete more school pickups than the same actor masked.
- **H32.** Learned residents complete more school pickups than the scale 0.25 actors
  without trip commitment (zero in every seed), reported descriptively.
- H27, H29 and H30 are re-tested unchanged. Meals per resident day and time very hungry
  are reported. Pooled tests use the world seed as the unit, as above.

## Child wellbeing level charge (registered before the trial)

The three-seed run with trips that carry on lost the school run between 3M and 18M
decisions (docs/RESULTS_TRIPS.md). The child term rewards changes in wellbeing, which
sum to the final value, so a recovered dip costs almost nothing. `HUMANSIM_CHILD_LEVEL`
adds, per decision, `child_level x (mean child wellbeing - 1)`. A child at 0.5 for three
hours then costs 0.45 at level 0.02, against roughly zero before.

Trial: seed 7, 18M decisions, `--commit-trips`, scale 0.25, level 0.02, same evaluation.
The comparison is the seed 7 actor without the charge (0.05 pickups; masked 0.10).
Proceed to three seeds only if learned pickups are at least 1.0 per episode and above
the masked actor. Report H27, H29, H30, meals and hunger alongside.

## Children wait at school until collected (registered before the trial)

The level-charge trial made 0.05 pickups because an uncollected child stopped counting as
waiting at 18:00 and recovered at home (docs/RESULTS_TRIPS.md). `--collect-children` makes
the world keep a 4-11 year old waiting at school, losing wellbeing at the waiting rate,
until a parent arrives that day. Resident decisions stay learned. Evaluation applies the
rule to all three controllers and reports hours children spend waiting at school.

Trial: seed 7, 18M decisions, `--commit-trips --collect-children`, scale 0.25,
`HUMANSIM_CHILD_LEVEL=0.02`, same evaluation. Proceed to seeds 7, 11 and 13 only if
learned pickups are at least 1.0 per episode and above the masked actor. Report child
waiting hours, H27, H29, H30, meals and hunger alongside.

## Three-seed confirmation with children waiting until collected (registered before seeds 11 and 13)

Written after the seed 7 trial (docs/RESULTS_TRIPS.md). Its learned and masked actors
both made 7.20 pickups, so a pickup contrast against the masked actor has no room to
differ. This confirmation therefore tests the outcomes below, chosen after seeing seed 7
and labelled accordingly. Seeds 11 and 13 train with the seed 7 trial settings (commit
2b5cf68, `--commit-trips --collect-children`, scale 0.25, `HUMANSIM_CHILD_LEVEL=0.02`,
18M decisions). Seed 7 reuses the trial actor. Pooled tests average layouts and the
three training seeds within each world seed, as in the three-seed extension.

- **H35.** Learned residents make more school pickups than the archived rules.
- **H36.** Children of learned residents wait fewer hours at school than with the archived rules.
- **H37.** Children of learned residents wait fewer hours at school than with the masked actor.
- H29 (child wellbeing against the rules) and H30 (partner minutes against masked) are
  re-tested. Meals per resident day and time very hungry are reported for every
  controller. Pickups against masked are reported descriptively.

## Community schema 9: committed meetups, hunger level, repeat places and player invitations (registered before training)

Schema 8 residents invited and joined meetups but none ever took place: the next decision,
seconds later, usually replaced the trip. Schema 9 (commit pending) changes the community town:

- A resident who invites or joins keeps going until the meetup happens and they have stayed
  45 minutes, the invitation expires, or nobody else is coming. Whom and where stay learned.
- Hunger above 0.5 costs 0.02 per decision, as well as its changes (like the child level charge).
- Attending a meetup at a place where the resident met before earns 0.3 social reward.
- A simulated player invites about 1.5 times per resident-day to walk along for 20-60 minutes
  (loneliness eased at 0.02 a minute). Two new actions accept or decline. In the game the
  real player's invitation feeds the same observation and the policy answers.

Training: `--communities --from-scratch --days 7`, about 2.0M decisions, seeds 7, 11 and 13.
Evaluation: British layouts 42 and 77 and held-out Coventry (kept out of training), 20 residents,
seven days, episode seeds 12101-12108. Schema 9 actors in the schema 9 town are compared with
the shipped-style schema 8 actors (same seeds) in the schema 8 town; schema 8 actors in the
schema 9 town are reported descriptively, to separate the commitment from learning.

- **H38.** Schema 9 residents have more repeat meetup attendees on day seven than schema 8.
- **H39.** Schema 9 residents spend less time above 0.9 hunger than schema 8.
- **H40.** Schema 9 lasting friendships (from day six) are not lower than schema 8.
- **H41.** Schema 9 residents accept the player's invitation less often when hungrier than 0.7
  than when hunger is below 0.4 (the decision depends on need, not a fixed answer).
