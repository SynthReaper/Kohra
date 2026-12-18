"""Local-only model and content-addressed predictions."""

import hashlib
import json
from functools import lru_cache
from pathlib import Path
from time import perf_counter

ROOT = Path(__file__).resolve().parents[2]
MODEL = ROOT / ".local/model"
PUBLIC = ROOT / "frontend/public"
MANIFEST = ROOT / "backend/scenarios/predictions.json"
REV = "07db1be6dbd384c67e36400b3fd0acb0988bd50c"
HASH = "e1dd179ce7f0b23daacbf158d03c9e453adce0530cfeee6ff45ecc77e6945924"
PREP = "siglip-rgb-224-v1"
THRESHOLD = 0.60
FRAMES = ("delhi", "mist", "highway", "dawn")


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


@lru_cache(maxsize=1)
def load():
    if digest(MODEL / "model.safetensors") != HASH:
        raise ValueError("unexpected checkpoint")
    import torch
    from transformers import SiglipForImageClassification, SiglipImageProcessor

    torch.set_num_threads(6)
    return (
        SiglipImageProcessor.from_pretrained(MODEL, local_files_only=True),
        SiglipForImageClassification.from_pretrained(
            MODEL, local_files_only=True
        ).eval(),
    )


def infer(path):
    import torch
    from PIL import Image

    processor, model = load()
    with Image.open(path, formats=["JPEG", "PNG"]) as frame, torch.inference_mode():
        if (
            not 100 <= min(frame.size)
            or frame.width * frame.height > 16000000
            or getattr(frame, "n_frames", 1) != 1
        ):
            raise ValueError("Unsupported dimensions or animation")
        pixels = processor(images=frame.convert("RGB"), return_tensors="pt")
        probs = model(**pixels).logits[0].softmax(dim=0).tolist()
    return {model.config.id2label[i]: p for i, p in enumerate(probs)}


def metadata(path):
    return dict(
        sha256=digest(path), revision=REV, preprocessing=PREP, threshold=THRESHOLD
    )


def predict(frame, mode):
    if frame not in FRAMES:
        raise ValueError("invalid frame")
    start = perf_counter()
    path = PUBLIC / (frame + ".jpg")
    if mode == "saved":
        item = json.loads(MANIFEST.read_text())[frame]
        if item["meta"] != metadata(path):
            raise ValueError("frame or model mismatch")
        scores = item["scores"]
    elif mode == "local":
        scores = infer(path)
    else:
        raise ValueError("invalid inference mode")
    return classify(scores, start)


def classify(scores, start):
    if (
        not scores
        or any(not 0 <= s <= 1 for s in scores.values())
        or abs(sum(scores.values()) - 1) > 1e-4
    ):
        raise ValueError("Invalid scores")
    label = max(scores, key=scores.get)
    candidate = "fog_haze" if label == "foggy/hazy" else "other"
    if scores[label] < THRESHOLD:
        candidate = "uncertain"
    return dict(
        label=label,
        score=scores[label],
        candidate=candidate,
        durationMs=round((perf_counter() - start) * 1000, 1),
    )


def uploaded(blob):
    from io import BytesIO

    start = perf_counter()
    from PIL import Image
    from vision.scene import scene_margin

    result = classify(infer(BytesIO(blob)), start)
    with Image.open(BytesIO(blob), formats=["JPEG", "PNG"]) as frame:
        margin = scene_margin(frame)
    result["durationMs"] = round((perf_counter() - start) * 1000, 1)
    return gate_scene(result, margin)


def gate_scene(result, margin):
    # Similarity differences are not calibrated probabilities. A scene veto
    # cannot promote a weather prediction or alter the original model scores.
    import math

    if not math.isfinite(margin):
        raise ValueError("Invalid scene result")
    from vision.scene import TUNNEL_MARGIN

    if margin >= TUNNEL_MARGIN:
        return dict(
            label="Tunnel likely",
            score=None,
            candidate="uncertain",
            scene="tunnel",
            sceneMargin=margin,
            rawWeather=result,
            durationMs=result["durationMs"],
        )
    return dict(result, sceneMargin=margin)


if __name__ == "__main__":
    items = {}
    for frame in FRAMES:
        path = PUBLIC / (frame + ".jpg")
        items[frame] = dict(meta=metadata(path), scores=infer(path))
        print(frame, items[frame]["scores"])
    MANIFEST.write_text(json.dumps(items, indent=2) + "\n")
