"""Export the checked-in API schema without touching the local run history."""

import json
import os
import sys
from pathlib import Path

os.environ["KOHRA_DB"] = ":memory:"
from replay.app import app

path = Path("contracts/openapi.json")
data = json.dumps(app.openapi(), indent=2) + "\n"
if "--check" in sys.argv:
    if data != path.read_text():
        raise SystemExit("Schema out of date: run python -m tools.schema")
else:
    path.write_text(data, encoding="utf-8")
