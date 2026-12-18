"""Single event-loop writer. Workers never mutate replay state."""

import asyncio
import json
import sqlite3
import time
from pathlib import Path
from uuid import uuid4

import httpx

from policy.decision import route
from vision.model import predict, uploaded

SCENE = json.loads(
    (Path(__file__).resolve().parents[1] / "scenarios/nh44.json").read_text()
)
ZONE = SCENE["zone"]


def fleet(ms):
    at = ms // 500 * 500
    return [
        dict(
            v,
            atMs=at,
            segment=ZONE["id"],
            m=round(
                v["m"]
                + (1 if v["direction"] == "N" else -1) * v["speedMps"] * at / 1000,
                2,
            ),
        )
        for v in SCENE["vehicles"]
    ]


def database(path):
    db = sqlite3.connect(path, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA journal_mode=WAL")
    db.executescript("""

        CREATE TABLE IF NOT EXISTS captures(run TEXT,source TEXT,hash TEXT,PRIMARY KEY(run,source));
        CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY, mode TEXT, started TEXT DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS log(id INTEGER PRIMARY KEY,run TEXT,ms INTEGER,message TEXT);
        CREATE INDEX IF NOT EXISTS log_history ON log(run,id);
        CREATE TABLE IF NOT EXISTS samples(run TEXT, n INTEGER, input TEXT, output TEXT,PRIMARY KEY(run,n));
        CREATE TABLE IF NOT EXISTS warnings(key TEXT PRIMARY KEY,run TEXT,cab TEXT,sample INTEGER,
          captured INTEGER,claimed INTEGER,started INTEGER,blocked INTEGER,ended INTEGER,
          latency REAL,lead REAL, UNIQUE(run,cab));
        CREATE TABLE IF NOT EXISTS receipts(key TEXT,kind TEXT,ms INTEGER,PRIMARY KEY(key,kind));
    """)
    return db


async def invoke(data):
    async with httpx.AsyncClient(timeout=3, trust_env=False) as client:
        response = await client.post("http://127.0.0.1:3011/evaluate", json=data)
        response.raise_for_status()
        return response.json()


class Run:
    def __init__(self, db, mode, session, scene="fog", clock=time.monotonic):
        self.db, self.mode, self.session, self.scene = db, mode, session, scene
        self.clock, self.origin = clock, clock()
        self.id = uuid4().hex[:16]
        self.zone = ZONE
        self.monitor = "A"
        self.station = None
        self.camera_epoch = self.sensor_epoch = None
        self.input_tracks = None
        self.window = 0
        self.last_seen = clock()
        self.camera_at = self.sensor_at = None
        self.image_hash = None
        self.last_confirmed = None
        self.source_id = None
        self.offset = None
        self.recorded_positions = {}
        self.issued_positions = {}
        if scene == "stream":
            self.origin -= 10
        self.n = self.duplicates = self.seq = 0
        self.feed, self.state, self.frame = True, "PENDING", "delhi"
        self.stamp, self.meters, self.camera, self.arrived = 0, None, None, None
        self.rows, self.commands = [], set()
        self.error = None
        self.last_input = None
        db.execute("INSERT INTO runs(id,mode) VALUES(?,?)", (self.id, mode))
        self.log("Replay started · " + mode)

    @property
    def now(self):
        return int((self.clock() - self.origin) * 1000)

    def log(self, msg):
        self.db.execute(
            "INSERT INTO log(run,ms,message) VALUES(?,?,?)", (self.id, self.now, msg)
        )

    def current(self):
        return "UNKNOWN" if self.now >= self.stamp + 6000 else self.state

    def warnings(self):
        return [
            dict(w)
            for w in self.db.execute("SELECT * FROM warnings WHERE run=?", (self.id,))
        ]

    def vehicles(self, ms):
        if self.input_tracks is None:
            return fleet(ms)
        if self.scene in ("stream", "recording"):
            return self.input_tracks
        return [
            dict(
                v,
                atMs=ms,
                m=round(
                    v["m"]
                    + (1 if v["direction"] == "N" else -1)
                    * v["speedMps"]
                    * min(ms, 6000)
                    / 1000,
                    2,
                ),
            )
            for v in self.input_tracks
        ]

    def eligible(self, cab):
        v = next((v for v in self.vehicles(self.now) if v["id"] == cab), None)
        return (
            v is not None
            and self.current() == "CONFIRMED"
            and route(v, self.zone, self.now) == "APPROACHING"
        )

    def register(self, source, signature):
        changed = self.db.execute(
            "INSERT OR IGNORE INTO captures VALUES(?,?,?)", (self.id, source, signature)
        ).rowcount
        if not changed:
            old = self.db.execute(
                "SELECT hash FROM captures WHERE run=? AND source=?", (self.id, source)
            ).fetchone()[0]
            if old != signature:
                raise ValueError("Capture ID reused with different contents")
            self.duplicates += 1
            self.log(f"{source} · duplicate suppressed")
        return bool(changed)

    def ingest(self, obs, received):
        import hashlib

        raw, sha = obs.decode()
        signature = hashlib.sha256(obs.model_dump_json().encode()).hexdigest()
        if self.db.execute(
            "SELECT 1 FROM captures WHERE run=? AND source=?", (self.id, obs.sourceId)
        ).fetchone():
            self.register(obs.sourceId, signature)
            return None
        now = self.now
        if self.scene == "recording":
            if obs.offsetMs is None or (
                self.offset is not None and obs.offsetMs <= self.offset
            ):
                raise ValueError("Recording requires increasing media timestamps")
            if self.n >= 100:
                raise ValueError("Recording limit reached")
            if self.n and self.state == "PENDING" and self.current() != "UNKNOWN":
                raise ValueError("Previous frame still being evaluated")
        elif obs.offsetMs is not None:
            raise ValueError("Media timestamps require recording mode")

        def stamp(at, limit):
            if self.scene in ("inspection", "recording"):
                if at is not None:
                    raise ValueError("Inspection takes untimed snapshots")
                return now
            if at is None or not 0 <= received - at < limit:
                raise ValueError("Missing, stale or future observation")
            return now - (received - at)

        ca, sa = stamp(obs.cameraAt, 6000), stamp(obs.sensorAt, 6000)
        if abs(ca - sa) >= 2000 or (
            self.n and (ca <= self.camera_at or sa <= self.sensor_at)
        ):
            raise ValueError("Out-of-order or unpaired evidence")
        tracks = [
            dict(v.model_dump(exclude={"observedAt"}), atMs=stamp(v.observedAt, 2000))
            for v in obs.vehicles
        ]
        if self.scene == "recording":
            for v in obs.vehicles:
                previous = self.recorded_positions.get(v.id)
                if (
                    previous
                    and abs(v.m - previous[1]) * 1000
                    > 80 * (obs.offsetMs - previous[0]) + 1e-6
                ):
                    raise ValueError(
                        f"{v.id} moves faster than 80 m/s between timestamps"
                    )
            self.recorded_positions.update(
                (v.id, (obs.offsetMs, v.m)) for v in obs.vehicles
            )
        self.register(obs.sourceId, signature)
        self.offset = obs.offsetMs
        self.input_tracks = tracks
        self.camera_at, self.sensor_at = ca, sa
        self.camera_epoch, self.sensor_epoch = obs.cameraAt, obs.sensorAt
        self.source_id, self.image_hash = obs.sourceId, sha
        self.n += 1
        self.stamp, self.meters, self.frame = min(ca, sa), obs.visibilityM, "input"
        self.state, self.rows, self.error, self.camera, self.arrived = (
            "PENDING",
            [],
            None,
            None,
            None,
        )
        label = (
            f"Video {self.offset / 1000:g}s"
            if self.offset is not None
            else obs.sourceId
        )
        self.log(f"{label} · visibility {obs.visibilityM:g} m · {len(tracks)} vehicles")
        return raw

    def release(self, frame=None):
        if not self.feed or (self.n and self.now - self.stamp < 1900):
            return None
        self.n += 1
        self.source_id = f"S{self.n:02}"
        self.register(self.source_id, str(self.n))
        self.stamp, self.state, self.error, self.camera, self.arrived, self.rows = (
            self.now,
            "PENDING",
            None,
            None,
            None,
            [],
        )
        self.meters = SCENE["sensorM"][min(self.n - 1, 1)]
        self.frame = frame or (
            SCENE["frames"][(self.n - 1) % 2] if self.scene == "fog" else self.scene
        )
        self.log(f"S{self.n:02} · sensor {self.meters} m · frame {self.frame}")
        return self.n

    async def resolve(self, n, active, classifier=predict, call=invoke, blob=None):
        def valid():
            return active() and n == self.n and self.now - self.stamp < 6000

        try:
            prediction = await asyncio.wait_for(
                (
                    asyncio.to_thread(classifier, self.frame, self.mode)
                    if blob is None
                    else asyncio.to_thread(uploaded, blob)
                ),
                4,
            )
            if not valid():
                return
            self.camera, self.arrived = prediction, self.now
            identity = dict(run=self.id, episode="fog1", sample=n)
            obs = dict(
                **identity,
                segment=self.zone["id"],
                direction=self.zone["direction"],
                sourceId=self.source_id,
            )
            data = dict(
                **identity,
                offsetMs=self.offset,
                zone=self.zone,
                nowMs=self.now,
                vehicles=self.vehicles(self.now),
                camera=dict(
                    **obs,
                    **prediction,
                    mode=self.mode,
                    frame=self.frame,
                    capturedMs=self.camera_at
                    if self.camera_at is not None
                    else self.stamp,
                    imageHash=self.image_hash,
                    observedAt=self.camera_epoch,
                ),
                sensor=dict(
                    **obs,
                    visibilityM=self.meters,
                    stationReport=self.station,
                    observedAt=self.sensor_epoch,
                    sourceMode=self.scene,
                    unit="m",
                    capturedMs=self.sensor_at
                    if self.sensor_at is not None
                    else self.stamp,
                ),
                issuedFor=[w["cab"] for w in self.warnings()],
            )
            self.last_input = data
            self.db.execute(
                "INSERT INTO samples VALUES(?,?,?,NULL)", (self.id, n, json.dumps(data))
            )
            res = await call(data)
            if not valid():
                return
            if (
                any(res[k] != v for k, v in identity.items())
                or res["expiresMs"] != self.stamp + 6000
            ):
                raise ValueError("wrong response")
            rows = res["decisions"]
            if sorted(r["vehicle"] for r in rows) != sorted(
                v["id"] for v in data["vehicles"]
            ) or any(
                r["action"] not in ("WARN", "SUPPRESS")
                or not isinstance(r["reason"], str)
                for r in rows
            ):
                raise ValueError("invalid fleet")
            if res["evidence"] not in {
                "CONFIRMED",
                "CONFLICT",
                "UNKNOWN",
                "NO_CONFIRMED_FOG",
            }:
                raise ValueError("Invalid evidence")
            positions = {v["id"]: v for v in self.vehicles(self.now)}
            batch = []
            for row in rows:
                cab = row["vehicle"]
                reason = route(positions[cab], self.zone, self.now)
                if row["action"] == "WARN":
                    if res["evidence"] != "CONFIRMED" or row["reason"] != "APPROACHING":
                        raise ValueError("Invalid authorization")
                    if reason != "APPROACHING":
                        row.update(action="SUPPRESS", reason=reason)
                        continue
                    batch.append((f"{self.id}-fog1-{cab}", self.id, cab, n, self.stamp))
                    self.issued_positions[cab] = positions[cab]
            self.db.execute("BEGIN IMMEDIATE")
            with self.db:
                self.db.execute(
                    "UPDATE samples SET output=? WHERE run=? AND n=?",
                    (json.dumps(res), self.id, n),
                )
                self.db.executemany(
                    "INSERT OR IGNORE INTO warnings(key,run,cab,sample,captured) VALUES(?,?,?,?,?)",
                    batch,
                )
            self.state, self.rows = res["evidence"], rows
            if self.state == "CONFIRMED":
                self.last_confirmed = self.now
            self.log(f"S{n:02} · Lambda · " + self.state)
            warned = [row["vehicle"] for row in rows if row["action"] == "WARN"]
            self.log(
                f"S{n:02} · {len(warned)} warned · {len(rows) - len(warned)} suppressed"
                + (" · " + ", ".join(warned[:10]) if warned else "")
            )
        except Exception as exc:
            if valid():
                self.error = (
                    "Vision unavailable"
                    if self.camera is None
                    else "SAM unavailable or invalid response"
                )
                self.state = "UNKNOWN"
                self.log(self.error + " · " + type(exc).__name__)

    def duplicate(self):
        if not self.n or self.input_tracks is not None:
            return False
        return not self.register(self.source_id, str(self.n))

    def claim(self, key):
        w = next((w for w in self.warnings() if w["key"] == key), None)
        if (
            not w
            or w["cab"] != self.monitor
            or w["sample"] != self.n
            or not self.eligible(w["cab"])
        ):
            return None
        if not self.db.execute(
            "UPDATE warnings SET claimed=? WHERE key=? AND claimed IS NULL",
            (self.now, key),
        ).rowcount:
            return None
        remaining = self.stamp + 6000 - self.now
        if self.scene in ("stream", "recording"):
            remaining = min(
                remaining, self.issued_positions[w["cab"]]["atMs"] + 2000 - self.now
            )
        return dict(sample=self.n, remainingMs=remaining)

    def receipt(self, key, kind, latency):
        w = next((w for w in self.warnings() if w["key"] == key), None)
        if not w or w["claimed"] is None or kind not in ("started", "ended", "blocked"):
            return False
        if w[kind] is not None:
            return True
        if (
            w["blocked"] is not None
            or (kind == "blocked" and w["started"] is not None)
            or (kind == "ended" and w["started"] is None)
        ):
            return False
        ms = self.now
        self.db.execute("INSERT OR IGNORE INTO receipts VALUES(?,?,?)", (key, kind, ms))
        self.db.execute(f"UPDATE warnings SET {kind}=? WHERE key=?", (ms, key))
        if kind == "started":
            t = w["captured"] + latency if latency is not None else ms
            v = self.issued_positions[w["cab"]]
            distance = (
                self.zone["startM"] - v["m"]
                if self.zone["direction"] == "N"
                else v["m"] - self.zone["endM"]
            )
            lead = distance / v["speedMps"] - (t - v["atMs"]) / 1000
            self.db.execute(
                "UPDATE warnings SET latency=?,lead=? WHERE key=?",
                (latency, round(max(0, lead), 1), key),
            )
        self.log(f"Cab {w['cab']} · playback {kind}")
        return True

    def snapshot(self):
        self.seq += 1
        now = self.now
        if now - self.stamp >= 6000 and self.state != "UNKNOWN":
            self.state = "UNKNOWN"
            self.log("Evidence expired · conditions unknown")
        return dict(
            id=self.id,
            seq=self.seq,
            nowMs=now,
            mode=self.mode,
            sample=self.n,
            status=self.current(),
            capturedMs=self.stamp,
            arrivedMs=self.arrived,
            visibility=self.meters,
            frame=self.frame,
            camera=self.camera,
            feed=self.feed,
            vehicles=self.vehicles(now),
            zone=self.zone,
            monitor=self.monitor,
            lastConfirmed=self.last_confirmed,
            sourceId=self.source_id,
            decisions=self.rows,
            warnings=self.warnings(),
            duplicates=self.duplicates,
            error=self.error,
            offsetMs=self.offset,
            scene=self.scene,
            station=self.station,
            events=[
                dict(r)
                for r in self.db.execute(
                    "SELECT ms,message FROM log WHERE run=? ORDER BY id DESC LIMIT 40",
                    (self.id,),
                )
            ],
        )
