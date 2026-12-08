# Community policy experiment

Schema 8 uses the same day clock, resident needs and exact route targets as schema 7.
A resident can invite someone to join them at a candidate venue and the recipient
can choose whether to join. Invitations expire after 180 game minutes. When a venue
closes, the indoor meetup ends and residents keep their action until the next policy
decision. Social contact counts only when at least two selected attendees arrive.

Run from the repository root when training is authorised.

```powershell
foreach ($trainingSeed in 7, 11, 13) {
    .\.venv\Scripts\python.exe -m training.train_family --communities --from-scratch --days 7 --steps 2000000 --seed $trainingSeed --run-dir experiments/runs/communities
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    .\.venv\Scripts\python.exe -m training.train_family --choose-targets --from-scratch --days 7 --steps 2000000 --seed $trainingSeed --run-dir experiments/runs/communities
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
.\.venv\Scripts\python.exe -m evaluation.evaluate_communities --runs experiments/runs/communities --coventry frontend/public/city/city_layout_coventry.json
```

To try a trained actor locally, copy its `actor.json` to
`frontend/public/models/residents-ppo-community.json` and open
`http://localhost:5173/?model=community`. The game displays a paused controller if
the requested checkpoint is unavailable.

[H33 and H34](HYPOTHESES_V2.md#learned-communities-registered-before-training-or-evaluation)

## Results (7 December 2026)

Both arms trained from scratch with seeds 7, 11 and 13, about 2.0 million decisions each.
The evaluation followed the registration: 8 paired episodes, British layouts 42 and 77,
seven days and 20 residents. Each row shows schema 8 minus the schema 7 control.

| Day-seven measure | Difference | 95% CI | p |
|---|---|---|---|
| Friendships lasting from day six (H33) | +4.5 | [3.4, 5.6] | 0.008 |
| Reciprocity (H34) | 0.0 | [0, 0] | 1.0 |
| Friendship edges | +5.9 | [4.6, 7.1] | 0.007 |
| Clustering | +0.08 | [0.06, 0.11] | 0.007 |
| Communities (fewer, larger) | −0.7 | [−1.0, −0.4] | 0.016 |
| Isolated residents | −0.9 | [−1.4, −0.6] | 0.008 |
| Repeat meetup attendees | 0.0 | [0, 0] | 1.0 |
| Episode-average hunger | +0.10 | [0.08, 0.13] | 0.009 |

- **H33 supported.** Residents with invitations keep more friendships, and those
  friendships begin to overlap: clustering rises from zero.
- **H34 not supported.** Reciprocity is 1.0 in both arms, so it cannot differ. The
  friendship measure is mutual by construction, so this test cannot discriminate.
- **No repeat meetups in either arm.** Training logs also show no completed meetups,
  so the extra friendships come through invitations and chance contact, not through
  groups that meet regularly. As registered, this does not establish lasting communities.
- **Cost:** residents in the invitation arm are hungrier: time above 0.9 hunger is
  about 34% against 23%.
- **Coventry** (an unseen real layout): no difference in friendships (+0.25, p = 0.72).
  The hunger cost remains (+0.14, p = 0.007), so the social gain does not transfer.

The seed 11 actor (most lasting friendships and fewest isolated residents in the
training layouts) is available in the game as `?model=community`.
Raw results: `experiments/results/communities-evaluation.json`.

## Schema 9 results (8 December 2026)

Schema 9 (committed meetups, hunger level charge, repeat-place reward, player invitations) was
trained from scratch with seeds 7, 11 and 13, about 2.0 million decisions each, and evaluated
as registered (H38-H41 in `HYPOTHESES_V2.md`): 8 paired episodes, seven days, 20 residents.
Each row shows schema 9 minus the schema 8 actors in the schema 8 town.

| Day-seven measure | British 42 and 77 | p | Coventry (held out) | p |
|---|---|---|---|---|
| Repeat meetup attendees (H38) | +19.5 [19.1, 19.8] | 0.008 | +9.2 [8.3, 10.3] | 0.007 |
| Time above 0.9 hunger (H39) | −0.29 [−0.35, −0.22] | 0.009 | −0.33 [−0.40, −0.26] | 0.009 |
| Friendships lasting from day six (H40) | +11.6 [10.1, 13.0] | 0.007 | +7.3 [4.8, 9.7] | 0.006 |
| Friendship edges | +11.4 [9.7, 12.9] | 0.007 | +8.6 [5.8, 11.1] | 0.010 |
| Isolated residents | −1.0 [−1.2, −0.7] | 0.018 | −2.4 [−3.5, −1.2] | 0.013 |
| Meetups attended | +205 (from 0) | 0.007 | +91 (from 0) | 0.008 |
| Episode-average hunger | −0.24 [−0.30, −0.19] | 0.008 | −0.33 [−0.40, −0.27] | 0.008 |

- **H38 supported.** Meetups now take place (about 206 attended per week against none) and
  residents return to places they met before. This holds in unseen Coventry.
- **H39 supported.** Time spent starving falls from 34% to 6%; in Coventry from 34% to 1%.
- **H40 supported.** Lasting friendships rise rather than merely holding, in both settings.
- **H41 not supported.** Residents accept the player's invitation 99.9% of the time, whether
  hungry (99.7%, 1,199 answers) or fed (99.9%, 6,385 answers). The answer does not depend on
  need, so it behaves as a near-fixed yes.
- **Commitment alone** (schema 8 actors in the schema 9 town) gives some meetups (77 a week)
  and friendships, but residents get hungrier (+0.10). The learned schema 9 actors are needed
  for meetups and food together.

Unlike schema 8, the gain carries over to Coventry, which was kept out of training.
The seed 7 actor (most lasting friendships and repeat attendees) is shipped as
`?model=community`; in the game it answers the player's walk invitations itself.
Raw results: `experiments/results/communities-v9-evaluation.json`.
