# Kohra • Local import guide

Use the **full local SAM setup** for imports. With the server running, open [Dispatch](http://127.0.0.1:8765/console/). The ready-to-use files are in the repository's `samples/` folder. If you downloaded the sample pack separately, extract it first. No FFmpeg or cloud credentials are needed to use these files.

Wait for **Start replay**, then click **Enable audio** once. Leave the guided replay stopped. Choose **Sensor inputs**. The Docker shortcut, static preview and optional hosted package only demonstrate the bundled replay.

These are test montages, invented roads and synthetic fleet measurements. They do not establish actual road visibility. Each submission starts a new run. Only the monitored cab can play through this browser.

## First run

1. On the map, click the upload icon and select `routes/bend.geojson`. The line is a visual aid. The policy uses the metre positions from the CSV.
2. Open **Sensor inputs → Video + CSV**. Set **Road video** to `video/quick.mp4` and **Measurements** to `video/quick.csv`.
3. Enter **1000** and **1300** metres, select **North**, and listen to **Ash**. Click **Analyze recording**.
4. Open **Review decisions**. At 0 s, 201 m conflicts with the fog image. At 4 s, 200 m meets the policy threshold. At 8 s, 130 m confirms fog again. Expect one authorization for Ash and one playback on a responsive, audio-enabled system. Check the JSON export for started and ended receipts. An authorization alone cannot establish playback.

## Change one thing at a time

Use the same zone for every row. Positions increase northward. The player samples media offsets in accelerated order. Processing time is separate.

| MP4 | CSV | Direction | Listen to | Expected authorization |
| --- | --- | --- | --- | --- |
| quick | quick | South | Birch | Birch only |
| quick | quick | South | Ash | Birch only, silent on Ash |
| quick | conflict | North | Ash | None, all three samples disagree |
| quick | boundary | North | Edge | Edge only while the one-second window remains open |
| minute | minute | North | Ash | Ash at 60 s, no repeat at 66 s |
| minute | minute | South | Birch | Birch at 60 s, no repeat at 66 s |

Use **Review decisions → Video minute** for the 76-second clip. The highway segments may be classified as uncertain. They must not issue a dense-fog warning. Try `routes/straight.geojson` to change the drawing without changing the policy inputs.

**Boundary stress test.** Edge starts one metre before the zone at one metre per second. A decision arriving at or after estimated entry is suppressed. A previously authorized claim expires at entry. Check for a late receipt before interpreting playback timing.

## Direction consistency probe

For a deliberate contradiction use quick.mp4 with contradiction.csv and monitor Probe on North. The CSV says northbound at 10 m/s but the metre positions decrease from 600 to 560 to 520. The browser should reject this CSV before analysis. The API checks each incoming recording row against the previous accepted position.

## Still photos

Choose **Photo or sensor → Manual simulation**. Keep the default fleet, North and cab A. Try the files under `photos/` with a separate manual visibility value.

| Photo | Visibility | Check |
| --- | ---: | --- |
| dawn.jpg | 100 m | Fog candidate and matching reading |
| delhi.jpg | 800 m | Fog candidate with conflicting reading |
| highway.jpg | 900 m | No fog warning |
| mist.jpg | 100 m | Uncertain classification should hold the warning |

## Deliberate failures

Use `quick.mp4` and load each CSV in `invalid/`. Expect analysis to stay disabled for a repeated vehicle ID within a sample, a jump over 80 m/s, an offset beyond the clip, inconsistent visibility at one timestamp or decreasing timestamps. A repeated ID in one group differs from a duplicate reading across groups. The inverted route should be rejected by the map.

## Media and provenance

The four photographs are unchanged from the repository. See `credits.txt` for authors, sources and licenses. The two muted clips use scaled, cropped and repeated frames at 2 fps. Quick is 12 seconds of dawn.jpg by Titli89. Minute uses highway.jpg by vm2827, dawn.jpg, then highway.jpg. Both clips are supplied under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The route and fleet files are fictional. SHA256SUMS.txt records the included files.

From the repository root, regenerate the pack with `.venv/Scripts/python tests/build_samples.py` and FFmpeg. The regenerated ZIP appears at `.local/Kohra-imports.zip`. The checked-in samples stay unchanged.
