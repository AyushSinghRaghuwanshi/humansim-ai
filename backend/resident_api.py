"""Optional local Python inference service for HumanSim experiments."""

from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated

from fastapi import FastAPI, Request
from pydantic import BaseModel, Field

from agents.resident_actor import ResidentActor
from simulation.residents import ACTIONS, FEATURES, schema

ACTOR = Path(__file__).resolve().parents[1] / "frontend/public/models/residents-ppo.json"
Feature = Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
Observation = Annotated[list[Feature], Field(min_length=len(FEATURES), max_length=len(FEATURES))]


class DecisionBatch(BaseModel):
    observations: list[Observation] = Field(min_length=1, max_length=128)


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.actor = ResidentActor(ACTOR)
    yield


app = FastAPI(title="HumanSim resident inference", lifespan=lifespan)


@app.get("/health")
def health(request: Request):
    actor = request.app.state.actor
    return {"status": "ok", "variant": actor.variant, "training_samples": actor.steps, **schema()}


@app.post("/v1/residents/decisions")
def decisions(batch: DecisionBatch, request: Request):
    policy = request.app.state.actor
    probabilities = policy.probabilities(batch.observations)
    return {"decisions": [{"action": ACTIONS[int(row.argmax())], "probabilities": dict(zip(ACTIONS, row.tolist(), strict=True))}
                          for row in probabilities]}
