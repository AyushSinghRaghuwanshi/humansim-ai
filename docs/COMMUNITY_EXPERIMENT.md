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
