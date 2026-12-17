"""Export the checked-in API schema without touching the local run history."""

import json
import os
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))  # works as `python backend/tools/schema.py` from anywhere
os.environ["KOHRA_DB"] = ":memory:"
from replay.app import app  # noqa: E402

from replay.engine import ZONE, fleet  # noqa: E402

# The API contract, plus a static copy of GET /api/scenario so the console can draw the corridor
# on a static host (GitHub Pages) where no backend runs.
outputs = {
    BACKEND.parent / "contracts/openapi.json": app.openapi(),
    BACKEND.parent / "frontend/public/scenario.json": {"zone": ZONE, "vehicles": fleet(0)},
}
for path, value in outputs.items():
    data = json.dumps(value, indent=2, ensure_ascii=False) + "\n"
    if "--check" in sys.argv:
        if not path.exists() or data != path.read_text(encoding="utf-8"):
            raise SystemExit(f"{path.name} out of date: run python backend/tools/schema.py")
    else:
        path.write_text(data, encoding="utf-8")
