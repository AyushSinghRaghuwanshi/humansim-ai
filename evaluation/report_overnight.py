"""Generate the morning report after the separate training worktree records completion."""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
from statistics import mean
from time import sleep

ROOT = Path(__file__).resolve().parents[1]
TRAINING_SEEDS = (7, 11, 13)
LAYOUTS = (42, 77)
EPISODE_SEEDS = tuple(range(10201, 10211))
CONTROLLERS = ("learned", "masked", "archived rules")
METRICS = {
    "child_alone_hours": "Hours alone per child",
    "school_pickups": "School pickups",
    "child_wellbeing_mean": "Episode-average child wellbeing",
    "partner_minutes": "Partner minutes per resident",
    "hunger": "Hunger at final 06:00 sample",
    "social_reward": "Social objective",
}
HYPOTHESES = {
    "H27": ("masked", "child_alone_hours", -1),
    "H28": ("masked", "school_pickups", 1),
    "H29": ("archived rules", "child_wellbeing_mean", 1),
    "H30": ("masked", "partner_minutes", 1),
}
EXPECTED = {(controller, seed, layout) for controller in CONTROLLERS for seed in EPISODE_SEEDS for layout in LAYOUTS}


def load(directory):
    datasets, issues = {}, []
    for training_seed in TRAINING_SEEDS:
        candidates = sorted(directory.glob(f"evaluation*-{training_seed}.json"))
        if len(candidates) != 1:
            issues.append(f"Training seed {training_seed} has {len(candidates)} matching evaluation files.")
            continue
        try:
            raw = json.loads(candidates[0].read_text(encoding="utf-8-sig"))
            rows = raw["rows"]
            indexed = {(row["controller"], row["seed"], row["layout"]): row for row in rows}
            if len(rows) != len(EXPECTED) or set(indexed) != EXPECTED:
                raise ValueError("controller, episode or layout coverage differs from the registered study")
            for row in rows:
                for metric in METRICS:
                    value = row[metric]
                    if value is not None and (not isinstance(value, (int, float)) or not math.isfinite(value)):
                        raise ValueError(f"invalid value for {metric}")
        except (OSError, KeyError, TypeError, ValueError) as error:
            issues.append(f"{candidates[0].name} could not be verified ({error}).")
            continue
        datasets[training_seed] = indexed
    return datasets, issues


def samples(datasets, metric, other):
    """One paired sample per episode seed, averaged over matched layouts and training seeds."""
    left, right = [], []
    for episode in EPISODE_SEEDS:
        by_training_seed = []
        for dataset in datasets:
            pairs = [(dataset["learned", episode, layout][metric], dataset[other, episode, layout][metric])
                     for layout in LAYOUTS]
            valid = [pair for pair in pairs if all(value is not None for value in pair)]
            if valid:
                a, b = zip(*valid)
                by_training_seed.append((mean(a), mean(b)))
        if by_training_seed:
            a, b = zip(*by_training_seed)
            left.append(mean(a))
            right.append(mean(b))
    return left, right


def outcome(report, direction):
    if not report:
        return "Insufficient pairs"
    low, high = report["ci95"]
    flag = 1 if low > 0 else -1 if high < 0 else 0
    if flag and report["p_permutation"] < 0.05:
        return "Supported" if flag == direction else "Reversed"
    return "Inconclusive" if report["mean_difference"] else "Unsupported (zero mean difference)"


def table(datasets, rng):
    import numpy as np
    from evaluation.evaluate_v2 import paired

    lines = [
        "| Metric | Contrast | Learned mean | Comparator mean | Difference [95% CI] | p | Episode pairs | Hypothesis |",
        "|---|---|---:|---:|---:|---:|---:|---|",
    ]
    for metric, title in METRICS.items():
        for comparator in CONTROLLERS[1:]:
            left, right = samples(datasets, metric, comparator)
            report = paired(np.asarray(left), np.asarray(right), rng) if len(left) >= 3 else None
            hypothesis = next(((name, direction) for name, (other, key, direction) in HYPOTHESES.items()
                               if other == comparator and key == metric), None)
            note = f"{hypothesis[0]} {outcome(report, hypothesis[1])}" if hypothesis else "Descriptive"
            a, b = (f"{mean(left):.4g}", f"{mean(right):.4g}") if left else ("—", "—")
            if report:
                low, high = report["ci95"]
                change = f"{report['mean_difference']:+.4g} [{low:+.4g}, {high:+.4g}]"
                p = f"{report['p_permutation']:.4f}"
            else:
                change = p = "—"
            lines.append(f"| {title} | {comparator} | {a} | {b} | {change} | {p} | {len(left)} | {note} |")
    return "\n".join(lines)


def render(directory, checks):
    import numpy as np

    data, issues = load(directory)
    lines = [
        "# Overnight family policy results",
        "",
        "The overnight training and evaluation used commit efd4e78, before the nutrition",
        "and community changes. Hunger in these files is the final 06:00 sample. Each",
        "controller played both British layouts, seeds 42 and 77, across the ten registered",
        "world seeds with 20 residents for three game days.",
        "",
        "Differences are learned minus comparator. The report pairs layouts by world seed and",
        "averages paired layouts and training seeds within each world seed for pooled tests.",
        "The bootstrap and sign-flip tests use world seeds as units. Intervals describe the",
        "held-out episodes for these trained actors. Missing child outcomes drop only the",
        "affected layout pair. No multiplicity correction was applied.",
    ]
    if issues:
        lines += ["", "## Output verification", "", *(f"- {issue}" for issue in issues)]
    for seed in TRAINING_SEEDS:
        training_path = directory / f"seed-{seed}" / f"expanded-{seed}" / "training.json"
        try:
            checkpoint = json.loads(training_path.read_text(encoding="utf-8-sig"))
            if checkpoint.get("seed") != seed or type(checkpoint.get("steps")) is not int:
                raise ValueError("training metadata does not match the requested seed")
        except (OSError, ValueError):
            lines += ["", f"Training seed {seed} has no verified decision count."]
        else:
            lines += ["", f"Training seed {seed} completed {checkpoint['steps']:,} resident decisions."]
    rng = np.random.default_rng(2026)
    if len(data) == len(TRAINING_SEEDS):
        lines += ["", "## All three training seeds pooled", "", table(list(data.values()), rng)]
    for seed, dataset in data.items():
        lines += ["", f"## Training seed {seed}", "", table([dataset], rng)]
    lines += ["", "## Development and verification", "",
              "- Integrated the schema 7 target-selection actor and recorded H31–H32.",
              "- Added whole-episode nutrition metrics. The original environment was used for the pilot replay.",
              "- Added schema 8 invitations, explicit participation, venue context and closing effects in Python and JavaScript.",
              "- Imported Coventry as an attributed, pedestrian-only held-out town.",
              f"- {checks}", "",
              "## Prepared community experiment", "",
              "These are the commands prepared for a later authorised run.", ""]
    commands = (ROOT / "docs/COMMUNITY_EXPERIMENT.md").read_text(encoding="utf-8")
    fence = chr(96) * 3
    start = commands.index(f"{fence}powershell")
    end = commands.index(fence, start + len(fence))
    lines.append(commands[start:end + len(fence)])
    return "\n".join(lines) + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--overnight", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=ROOT / "docs/OVERNIGHT_RESULTS.md")
    parser.add_argument("--checks", default="See PROJECT_STATUS.md for local verification.")
    parser.add_argument("--wait", action="store_true")
    args = parser.parse_args()
    status = args.overnight / "status.txt"
    while not status.is_file() or "all done" not in status.read_text(encoding="utf-8-sig").casefold():
        if not args.wait:
            parser.error("the overnight worktree has not recorded completion")
        sleep(60)
    report = render(args.overnight, args.checks)
    temporary = args.output.with_suffix(".md.tmp")
    temporary.write_text(report, encoding="utf-8")
    temporary.replace(args.output)
    print(f"Wrote {args.output}", flush=True)


if __name__ == "__main__":
    main()
