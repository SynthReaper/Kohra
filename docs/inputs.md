# Sending observations to Kohra

Open the local [OpenAPI console](http://127.0.0.1:8765/docs) or see [the JSON schema](../contracts/openapi.json). This is a loopback adapter for authorized test data. The optional station view requests public data from NOAA. Camera and serial access each require a browser permission. Use pseudonymous vehicle IDs. Sampling coordinates are along-road metres and increase northward.

## Photo inspection

Choose **Sensor inputs → Manual simulation** in the dashboard. Supply a JPEG or PNG below 4.4 MB with at most 16 million pixels. Enter visibility separately, select the carriageway and zone boundaries, and edit the vehicles. Choose which cab this browser monitors. The image is processed locally. Inspection assigns a new replay clock and advances the entered positions for the six-second exercise. It cannot establish the original time or location of an image.

## Observed visibility in a simulation

Choose **Sensor inputs → Delhi airport** to request the previous six hours of [NOAA METAR observations](https://aviationweather.gov/data/api/) from VIDP. The server queries a fixed station, caches results for 90 seconds and sends no photos or vehicle data to NOAA. It reads explicit prevailing visibility in metres from supported reports and skips ambiguous or open-ended values. If the feed fails, retry after 90 seconds. No synthetic values are substituted.

Choose a report and upload a road photo or take a camera snapshot. The report time is displayed in your browser's time zone. The airport and image may be far apart in space and time. All decisions and audio in this mode are hypothetical. The six-second expiry applies to the simulation clock. The original report and observation time stay in the audit export.

For HTTP clients, GET `/api/station` returns report rows. Use a row's `observedAt` as the optional top-level `stationAt` on an inspection and copy its `visibilityM` into the observation. The server verifies both against the feed. Streams reject this option.

## Camera and visibility adapter

Choose **Sensor inputs → Camera + USB visibility sensor** in a desktop browser with [Web Serial](https://developer.mozilla.org/en-US/docs/Web/API/Serial/requestPort) on localhost. Use a synchronized, colocated visibility instrument with an adapter that emits UTF-8 JSON lines at 9600 baud. Each line must end in a newline. This example shows the format. The adapter must supply the actual measurement time in Unix milliseconds.

```json
{"visibilityM":348,"sensorAt":1797523200000}
```

One submission opens the camera and port, pairs a frame with a reading less than two seconds old, and closes both. No microphone is used. The frame timestamp records browser capture time. The browser sends simulated vehicle positions in a single stream packet. At two seconds the positions expire for playback eligibility. The device identity, calibration and location are operator responsibilities. Use the API below for repeated observations with independent vehicle timestamps.

## Timestamped input

1. Generate a random session identifier per client and send it in the X-Session header. POST /api/inputs with source set to stream. Follow the Input schema. Set requestId and sourceId to unique identifiers of at most 32 letters, digits, underscores or hyphens. image contains just the Base64 bytes. Specify cameraAt and sensorAt on the observation and observedAt on each position as UTC Unix milliseconds.
2. Keep the returned run ID. Each subsequent POST /api/runs/{id}/observations contains one complete Observation, including all current positions. Use a new sourceId for each cycle. Reusing the same observation is idempotent. A changed payload with the same source ID is rejected. Timestamps must advance. Send the next batch after the previous decision if every decision is needed. A newer observation supersedes an unfinished older one.
3. Poll GET /api/runs/{id}/snapshot. The oldest source expires at six seconds. The observations must be less than two seconds apart. Vehicle positions expire at two seconds. Delay in SAM can invalidate a position before the claim. Refresh inputs instead of assuming eligibility. A stream client supplies its own audio receiver for the monitored ID. The dashboard only starts inspection and replay sessions.
4. For an eligible monitored warning only, POST an empty JSON object to /api/warnings/{key}/claim. A successful claim is single-use. Check remainingMs against transport delay and cancel if expired. Send started and ended, or blocked, to /api/warnings/{key}/receipts. Retry receipts only. Other eligible vehicles have no playback confirmation.
5. Export GET /api/runs/{id}/audit while the session is active. It contains the latest 100 evaluations, input metadata, vehicle IDs and receipts. The raw image is excluded. Never publish an export with identifiable fleet data.

## Limits

A session is a local correlation key, not authenticated identity. Use one Uvicorn worker and keep both services on 127.0.0.1. Runs expire from the active registry after 30 minutes idle. Restarting a process does not resume a run. Limits are 32 active sessions and eight outstanding tasks. Capacity errors use HTTP 429. SQLite history stays under .local and has no automatic retention policy. The 500-vehicle check in [stack_load.py](../tests/stack_load.py) is a single functional batch, not a throughput SLA. No production deployment or safety certification is implied.
