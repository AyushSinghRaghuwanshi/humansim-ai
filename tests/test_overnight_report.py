import json

from evaluation.report_overnight import EXPECTED, METRICS, TRAINING_SEEDS, load, render, samples


def test_report_validates_all_conditions_and_uses_episode_pairs(tmp_path):
    # Synthetic coverage test. These rows are created only in the test directory.
    for training_seed in TRAINING_SEEDS:
        rows = [{"controller": controller, "seed": seed, "layout": layout,
                 **{metric: 1.0 if controller == "learned" else 2.0 for metric in METRICS}}
                for controller, seed, layout in sorted(EXPECTED)]
        rows[0]["child_alone_hours"] = None
        (tmp_path / f"evaluation-{training_seed}.json").write_text(json.dumps({"rows": rows}), encoding="utf-8")
        run = tmp_path / f"seed-{training_seed}" / f"expanded-{training_seed}"
        run.mkdir(parents=True)
        (run / "training.json").write_text(json.dumps({"seed": training_seed, "steps": 42}), encoding="utf-8")
    datasets, issues = load(tmp_path)
    assert not issues
    left, right = samples(datasets.values(), "child_alone_hours", "archived rules")
    assert len(left) == len(right) == 10
    assert left == [1.0] * 10
    assert right == [2.0] * 10
    report = render(tmp_path, "Synthetic test.")
    assert "H27 Supported" in report
    assert "H28 Reversed" in report
    assert "All three training seeds pooled" in report
    assert "Training seed 13 completed 42 resident decisions." in report
    assert "--communities --from-scratch" in report
