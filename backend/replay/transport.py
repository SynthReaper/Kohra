"""Explicit execution target. Never substitute another policy after a failure."""

import asyncio
import json
import os
from functools import lru_cache

from policy.decision import handler

POLICY = os.getenv("KOHRA_POLICY", "sam")
if POLICY not in {"embedded", "sam", "lambda"}:
    raise ValueError("Invalid KOHRA_POLICY")


@lru_cache(maxsize=1)
def client():
    import boto3
    from botocore.config import Config

    return boto3.client(
        "lambda",
        config=Config(connect_timeout=1, read_timeout=3, retries={"max_attempts": 0}),
    )


def remote(event):
    result = client().invoke(
        FunctionName=os.environ["KOHRA_FUNCTION"],
        InvocationType="RequestResponse",
        Payload=json.dumps(event).encode(),
    )
    with result["Payload"] as payload:
        if result.get("FunctionError"):
            raise RuntimeError("Lambda execution failed")
        return json.load(payload)


async def invoke(data):
    if POLICY == "sam":
        import httpx

        async with httpx.AsyncClient(timeout=3, trust_env=False) as http:
            response = await http.post("http://127.0.0.1:3011/evaluate", json=data)
            response.raise_for_status()
            return response.json()

    event = {"body": json.dumps(data, allow_nan=False)}
    if POLICY == "lambda":
        result = await asyncio.to_thread(remote, event)
    else:
        result = handler(event, None)
    if result["statusCode"] != 200:
        raise ValueError("Policy rejected input")
    return json.loads(result["body"])
