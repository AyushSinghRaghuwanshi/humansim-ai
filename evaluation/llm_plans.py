"""Generate day plans with a local LLM for the held-out evaluation episodes, and cache them.

    python -m evaluation.llm_plans --episodes 8 --model qwen2.5:1.5b

Every resident of every episode gets one request. The raw reply, the validated plan, what the
validator dropped and the latency are all stored in experiments/llm_plans.json, so the
evaluation (evaluation/evaluate_plans.py) is reproducible without Ollama. Plans that fail
validation are recorded as unusable; the evaluation then gives that resident the procedural
plan, which is exactly what the game does.
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import numpy as np

from environments.resident_town import ResidentTown
from simulation.plans import llm_plan, prompt_for, shift_coverage, usable, validate
from simulation.residents import distance


def acquaintances(world, r, k=3):
    """At 06:00 nobody has met anyone yet, so 'people they know' are their nearest neighbours."""
    home = world.nodes[r.home]
    others = sorted((o for o in world.residents if o is not r), key=lambda o: (distance(home, world.nodes[o.home]), o.id))
    return [o.id for o in others[:k]]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--episodes", type=int, default=8)
    parser.add_argument("--first-seed", type=int, default=9501)
    parser.add_argument("--residents", type=int, default=12)
    parser.add_argument("--model", default="qwen2.5:1.5b")
    parser.add_argument("--output", type=Path, default=Path("experiments/llm_plans.json"))
    args = parser.parse_args()
    cache = json.loads(args.output.read_text(encoding="utf-8")) if args.output.exists() else {"model": args.model, "plans": {}}
    if cache["model"] != args.model:
        raise SystemExit(f"{args.output} holds plans from {cache['model']}; choose another --output")
    started = time.perf_counter()
    for episode in range(args.first_seed, args.first_seed + args.episodes):
        town = ResidentTown(count=args.residents, horizon=360)
        town.reset(seed=episode, options={"hour": 6.0})
        world = town.world
        for r in world.residents:
            key = f"{episode}:{r.id}"
            if key in cache["plans"]:
                continue
            known = acquaintances(world, r)
            places = {"food": world.places[r.preferred_food].name if r.preferred_food in world.places else "the café",
                      "park": world.places[r.preferred_park].name if r.preferred_park in world.places else "the park"}
            raw, seconds = llm_plan(prompt_for(r, known, places), model=args.model, seed=episode * 100 + r.id)
            plan, counts = validate(raw, known, r.preferred_park) if raw is not None else ([], {"not_json": 1})
            cache["plans"][key] = {"raw": raw, "plan": plan, "counts": counts, "seconds": round(seconds, 2), "known": known,
                                   "usable": usable(plan, r.shift), "shift_coverage": shift_coverage(plan, r.shift)}
            print(f"{key} {seconds:5.1f}s usable={cache['plans'][key]['usable']} {counts}", flush=True)
            args.output.write_text(json.dumps(cache, indent=0, ensure_ascii=False) + "\n", encoding="utf-8")
    entries = list(cache["plans"].values())
    summary = {
        "requests": len(entries),
        "valid_json": float(np.mean([not e["counts"].get("not_json") for e in entries])),
        "usable_plans": float(np.mean([e["usable"] for e in entries])),
        "slots_kept": float(np.sum([e["counts"].get("kept", 0) for e in entries]) / max(1, np.sum([e["counts"].get("slots", 0) for e in entries]))),
        "invented_people_per_plan": float(np.mean([e["counts"].get("unknown_person", 0) for e in entries])),
        "bad_activity_per_plan": float(np.mean([e["counts"].get("bad_activity", 0) for e in entries])),
        "mean_shift_coverage": float(np.mean([e["shift_coverage"] for e in entries])),
        "median_seconds": float(np.median([e["seconds"] for e in entries])),
    }
    cache["summary"] = summary
    args.output.write_text(json.dumps(cache, indent=0, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=1), f"\n{time.perf_counter() - started:.0f} s")


if __name__ == "__main__":
    main()
