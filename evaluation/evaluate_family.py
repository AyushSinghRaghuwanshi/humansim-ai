"""Paired family policy evaluation on held-out towns (H22–H24)."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np

from agents.resident_actor import ResidentActor
from environments.social_town import FamilyTown, HoursTown
from evaluation.evaluate_v2 import paired
from simulation.family_decisions import FEATURES6
from simulation.residents import Action, DECISION_SECONDS, EATING
from simulation.social import FEATURES4

LAYOUTS = (42, 77)
SEEDS = range(10201, 10211)


class NutritionMetrics:
    """Measure hunger and distinct eating sessions across an entire rollout."""

    def __init__(self, world):
        self.world = world
        self.steps = 0
        self.hunger_sum = 0.0
        self.very_hungry = 0
        self.meals = 0
        self.previous_hunger = [r.hunger for r in world.residents]
        self.feeding_at = [None for _ in world.residents]

    def observe(self):
        self.steps += 1
        world = self.world
        for resident in world.residents:
            ident = resident.id
            self.hunger_sum += resident.hunger
            self.very_hungry += resident.hunger > 0.9
            consuming = (resident.reached and not resident.unavailable
                         and resident.action in (*EATING, Action.SHOP)
                         and world.scheduled_open(resident.goal)
                         and (resident.action == Action.SHOP or resident.goal not in world.closed))
            old_place = self.feeding_at[ident]
            if not consuming or old_place != resident.goal:
                self.feeding_at[ident] = None
            if consuming and resident.hunger < self.previous_hunger[ident] and self.feeding_at[ident] is None:
                self.feeding_at[ident] = resident.goal
                self.meals += 1
            self.previous_hunger[ident] = resident.hunger

    def results(self):
        samples = self.steps * len(self.world.residents)
        resident_days = samples * DECISION_SECONDS / 1440
        return {"hunger_episode_mean": self.hunger_sum / samples,
                "time_hunger_above_0_9": self.very_hungry / samples,
                "meals_per_resident_day": self.meals / resident_days}


def play(town, seed, actor=None, masked=False, *, mask_target_context=False, measure_night_presence=False):
    rng = np.random.default_rng(seed * 7919)
    observations, _ = town.reset(seed=seed, options={"hour": 6})
    agents = town.possible_agents
    world = town.world
    decisions = world.family_decisions
    nutrition = NutritionMetrics(world)
    parents_at_home, night_samples = 0, 0
    parent_samples, parent_samples_at_home = 0, 0
    while town.agents:
        if actor is None:
            actions = town.teacher
        else:
            rows = np.stack([observations[a] for a in agents])
            if masked:
                rows[:, len(FEATURES4):] = 0.5
            available = town.action_masks() if hasattr(town, "action_masks") else None
            if mask_target_context:
                rows[:, len(FEATURES6) + 1::3] = 0.5
                rows[:, len(FEATURES6) + 2::3] = 0.5
            probs = actor.probabilities(rows, available)
            draws = rng.random(len(agents))
            if available is None:
                picks = np.minimum((np.cumsum(probs, axis=1) < draws[:, None]).sum(axis=1), probs.shape[1] - 1)
            else:
                cumulative = np.cumsum(probs, axis=1, dtype=np.float64)
                picks = (cumulative <= draws[:, None] * cumulative[:, -1:]).sum(axis=1)
            actions = dict(zip(agents, picks.tolist(), strict=True))
        observations, *_ = town.step(actions)
        nutrition.observe()
        if measure_night_presence:
            parents = {ident for child in decisions.family.children for ident in child.parents}
            at_home = sum(decisions.at_place(world.residents[ident], world.residents[ident].home)
                          for ident in parents)
            parent_samples += len(parents)
            parent_samples_at_home += at_home
            if world.hour >= 22 or world.hour < 6:
                night_samples += len(parents)
                parents_at_home += at_home
    final = town.metrics()
    children = decisions.family.children
    nutrition_results = nutrition.results()
    end_hunger = float(np.mean([r["hunger"] for r in final]))
    result = {
        "school_pickups": sum(r["school_pickups"] for r in final),
        "partner_minutes": float(np.mean([r["partner_minutes"] for r in final])),
        "children": len(children),
        # At the last minute only (kept to reproduce the earlier results; one late visit fills it).
        "child_wellbeing": float(np.mean([c.wellbeing for c in children])) if children else None,
        # Over the whole episode, and hours children spent at home with no adult there.
        "child_wellbeing_mean": float(np.mean(means)) if (means := [m for m in (decisions.child_wellbeing_mean(c.id) for c in children) if m is not None]) else None,
        "child_alone_hours": float(sum(decisions.child_alone_minutes.values()) / 60 / len(children)) if children else None,
        "child_waiting_hours": float(sum(decisions.child_waiting_minutes.values()) / 60 / len(children)) if children else None,
        "hunger": end_hunger if town.schema["version"] == 5 else nutrition_results["hunger_episode_mean"],
        "end_hunger": end_hunger,
        "end_health": float(np.mean([r.health for r in world.residents])),
        "social_reward": float(np.mean([r["objective: social"] for r in final])),
        **nutrition_results,
    }
    if measure_night_presence:
        result["parents_home_at_night"] = parents_at_home / night_samples if night_samples else None
        result["parents_home_share"] = parent_samples_at_home / parent_samples if parent_samples else None
        result["meal_arrivals_per_resident_day"] = sum(resident.meals for resident in world.residents) / (
            nutrition.steps * DECISION_SECONDS * len(world.residents) / 1440)
    return result


def expanded(args):
    from training.curriculum import layout_path

    actor = ResidentActor(args.expanded / "actor.json")
    # An actor trained with trips that carry on until arrival is evaluated the same way.
    metadata = json.loads((args.expanded / "actor.json").read_text(encoding="utf-8"))
    commit_trips = bool(metadata.get("commit_trips"))
    collect_children = bool(metadata.get("collect_children"))
    controllers = {"learned": (actor, False), "masked": (actor, True), "archived rules": (None, False)}
    rows = []
    for layout in LAYOUTS:
        town = HoursTown(count=20, horizon=3 * 360, layout=layout_path(layout, theme="british"), commit_trips=commit_trips,
                         collect_children=collect_children)
        for seed in SEEDS:
            for label, (controller, masked) in controllers.items():
                town.publish_baselines = controller is None
                rows.append({"seed": seed, "layout": layout, "controller": label, **play(town, seed, controller, masked)})
            print(f"Layout {layout}, held-out seed {seed} complete", flush=True)
    rng = np.random.default_rng(2026)
    metrics = ("school_pickups", "partner_minutes", "child_wellbeing_mean", "child_alone_hours", "child_waiting_hours",
               "hunger_episode_mean", "time_hunger_above_0_9", "meals_per_resident_day",
               "end_hunger", "end_health", "social_reward")
    indexed = {(r["seed"], r["layout"], r["controller"]): r for r in rows}
    tests = {}
    for other in ("masked", "archived rules"):
        for metric in metrics:
            left, right = [], []
            for seed in SEEDS:
                pairs = [(indexed[seed, layout, "learned"][metric], indexed[seed, layout, other][metric])
                         for layout in LAYOUTS]
                valid = [(a, b) for a, b in pairs if a is not None and b is not None]
                if valid:
                    a, b = zip(*valid)
                    left.append(np.mean(a))
                    right.append(np.mean(b))
            summary = paired(np.asarray(left), np.asarray(right), rng) if len(left) >= 3 else {"episodes": len(left)}
            if left:
                summary.update(learned_mean=float(np.mean(left)), comparator_mean=float(np.mean(right)))
            tests[f"learned vs {other}: {metric}"] = summary
    output = args.output if args.output != Path("experiments/family_policy_evaluation.json") else Path("experiments/family_expanded_evaluation.json")
    output.write_text(json.dumps({"layouts": LAYOUTS, "seeds": list(SEEDS), "training_decisions": actor.steps,
                                  "family_needs_revision": actor.family_needs_revision, "commit_trips": commit_trips,
                                  "collect_children": collect_children,
                                  "tests": tests, "rows": rows},
                                 indent=2) + "\n",
                      encoding="utf-8")
    print(json.dumps(tests, indent=2))


def main():
    from training.curriculum import layout_path

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", type=Path, default=Path("experiments/runs/family/seed-7"))
    parser.add_argument("--output", type=Path, default=Path("experiments/family_policy_evaluation.json"))
    parser.add_argument("--matched-starts", type=Path, help="Evaluate scratch-7 and warm-7 under the same needs-only reward")
    parser.add_argument("--expanded", type=Path, help="Evaluate an expanded (British town, opening hours, school) actor "
                        "against itself with family features masked, and against the archived rules as a historical baseline")
    args = parser.parse_args()
    if args.expanded:
        return expanded(args)
    matched = args.matched_starts is not None
    if matched:
        root = args.matched_starts
        scratch = ResidentActor(root / "scratch-7/actor.json")
        warm = ResidentActor(root / "warm-7/actor.json")
        controllers = {"scratch": (scratch, False), "imitation start": (warm, False)}
    else:
        controllers = {
            "teacher": (None, False),
            "imitation": (ResidentActor(args.run / "imitation.json"), False),
            "mappo": (ResidentActor(args.run / "actor.json"), False),
            "masked": (ResidentActor(args.run / "actor.json"), True),
        }
    towns = {layout: FamilyTown(count=20, horizon=3 * 360, layout=layout_path(layout), needs_reward=matched,
                               publish_baselines=not matched, plans=not matched) for layout in LAYOUTS}
    rows = []
    for seed in SEEDS:
        for layout, town in towns.items():
            for label, (actor, masked) in controllers.items():
                rows.append({"seed": seed, "layout": layout, "controller": label, **play(town, seed, actor, masked)})
        print(f"Held-out seed {seed} complete", flush=True)
    rng = np.random.default_rng(2026)

    def compare(left, right, metric):
        samples = {label: [] for label in (left, right)}
        for seed in SEEDS:
            means = {}
            for label in samples:
                values = [r[metric] for r in rows if r["seed"] == seed and r["controller"] == label and r[metric] is not None]
                if values:
                    means[label] = float(np.mean(values))
            if len(means) == 2:
                for label in samples:
                    samples[label].append(means[label])
        count = len(samples[left])
        return paired(np.asarray(samples[left]), np.asarray(samples[right]), rng) if count >= 3 else {"episodes": count}

    tests = {
        "H22 mappo vs teacher school pickups": compare("mappo", "teacher", "school_pickups"),
        "H23 mappo vs masked partner minutes": compare("mappo", "masked", "partner_minutes"),
        "H24 mappo vs masked child wellbeing": compare("mappo", "masked", "child_wellbeing"),
    } if not matched else {
        metric: compare("scratch", "imitation start", metric)
        for metric in ("school_pickups", "partner_minutes", "child_wellbeing", "child_wellbeing_mean", "child_alone_hours", "hunger", "social_reward")
    }
    output = args.output
    if matched and output == Path("experiments/family_policy_evaluation.json"):
        output = output.with_name("family_start_comparison.json")
    output.write_text(json.dumps({"layouts": LAYOUTS, "seeds": list(SEEDS), "tests": tests, "rows": rows}, indent=2) + "\n",
                           encoding="utf-8")
    print(json.dumps(tests, indent=2))


if __name__ == "__main__":
    main()
