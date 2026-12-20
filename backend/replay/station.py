"""Airport observations for historical simulation only."""

import asyncio
import re
import ssl
import time

import httpx
from fastapi import HTTPException
from pydantic import BaseModel

URL = "https://aviationweather.gov/api/data/metar?ids=VIDP&format=json&hours=6"
_lock = asyncio.Lock()
_retry = 0
_cache = []


class Report(BaseModel):
    observedAt: int
    visibilityM: int
    raw: str


def parse(rows, now):
    reports = {}
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict) or row.get("icaoId") != "VIDP":
            continue
        at, raw = row.get("obsTime"), row.get("rawOb")
        if type(at) is not int or not 0 <= now - at < 21600 or not isinstance(raw, str):
            continue
        # Only metric prevailing visibility immediately following wind. Ignore
        # CAVOK, runway ranges, trends and open-ended visibility codes.
        match = re.match(
            r"^(?:METAR |SPECI )?VIDP (\d{6})Z (?:AUTO )?(?:VRB|\d{3})\d{2,3}"
            r"(?:G\d{2,3})?KT (?:\d{3}V\d{3} )?(\d{4})(?: |$)",
            raw,
        )
        if not match or match[1] != time.strftime("%d%H%M", time.gmtime(at)):
            continue
        meters = int(match[2])
        if 0 < meters < 9999:
            reports[at] = Report(observedAt=at * 1000, visibilityM=meters, raw=raw)
    return [reports[t] for t in sorted(reports, reverse=True)]


def fetch():
    response = httpx.get(
        URL,
        verify=ssl.create_default_context(),
        timeout=4,
        headers={"User-Agent": "Kohra/1.0 github.com/SynthReaper/Kohra"},
    )
    return parse(response.raise_for_status().json(), time.time())


async def reports() -> list[Report]:
    global _cache, _retry
    async with _lock:
        if time.monotonic() >= _retry:
            _retry = time.monotonic() + 90
            fresh = []
            for attempt in range(2):
                try:
                    fresh = await asyncio.to_thread(fetch)
                    break
                except (httpx.TimeoutException, httpx.NetworkError):
                    if not attempt:
                        await asyncio.sleep(0.3)
                except (httpx.HTTPError, ValueError, OSError):
                    break
            if fresh:
                _cache = fresh
            else:
                _retry = time.monotonic() + 10
        # A report can age out between refreshes, including during an outage.
        now_ms = time.time() * 1000
        _cache = [r for r in _cache if 0 <= now_ms - r.observedAt < 21_600_000]
        if not _cache:
            _retry = min(_retry, time.monotonic() + 10)
            raise HTTPException(
                503,
                "No recent VIDP reports available. Retry in 10 seconds or choose manual simulation.",
            )
        return _cache
