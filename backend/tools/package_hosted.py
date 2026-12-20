"""Assemble the Lambda package from explicit source files and a fresh Vite build."""

import json
import re
import shutil
import tempfile
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[2]
FILES = (
    "policy/decision.py",
    "replay/engine.py",
    "replay/transport.py",
    "hosted/app.py",
    "vision/model.py",
    "scenarios/nh44.json",
    "scenarios/predictions.json",
)


def build():
    dist = ROOT / "frontend/dist"
    if not (dist / "console/index.html").exists():
        raise SystemExit("Build frontend first")
    out = ROOT / ".local"
    out.mkdir(exist_ok=True)
    stage = Path(tempfile.mkdtemp(prefix="hosted-", dir=out))
    shutil.copyfile(ROOT / "backend/infra/hosted.yaml", stage / "template.yaml")
    package = stage / "package"
    for name in FILES:
        dest = package / "backend" / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / "backend" / name, dest)
    for path in dist.rglob("*"):
        if not path.is_file():
            continue
        if (
            not re.fullmatch(
                r"(?:assets/[A-Za-z0-9_.-]+\.(?:js|css|woff2?)|(?:console/)?index\.html|"
                r"(?:dawn|delhi|highway|mist)\.jpg|favicon\.svg|credits\.txt|kohra\.mp3|scenario\.json)",
                path.relative_to(dist).as_posix(),
            )
            or not path.resolve().is_relative_to(dist.resolve())
            or path.stat().st_size > 4_400_000
        ):
            raise ValueError(f"Unsupported Lambda asset: {path.name}")
        dest = package / "frontend/public" / path.relative_to(dist)
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, dest)
    (package / "entry.py").write_text(
        'import sys\nfrom pathlib import Path\nsys.path.insert(0, str(Path(__file__).parent / "backend"))\n'
        "from hosted.app import handler\n",
        encoding="utf-8",
    )
    shutil.copyfile(ROOT / "docs/hosted.md", stage / "README.md")
    archive = out / "Kohra-AWS-SAM.zip"
    with ZipFile(archive, "w", ZIP_DEFLATED) as z:
        for file in sorted(stage.rglob("*")):
            if file.is_file():
                z.write(file, file.relative_to(stage))
    with ZipFile(archive) as z:
        if z.testzip():
            raise RuntimeError("Failed archive check")
    print(json.dumps({"stage": str(stage), "archive": str(archive)}))


if __name__ == "__main__":
    build()
