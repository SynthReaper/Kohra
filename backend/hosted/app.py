"""API Gateway v2 adapter for the fixed, synthetic AWS demonstration."""

import asyncio
import base64
import hashlib
import json
import math
import os
import re
import time
import zlib
from contextlib import closing
from functools import lru_cache
from pathlib import Path

from replay.engine import ZONE, Run, database, fleet

PUBLIC = Path(__file__).resolve().parents[2] / "frontend/public"
TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css",
    ".js": "text/javascript",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".svg": "image/svg+xml",
    ".mp3": "audio/mpeg",
    ".jpg": "image/jpeg",
    ".json": "application/json",
    ".txt": "text/plain",
}
UUID = re.compile(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")
FIELDS = """id origin n duplicates feed state frame stamp meters camera arrived rows
    comparison error source_id last_confirmed issued_positions deadlines""".split()
# Persist data only. SQL and the list of restored attributes stay in the package.
TABLES = (
    ("SELECT * FROM captures", "INSERT INTO captures VALUES(?,?,?)"),
    ("SELECT * FROM log", "INSERT INTO log VALUES(?,?,?,?)"),
    ("SELECT * FROM samples", "INSERT INTO samples VALUES(?,?,?,?)"),
    ("SELECT * FROM warnings", "INSERT INTO warnings VALUES(?,?,?,?,?,?,?,?,?,?,?)"),
    ("SELECT * FROM receipts", "INSERT INTO receipts VALUES(?,?,?)"),
)


def respond(data, status=200, mime=None):
    headers = {
        "content-type": mime or "application/json",
        "cache-control": "public, max-age=3600"
        if mime and not mime.startswith("text/html")
        else "no-store",
        "x-content-type-options": "nosniff",
        "x-frame-options": "DENY",
        "referrer-policy": "no-referrer",
    }
    return {
        "statusCode": status,
        "headers": headers,
        "isBase64Encoded": bool(mime),
        "body": base64.b64encode(data).decode()
        if mime
        else json.dumps(data, allow_nan=False),
    }


def asset(path):
    if path in ("/", "/console/"):
        path += "index.html"
    if not re.fullmatch(r"/(?:assets/|console/)?[a-zA-Z0-9_.-]+", path):
        return respond({"detail": "Not found"}, 404)
    file = PUBLIC / path[1:]
    if file.suffix not in TYPES or not file.is_file():
        return respond({"detail": "Not found"}, 404)
    return respond(file.read_bytes(), mime=TYPES[file.suffix])


@lru_cache(maxsize=1)
def store():
    import boto3

    if os.getenv("AWS_SAM_LOCAL") == "true":
        # SAM ignores undeclared environment overrides. Never resolve a real
        # DynamoDB endpoint or use a developer's credentials in the emulator.
        return boto3.client(
            "dynamodb",
            endpoint_url="http://kohra-review-db:8000",
            aws_access_key_id="local",
            aws_secret_access_key="local",
        )
    return boto3.client("dynamodb")


def encode(run, request):
    state = {
        "request": request,
        "scene": run.scene,
        "commands": sorted(run.commands),
        "fields": {k: getattr(run, k) for k in FIELDS},
        "rows": [[list(row) for row in run.db.execute(query)] for query, _ in TABLES],
    }
    return zlib.compress(json.dumps(state, allow_nan=False).encode())


def restore(db, state):
    run = Run(db, "saved", "", state["scene"], clock=time.time)
    db.execute("DELETE FROM log")
    db.execute("UPDATE runs SET id=?", (state["fields"]["id"],))
    for key in FIELDS:
        setattr(run, key, state["fields"][key])
    run.commands = set(state["commands"])
    for rows, (_, insert) in zip(state["rows"], TABLES, strict=True):
        db.executemany(insert, rows)
    return run


def release(run):
    n = run.release()
    if n:
        asyncio.run(run.resolve(n, lambda: True))


def snapshot(run, version):
    result = run.snapshot()
    # Read-only polls need no database writes. Order same-version polls by elapsed time.
    result["seq"] = version * 10_000_000 + result["nowMs"]
    return result


def audit(run, version):
    return {
        "run": run.id,
        "execution": "lambda",
        "mode": "saved",
        "scene": run.scene,
        "snapshot": snapshot(run, version),
        "recentSamples": [
            {
                "sample": n,
                "input": json.loads(x),
                "output": json.loads(y) if y else None,
            }
            for n, x, y in run.db.execute(
                "SELECT n,input,output FROM samples ORDER BY n DESC"
            )
        ],
        "events": [
            dict(row)
            for row in run.db.execute("SELECT ms,message FROM log ORDER BY id DESC")
        ],
    }


def valid_id(value):
    return isinstance(value, str) and UUID.fullmatch(value)


def mutate(run, path, data):
    if path == f"/api/runs/{run.id}/controls":
        command, action = data.get("commandId"), data.get("action")
        if not valid_id(command) or action not in (
            "release",
            "duplicate",
            "cut",
            "restore",
        ):
            raise ValueError
        if command in run.commands:
            return None
        if len(run.commands) >= 128 or run.n >= 80:
            raise ValueError
        run.commands.add(command)
        if action == "duplicate":
            run.duplicate()
        else:
            if action != "release":
                run.feed = action == "restore"
                run.log("Feed restored" if run.feed else "Evidence feed disconnected")
            if run.feed:
                release(run)
        return None
    match = re.fullmatch(r"/api/warnings/([a-zA-Z0-9_-]+)/(claim|receipts)", path)
    if match:
        key, op = match.groups()
        if op == "claim":
            return run.claim(key) or False
        kind, latency = data.get("kind"), data.get("latency")
        if not isinstance(kind, str) or (
            latency is not None
            and (
                type(latency) not in (int, float)
                or not 0 <= latency <= 60000
                or not math.isfinite(latency)
            )
        ):
            raise ValueError
        return {"accepted": True} if run.receipt(key, kind, latency) else False
    return False


def replay(method, path, sid, data, db):
    table = os.environ["TABLE"]
    key = {"sid": {"S": hashlib.sha256(sid.encode()).hexdigest()}}
    client = store()
    item = client.get_item(TableName=table, Key=key, ConsistentRead=True).get("Item")
    version = int(item["version"]["N"]) if item else 0
    now = int(time.time())
    expires = int(item["expires"]["N"]) if item else 0
    state = json.loads(zlib.decompress(item["state"]["B"])) if expires > now else None
    result = None
    if method == "POST" and path == "/api/runs":
        request, scene = data.get("requestId"), data.get("scene", "fog")
        if (
            not valid_id(request)
            or data.get("mode") != "saved"
            or scene not in ("fog", "mist", "highway")
        ):
            raise ValueError
        if state and state["request"] == request:
            return respond(snapshot(restore(db, state), version))
        expires = min(now + 1800, int(os.environ["END_EPOCH"]))
        run = Run(db, "saved", "", scene, clock=time.time)
        release(run)
    else:
        if not state:
            return respond({"detail": "Session expired. Start a new replay."}, 409)
        request = state["request"]
        run = restore(db, state)
        if method == "GET":
            if path == f"/api/runs/{run.id}/snapshot":
                return respond(snapshot(run, version))
            if path == f"/api/runs/{run.id}/audit":
                return respond(audit(run, version))
            return respond({"detail": "Run unavailable"}, 409)
        result = mutate(run, path, data)
        if result is False:
            return respond({"detail": "Expired or ineligible"}, 409)

    payload = encode(run, request)
    if len(payload) > 350000:
        return respond({"detail": "Restart the replay"}, 409)
    # Parallel Lambda workers can read the same version. Only one claim may commit.
    condition = {"ConditionExpression": "attribute_not_exists(sid)"}
    if item:
        condition = {
            "ConditionExpression": "#v = :v",
            "ExpressionAttributeNames": {"#v": "version"},
            "ExpressionAttributeValues": {":v": item["version"]},
        }
    try:
        client.put_item(
            TableName=table,
            Item={
                **key,
                "version": {"N": str(version + 1)},
                "expires": {"N": str(expires)},
                "state": {"B": payload},
            },
            **condition,
        )
    except client.exceptions.ConditionalCheckFailedException:
        return respond({"detail": "Concurrent update. Refresh the replay."}, 409)
    return respond(result if result is not None else snapshot(run, version + 1))


def handler(event, context):
    if time.time() >= int(os.environ["END_EPOCH"]):
        return respond({"detail": "The demo has ended"}, 410)
    method, path = event["requestContext"]["http"]["method"], event["rawPath"]
    if method == "GET":
        if not path.startswith("/api/"):
            return asset(path)
        if path == "/api/health":
            return respond(
                {
                    "consoleVersion": 2,
                    "execution": "lambda",
                    "vision": "disabled",
                    "policy": "ready",
                }
            )
        if path == "/api/scenario":
            return respond({"zone": ZONE, "vehicles": fleet(0)})
    if method not in ("GET", "POST") or not path.startswith(
        ("/api/runs", "/api/warnings/")
    ):
        return respond({"detail": "Saved replay only"}, 403)
    headers = event.get("headers") or {}
    sid = headers.get("x-session")
    body = event.get("body") or "{}"
    if not valid_id(sid) or len(body) > 1024 or event.get("isBase64Encoded"):
        return respond({"detail": "Invalid replay request"}, 400)
    try:
        data = json.loads(body)
        if not isinstance(data, dict):
            raise ValueError
        with closing(database(":memory:")) as db:
            return replay(method, path, sid, data, db)
    except (ValueError, RecursionError):
        return respond({"detail": "Invalid replay request"}, 422)
