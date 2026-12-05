import re
from pathlib import Path

import numpy as np

from environments.junction import ALL_RED, AMBER, FEATURES, MAX_GREEN, MIN_GREEN, Junction, actuated_policy, fixed_policy

ROOT = Path(__file__).resolve().parents[1]


def run(policy, seed=1):
    env = Junction()
    obs, _ = env.reset(seed=seed)
    greens, done = [], False
    while not done:
        before = (env.stage, env.axis, env.time)
        obs, _, done, _, _ = env.step(policy(obs))
        greens.append(before)
    return env, greens


def test_safety_envelope_holds_for_any_actions():
    for policy in (lambda o: 1, lambda o: 0, lambda o: int(np.random.default_rng(0).random() < 0.5)):
        env, trace = run(policy)
        # Green lengths: every green that ended did so between the minimum and the maximum.
        lengths, current = [], 0
        for stage, _, _ in trace:
            if stage == "green":
                current += 1
            elif current:
                lengths.append(current)
                current = 0
        lengths = lengths[1:]  # the episode starts part-way through a green
        assert lengths and min(lengths) >= MIN_GREEN and max(lengths) <= MAX_GREEN + 1
        assert env.stats["switches"] >= 1


def test_max_pressure_beats_the_timer_on_average():
    fixed = np.mean([run(fixed_policy, s)[0].stats["car_wait"] for s in range(8)])
    pressure = np.mean([run(actuated_policy, s)[0].stats["car_wait"] for s in range(8)])
    assert pressure < fixed


def test_features_match_the_browser():
    source = (ROOT / "frontend/src/traffic/signals.js").read_text(encoding="utf-8")
    block = re.search(r"SIGNAL_FEATURES = \[(.*?)\];", source, re.S).group(1)
    assert re.findall(r"'([^']+)'", block) == list(FEATURES)
    for name, value in (("minGreen", MIN_GREEN), ("maxGreen", MAX_GREEN), ("amber", AMBER), ("allRed", ALL_RED)):
        assert re.search(rf"{name}: {value:g}\b", source), name
