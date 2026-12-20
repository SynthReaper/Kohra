"""Validated caller inputs. Chainage increases northward in both directions."""

import base64
import hashlib
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from replay.archive import Submission

Name = Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{1,32}$")]
Millis = Annotated[int, Field(ge=0, le=9999999999999)]
Direction = Literal["N", "S"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


class Zone(Strict):
    id: Name
    direction: Direction
    startM: float = Field(ge=0, le=1000000)
    endM: float = Field(gt=0, le=1000000)
    rangeM: float = Field(default=1500, gt=0, le=5000)


class Position(Strict):
    id: Name
    segment: Name
    direction: Direction
    m: float = Field(ge=0, le=1000000)
    speedMps: float = Field(ge=0, le=80)
    observedAt: Millis | None = None


class Observation(Strict):
    offsetMs: int | None = Field(default=None, ge=0, le=3600000)
    sourceId: Name
    visibilityM: float = Field(ge=0, le=100000)
    image: str = Field(min_length=16, max_length=6000000)
    cameraAt: Millis | None = None
    sensorAt: Millis | None = None
    vehicles: list[Position] = Field(min_length=1, max_length=500)

    @model_validator(mode="after")
    def check_ids(self):
        if len({v.id for v in self.vehicles}) != len(self.vehicles):
            raise ValueError("Each vehicle must have a unique ID")
        return self

    def decode(self):
        raw = base64.b64decode(self.image, validate=True)
        if not raw.startswith((b"\xff\xd8\xff", b"\x89PNG\r\n\x1a\n")):
            raise ValueError("JPEG or PNG required")
        return raw, hashlib.sha256(raw).hexdigest()


class Preflight(Strict):
    submission: Submission
    zone: Zone


class Input(Strict):
    submission: Submission | None = None
    stationAt: Millis | None = None
    requestId: Name
    source: Literal["inspection", "stream", "recording"]
    zone: Zone
    monitor: Name
    observation: Observation

    @model_validator(mode="after")
    def check(self):
        if self.submission and self.source != "recording":
            raise ValueError("Archive requires recording mode")
        if self.stationAt is not None and self.source != "inspection":
            raise ValueError("Station reports are simulation only")
        if self.zone.startM >= self.zone.endM:
            raise ValueError("Zone ends before it starts")
        if self.monitor not in {v.id for v in self.observation.vehicles}:
            raise ValueError("Monitor is not in fleet")
        return self
