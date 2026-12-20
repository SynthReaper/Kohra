<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.svg">
  <img src="docs/images/logo.svg" alt="Kohra" width="300">
</picture>

### Targeted fog warnings for highway fleets

**One fog bank. Three cabs. One warning.**

[![Verify Kohra](https://github.com/SynthReaper/Kohra/actions/workflows/ci.yml/badge.svg)](https://github.com/SynthReaper/Kohra/actions/workflows/ci.yml)
[![Deploy site](https://github.com/SynthReaper/Kohra/actions/workflows/pages.yml/badge.svg)](https://github.com/SynthReaper/Kohra/actions/workflows/pages.yml)
[![AWS SAM · Lambda](https://img.shields.io/badge/AWS%20SAM-Lambda-0d53af?logo=amazonwebservices&logoColor=white)](backend/infra/template.yaml)
[![Three.js](https://img.shields.io/badge/Three.js-r187-0c1a34?logo=threedotjs&logoColor=white)](frontend/src/story/)
[![License: MIT](https://img.shields.io/badge/License-MIT-2984d6)](LICENSE)

[**Try the browser demo**](https://synthreaper.github.io/Kohra/console/) · [Judge guide](JUDGING.md) · [Test samples](samples/) · [Demo video · 3:36](evidence/Kohra.mp4) · [Quick start](#quick-start) · [Screens](#screens) · [Architecture](#architecture) · [API guide](docs/inputs.md) · [Test results](#test-results) · [Submission](SUBMISSION.md) · [Contributors](#contributors)

<img src="docs/images/demo-story.gif" alt="Scrolling the Kohra story: a WebGL drive into a fog bank on NH-44, past the camera and sensor, to the Lambda decision" width="100%">

</div>

Two cabs are equally close to fog on NH-44. One is approaching it and the other is travelling away. A third cab has already passed the affected stretch. **Which driver should hear “Aage ghana kohra hai”?**

Kohra combines an image classification with a separate visibility reading. AWS Lambda checks each vehicle’s direction, position and warning history. A fleet dispatcher sees the reason for each decision and whether the monitored browser started playback.

| Vehicle | Evidence at the decision | Outcome |
| --- | --- | --- |
| A | Approaching the affected carriageway | One spoken warning |
| B | Travelling away on the opposite carriageway | Silent |
| C | Already past the affected zone | Silent |

> [!NOTE]
> **Prototype scope.** The guided replay uses recorded photographs, simulated positions and synthetic sensor readings. The model combines fog and haze. A playback receipt cannot establish that a driver heard the message. Kohra has not been validated for use on public roads.

## Evaluate Kohra

[Watch the recorded AWS SAM demo](evidence/Kohra.mp4), [match the Lambda logs to the browser receipt](JUDGING.md#verify-the-aws-decision-in-under-a-minute), or inspect [a second route with playback receipts](evidence/south-audit.json). The [judge guide](JUDGING.md) explains the evidence and how to change the outcome.

| Goal | Entry point |
| --- | --- |
| Run the lightweight replay | [Docker quick start](JUDGING.md#try-the-decision-in-a-minute-after-setup) with saved predictions and embedded policy |
| Reproduce the recorded AWS workflow | [Windows setup](#quick-start) with SAM local, model inference and custom inputs |
| Test your own decision | [Ready-to-use videos, CSVs, routes and photos](samples/) with expected results. Use the full local setup. |
| Inspect the optional AWS package | [Build and test the serverless replay](docs/deployment.md#standalone-aws-package) with API Gateway, Lambda and DynamoDB Local |
| Host a private cloud demo | [Docker and AWS Lambda deployment](docs/deployment.md) with direct IAM invocation |
| Try the demo without installing anything | Open the [story](https://synthreaper.github.io/Kohra/) or [browser replay](https://synthreaper.github.io/Kohra/console/) and select **Start replay**. Pages simulates decisions with saved predictions. Use [local SAM](#full-local-setup-with-aws-sam) for Lambda, inference, uploads and sensors. |

## Screens

The site has two parts: a scroll **story** at `/` that explains one decision, and the **dispatcher console** at `/console/` that runs it live.

<img src="docs/images/demo-console.gif" alt="Live console replay: dense fog is confirmed, Cab A plays the Hindi warning once, B and C stay silent, the feed is cut and the status becomes Unknown" width="100%">

<table>
  <tr>
    <td width="50%"><img src="docs/images/story-hero.png" alt="Story landing page with the KOHRA headline over a foggy highway"></td>
    <td width="50%"><img src="docs/images/story-cabs.png" alt="Story chapter two: Cab A and Cab B are both 400 m from the fog, Cab C has passed it"></td>
  </tr>
  <tr>
    <td><b>Landing.</b> A real-time WebGL drive into fog. Move the pointer to wipe the windscreen.</td>
    <td><b>The question.</b> Two cabs are equally close, but only one is driving into the fog.</td>
  </tr>
  <tr>
    <td><img src="docs/images/story-lambda.png" alt="Story chapter four: the Lambda decision for each cab"></td>
    <td><img src="docs/images/story-voice.png" alt="Story chapter five: the Hindi warning plays once for Cab A"></td>
  </tr>
  <tr>
    <td><b>Lambda decides.</b> One compact snapshot in, one reason per cab out.</td>
    <td><b>One voice.</b> Only Cab A hears “आगे घना कोहरा है”, once per visit.</td>
  </tr>
  <tr>
    <td><img src="docs/images/console-warning.png" alt="Console after a replay: Cab A warned and played once, B and C suppressed"></td>
    <td><img src="docs/images/console-unknown.png" alt="Console after the feed is cut: status Unknown, history kept, no new warnings"></td>
  </tr>
  <tr>
    <td><b>Dispatch console.</b> Live replay through local SigLIP and the SAM Lambda: one warning, two silent cabs.</td>
    <td><b>Expiry.</b> When the feed stops for six seconds the road turns <b>Unknown</b>, never “clear”.</td>
  </tr>
</table>

<p align="center">
  <img src="docs/images/mobile-story.png" alt="Story on a phone" width="32%">
  &nbsp;
  <img src="docs/images/mobile-console.png" alt="Console on a phone" width="32%">
</p>

## Quick start

```bash
git clone https://github.com/SynthReaper/Kohra.git
cd Kohra
```

### Docker replay

For the bundled replay with saved predictions and the embedded policy, follow the [Docker quick start](JUDGING.md#try-the-decision-in-a-minute-after-setup). For custom inputs, model inference and Lambda traces, continue below.

### Full local setup with AWS SAM

On Windows, use **PowerShell 7**, **uv**, **Python 3.12**, **Node.js 24** with npm and **Docker Desktop** with Linux containers. Start Docker before setup. The browser tests use Chrome.

```powershell
./setup.ps1
./run.ps1
```

Open [the Kohra story](http://127.0.0.1:8765) or go straight to [the dispatcher dashboard](http://127.0.0.1:8765/console/). Setup installs the project-local SAM CLI, builds the React app, downloads and checks the model weights, and pulls the Lambda base image. Keep networking available through first startup. No AWS credentials or cloud deployment are needed.

### Run the guided scenario

1. Select **Enable audio**, then **Start replay**. The first image and sensor reading disagree. No warning plays.
2. Watch for the 100 m reading. Select **AWS SAM · Lambda** to inspect the run ID, sample and three decisions.
3. The replay submits a duplicate and cuts the feed. At six seconds, the evidence expires and the status becomes **Unknown**.
4. Select **Restore feed**. Cab A should stay at one playback. Use **Event log** or the download button to inspect the history.
5. In settings, end the replay and select **Saved predictions** and **Simulate blocked audio**. Verify that an authorized warning can have zero plays.

### Test your own recording

**Try a sample first.** With the full local setup, enable audio and leave the guided replay stopped. Under **Sensor inputs → Video + CSV**, load [quick.mp4](samples/video/quick.mp4) and [quick.csv](samples/video/quick.csv). Set the zone to **1000–1300 m**, choose **North**, monitor **Ash** and select **Analyze recording**. Expect a conflict at 201 m, one authorization at 200 m and no repeat at 130 m. See the [sample guide](samples/) for alternative routes and expected results.

If you have footage without matched telemetry, use [Review video only](docs/camera-review.md). It leaves visibility and fleet status unknown and disables dispatch. Existing installations should rerun `./setup.ps1` for the new local scene model.

Open **Sensor inputs → Video + CSV → Source manifest** for [historical matching and a reproducible rejection test](docs/historical-evidence.md). **Strict** requires exact UTC and location. **Coverage** allows bounded observation ages within a documented roadside sensor radius. Kohra checks the video digest, frame timestamps, vehicle GPS, station and route. Source authenticity requires independent review.

The [plain CSV simulator](docs/inputs.md#recorded-video-and-fleet-measurements) uses relative time and an optional GeoJSON track. Choose **Play in real time** for synced movement or **Analyze recording** to review sampled frames. Export the audit to inspect the decisions.

### Reproduce the judge walkthrough

With Kohra running, Chrome installed, Playwright available and FFmpeg on PATH, run `.venv/Scripts/python tests/judge.py`. Set `KOHRA_URL` to test another local server. The walkthrough generates a 77-second test montage from the [credited highway and Delhi photographs](frontend/public/credits.txt), a synthetic route and four CSV files under `.local/judge/`. It verifies browser playback on the story page, opens the console and exports a separate audit for each run.

Use the uploaded track with zone 950–1140 m and monitor Quartz. The southbound test should warn Quartz once. Changing only the carriageway to north should authorize River while Quartz stays silent. Monitor River to check northbound playback. With the southbound zone, the disagreement and reversed-direction CSVs should both stay silent. The test also exercises invalid inputs, an unavailable station, reduced motion and WebGL fallback. These files are controlled test cases, not field validation.

### Try observed visibility

Open **Sensor inputs → Delhi airport**. Select a timestamped [NOAA airport observation](https://aviationweather.gov/data/api/), then upload a photo or take a camera snapshot. Try a foggy photo when the selected report exceeds 200 m. A fog-positive model result should produce **Conflict** and zero warnings. Export the audit JSON to inspect the original report and each vehicle decision. This is a simulation with airport data and a separate photo. It cannot establish visibility at Panipat.

![Observed visibility and editable fleet](docs/images/station-input.png)

With a compatible visibility instrument, **Camera + USB visibility sensor** pairs one fresh measurement with a camera frame. See the [adapter protocol and timing limits](docs/inputs.md). The fleet remains simulated.

### Change who gets the warning

Open **Sensor inputs → Manual simulation**. Try [the Delhi fog photograph](frontend/public/delhi.jpg) with an 85 m test reading. Set the carriageway to **South**, enter 100–220 m for the zone, rename B to **HR27**, and select it as the monitored receiver. Keep the default positions. This time the expected counts are **0 / 1 / 0**.

<img src="docs/images/console-inspection.png" alt="Southbound photo inspection: HR27 gets the one warning and plays it, A and C stay silent" width="100%">

For independent inputs, use the [timestamped batch API](docs/inputs.md). Photo inspection advances the positions you enter. The stream endpoint expects timestamps and positions from the caller. Neither mode connects to a physical fleet by itself.

## Architecture

![A local image model, sensor readings and fleet positions feed a coordinator. Lambda decides eligibility, SQLite records decisions, and the monitored player returns a receipt.](docs/images/architecture.svg)

| Component | Responsibility |
| --- | --- |
| [Three.js story](frontend/src/story/) | Landing page at `/`: a scroll-driven WebGL walk through one fog decision |
| [React · TypeScript · Vite](frontend/src/console/) | Dispatcher console at `/console/`: interactive corridor, fleet inspection, browser audio and playback receipts |
| [FastAPI · SQLite](backend/replay/) | Session isolation, evidence pairing, expiry, atomic claims and audit export |
| [PyTorch · SigLIP](backend/vision/) | Local weather classification and a separate fallback matched to frame hashes |
| [AWS SAM](backend/infra/template.yaml) · [Python Lambda](backend/policy/decision.py) | Freshness, direction, range and repeat-warning rules for each vehicle |
| [OpenAPI](contracts/openapi.json) | Request contract and [generated TypeScript types](frontend/src/console/schema.ts) |

### Warning lifecycle

![The replay moves from conflicting evidence to confirmation, duplicate rejection, expiry and recovery.](docs/images/lifecycle.svg)

The oldest observation sets the six-second deadline. Repeated captures cannot extend it. A new run resets warning history. A lost claim response can prevent delivery, so the dispatcher sees unconfirmed playback instead of an automatic retry. The [engineering notes](docs/architecture.md) explain these tradeoffs and the limits of a single-machine deployment.

## Test results

| Workload | Successful trials | Median | 95th percentile |
| --- | ---: | ---: | ---: |
| Local model → browser playback | 20/20 | 1,609 ms | 1,809 ms |
| Saved predictions → browser playback | 20/20 | 1,408 ms | 1,419 ms |

[Browser trial data](evidence/trials.json) · [Earlier baseline](evidence/baseline.json) · [Policy measurements](evidence/policy.json) · [500-vehicle request](evidence/stack.json)

### Measurement boundaries

- **Playback latency** runs from release of the qualifying input to the browser’s first playback event. These warm runs used Chrome, Windows 11, a Ryzen 9 9955HX, CPU inference and local SAM.
- **Estimated lead time** uses remaining route distance divided by approach speed. It assumes constant motion.
- **Batch processing** took 1,723 ms for one 500-vehicle request through the local stack. Lambda authorized 167 vehicles. This check measured the decision snapshot and a single claim. It did not exercise 500 playback devices.

### Reproduce the checks

```powershell
.venv/Scripts/python -m pytest -q
.venv/Scripts/python backend/tools/schema.py --check
npm --prefix frontend test
npm --prefix frontend run build
```

<details>
<summary>Browser, load and diagnostic commands</summary>

With the stack running and Chrome installed, use a second PowerShell terminal. The positive browser tests play audio. The benchmark commands replace their corresponding JSON results in `evidence/`.

```powershell
.venv/Scripts/python tests/browser.py
.venv/Scripts/python tests/inspection.py
.venv/Scripts/python -m tests.load_policy
.venv/Scripts/python tests/stack_load.py
.venv/Scripts/python tests/benchmark.py -n 20
```

To follow SAM requests, run `Get-Content .local/sam-events.log -Tail 20 -Wait`. Depending on SAM version, function output can also appear in `.local/sam-output.log`. For frontend development, run `npm --prefix frontend run dev` while the backend is up.

</details>

## Repository layout

```text
frontend/            Vite app: story landing page (/) and dispatcher console (/console/)
  index.html         story entry
  console/index.html console entry
  src/story/         Three.js scene, procedural trees, pixel snow
  src/console/       React console, API client, generated schema types
  public/            photos, audio, favicon, credits (served at /)
backend/
  replay/            FastAPI coordinator, SQLite store, replay engine
  policy/            Lambda handler and pure decision rules
  vision/            local SigLIP adapter and prediction manifest loader
  infra/             AWS SAM template
  scenarios/         NH-44 scenario and saved predictions
  hosted/            Synthetic replay for the optional AWS package
  tools/             OpenAPI export, schema checks and AWS packaging
  requirements.lock  pinned Python dependencies
contracts/           OpenAPI contract shared by both sides
samples/             Importable videos, CSVs, routes, photos and expected outcomes
tests/               pytest suites, browser and load checks
evidence/            measured results, screenshots and the demo video
docs/                architecture, API guide, team workflow, story notes
```

## Contributors

<table>
  <tr>
    <td align="center" width="460" valign="top">
      <p><br><a href="https://github.com/SynthReaper"><img src="https://github.com/SynthReaper.png?size=460" width="128" alt="Aditya Goyal"></a></p>
      <strong>Aditya Goyal</strong>
      <br><a href="https://github.com/SynthReaper">@SynthReaper</a>
    </td>
    <td align="center" width="460" valign="top">
      <p><br><a href="https://github.com/JayDev-27"><img src="https://github.com/JayDev-27.png?size=460" width="128" alt="Jatin Pandey"></a></p>
      <strong>Jatin Pandey</strong>
      <br><a href="https://github.com/JayDev-27">@JayDev-27</a>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top">
      <strong>Backend &amp; vision</strong><br>
      <a href="backend/infra/">AWS SAM</a> · <a href="backend/policy/">Policy</a> · <a href="backend/vision/">Vision</a>
    </td>
    <td align="center" valign="top">
      <strong>Frontend &amp; design</strong><br>
      <a href="frontend/src/story/">Story</a> · <a href="frontend/src/console/">Console</a> · <a href="evidence/Kohra.mp4">Video</a>
    </td>
  </tr>
</table>

The review plan assigns frontend changes to Aditya and backend changes to Jatin. See the [full contributor history](https://github.com/SynthReaper/Kohra/graphs/contributors).

**Want to contribute?** Start from `main`, follow the [contribution guide](CONTRIBUTING.md) and include a test or screenshot with your pull request.

[Team workflow](docs/team.md) · [Recording guide](docs/video.md) · [Image, model and audio credits](frontend/public/credits.txt)

[Security policy](SECURITY.md) · [MIT License](LICENSE)

Code is released under the MIT License. Photographs, audio and fonts keep the licences listed in the credits file.

<div align="center">

[Back to top ↑](#readme)

</div>
