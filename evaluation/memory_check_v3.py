"""Check that masking memory still raises wasted trips for a set of actors.

    python -m evaluation.memory_check_v3 [run pattern with {s}] [first seed] [output]
"""
import sys
import json, numpy as np
from multiprocessing import Pool
from evaluation.evaluate_v2 import play, paired
from training.train_residents import GROUPS
jobs = [(lab, s, (sys.argv[1] if len(sys.argv) > 1 else "experiments/runs/v3c/conditioned-{s}/actor.json").format(s=s), mask, "training layout", None, e)
        for s in (7, 21, 43) for lab, mask in (("memory", ()), ("masked", GROUPS["memory"])) for e in range(int(sys.argv[2]) if len(sys.argv) > 2 else 9501, (int(sys.argv[2]) if len(sys.argv) > 2 else 9501) + 12)]
if __name__ == "__main__":
    with Pool(10) as pool:
        rows = pool.map(play, jobs)
    by = {}
    for r in rows:
        by.setdefault(r["controller"], {}).setdefault(r["episode"], []).append(r["wasted_trips"])
    a = np.array([np.mean(by["memory"][e]) for e in sorted(by["memory"])]); b = np.array([np.mean(by["masked"][e]) for e in sorted(by["memory"])])
    out = {"memory": float(a.mean()), "masked": float(b.mean()), "test": paired(a, b, np.random.default_rng(1))}
    json.dump(out, open(sys.argv[3] if len(sys.argv) > 3 else "experiments/v3c_memory_check.json", "w"), indent=1); print(out)
