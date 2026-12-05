"""Load a versioned PPO actor and evaluate it in batches without SB3."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from simulation.residents import ACTIONS, FEATURES, schema


class ResidentActor:
    def __init__(self, path: Path):
        model = json.loads(path.read_text(encoding="utf-8"))
        if any(model.get(key) != value for key, value in schema().items()):
            raise ValueError("The actor's observation and action contract differs from the simulator")
        self.variant = model["variant"]
        self.steps = model["steps"]
        self.mask = model["mask"]
        if any(type(i) is not int or not 0 <= i < len(FEATURES) for i in self.mask):
            raise ValueError("Invalid observation mask")
        self.layers = []
        inputs = len(FEATURES)
        layers = model["layers"]
        if not layers or len(layers) > 5:
            raise ValueError("Invalid actor depth")
        for index, layer in enumerate(layers):
            weights = np.asarray(layer["weights"], dtype=np.float32)
            bias = np.asarray(layer["bias"], dtype=np.float32)
            last = index == len(layers) - 1
            if (bias.ndim != 1 or not 1 <= bias.size <= 128 or weights.shape != (bias.size, inputs)
                    or (last and bias.size != len(ACTIONS)) or not np.isfinite(weights).all()
                    or not np.isfinite(bias).all() or layer["activation"] != ("linear" if last else "tanh")):
                raise ValueError("Invalid actor layer dimensions, values or activation")
            self.layers.append((weights, bias))
            inputs = bias.size

    def probabilities(self, observations) -> np.ndarray:
        values = np.array(observations, dtype=np.float32, copy=True)
        if values.ndim != 2 or values.shape[1] != len(FEATURES) or not np.isfinite(values).all():
            raise ValueError("Expected a finite two-dimensional observation batch")
        values[:, self.mask] = 0.5
        for index, (weights, bias) in enumerate(self.layers):
            values = values @ weights.T + bias
            if index < len(self.layers) - 1:
                values = np.tanh(values)
        values -= values.max(axis=1, keepdims=True)
        values = np.exp(values)
        return values / values.sum(axis=1, keepdims=True)
