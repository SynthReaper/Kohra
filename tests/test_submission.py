"""Verify the samples and the evidence a judge receives in a clean checkout."""

import hashlib
import json
from pathlib import Path

from policy.decision import evaluate

ROOT = Path(__file__).resolve().parents[1]
PACK = ROOT / "samples"


def test_sample_manifest_and_provenance():
    manifest = PACK / "SHA256SUMS.txt"
    expected = {}
    for line in manifest.read_text(encoding="utf-8").splitlines():
        digest, name = line.split("  ", 1)
        assert name not in expected
        expected[name] = digest
    actual = {
        file.relative_to(PACK).as_posix(): hashlib.sha256(file.read_bytes()).hexdigest()
        for file in PACK.rglob("*")
        if file.is_file() and file != manifest
    }
    assert actual == expected
    assert {
        "video/quick.mp4",
        "video/quick.csv",
        "video/minute.mp4",
        "video/minute.csv",
        "routes/bend.geojson",
        "invalid/jump.csv",
    } <= actual.keys()
    assert (PACK / "README.md").read_text(encoding="utf-8") == (
        ROOT / "docs/sample-imports.md"
    ).read_text(encoding="utf-8")
    for file in [PACK / "credits.txt", *(PACK / "photos").glob("*.jpg")]:
        assert file.read_bytes() == (ROOT / "frontend/public" / file.name).read_bytes()


def test_guided_audit_matches_policy_and_sam():
    audit = json.loads(
        (ROOT / "evidence/guided-audit.json").read_text(encoding="utf-8")
    )
    logs = json.loads((ROOT / "evidence/guided-sam.json").read_text(encoding="utf-8"))
    assert audit["execution"] == "sam" and audit["mode"] == "local"
    assert [row["evidence"] for row in logs] == ["CONFLICT", "CONFIRMED"]
    for sample, logged in zip(reversed(audit["recentSamples"]), logs, strict=True):
        assert logged["run"] == audit["run"]
        assert evaluate(sample["input"]) == sample["output"] == logged
    snapshot = audit["snapshot"]
    assert snapshot["duplicates"] == 1 and snapshot["status"] == "UNKNOWN"
    (warning,) = snapshot["warnings"]
    assert warning["cab"] == "A"
    assert warning["claimed"] <= warning["started"] < warning["ended"]
