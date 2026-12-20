# Contributing to Kohra

Thanks for helping. Kohra is a two-person hackathon project, so changes are small, reviewed by the other owner, and backed by evidence.

## Repository layout

| Folder | What lives there | Owner · reviewer |
| --- | --- | --- |
| `frontend/` | Story landing page (`/`) and dispatcher console (`/console/`) | Jatin · Aditya |
| `backend/` | FastAPI coordinator, Lambda policy, vision adapter, SAM template, scenarios | Aditya · Jatin |
| `contracts/` | OpenAPI contract shared by both sides | Both |
| `tests/` | pytest suites, browser, load and benchmark scripts | Both |
| `evidence/` | Measured results, screenshots and the demo video | Both |
| `docs/` | Architecture, API guide, team workflow, story notes | Both |

[`docs/team.md`](docs/team.md) has the full responsibility matrix. GitHub CODEOWNERS routes each pull request to the other owner.

## Set up

On Windows, follow the [quick start](README.md#quick-start): `./setup.ps1`, then `./run.ps1`.

On macOS or Linux, use the [Docker replay](README.md#docker-replay) to try the bundled scenario. For frontend and API development, these commands start only the web app and coordinator. They skip SAM and model downloads. Use the [full Windows setup](README.md#full-local-setup-with-aws-sam) to reproduce the recorded walkthrough.

```bash
uv venv .venv --python 3.12
uv pip install --python .venv/bin/python -r backend/requirements.lock
npm --prefix frontend ci
npm --prefix frontend run build
.venv/bin/python -m uvicorn replay.app:app --app-dir backend --port 8765
```

Then open http://127.0.0.1:8765 for the story and http://127.0.0.1:8765/console/ for the console. The Lambda decisions need SAM local on port 3011 (see `run.ps1`). Without it the console shows **SAM offline**.

For frontend work with hot reload, run `npm --prefix frontend run dev` while the backend is up. Vite forwards `/api` to port 8765.

## Before you open a pull request

Run these core checks from the repository root. On Windows, use `.venv/Scripts/python` in place of `.venv/bin/python`.

```bash
.venv/bin/python -m pytest -q
.venv/bin/python -m tests.load_policy
.venv/bin/python backend/tools/schema.py --check
npm --prefix frontend test
npm --prefix frontend run build
```

The [CI workflow](.github/workflows/ci.yml) also checks generated TypeScript types, builds the standalone AWS package and runs Chrome against the Docker replay. The [deployment guide](docs/deployment.md#standalone-aws-package) covers local package testing.

If you change an API model in `backend/replay/`, regenerate the contract and TypeScript types together.

```bash
.venv/bin/python backend/tools/schema.py
(cd frontend && npx --no-install openapi-typescript ../contracts/openapi.json -o src/console/schema.ts)
```

For console changes, also run `tests/browser.py` and `tests/inspection.py` against the running stack. For story changes, check desktop (1440 px) and phone (375 px) widths, and reduced motion.

## Pull request guidelines

- Use a short-lived feature branch based on `main` and open the pull request against `main`. Keep one change per pull request.
- Fill in the [pull request template](.github/pull_request_template.md): outcome, evidence and remaining risks.
- Keep the project honest. Do not claim crash prevention, real GPS, live cameras or validation on public roads. The README describes the prototype scope.
- New images, audio or fonts need a source and reuse terms in [`frontend/public/credits.txt`](frontend/public/credits.txt). Do not add private photos, telemetry, credentials or logs.
- Do not commit generated or local files: `frontend/dist/`, `node_modules/`, `.venv/`, `.local/`, `.sam/`.

## Style

- **Python:** 3.12 with type hints. Keep decision rules pure in `backend/policy/decision.py`.
- **TypeScript:** strict mode. The console uses React. The story uses vanilla Three.js with no framework.
- **Copy:** short, plain sentences. Use the colours and type from the Winter Hacks palette (see `docs/frontend-story.md`).

## Licence

By contributing, you agree that your contributions are released under the [MIT License](LICENSE). Third-party photos, audio and fonts keep the licences listed in the credits file.
