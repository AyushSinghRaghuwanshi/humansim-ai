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
