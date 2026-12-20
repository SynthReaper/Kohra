import asyncio

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from replay.inputs import Input

from replay import app, station
from tests.test_inputs import packet

AT = 1797523200
RAW = "METAR VIDP 171600Z 26006KT 2700 HZ NSC 13/06 Q1017 NOSIG"
ROW = {"icaoId": "VIDP", "obsTime": AT, "rawOb": RAW}


def test_report_metric_and_timestamp():
    assert station.parse([ROW, ROW], AT) == [
        station.Report(observedAt=AT * 1000, visibilityM=2700, raw=RAW)
    ]
    assert not station.parse([ROW], AT - 1)
    assert not station.parse([ROW], AT + 21600)
    assert not station.parse([dict(ROW, icaoId="VABB")], AT)


@pytest.mark.parametrize("token", ["9999", "0000", "CAVOK", "2SM", "R28/0200", "////"])
def test_no_inferred_distance(token):
    assert not station.parse([dict(ROW, rawOb=RAW.replace("2700", token))], AT)


def test_station_rejects_stream_and_modified_visibility(monkeypatch):
    data = packet()
    data.update(stationAt=AT * 1000, source="stream")
    with pytest.raises(ValidationError):
        Input.model_validate(data)
    data["source"] = "inspection"

    async def sample():
        return station.parse([ROW], AT)

    monkeypatch.setattr(app, "reports", sample)
    monkeypatch.setattr(app, "policy_status", "ready")
    monkeypatch.setattr(app, "vision", "ready")
    with pytest.raises(HTTPException) as err:
        asyncio.run(app.inputs(Input.model_validate(data), "stationtest"))
    assert err.value.status_code == 422


def test_outage_never_reuses_old_report(monkeypatch):
    def outage():
        raise OSError()

    monkeypatch.setattr(station, "_retry", 0)
    monkeypatch.setattr(station, "_cache", station.parse([ROW], AT))
    monkeypatch.setattr(station, "fetch", outage)
    with pytest.raises(HTTPException) as err:
        asyncio.run(station.reports())
    assert err.value.status_code == 503


def test_cached_report_expires_between_fetches(monkeypatch):
    monkeypatch.setattr(station, "_retry", float("inf"))
    monkeypatch.setattr(station, "_cache", station.parse([ROW], AT))
    monkeypatch.setattr(station.time, "time", lambda: AT + 21599)
    assert asyncio.run(station.reports()) == station.parse([ROW], AT)
    monkeypatch.setattr(station.time, "time", lambda: AT + 21600)
    with pytest.raises(HTTPException) as err:
        asyncio.run(station.reports())
    assert err.value.status_code == 503
