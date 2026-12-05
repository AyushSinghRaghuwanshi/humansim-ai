import asyncio
import json

import numpy as np
import pytest

httpx = pytest.importorskip("httpx")
pytest.importorskip("fastapi")

from backend.resident_api import ACTOR, app, lifespan
from simulation.residents import ACTIONS, FEATURES


def test_python_service_matches_the_exported_pytorch_reference():
    actor = json.loads(ACTOR.read_text(encoding="utf-8"))
    reference = actor["parity"]
    async def exercise():
        async with lifespan(app), httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            return (await client.get("/health")).json(), await client.post(
                "/v1/residents/decisions", json={"observations": [reference["observation"]]})

    model, response = asyncio.run(exercise())
    assert model["features"] == list(FEATURES)
    assert model["training_samples"] == actor["steps"]
    assert response.status_code == 200
    decision = response.json()["decisions"][0]
    np.testing.assert_allclose([decision["probabilities"][action] for action in ACTIONS],
                               reference["probabilities"], atol=1e-6, rtol=0)
    assert decision["action"] == ACTIONS[int(np.argmax(reference["probabilities"]))]


def test_python_service_rejects_invalid_observations():
    async def exercise():
        async with lifespan(app), httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            for observations in ([], [[0.5]], [[2.0] * len(FEATURES)]):
                response = await client.post("/v1/residents/decisions", json={"observations": observations})
                assert response.status_code == 422

    asyncio.run(exercise())
