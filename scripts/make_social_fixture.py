"""Write tests/fixtures/social_fixture.json: a scripted society state and the inputs Python computes
for it, so the browser mirror (frontend/src/npc/social.js) can be checked against the simulator.

    python -m scripts.make_social_fixture
"""

from __future__ import annotations

import json
from math import atan2
from pathlib import Path

from environments.resident_town import DEFAULT_LAYOUT
from simulation.city.navgraph import NavGraph
from simulation.city.schema import CityLayout
from simulation.minds import Commitment
from simulation.morality import DILEMMAS, appraise, choose
from simulation.residents import Action, seeded_random
from simulation.social import NEW_FEATURES, SocialSimulation

OUT = Path("tests/fixtures/social_fixture.json")


def main():
    layout = CityLayout.model_validate_json(DEFAULT_LAYOUT.read_bytes())
    nav = NavGraph(layout)
    w = SocialSimulation(layout, nav, 12, 2026, 600.0)
    rs = w.residents
    # A little scene near resident 0's home: 1 and 2 nearby, 2 unwell, 3 a friend seen unwell earlier.
    for i, (dx, dz) in enumerate(((0, 0), (2, 1), (4, -1), (5, 3))):
        rs[i].x, rs[i].z = rs[0].x + dx, rs[0].z + dz
        rs[i].indoors, rs[i].reached = False, True
    cx, cz = sum(r.x for r in rs[:4]) / 4, sum(r.z for r in rs[:4]) / 4
    for r in rs[:4]:
        r.heading = atan2(cx - r.x, cz - r.z) if (cx, cz) != (r.x, r.z) else 0.0
    rs[2].health = 0.5
    w.minds[2].ill = True
    w.meet(rs[0], rs[3], 0.4)
    w.meet(rs[3], rs[0], 0.4)
    w.meet(rs[0], rs[1], 0.2)
    b = w.minds[0].belief(3)
    b.unwell, b.unwell_at, b.x, b.z, b.seen_at = 0.8, 500.0, rs[3].x + 30, rs[3].z, 500.0
    w.minds[0].tie(1).gratitude = 0.35
    w.minds[0].guilt, w.minds[0].satisfaction = 0.2, 0.1
    w.minds[1].commitments.append(Commitment("meet", 0, 630.0, 700.0, rs[0].home, 600.0))
    food = rs[1].preferred_food
    w.remember(rs[0], "closed", food, w.nodes[food], 1.0)
    rs[1].action, rs[1].goal, rs[1].reached = Action.EAT, food, False
    rows = w.observe()
    n = len(NEW_FEATURES)

    def resident(r):
        return {"id": r.id, "x": r.x, "z": r.z, "heading": r.heading, "health": r.health, "hunger": r.hunger, "fatigue": r.fatigue,
                "energy": r.energy, "loneliness": r.loneliness, "action": int(r.action), "goal": r.goal,
                "reached": r.reached, "indoors": r.indoors,
                "relationships": {str(k): {"familiarity": e.familiarity, "friendship": e.friendship, "trust": e.trust,
                                           "conflict": e.conflict, "encounters": e.encounters, "at": e.at}
                                  for k, e in r.relationships.items()},
                "memories": [{"kind": m.kind, "who": m.who, "x": m.x, "z": m.z, "importance": m.importance, "at": m.at,
                              "source": m.source} for m in r.memories]}

    def mind(m):
        return {"guilt": m.guilt, "gratitude": m.gratitude, "satisfaction": m.satisfaction, "ill": m.ill,
                "ties": {str(k): {"gratitude": t.gratitude} for k, t in m.ties.items()},
                "beliefs": {str(k): {"unwell": v.unwell, "unwellAt": v.unwell_at, "x": v.x, "z": v.z, "seenAt": v.seen_at,
                                     "wentHome": v.went_home} for k, v in m.beliefs.items()},
                "commitments": [{"kind": c.kind, "to": c.to, "due": c.due, "until": c.until, "place": c.place, "madeAt": c.made_at,
                                 "state": c.state, "attended": c.attended} for c in m.commitments]}

    # Moral model parity: the same choices from the same random stream.
    rand = seeded_random(99)
    choices = []
    for name, builder in DILEMMAS.items():
        args = {"lost property": (0.7, True, 0.3, True, 0.4), "share food": (0.4, 0.8, 0.5, 0.2),
                "keep a promise": (0.7, 0.3, 0.5, True), "help or work": (0.8, True, 0.2, False, 0.3)}[name]
        for i in range(4):
            option, probs = choose(w.minds[i].profile, builder(*args), rand)
            choices.append({"dilemma": name, "args": list(args), "resident": i, "choice": option.name,
                            "probabilities": probs, "feelings": appraise(w.minds[i].profile, option)})
    data = {"seed": 2026, "count": 12, "minute": 600.0,
            "profiles": [m.profile for m in w.minds], "ambitions": [m.ambition for m in w.minds],
            "residents": [resident(r) for r in rs[:4]], "minds": [mind(m) for m in w.minds[:4]],
            "expected": [row.features[-n:] for row in rows[:4]], "choices": choices}
    OUT.write_text(json.dumps(data, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
