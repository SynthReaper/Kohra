"""Stateless Lambda policy. Times are integer milliseconds on one replay clock."""

import json
import re
from math import isfinite


VISIBILITY_LIMIT_M = 200


def number(v):
    return type(v) in (int, float) and isfinite(v)


def route(v, zone, now):
    if type(v.get("atMs")) is not int or not 0 <= now - v["atMs"] < 2000:
        return "STALE_POSITION"
    if v.get("segment") != zone["id"]:
        return "WRONG_SEGMENT"
    if v.get("direction") not in ("N", "S"):
        return "UNKNOWN_DIRECTION"
    if v["direction"] != zone["direction"]:
        return "OPPOSITE_DIRECTION"
    if not number(v.get("m")) or not number(v.get("speedMps")) or v["speedMps"] <= 0:
        return "NOT_APPROACHING"
    distance = (
        (zone["startM"] - v["m"])
        if zone["direction"] == "N"
        else (v["m"] - zone["endM"])
    )
    if distance <= zone["startM"] - zone["endM"]:
        return "PASSED_ZONE"
    if distance <= 0:
        return "IN_ZONE"
    return "APPROACHING" if distance <= zone.get("rangeM", 1500) else "OUTSIDE_RANGE"


def evidence(x):
    c, s, now = x["camera"], x["sensor"], x["nowMs"]
    for obs in (c, s):
        if any(obs.get(k) != x[k] for k in ("run", "episode", "sample")):
            return "UNKNOWN", 0
        if (
            obs.get("segment") != x["zone"]["id"]
            or obs.get("direction") != x["zone"]["direction"]
        ):
            return "UNKNOWN", 0
        if type(obs.get("capturedMs")) is not int or not 0 <= obs["capturedMs"] <= now:
            return "UNKNOWN", 0
    expiry = min(c["capturedMs"], s["capturedMs"]) + 6000
    if now >= expiry or abs(c["capturedMs"] - s["capturedMs"]) >= 2000:
        return "UNKNOWN", expiry
    if c.get("candidate") not in ("fog_haze", "other") or s.get("unit") != "m":
        return "UNKNOWN", expiry
    if not number(s.get("visibilityM")) or s["visibilityM"] < 0:
        return "UNKNOWN", expiry
    fog = c["candidate"] == "fog_haze"
    if fog != (s["visibilityM"] <= VISIBILITY_LIMIT_M):
        return "CONFLICT", expiry
    return ("CONFIRMED" if fog else "NO_CONFIRMED_FOG"), expiry


def evaluate(x):
    zone, now = x["zone"], x["nowMs"]
    if not (
        re.fullmatch(r"[A-Za-z0-9_-]{1,48}", zone["id"])
        and zone["direction"] in ("N", "S")
        and number(zone["startM"])
        and number(zone["endM"])
        and 0 <= zone["startM"] < zone["endM"] <= 1000000
        and number(zone.get("rangeM", 1500))
        and 0 < zone.get("rangeM", 1500) <= 5000
    ):
        raise ValueError("unsupported corridor")
    if type(now) is not int or now < 0 or type(x["sample"]) is not int:
        raise ValueError("invalid clock")
    ids = [v["id"] for v in x["vehicles"]]
    if (
        not 1 <= len(ids) <= 500
        or len(set(ids)) != len(ids)
        or not all(re.fullmatch(r"[a-zA-Z0-9_-]{1,32}", i) for i in ids)
    ):
        raise ValueError("invalid fleet")
    if not isinstance(x["issuedFor"], list) or not all(
        isinstance(i, str) for i in x["issuedFor"]
    ):
        raise ValueError("invalid history")
    issued = set(x["issuedFor"])
    status, expiry = evidence(x)
    rows = []
    for v in x["vehicles"]:
        reason = route(v, zone, now)
        if reason == "APPROACHING":
            if status != "CONFIRMED":
                reason = status
            elif v["id"] in issued:
                reason = "ALREADY_ISSUED"
        rows.append(
            dict(
                vehicle=v["id"],
                reason=reason,
                action="WARN" if reason == "APPROACHING" else "SUPPRESS",
            )
        )
    return dict(
        run=x["run"],
        episode=x["episode"],
        sample=x["sample"],
        evidence=status,
        expiresMs=expiry,
        decisions=rows,
        # Compare evidence only. Never issue hypothetical warnings.
        comparison=[
            {
                "visibilityM": metres,
                "status": evidence(
                    {**x, "sensor": {**x["sensor"], "visibilityM": metres}}
                )[0],
            }
            for metres in (VISIBILITY_LIMIT_M, VISIBILITY_LIMIT_M + 1)
        ]
        if status != "UNKNOWN"
        else [],
    )


def handler(event, context):
    try:
        body = json.loads(event["body"])
        if body == {"probe": "kohra-ready"}:
            return {
                "statusCode": 200,
                "headers": {"Content-Type": "application/json"},
                "body": json.dumps({"ready": True}),
            }
        result = evaluate(body)
        print(
            json.dumps(
                result
                if len(result["decisions"]) <= 10
                else {**result, "decisions": len(result["decisions"])}
            ),
            flush=True,
        )
        code = 200
    except (KeyError, TypeError, ValueError, AttributeError, OverflowError):
        result, code = {"error": "invalid replay envelope"}, 400
    return {
        "statusCode": code,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps(result, allow_nan=False),
    }
