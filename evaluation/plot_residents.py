"""Reproduce the research figure from the saved resident evaluation."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np


def plot(results: Path, destination: Path):
    data = json.loads(results.read_text(encoding="utf-8"))
    rows = data["episodes"]
    layouts = [("seed-7", "Training layout"), ("held-out-42", "Held-out layout")]
    controllers = [("rules", "Resident rules", "#465568"), ("basic", "Basic PPO", "#5c4bc0"),
                   ("conditioned", "Conditioned PPO", "#13817c")]
    panels = [("reward", "Episode return", 1), ("health", "Final health (%)", 100),
              ("goals", "Destinations reached", 1)]
    fig, axes = plt.subplots(1, len(panels), figsize=(11.8, 4.6))
    fig.patch.set_facecolor("#faf8f3")
    fig.suptitle("HumanSim resident policy evaluation", x=0.055, y=0.95, ha="left", fontsize=19, fontweight="bold")
    fig.text(0.055, 0.875, "Bars show mean per resident. Each dot is one matched episode mean.", fontsize=10, color="#384459")
    for ax, (metric, label, scale) in zip(axes, panels, strict=True):
        ax.set_facecolor("#faf8f3")
        ax.grid(axis="y", color="#dbd9d3", zorder=0)
        ax.set_axisbelow(True)
        for i, (controller, name, color) in enumerate(controllers):
            offset = (i - 1) * 0.22
            for n, (layout, _) in enumerate(layouts):
                values = [row[metric] * scale for row in rows if row["layout"] == layout and row["controller"] == controller]
                ax.bar(n + offset, np.mean(values), width=0.19, color=color, alpha=0.85, label=name if n == 0 else None)
                ax.scatter(n + offset + np.linspace(-0.038, 0.038, len(values)), values, s=16,
                           facecolors="#faf8f3", edgecolors=color, linewidths=0.9, zorder=4)
        if metric == "health":
            ax.set_ylim(0, 108)
        ax.axhline(0, color="#625e55", linewidth=0.8)
        ax.set_title(label, loc="left", fontsize=11, fontweight="bold")
        ax.set_xticks(range(len(layouts)), [name for _, name in layouts], fontsize=8)
        ax.spines[["top", "right", "bottom", "left"]].set_visible(False)
        ax.tick_params(axis="both", length=0, labelsize=8)
    handles, labels = axes[0].get_legend_handles_labels()
    fig.legend(handles, labels, loc="lower left", bbox_to_anchor=(0.047, 0.025), frameon=False, ncols=3)
    fig.subplots_adjust(left=0.06, right=0.985, bottom=0.22, top=0.75, wspace=0.34)
    destination.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(destination, dpi=175, facecolor=fig.get_facecolor())
    plt.close(fig)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=Path("experiments/resident_evaluation.json"))
    parser.add_argument("--output", type=Path, default=Path("docs/resident-evaluation.png"))
    args = parser.parse_args()
    plot(args.input, args.output)
