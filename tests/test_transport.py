"""Exercise the actual handler envelope without AWS credentials."""

import asyncio
import io
import json

import httpx
import pytest
from policy.decision import handler
from replay.engine import Run, database

from replay import app as service
from replay import transport


@pytest.mark.parametrize("target", ["embedded", "lambda"])
def test_policy_transport(monkeypatch, target):
    monkeypatch.setattr(transport, "POLICY", target)
    monkeypatch.setenv("KOHRA_FUNCTION", "judge-policy")
    calls = []

    class Lambda:
        def invoke(self, FunctionName, InvocationType, Payload):
            assert FunctionName == "judge-policy"
            assert InvocationType == "RequestResponse"
            event = json.loads(Payload)
            calls.append(event)
            return {"Payload": io.BytesIO(json.dumps(handler(event, None)).encode())}

    monkeypatch.setattr(transport, "client", Lambda)
    assert asyncio.run(transport.invoke({"probe": "kohra-ready"})) == {"ready": True}
    run = Run(database(":memory:"), "saved", "judge")
    n = run.release()
    run.meters = 100
    asyncio.run(run.resolve(n, lambda: True))
    assert [w["cab"] for w in run.warnings()] == ["A"]
    assert len(calls) == (2 if target == "lambda" else 0)


def test_no_remote_fallback(monkeypatch):
    monkeypatch.setattr(transport, "POLICY", "lambda")

    def failed(event):
        raise TimeoutError

    monkeypatch.setattr(transport, "remote", failed)
    run = Run(database(":memory:"), "saved", "judge")
    n = run.release()
    run.meters = 100
    asyncio.run(run.resolve(n, lambda: True))
    assert run.current() == "UNKNOWN" and not run.warnings()


def test_demo_rejects_inputs_and_disables_api_caching(monkeypatch):
    monkeypatch.setattr(service, "DEMO", True)

    async def check():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=service.app), base_url="http://test"
        ) as c:
            for path in ["inputs", "vision/review", "recordings/check"]:
                assert (await c.post("/api/" + path, json={})).status_code == 403
            assert (await c.get("/api/station")).status_code == 403
            assert "no-store" in (await c.get("/api/health")).headers["cache-control"]

    asyncio.run(check())
