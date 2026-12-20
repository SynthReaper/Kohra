"""Cloud-only surface checks. No account, SDK, network or model required."""

import json
from types import SimpleNamespace
from uuid import uuid4

import pytest

from hosted import app


class Memory:
    class Conflict(Exception):
        pass

    def __init__(self):
        self.items = {}
        self.exceptions = SimpleNamespace(ConditionalCheckFailedException=self.Conflict)
        self.conflict = False

    def get_item(self, TableName, Key, ConsistentRead):
        assert ConsistentRead and TableName == "sessions"
        return {"Item": self.items.get(Key["sid"]["S"])}

    def put_item(self, TableName, Item, ConditionExpression, **kwargs):
        key = Item["sid"]["S"]
        if key in self.items:
            assert ConditionExpression == "#v = :v"
            assert (
                kwargs["ExpressionAttributeValues"][":v"] == self.items[key]["version"]
            )
        else:
            assert ConditionExpression == "attribute_not_exists(sid)"
        if self.conflict:
            raise self.Conflict
        self.items[key] = Item


@pytest.fixture
def demo(monkeypatch):
    db = Memory()
    now = [100.0]
    sid = str(uuid4())
    monkeypatch.setattr(app, "store", lambda: db)
    monkeypatch.setattr(app, "time", SimpleNamespace(time=lambda: now[0]))
    monkeypatch.setenv("END_EPOCH", "3600")
    monkeypatch.setenv("TABLE", "sessions")
    monkeypatch.setattr("replay.transport.POLICY", "embedded")

    def send(path, body=None, session=sid, status=200):
        result = app.handler(
            {
                "rawPath": path,
                "headers": {"x-session": session},
                "requestContext": {
                    "http": {"method": "POST" if body is not None else "GET"}
                },
                "body": json.dumps(body) if body is not None else None,
            },
            None,
        )
        assert result["statusCode"] == status, result
        return json.loads(result["body"])

    return send, db, now


def test_restore_and_conditional_claim(demo):
    send, db, now = demo
    start = {"requestId": str(uuid4()), "mode": "saved", "scene": "fog"}
    first = send("/api/runs", start)
    assert first["status"] == "CONFLICT"
    assert send("/api/runs", start)["id"] == first["id"]
    path = "/api/runs/" + first["id"]
    send(path + "/snapshot", session=str(uuid4()), status=409)
    now[0] += 2.1
    control = {"commandId": str(uuid4()), "action": "release"}
    second = send(path + "/controls", control)
    assert second["status"] == "CONFIRMED" and second["seq"] > first["seq"]
    assert send(path + "/controls", control)["sample"] == 2
    key = "/api/warnings/" + second["warnings"][0]["key"]
    db.conflict = True
    send(key + "/claim", {}, status=409)
    db.conflict = False
    assert send(key + "/claim", {})["remainingMs"] > 0
    send(key + "/claim", {}, status=409)
    send(key + "/receipts", {"kind": "started", "latency": 80})
    now[0] += 7
    send(key + "/receipts", {"kind": "ended"})
    audit = send(path + "/audit")
    assert audit["snapshot"]["status"] == "UNKNOWN"
    assert audit["snapshot"]["warnings"][0]["ended"] is not None
    assert len(audit["recentSamples"]) == 2
    now[0] = 1901
    send(path + "/snapshot", status=409)


def test_demo_boundaries(demo):
    send, db, now = demo
    for path in ("inputs", "vision/review", "recordings/check"):
        send("/api/" + path, {}, status=403)
    send("/api/station", status=403)
    send("/../backend/hosted/app.py", status=404)
    send("/api/runs", {"mode": "local", "requestId": str(uuid4())}, status=422)
    send("/api/runs", {}, session="short", status=400)
    assert not db.items
    now[0] = 3600
    send("/api/health", status=410)
