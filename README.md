[![Kohra. One fog bank. Three cabs. One warning. Watch the 2 minute 33 second demo.](docs/images/kohra.svg)](https://github.com/SynthReaper/Kohra/raw/refs/heads/develop-synth/evidence/Kohra.mp4)

# Kohra · Targeted fog warnings for highway fleets

[![Verify Kohra](https://github.com/SynthReaper/Kohra/actions/workflows/ci.yml/badge.svg?branch=develop-synth)](https://github.com/SynthReaper/Kohra/actions/workflows/ci.yml)
**[Demo video · 2:33](evidence/Kohra.mp4)** · [Quick start](#quick-start) · [Architecture](#architecture) · [API guide](docs/inputs.md) · [Test results](#test-results) · [Submission](SUBMISSION.md)

Two cabs are equally close to fog on NH-44. One is approaching it and the other is travelling away. A third cab has already passed the affected stretch. **Which driver should hear “Aage ghana kohra hai”?**

Kohra combines an image classification with a separate visibility reading. AWS Lambda checks each vehicle’s direction, position and warning history. A fleet dispatcher sees the reason for each decision and whether the monitored browser started playback.

[![Dispatch console showing one confirmed playback and two suppressed warnings](evidence/dashboard.png)](evidence/dashboard.png)

| Vehicle | Evidence at the decision | Outcome |
| --- | --- | --- |
| A | Approaching the affected carriageway | One spoken warning |
| B | Travelling away on the opposite carriageway | Silent |
| C | Already past the affected zone | Silent |

> **Prototype scope** — The guided replay uses recorded photographs, simulated positions and synthetic sensor readings. The model combines fog and haze. A playback receipt cannot establish that a driver heard the message. Kohra has not been validated for use on public roads.

## Quick start

Clone the team’s development branch. All application code, sample inputs, saved predictions and test evidence are on `develop-synth`.

```bash
git clone --branch develop-synth --single-branch https://github.com/SynthReaper/Kohra.git
cd Kohra
```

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

### Change who gets the warning

Open **Analyze photo**. Try [the Delhi fog photograph](frontend/public/delhi.jpg) with an 85 m test reading. Set the carriageway to **South**, enter 100–220 m for the zone, rename B to **HR27**, and select it as the monitored receiver. Keep the default positions. This time the expected counts are **0 / 1 / 0**.

[![Southbound inspection showing playback for HR27 instead of A](evidence/inspection.png)](evidence/inspection.png)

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
  tools/             OpenAPI export and check
  requirements.lock  pinned Python dependencies
contracts/           OpenAPI contract shared by both sides
tests/               pytest suites, browser and load checks
evidence/            measured results, screenshots and the demo video
docs/                architecture, API guide, team workflow, story notes
```

## Team

| Contributor | Ownership | Cross-review |
| --- | --- | --- |
| [Aditya Goyal · @SynthReaper](https://github.com/SynthReaper) | Backend, AWS SAM and vision integration | Frontend |
| [Jatin Pandey · @JayDev-27](https://github.com/JayDev-27) | Frontend, interaction design and video | Backend |

[Team workflow](docs/team.md) · [Recording guide](docs/video.md) · [Image, model and audio credits](frontend/public/credits.txt)

[Contributing](CONTRIBUTING.md) · [Security policy](SECURITY.md) · [MIT License](LICENSE)

Code is released under the MIT License. Photographs, audio and fonts keep the licences listed in the credits file.
