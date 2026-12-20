import asyncio
import json
import os
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from replay.archive import Archive, verify
from replay.engine import Run, database
from replay.inputs import Input, Observation, Preflight
from replay.station import reports
from replay.transport import POLICY, invoke
from vision.model import predict, uploaded
from vision.scene import load_scene

ROOT = Path(__file__).resolve().parents[2]
LOCAL = ROOT / ".local"
LOCAL.mkdir(exist_ok=True)
db = database(os.getenv("KOHRA_DB", str(LOCAL / "kohra.sqlite")))
sessions = {}
starts = {}
MAX_SESSIONS = 32
MAX_JOBS = 8
tasks = set()
DEMO = os.getenv("KOHRA_DEMO") == "1"
vision = "warming"
policy_status = "warming"


def background(coro):
    task = asyncio.create_task(coro)
    tasks.add(task)
    task.add_done_callback(tasks.discard)


async def warm():
    global vision
    try:
        await asyncio.to_thread(predict, "delhi", "local")
        await asyncio.to_thread(load_scene)
        vision = "ready"
    except Exception as e:
        print("Local inference unavailable:", e)
        vision = "unavailable"


async def probe():
    global policy_status
    while True:
        try:
            if await invoke({"probe": "kohra-ready"}) == {"ready": True}:
                policy_status = "ready"
                return
        except Exception as exc:
            print("Policy unavailable", type(exc).__name__)
        policy_status = "offline"
        await asyncio.sleep(4)


@asynccontextmanager
async def lifespan(app):
    global vision
    if DEMO:
        vision = "disabled"
    else:
        background(warm())
    background(probe())
    yield


app = FastAPI(title="Kohra", lifespan=lifespan)


app.get("/api/station")(reports)


class Start(BaseModel):
    requestId: str = Field(min_length=1, max_length=64)
    mode: Literal["local", "saved"]
    scene: Literal["fog", "mist", "highway"] = "fog"


class Control(BaseModel):
    commandId: str = Field(min_length=1, max_length=64)
    action: Literal["release", "cut", "restore", "duplicate"]


class Receipt(BaseModel):
    kind: Literal["started", "ended", "blocked"]
    latency: float | None = Field(None, ge=0, le=60000)


@app.middleware("http")
async def limit(request: Request, call_next):
    if DEMO and request.url.path.rstrip("/") in {
        "/api/station", "/api/inputs", "/api/vision/review", "/api/recordings/check"
    }:
        return JSONResponse({"detail": "Saved replay only"}, status_code=403)
    if request.method == "POST":
        size = request.headers.get("content-length", "")
        if not size.isdecimal() or len(size) > 8 or int(size) > 6500000:
            return JSONResponse(
                {"detail": "Body missing or too large"}, status_code=413
            )
        if not 1 <= len(request.headers.get("x-session", "")) <= 100:
            return JSONResponse({"detail": "Session required"}, status_code=400)
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "private, no-store"
    return response


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    # Never echo a submitted photograph in a validation response.
    err = exc.errors()[0]
    return JSONResponse(
        {"detail": str(err["loc"][-1]) + ": " + err["msg"]}, status_code=422
    )


def owner(session, rid=None):
    run = sessions.get(session)
    if not run or (rid and rid != run.id) or time.monotonic() - run.last_seen > 1800:
        raise HTTPException(409, "Run expired or not owned by this session")
    run.last_seen = time.monotonic()
    return run


def reserve(session):
    for key, r in list(sessions.items()):
        if time.monotonic() - r.last_seen > 1800:
            sessions.pop(key)
            starts.pop(key, None)
    if (session not in sessions and len(sessions) >= MAX_SESSIONS) or len(
        tasks
    ) >= MAX_JOBS:
        raise HTTPException(429, "Replay capacity reached. Retry later.")


def dispatch(r, blob=None):
    background(r.resolve(r.n, lambda: sessions.get(r.session) is r, blob=blob))


def release(r):
    reserve(r.session)
    if r.release():
        dispatch(r)


@app.get("/api/health")
async def health():
    return {
        "consoleVersion": 2,
        "execution": POLICY,
        "vision": vision,
        "policy": policy_status,
        "activeJobs": len(tasks),
        "capacity": MAX_JOBS,
    }


class CameraFrame(BaseModel):
    image: str = Field(min_length=16, max_length=6000000)
    offsetMs: int = Field(ge=0, le=3600000, strict=True)


@app.post("/api/vision/review")
async def review_frame(data: CameraFrame, x_session: str = Header()):
    """Camera evidence only. No Run, invented telemetry, policy calls or receipts."""
    import base64

    if vision != "ready":
        raise HTTPException(503, "Vision unavailable. Check setup and model files.")
    reserve(x_session)
    try:
        blob = base64.b64decode(data.image, validate=True)
        job = asyncio.create_task(asyncio.to_thread(uploaded, blob))
        tasks.add(job)
        job.add_done_callback(tasks.discard)
        camera = await asyncio.shield(job)
    except (OSError, ValueError) as exc:
        raise HTTPException(422, "Invalid camera frame") from exc
    return {
        "offsetMs": data.offsetMs,
        "camera": camera,
        "status": "UNKNOWN",
        "visibilityM": None,
        "vehicles": [],
        "warnings": [],
    }


@app.get("/api/scenario")
async def preview():
    from replay.engine import ZONE, fleet

    return {"zone": ZONE, "vehicles": fleet(0)}


def previous(session, request_id):
    if policy_status != "ready":
        raise HTTPException(503, "Waiting for policy service")
    if request_id in starts.get(session, {}):
        return owner(session, starts[session][request_id]).snapshot()
    reserve(session)


def install(session, key, r):
    sessions[session] = r
    keys = starts.setdefault(session, {})
    keys[key] = r.id
    if len(keys) > 256:
        keys.pop(next(iter(keys)))


@app.post("/api/runs")
async def start(data: Start, x_session: str = Header()):
    prior = previous(x_session, data.requestId)
    if prior:
        return prior
    if data.mode == "local" and vision != "ready":
        raise HTTPException(409, "Local model is not ready")
    r = Run(db, data.mode, x_session, data.scene)
    install(x_session, data.requestId, r)
    release(r)
    return r.snapshot()


def accept(r, obs):
    try:
        return r.ingest(obs, time.time_ns() // 1000000)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@app.get("/api/recordings/format")
async def recording_format():
    return Archive.model_json_schema()


@app.post("/api/recordings/check")
def check_recording(data: Preflight):
    try:
        return verify(data.submission, data.zone)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@app.post("/api/inputs")
async def inputs(data: Input, x_session: str = Header()):
    prior = previous(x_session, data.requestId)
    if prior:
        return prior
    if vision != "ready":
        raise HTTPException(409, "Local model is not ready")
    station = None
    if data.stationAt is not None:
        station = next(
            (row for row in await reports() if row.observedAt == data.stationAt), None
        )
        if not station or station.visibilityM != data.observation.visibilityM:
            raise HTTPException(422, "Station report changed. Reload the reports.")
        prior = previous(x_session, data.requestId)
        if prior:
            return prior
    r = Run(db, "local", x_session, data.source)
    if station:
        r.station = station.model_dump()
        r.log(f"Simulation with VIDP report · {station.raw}")
    r.monitor, r.zone = data.monitor, data.zone.model_dump()
    if data.submission:
        checked = check_recording(Preflight(submission=data.submission, zone=data.zone))
        r.bind_archive(data.submission, checked)
    blob = accept(r, data.observation)
    install(x_session, data.requestId, r)
    dispatch(r, blob)
    return r.snapshot()


@app.post("/api/runs/{rid}/observations")
async def observation(rid: str, data: Observation, x_session: str = Header()):
    r = owner(x_session, rid)
    if r.scene not in ("stream", "recording"):
        raise HTTPException(409, "A stream is required")
    reserve(x_session)
    blob = accept(r, data)
    if blob is not None:
        dispatch(r, blob)
    return r.snapshot()


@app.get("/api/runs/{rid}/audit")
async def audit(rid: str, x_session: str = Header()):
    r = owner(x_session, rid)
    result = []
    for row in db.execute(
        "SELECT n,input,output FROM samples WHERE run=? ORDER BY n DESC LIMIT 100",
        (rid,),
    ):
        result.append(
            {
                "sample": row[0],
                "input": json.loads(row[1]),
                "output": json.loads(row[2]) if row[2] else None,
            }
        )
    return {
        "run": rid,
        "execution": POLICY,
        "mode": r.mode,
        "scene": r.scene,
        "snapshot": r.snapshot(),
        "recentSamples": result,
        "matchMode": r.match_mode,
        "sourceArchive": r.archive,
        "matchedPoints": r.checked,
        "events": [
            dict(row)
            for row in db.execute(
                "SELECT ms,message FROM log WHERE run=? ORDER BY id DESC LIMIT 2000",
                (rid,),
            )
        ],
    }


@app.get("/api/runs/{rid}/snapshot")
async def snapshot(rid: str, x_session: str = Header()):
    return owner(x_session, rid).snapshot()


@app.post("/api/runs/{rid}/controls")
async def control(rid: str, data: Control, x_session: str = Header()):
    r = owner(x_session, rid)
    if r.input_tracks is not None:
        raise HTTPException(409, "Only available during replay")
    if len(r.commands) >= 2000:
        raise HTTPException(409, "Restart this replay")
    if data.commandId in r.commands:
        return r.snapshot()
    if data.action in ("release", "restore"):
        reserve(x_session)
    r.commands.add(data.commandId)
    if data.action == "release":
        release(r)
    elif data.action == "duplicate":
        r.duplicate()
    else:
        r.feed = data.action == "restore"
        r.log("Feed restored" if r.feed else "Evidence feed disconnected")
        if r.feed:
            release(r)
    return r.snapshot()


@app.post("/api/warnings/{key}/claim")
async def claim(key: str, x_session: str = Header()):
    result = owner(x_session).claim(key)
    if not result:
        raise HTTPException(409, "Already claimed or ineligible")
    return result


@app.post("/api/warnings/{key}/receipts")
async def receipt(key: str, data: Receipt, x_session: str = Header()):
    if not owner(x_session).receipt(key, data.kind, data.latency):
        raise HTTPException(409, "Invalid receipt")
    return {"accepted": True}


app.mount(
    "/", StaticFiles(directory=ROOT / "frontend/dist", html=True, check_dir=False)
)
