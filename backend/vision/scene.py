"""Offline scene check for uploaded road imagery. Only vetoes weather evidence."""

from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / ".local/scene"
TUNNEL_MARGIN = 0.025
PROMPTS = (
    "a dashcam photo driving inside a road tunnel with overhead lighting",
    "a photo of a highway inside a tunnel",
    "a dashcam photo of a foggy road outdoors at night with street lights",
    "a photo of a highway in dense fog outdoors",
    "a photo of an open road in the rain at night",
    "a photo of a highway outdoors in daylight",
    "a photo of a city street outside",
)


@lru_cache(maxsize=1)
def load_scene():
    import numpy as np
    import onnxruntime as ort
    from tokenizers import Tokenizer

    options = ort.SessionOptions()
    options.intra_op_num_threads = 3

    def encoder(kind):
        return ort.InferenceSession(
            str(ROOT / f"{kind}_model_quantized.onnx"),
            options,
            providers=["CPUExecutionProvider"],
        )

    tokenizer = Tokenizer.from_file(str(ROOT / "tokenizer.json"))
    text = encoder("text")
    vectors = []
    for prompt in PROMPTS:
        ids = np.array([tokenizer.encode(prompt).ids], dtype=np.int64)
        vector = text.run(None, {"input_ids": ids})[0][0]
        vectors.append(vector / np.linalg.norm(vector))
    return encoder("vision"), np.stack(vectors)


def scene_margin(image):
    from PIL import Image, ImageOps

    model, prompts = load_scene()
    rgb = image.convert("RGB")
    crop = ImageOps.fit(rgb, (224, 224), method=Image.Resampling.BICUBIC)
    center = compare(crop, model, prompts)
    # A center crop can omit the lateral walls and ceiling. Check a second
    # field of view on borderline matches before accepting a weather label.
    if 0 <= center < TUNNEL_MARGIN and rgb.width != rgb.height:
        full = rgb.resize((224, 224), Image.Resampling.BICUBIC)
        return max(center, compare(full, model, prompts))
    return center


def compare(crop, model, prompts):
    import numpy as np

    rgb = np.asarray(crop, dtype=np.float32) / 255
    rgb = (rgb - [0.48145466, 0.4578275, 0.40821073]) / [
        0.26862954,
        0.26130258,
        0.27577711,
    ]
    pixels = rgb.transpose(2, 0, 1)[None].astype(np.float32)
    vector = model.run(None, {"pixel_values": pixels})[0][0]
    scores = prompts @ (vector / np.linalg.norm(vector))
    return float(max(scores[:2]) - max(scores[2:]))
