# Security policy

Kohra is a hackathon prototype built for AWS Winter Hacks. It runs on one machine, uses simulated vehicles and recorded photographs, and **has not been validated for use on public roads**. Please read this before you deploy or report anything.

## Supported versions

| Branch | Status |
| --- | --- |
| `main` | Receives fixes |
| Anything else | Not supported |

## Reporting a vulnerability

Please **do not open a public issue** for a security problem.

1. Open the repository's **Security** tab on GitHub and choose **Report a vulnerability** (private vulnerability reporting).
2. Describe the issue, the affected file or endpoint, and the steps to reproduce it. A minimal request body or script is ideal.
3. Do not include real telemetry, personal photographs, credentials or other people's data in the report.

We aim to acknowledge reports within 3 days and to share a fix or mitigation plan within 14 days. We will credit you in the fix unless you ask us not to.

## Deployment assumptions

The design depends on these assumptions. Breaking any of them is outside the supported setup:

- **Loopback only.** `run.ps1` binds the coordinator to `127.0.0.1:8765` and SAM local to port `3011`. The API has **no authentication**. Do not expose either port to a network or the internet.
- **Cloud isolation.** Local modes require no AWS keys. The [optional private cloud demo](docs/deployment.md) uses a workload role for a single Lambda ARN. Keep Docker on host loopback behind an authenticated tunnel. The separate [standalone SAM package](docs/hosted.md) exposes only the synthetic replay if deployed. It excludes uploads and sensor inputs. Never commit credentials or bake them into images.
- **Test data only.** The upload and stream endpoints accept authorized test inputs. Use pseudonymous vehicle IDs. Do not send real fleet positions or identifiable images.

## Built-in safeguards

- Request bodies are capped at about 6.5 MB, and images at 6,000,000 base64 characters. Larger bodies are rejected with `413`.
- A single batch accepts at most 500 vehicles. Run-start request IDs and control command IDs allow up to 64 characters. Input request IDs and observation source IDs allow up to 32 letters, digits, underscores or hyphens. See the [API contract](contracts/openapi.json).
- The coordinator allows at most 32 sessions and 8 concurrent jobs, which limits resource exhaustion.
- Validation errors return a short message (`422`) without stack traces.
- `setup.ps1` downloads the vision model at a pinned revision and checks each file's SHA-256 hash before use.
- Python dependencies are pinned in `backend/requirements.lock`, and npm dependencies in `frontend/package-lock.json`.
- Local data (`.local/`, the SQLite store and model weights) stays out of git.

## Out of scope

- Attacks that need the API exposed beyond loopback, which is unsupported.
- The accuracy of the weather classifier or the simulated sensor. These are product limits, not vulnerabilities. See the prototype scope in [README.md](README.md).
- Vulnerabilities in third-party dependencies with no demonstrated impact on Kohra. Please report those upstream.
