# Kohra for Winter Hacks judges

A dispatcher has three cabs near fog. Which one needs the Hindi warning, and did its browser actually start playing it?

**[Watch the 3 min 36 s demo](evidence/Kohra.mp4)** · [Submission writeup](SUBMISSION.md) · [Inspect a real replay export](evidence/south-audit.json) · [Deployment options](docs/deployment.md)

If GitHub shows a file page, use **Download raw file** to play the MP4. The recorded build runs the decision function through AWS SAM locally. The scenery, road, sensor values and fleet form a controlled simulation. The weather model processes recorded images. No road deployment or driver response was measured.

## Try the replay in your browser

Open [Kohra Dispatch](https://synthreaper.github.io/Kohra/console/) and select **Start replay** with sound enabled. Watch the visibility change from 800 m to 100 m. Only Cab A should play the Hindi warning. Select **Demo decision** to compare 200 m and 201 m. Wait for **Unknown**, then select **Restore feed**. The counts should stay at 1, 0, 0. Open **Event log** or download the audit to inspect playback.

This browser simulation uses saved predictions and synthetic positions. The exported audit identifies the browser as the execution source. For actual Lambda decisions, local inference, uploads and sensor inputs, [run the full SAM setup](README.md#full-local-setup-with-aws-sam).

## Try a sample without preparing any data

After [full local setup](README.md#full-local-setup-with-aws-sam), open [Dispatch](http://127.0.0.1:8765/console/), enable audio and choose **Sensor inputs → Video + CSV**. The [sample folder](samples/) is included in the checkout. No FFmpeg step is required.

1. Load [quick.mp4](samples/video/quick.mp4) and [quick.csv](samples/video/quick.csv). Set the zone to **1000–1300 m**, select **North**, monitor **Ash** and choose **Analyze recording**.
2. The same image is paired with 201 m, 200 m and 130 m readings. Expect silence, one authorization for Ash, then suppression of a repeat. Check the receipt separately.
3. Change only the CSV to [conflict.csv](samples/video/conflict.csv). Expect three conflicts and no authorizations. For a rejection case use [contradiction.csv](samples/video/contradiction.csv). The import should stop before analysis.

## Verify the AWS decision in under a minute

Open the [mobile policy screenshot](evidence/visibility-comparison.png), [two Lambda log records](evidence/guided-sam.json) and [browser audit](evidence/guided-audit.json). All three come from local SAM run `23b1aef6e0554b43`. The log extract contains just the decision JSON printed by the function.

| Evidence | What happened |
| --- | --- |
| Sample 1 | The camera suggested fog or haze. The 800 m reading disagreed, so all three vehicles stayed silent. |
| Sample 2 | The 100 m reading agreed. The function authorized A, suppressed B for its direction and suppressed C for passing the zone. |
| Browser | A started playback at 4,108 ms on the replay clock. The duplicate did not trigger another start. The feed cut left the final snapshot at **Unknown** after evidence expired at 8,094 ms. |

The policy panel also compares 200 m and 201 m against the same image. This separate calculation shows the precise cutoff without sending another warning. The values are a prototype rule and have no field calibration.

## What to look for

| [Judging criterion](https://www.wemakedevs.org/aws/winter) | Where to check |
| --- | --- |
| Idea and impact | Equally close vehicles can be travelling in opposite directions. The dispatcher needs to explain silence as well as warnings. |
| Built on AWS | [SAM route](backend/infra/template.yaml) invokes [decision.handler](backend/policy/decision.py). Inspect how one request pairs camera and sensor evidence, then filters the whole fleet. |
| Design and usability | [Console walkthrough](docs/images/demo-console.gif) and [mobile layout](docs/images/mobile-console.png). Compare decision reasons with the separate playback column. |
| Execution | [Tests](tests/judge.py) vary the road direction, readings and monitored cab. [Trials](evidence/trials.json) measure warm local runs of the original scenario. |
| Demo video | [Recorded walkthrough](evidence/Kohra.mp4) shows the dispatch task. The audio track includes a synchronized copy of the alert. Check the receipts for browser evidence. |

## Try the decision in a minute after setup

From the repository root with Docker running, build once and start the lightweight replay.

```sh
docker build -t kohra-demo .
docker run --rm -p 127.0.0.1:8765:8765 kohra-demo
```

Open [Dispatch](http://127.0.0.1:8765/console/) in Chrome, select **Enable audio**, then choose **Start replay**. This shortcut uses saved, hash-checked predictions and the embedded Python handler. For the AWS demonstration with live inference and custom inputs, use the [full Windows setup](README.md#full-local-setup-with-aws-sam).

1. The first reading conflicts with the photograph. Expect silence.
2. At 100 m visibility, A approaches, B moves the other way and C has passed. Expect one playback start in A if audio is allowed. Open the policy details to inspect all three reasons and the 200 m comparison. Use **Export audit JSON** to check the receipts.
3. Let the guided duplicate and feed cut run. After six seconds the evidence becomes **Unknown**. Choose **Restore feed**. The counts should remain 1, 0, 0.
4. In **Replay settings**, end the replay, select **Simulate blocked audio** and start again. A can receive authorization with zero playback starts. Expect **Blocked**.

## Verify a second route without running the stack

In the [southbound JSON export](evidence/south-audit.json), find sample 3 in `recentSamples` (newest first). At 60.25 seconds of video, the visibility input is 145 m and the camera reports fog or haze. Quartz approaches the zone. River travels the opposite way, Orchid has passed and Parked is stationary.

Under `snapshot.warnings[0]`, Quartz was claimed at 7,172 ms, started at 7,186 ms and ended at 11,233 ms on the processing clock. The browser measured 1,578 ms from input release to playback. Estimated lead assumes constant speed. A receipt cannot establish that anyone heard or understood the message.

To reproduce the experiment, run [the judge walkthrough](README.md#reproduce-the-judge-walkthrough). Select northbound with Quartz still monitored. River becomes eligible and this browser stays silent. Select River to hear the alert. Timings and run IDs will change.
