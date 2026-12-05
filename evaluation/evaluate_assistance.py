"""Compare cooperation under a local incident and its matched control."""

from __future__ import annotations

import argparse
import json
import tempfile
from pathlib import Path

import numpy as np
import torch
from stable_baselines3 import PPO

from environments.resident_town import ResidentTown
from simulation.assistance import ASSISTANCE_HORIZON, INCIDENT_STEP
from simulation.city import CityConfig, generate_city
from simulation.residents import Action, FEATURES

TRAINING_SEEDS = (7, 21, 43)
EVALUATION_SEEDS = (701, 2101, 4301, 8197)
NEED = FEATURES.index("need for help nearby")


def evaluate(town: ResidentTown, model: PPO | None, seed: int, incident: bool, hide_need: bool = False):
    torch.manual_seed(seed)
    observations, _ = town.reset(seed=seed, options={"hour": 12.0, "incident": incident})
    scenario = town.assistance
    assert scenario is not None
    helper_slots = [r.id for r in scenario.helpers]
    visible_needs = followed_needs = unsupported_help = helper_decisions = 0
    first_response = None
    while town.agents:
        residents = town.agents
        rows = np.stack([observations[ident] for ident in residents])
        need = rows[helper_slots, NEED] > 0.5
        if hide_need:
            rows[:, NEED] = 0
        choices = (model.predict(rows, deterministic=False)[0] if model is not None
                   else np.asarray([town.rules[ident] for ident in residents]))
        help_choice = choices[helper_slots] == Action.HELP
        if town.elapsed >= INCIDENT_STEP:
            visible_needs += int(need.sum())
            followed_needs += int((need & help_choice).sum())
            unsupported_help += int((~need & help_choice).sum())
            helper_decisions += len(helper_slots)
            if first_response is None and (need & help_choice).any():
                first_response = town.elapsed - INCIDENT_STEP
        observations, *_ = town.step(dict(zip(residents, choices, strict=True)))
    return {**scenario.outcomes(), "visible_need_decisions": visible_needs,
            "help_when_need_visible": followed_needs, "help_without_visible_need": unsupported_help,
            "helper_decisions": helper_decisions, "decisions_to_first_help_action": first_response}


def suite(town_runs: Path, scenario_runs: Path, curriculum_runs: Path, unseen: Path):
    models = {}
    for training_seed in TRAINING_SEEDS:
        for variant, root, expected in (("town PPO", town_runs, "town"),
                                        ("assistance PPO", scenario_runs, "assistance"),
                                        ("assistance curriculum", curriculum_runs, "assistance")):
            model = PPO.load(root / f"conditioned-{training_seed}" / "checkpoint.zip", device="cpu")
            if getattr(model, "resident_scenario", "town") != expected:
                raise ValueError(f"Expected {expected} checkpoint for seed {training_seed}")
            credit = getattr(model, "resident_assistance_credit", 0)
            if (credit > 0) != (variant == "assistance curriculum"):
                raise ValueError(f"Unexpected assistance credit in {variant} checkpoint for seed {training_seed}")
            models[variant, training_seed] = model

    rows = []
    for layout_name, layout in (("seed-7", None), ("held-out-42", unseen)):
        town = ResidentTown(12, ASSISTANCE_HORIZON, layout, scenario="assistance")
        for evaluation_seed in EVALUATION_SEEDS:
            for incident in (False, True):
                rows.append({"layout": layout_name, "controller": "rules", "training_seed": None,
                             "seed": evaluation_seed, "incident": incident,
                             **evaluate(town, None, evaluation_seed, incident)})
                for training_seed in TRAINING_SEEDS:
                    for controller, variant, hidden in (("town PPO", "town PPO", False),
                                                        ("assistance PPO", "assistance PPO", False),
                                                        ("curriculum PPO", "assistance curriculum", False),
                                                        ("curriculum PPO, need hidden", "assistance curriculum", True)):
                        rows.append({"layout": layout_name, "controller": controller, "training_seed": training_seed,
                                     "seed": evaluation_seed, "incident": incident,
                                     **evaluate(town, models[variant, training_seed], evaluation_seed, incident, hidden)})
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--town-runs", type=Path, default=Path("experiments/runs/final"))
    parser.add_argument("--scenario-runs", type=Path, default=Path("experiments/runs/assistance"))
    parser.add_argument("--curriculum-runs", type=Path, default=Path("experiments/runs/assistance-curriculum"))
    parser.add_argument("--output", type=Path, default=Path("experiments/resident_assistance.json"))
    args = parser.parse_args()
    torch.set_num_threads(1)
    with tempfile.TemporaryDirectory() as directory:
        layout = Path(directory) / "city42.json"
        layout.write_text(generate_city(CityConfig(seed=42)).model_dump_json(), encoding="utf-8")
        rows = suite(args.town_runs, args.scenario_runs, args.curriculum_runs, layout)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps({"steps_per_episode": ASSISTANCE_HORIZON, "incident_step": INCIDENT_STEP,
                                      "residents": 12, "episodes": rows}, indent=2) + "\n", encoding="utf-8")
    for layout in ("seed-7", "held-out-42"):
        for controller in dict.fromkeys(row["controller"] for row in rows):
            for incident in (False, True):
                batch = [r for r in rows if r["layout"] == layout and r["controller"] == controller and r["incident"] == incident]
                metrics = {field: round(float(np.mean([r[field] for r in batch])), 3)
                           for field in ("help_delivered", "recipient_recovery_rate", "helper_hunger", "hungry_helper_count")}
                print(layout, controller, "incident" if incident else "control", metrics)


if __name__ == "__main__":
    main()
