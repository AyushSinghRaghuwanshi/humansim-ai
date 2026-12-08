"""Load a versioned PPO actor and evaluate it in batches without SB3."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from simulation.community_policy import COMMUNITY_SCHEMA
from simulation.decision_catalogue import DECISION_SCHEMA
from simulation.family_decisions import ACTIONS5, ACTIONS6, FAMILY_SCHEMA, FEATURES5, FEATURES6, HOURS_SCHEMA
from simulation.residents import ACTIONS, FEATURES, SCHEMA_VERSION
from simulation.social import ACTIONS4, FEATURES4, SCHEMA4


def compatible(model: dict) -> bool:
    """Older schemas are prefixes of the current one, so a version 1 actor still runs on version 2 rows."""
    features, actions = model.get("features"), model.get("actions")
    if model.get("version") == 8:  # schema 8 community actors read a prefix of schema 9
        return (model.get("reward_revision") == 13 and isinstance(features, list) and isinstance(actions, list)
                and features == COMMUNITY_SCHEMA["features"][:len(features)]
                and actions == COMMUNITY_SCHEMA["actions"][:len(actions)])
    for schema in (COMMUNITY_SCHEMA, DECISION_SCHEMA):
        if model.get("version") == schema["version"]:
            return all(model.get(key) == value for key, value in schema.items())
    if model.get("version") == FAMILY_SCHEMA["version"]:
        return (features == list(FEATURES5) and actions == list(ACTIONS5)
                and model.get("reward_revision") == FAMILY_SCHEMA["reward_revision"])
    if model.get("version") == HOURS_SCHEMA["version"]:
        return (features == list(FEATURES6) and actions == list(ACTIONS6)
                and model.get("reward_revision") == HOURS_SCHEMA["reward_revision"])
    if model.get("version") == SCHEMA4:  # round 8 society: exact contract
        return features == list(FEATURES4) and actions == list(ACTIONS4)
    return (isinstance(model.get("version"), int) and 1 <= model["version"] <= SCHEMA_VERSION
            and isinstance(features, list) and features == list(FEATURES[:len(features)])
            and isinstance(actions, list) and actions == list(ACTIONS[:len(actions)])
            and (model["version"] < SCHEMA_VERSION or (len(features), len(actions)) == (len(FEATURES), len(ACTIONS))))


class ResidentActor:
    def __init__(self, path: Path):
        model = json.loads(path.read_text(encoding="utf-8"))
        if not compatible(model):
            raise ValueError("The actor's observation and action contract differs from the simulator")
        self.version = model["version"]
        self.features = len(model["features"])
        self.actions = len(model["actions"])
        self.variant = model["variant"]
        self.steps = model["steps"]
        self.family_needs_revision = model.get("family_needs_revision")
        self.mask = model["mask"]
        if any(type(i) is not int or not 0 <= i < self.features for i in self.mask):
            raise ValueError("Invalid observation mask")
        self.layers = []
        inputs = self.features
        layers = model["layers"]
        if not layers or len(layers) > 5:
            raise ValueError("Invalid actor depth")
        for index, layer in enumerate(layers):
            weights = np.asarray(layer["weights"], dtype=np.float32)
            bias = np.asarray(layer["bias"], dtype=np.float32)
            last = index == len(layers) - 1
            if (bias.ndim != 1 or not 1 <= bias.size <= 128 or weights.shape != (bias.size, inputs)
                    or (last and bias.size != self.actions) or not np.isfinite(weights).all()
                    or not np.isfinite(bias).all() or layer["activation"] != ("linear" if last else "tanh")):
                raise ValueError("Invalid actor layer dimensions, values or activation")
            self.layers.append((weights, bias))
            inputs = bias.size

    def probabilities(self, observations, available=None) -> np.ndarray:
        values = np.array(observations, dtype=np.float32, copy=True)
        supported_widths = (self.features, len(FEATURES), len(FEATURES4), len(FEATURES5), len(FEATURES6),
                            len(DECISION_SCHEMA["features"]), len(COMMUNITY_SCHEMA["features"]))
        if (values.ndim != 2 or values.shape[1] not in supported_widths or values.shape[1] < self.features
                or not np.isfinite(values).all()):
            raise ValueError("Expected a finite two-dimensional observation batch")
        values = values[:, :self.features]
        values[:, self.mask] = 0.5
        for index, (weights, bias) in enumerate(self.layers):
            values = values @ weights.T + bias
            if index < len(self.layers) - 1:
                values = np.tanh(values)
        if available is not None:
            allowed = np.asarray(available, dtype=bool)
            if allowed.shape != values.shape or not allowed.any(axis=1).all():
                raise ValueError("Expected a matching action mask with at least one available action per resident")
            values = np.where(allowed, values, -np.inf)
        values -= values.max(axis=1, keepdims=True)
        values = np.exp(values)
        return values / values.sum(axis=1, keepdims=True)
