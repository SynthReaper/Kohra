# Kohra • Historical judge review

> This review describes an earlier revision. The current [judge guide](../JUDGING.md) covers the runnable build. Subsequent changes added direction checks, entry deadlines, unclaimed refresh, late receipt handling, silent analysis and listener retention. The original observations below are preserved for regression testing.

Reviewed commit `ad43aec` on 18 December 2026. The tests used Chrome, the local model, FastAPI, SQLite and SAM on one laptop. This is a software review of a controlled simulation. It does not validate the detector, verify sensor location or prove driver comprehension.

**Decision.** Suitable for an explicitly simulated walkthrough with the normal inputs in [the sample guide](sample-imports.md). I would withhold any claim of reliable delivery under arbitrary judge inputs. The highest priority is preventing a warning when the car is moving away or the useful warning interval has already elapsed. The next is making failed delivery explicit.

## Evidence from new tests

| Priority | What happened | Why it matters and what to test after a fix |
| --- | --- | --- |
| High | **Contradictory movement played audio.** In `contradiction.csv`, Probe says N at 10 m/s but moves 600 → 560 → 520 m. Chrome recorded playback at 1,585 ms. The displayed lead was 42.4 s. | [Recording ingestion](https://github.com/SynthReaper/Kohra/blob/ad43aeca3c24dc75ffb06a12d328943f5239f4cf/backend/replay/engine.py#L198) compares absolute displacement to the speed limit. [Routing](https://github.com/SynthReaper/Kohra/blob/ad43aeca3c24dc75ffb06a12d328943f5239f4cf/backend/policy/decision.py#L12) trusts the submitted direction. Flag consistent reverse motion and withhold the affected vehicle's warning pending reliable direction. Test both directions, jitter, stops and changes of direction. Do not infer direction from a single stationary sample. |
| High | **A warning started with zero estimated lead.** Edge was 1 m before entry at 1 m/s. In the boundary import, playback began 1,789 ms after input. | [Recorded positions](https://github.com/SynthReaper/Kohra/blob/ad43aeca3c24dc75ffb06a12d328943f5239f4cf/backend/replay/engine.py#L110) stay fixed. At constant speed the estimated entry preceded playback by 789 ms. The displayed lead is clamped to zero. A recorded decision at the sample time can be valid without being timely. Separate offline eligibility from timely playback. Recheck the useful interval at claim and actual playback, and show missed deadlines explicitly. |
| High | **An unclaimed warning was counted as warned and prevented a second attempt.** Delaying the claim request by 950 ms produced HTTP 409. The log said “1 warned” at 3,516 ms. No claim or start receipt existed. Sample 3 was received at 8,938 ms and suppressed for prior issuance. | [Player](https://github.com/SynthReaper/Kohra/blob/ad43aeca3c24dc75ffb06a12d328943f5239f4cf/frontend/src/console/client.ts#L247) silently returns after the failed claim. [Recording advancement](https://github.com/SynthReaper/Kohra/blob/ad43aeca3c24dc75ffb06a12d328943f5239f4cf/frontend/src/console/main.tsx#L260) waits for evidence expiry. [History](https://github.com/SynthReaper/Kohra/blob/ad43aeca3c24dc75ffb06a12d328943f5239f4cf/backend/replay/engine.py#L305) uses every issued warning. Track authorized, claimed, started, completed, blocked and expired distinctly. Stop waiting after a definitive denial. Re-evaluate only on fresh eligible evidence and a provably unclaimed earlier warning. Never automatically retry an ambiguous playback. |
| High | **An initial audio permission failure prevented analysis.** Injecting a rejected play promise produced NotAllowedError and zero requests to /api/inputs. | [Analysis startup](https://github.com/SynthReaper/Kohra/blob/ad43aeca3c24dc75ffb06a12d328943f5239f4cf/frontend/src/console/main.tsx#L313) awaits audio before starting inference. Offer explicit silent analysis with an unmistakable audio-unavailable status. The simulated blocked-audio toggle tests a different stage. This test does not prove every slow camera permission prompt will fail. |
| Medium | **Deleting an unrelated vehicle changed the listener.** Selected B, removed C, and B lost selection. | [Inspect](https://github.com/SynthReaper/Kohra/blob/ad43aeca3c24dc75ffb06a12d328943f5239f4cf/frontend/src/console/Inspect.tsx#L327) resets the index to zero. Preserve selection by a stable row ID and require a new choice when that row is deleted. |
| Medium | **Late start receipts can distort the audit.** With a controlled clock a claim at 1,900 ms had 100 ms left. The server accepted a start at 8,000 ms while evidence was UNKNOWN. | [Receipts](https://github.com/SynthReaper/Kohra/blob/ad43aeca3c24dc75ffb06a12d328943f5239f4cf/backend/replay/engine.py#L403) use multiple autocommitted writes and trust reported latency. Preserve late arrival as an observation, distinct from verified timely playback. Store the receipt and summary atomically. Allow a valid end receipt after expiry. |

## Checking the prior audit

- **USB form blocker contradicted in Chrome.** The empty read-only input reported willValidate=false and the form reported checkValidity()=true. The browser reached capture, released the simulated port and displayed device visibility. [The existing browser check](../tests/sensors.py) also covers this path. A real instrument and cross-browser support remain unverified.
- **Capacity claims contradicted on this branch.** [Previous](https://github.com/SynthReaper/Kohra/blob/ad43aeca3c24dc75ffb06a12d328943f5239f4cf/backend/replay/app.py#L161) reserves capacity before installation. At eight occupied job slots, start returned 429 without a session or request key. Retrying the same ID with capacity available returned sample 1. Simulating exhausted capacity during the station await also produced 429 with no session. The code calls previous again after the await. The admission mechanism is process-local.
- **Timing problem confirmed with narrower scope.** A controlled claim at 2,009 ms failed. The stalled recording recovered after expiry, so the delay was finite. The historical p95 measures input to playback, not model inference alone. Extending the live position deadline or restamping old data would conceal stale positions.
- **First-frame failure not reproduced.** Multiple Chrome imports decoded offset 0 successfully. Keep explicit readiness checks and test other codecs and browsers. A missing Content-Length is rejected intentionally by the current size guard. Document that constraint or enforce a streaming size limit before supporting chunked uploads.
- **Presentation risks remain.** The imported SVG uses a fixed zoom center and can render all 500 positions. History pairs rows by index, which currently works for ordered policy results but can misattribute telemetry if order changes. Story distances differ from the fixture. At replay start A is 630 m before the zone, B is 576 m away and C is 122 m beyond it. The illustration and guided replay are scripted.
- **Coverage boundary.** The repository CI runs unit, build and schema checks. Browser, SAM and hardware-path testing need separate local execution. In-memory sessions and local SQLite are single-machine constraints.

## Reproduction and acceptance evidence

Run the local stack, then execute these commands from the project root with FFmpeg, Chrome and the test dependencies installed.

```powershell
.venv/Scripts/python tests/build_samples.py
.venv/Scripts/python tests/import_samples.py
```

The importer test covers seven recording configurations, four photos, two accepted routes, an inverted route and five invalid CSVs. The contradiction file is a separate diagnostic. Repeat it manually as described in the sample guide. To reproduce the delayed-claim case, delay the outbound claim by 950 ms in the quick northbound run. The exact delay required depends on machine speed.

Observed on this laptop with the supplied files:

| Input | Result |
| --- | --- |
| Quick, north, monitoring Ash | Conflict → confirmed → confirmed. Ash played once at 1,580 ms |
| Quick, south, monitoring Birch | Birch played once at 1,590 ms |
| Quick, south, monitoring Ash | Birch authorized, no monitored playback |
| Conflict CSV | Three conflicts, zero authorizations |
| Minute clip, north and south | Unknown → conflict → confirmed → confirmed → unknown. One start each, Ash then Birch in separate runs |
| Dawn, Delhi, highway, mist | Confirmed, conflict, no confirmed fog, unknown respectively |
| Invalid CSVs and route | All six rejected by the browser |

The 68 backend and 33 frontend tests passed. The production build and schema check passed. The new import checks were run separately. A passing test of the current boundary behavior is evidence of the defect, not evidence that it is safe. No production logic was changed during this review.


## Follow-up checks for the submission

The original findings above are historical. Use these checks when reviewing the submission.

| Risk | Implemented behavior | Reproduction |
| --- | --- | --- |
| Contradictory motion | CSV preflight rejects reverse displacement over one metre between successive same-direction observations. The coordinator independently checks appended recording rows. | [CSV tests](../frontend/src/console/recording.test.ts) and [ingestion tests](../tests/test_recording.py) |
| Late authorization | The coordinator caps the grant at estimated entry, evidence expiry and measured-position expiry. The player checks the grant before play and on the playing event. | [Controlled clock](../tests/test_store.py) |
| Unclaimed warning | New evidence can replace an unclaimed monitored authorization. Its old key becomes invalid. A claim with a lost response still consumes the right to play. | [Claim and receipt tests](../tests/test_store.py) |
| Permission failure | Analysis continues with a visible audio error. No successful playback is counted. | [Chrome inspection](../tests/inspection.py) |
| Listener changed after deletion | Removing another row preserves the selection. Removing the listener requires a new choice. | [Chrome inspection](../tests/inspection.py) |
| Late receipt | The receipt, warning summary and log write share a transaction. A late start is recorded without a latency or lead estimate. An end can follow expiry. | [Controlled clock](../tests/test_store.py) |

### Remaining limits

- A single observation cannot establish travel direction. Separate direction declarations at a reversal are not continuous tracking. The one-metre tolerance is a simulation choice, not a field-calibrated GPS error model.
- Browser timestamps are self-reported. Clock, network and playback delays limit the precision of lead estimates. Claims favor avoiding duplicate audio over guaranteed delivery.
- A private single-host demo is appropriate for synthetic data. A public service would require authenticated identities, per-user access control, quotas, retention limits and durable coordination. See [deployment assumptions](deployment.md).
- Test evidence covers synthetic scenarios. No detector accuracy, collision prevention or human comprehension claim follows from these checks.
