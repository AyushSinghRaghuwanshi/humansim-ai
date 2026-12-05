"""Plot direct assistance and recipient recovery for matched incidents."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from statistics import mean

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt


def plot(source: Path, destination: Path):
    rows = json.loads(source.read_text(encoding="utf-8"))["episodes"]
    layouts = (("seed-7", "Training city"), ("held-out-42", "Held-out city"))
    controllers = (("rules", "Rules", "#66778b"), ("town PPO", "Town PPO", "#7778a9"),
                   ("assistance PPO", "Scenario PPO", "#a9753c"), ("curriculum PPO", "Curriculum PPO", "#18796f"),
                   ("curriculum PPO, need hidden", "Need feature hidden", "#507a73"))
    metrics = (("help_delivered", "Direct aid per recipient", 1),
               ("recipient_recovery_rate", "Recipients reaching 74% health", 100))
    fig, axes = plt.subplots(1, 2, figsize=(10.6, 4.3))
    fig.patch.set_facecolor("#faf8f3")
    fig.suptitle("Cooperation after a local incident", x=0.065, y=0.96, ha="left", fontsize=18, fontweight="bold")
    fig.text(0.065, 0.885, "Means across matched incident episodes. Higher values indicate more assistance or recovery.",
             color="#475266", fontsize=10)
    for ax, (key, title, scale) in zip(axes, metrics, strict=True):
        ax.set_facecolor("#faf8f3")
        ax.set_axisbelow(True)
        ax.grid(axis="y", color="#dfdcd3")
        for i, (controller, label, color) in enumerate(controllers):
            for j, (layout, _) in enumerate(layouts):
                batch = [row[key] * scale for row in rows
                         if row["controller"] == controller and row["layout"] == layout and row["incident"]]
                ax.bar(j + (i - 2) * 0.15, mean(batch), color=color, width=0.135, label=label if j == 0 else None)
        ax.set_title(title, loc="left", fontsize=12, fontweight="bold")
        ax.set_xticks(range(len(layouts)), [label for _, label in layouts])
        ax.tick_params(axis="both", length=0, labelsize=9)
        ax.spines[:].set_visible(False)
        if scale == 100:
            ax.set_ylabel("Percent")
    handles, labels = axes[0].get_legend_handles_labels()
    fig.legend(handles, labels, loc="lower center", bbox_to_anchor=(0.5, 0.025), frameon=False, ncols=5, fontsize=9)
    fig.subplots_adjust(left=0.075, right=0.98, bottom=0.2, top=0.76, wspace=0.29)
    destination.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(destination, dpi=175, facecolor=fig.get_facecolor())
    plt.close(fig)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=Path("experiments/resident_assistance.json"))
    parser.add_argument("--output", type=Path, default=Path("docs/resident-assistance.png"))
    args = parser.parse_args()
    plot(args.input, args.output)
