# Checking road footage without telemetry

Use **Sensor inputs → Video + CSV → Road video → Review video only**. The clip plays locally, muted, to its end. Pause and resume are supported. Export the review for the sample offsets, model results and any scene vetoes. Kohra sends sampled JPEGs to the local server. It samples once per second for short clips and increases the interval for longer clips to keep the review within 100 observations.

This is a camera check. GPS, road position, sensor visibility and recipient eligibility cannot be derived from these frames. The review creates no fleet run, issues no warning and never reports a clear road. A fog candidate is an image classification. It is not a measurement of visibility in metres.

## Reproduce the check

Run `./setup.ps1` after updating the project. It installs ONNX Runtime and downloads hash-checked [CLIP ViT-B/32 assets](https://huggingface.co/Xenova/clip-vit-base-patch32/tree/6b7c523703ae26e39be4b03774966f8571c7f523) to the ignored local model directory. Start `./run.ps1`, then run the following in another PowerShell session with a video you have permission to use, longer than three seconds.

```powershell
.venv/Scripts/python tests/camera_review.py path/to/drive.mp4
.venv/Scripts/python tests/camera_review.py path/to/drive.mp4 --width 360
```

The test checks pause and resume, playback to the final frame, the exported samples, missing measurements and the absence of dispatch requests. It does not establish accuracy across roads or weather conditions.

## Why the scene check matters

The weather classifier only knows outdoor weather categories. An illuminated tunnel can receive a high rain score. For uploaded frames Kohra compares two road-tunnel prompts against outdoor scenes using CLIP. A tunnel similarity advantage of at least 0.025 makes weather uncertain even if the original weather label was confident. A borderline positive match gets a second check using the full image to include side walls. This threshold is a prototype choice, not a calibrated probability. The raw classifier output remains in the audit. The check can suppress a prediction but cannot authorize a warning. The [model card](https://huggingface.co/openai/clip-vit-base-patch32) describes the limits of zero-shot classification. No on-road validation is claimed.

## Public data checks

A publishable matched run needs synchronized moving highway footage, GNSS positions, and independent instrument readings of atmospheric visibility with units, offsets, calibration and location. Check the permissions for redistributing the data and showing the recording separately. Do not attach unrelated airport measurements or create a fleet from a single GPS trace.

| Source | Limitation |
| --- | --- |
| [DENSE terms](https://raw.githubusercontent.com/princeton-computational-imaging/SeeingThroughFog/master/terms_of_use.txt) | Research and teaching terms prohibit disclosure to third parties. |
| [RADIATE data](https://pro.hw.ac.uk/radiate/doc/dataset/) and [license](https://pro.hw.ac.uk/radiate/downloads/) | The fog sequence is suburban. Its radar, LiDAR and GPS do not supply the required visibility channel. Use is restricted to noncommercial academic work. |
| [AIL Albus](https://data.ail.sk/dataset-ail-albus/) | Camera and GNSS are listed, but measured visibility is missing. The CC BY label conflicts with the stated use restrictions. |
| [SDIRF](https://researchportal.hw.ac.uk/en/datasets/sdirf-stereo-driving-in-real-fog/) | Real fog sequences, but the published description does not establish a matching independent visibility sensor and GPS track. |

No third-party footage or extracted frames are included with this check.
