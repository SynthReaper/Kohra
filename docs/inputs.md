# Sending observations to Kohra

Open the local [OpenAPI console](http://127.0.0.1:8765/docs) or see [the JSON schema](../contracts/openapi.json). This is a loopback adapter for authorized test data. The optional station view requests public data from NOAA. Camera and serial access each require a browser permission. Use pseudonymous vehicle IDs. Sampling coordinates are along-road metres and increase northward.

## Photo inspection

Choose **Sensor inputs → Manual simulation** in the dashboard. Supply a JPEG or PNG below 4.4 MB with at most 16 million pixels. Enter visibility separately, select the carriageway and zone boundaries, and edit the vehicles. Choose which cab this browser monitors. The image is processed locally. Inspection assigns a new replay clock and advances the entered positions for the six-second exercise. It cannot establish the original time or location of an image.

## Observed visibility in a simulation

Choose **Sensor inputs → Delhi airport** to request the previous six hours of [NOAA METAR observations](https://aviationweather.gov/data/api/) from VIDP. The server queries a fixed station, caches results for 90 seconds and sends no photos or vehicle data to NOAA. It reads explicit prevailing visibility in metres from supported reports and skips ambiguous or open-ended values. If the feed fails, retry after 10 seconds. No synthetic values are substituted.

Choose a report and upload a road photo or take a camera snapshot. The report time is displayed in your browser's time zone. The airport and image may be far apart in space and time. All decisions and audio in this mode are hypothetical. The six-second expiry applies to the simulation clock. The original report and observation time stay in the audit export.

For HTTP clients, GET `/api/station` returns report rows. Use a row's `observedAt` as the optional top-level `stationAt` on an inspection and copy its `visibilityM` into the observation. The server verifies both against the feed. Streams reject this option.

## Camera and visibility adapter

Choose **Sensor inputs → Camera + USB visibility sensor** in a desktop browser with [Web Serial](https://developer.mozilla.org/en-US/docs/Web/API/Serial/requestPort) on localhost. Use a synchronized, colocated visibility instrument with an adapter that emits UTF-8 JSON lines at 9600 baud. Each line must end in a newline. This example shows the format. The adapter must supply the actual measurement time in Unix milliseconds.

```json
{"visibilityM":348,"sensorAt":1797523200000}
```

One submission opens the camera and port, pairs a frame with a reading less than two seconds old, and closes both. No microphone is used. The frame timestamp records browser capture time. The browser sends simulated vehicle positions in a single stream packet. At two seconds the positions expire for playback eligibility. The device identity, calibration and location are operator responsibilities. Use the API below for repeated observations with independent vehicle timestamps.

## Recorded video and fleet measurements

Open **Sensor inputs → Video + CSV** on the local console. Select a browser-playable MP4 or WebM. Load a CSV or paste plain rows. The downloadable example uses synthetic measurements and needs a clip longer than 60 seconds. Replace the values with your own observations.

```csv
seconds,visibilityM,id,direction,m,speedMps
0,700,F1,N,150,12
0,700,F2,S,850,10
60,120,F1,N,870,12
60,120,F2,S,250,10
```

- Sort by seconds from the start of the clip. For each vehicle, a position change requiring more than 80 m/s is rejected. For two successive rows with the same direction, more than one metre of reverse displacement is also rejected. This checks the existing input speed limit across timestamps and cannot verify sensor accuracy. Each timestamp must fall inside the clip and within the first hour. Use up to 100 timestamps with at most 500 unique vehicle IDs per timestamp. Repeat the same visibility for every vehicle at that instant.
- Positions are metres from the south end. Speeds are metres per second. Choose the monitored vehicle from the first group and set the affected carriageway and zone.
- **Play in real time** plays the muted clip at normal speed from the first CSV timestamp. The corridor reads the video clock and interpolates metres between consecutive measurements for matching IDs and directions. Pausing holds both. A missing next position or direction change holds the last position until the next timestamp. After the final sample the last known positions stay fixed through the end of the video. If analysis falls behind, the player waits for it at the next sample.
- **Analyze recording** advances through the same samples without playing the intervening video. Both modes send only the original CSV rows and corresponding still frames to local inference and SAM. Click the evidence to see the exact analyzed frame. Classifications can be unreliable under artificial lighting or in tunnels. The six-second evidence timeout runs on the processing clock. The audit keeps the original media offset separately. Skipped intervals are unobserved. Run each fog episode separately because warning deduplication spans the run.
- Open **Review decisions** to filter by video minute and inspect warnings, conflicts and suppression reasons. The processing timeline uses elapsed run time. JSON export includes up to 100 samples and 2,000 recent events.
- The schematic uses one scale across all recorded frames. The scripted replay also holds its scale fixed. Simulated vehicles keep moving after a feed cut, while expired evidence becomes unknown. The console ends the trip 15 seconds after the last approaching vehicle crosses the far boundary (77 seconds in the default scenario). **Replay complete** marks the final positions. Open the event log or restart to run again. Uploaded recordings follow their own timestamps.
- With the local console running, use `.venv/Scripts/python tests/corridor_motion.py` and repeat with `--width 390` to check the full scripted trip, label spacing, direction of travel, completion and restart in Chrome.
- Use the upload icon on the corridor to load a GeoJSON LineString or a Feature containing one, ordered south to north in longitude and latitude. The viewer uses approximate local distances for routes up to 100 km. The line is a display aid. The policy uses the entered zone and metre positions. The viewer cannot verify colocation or authenticity.

For a one-minute local test, use a moving road video longer than 59.8 seconds with [traffic.csv](../tests/drive/traffic.csv) and [road.geojson](../tests/drive/road.geojson). The route, fleet and visibility are synthetic. Select Lake, choose north and leave the zone at 1000 to 1300 m. West travels south and Elm starts past the zone. Whether Lake gets a warning depends on the clip and the freshness of the result. For the automated Chrome check, run `.venv/Scripts/python tests/realtime.py path/to/your.mp4`. It follows the clip to its end and checks timing, pause and resume, vehicle separation and the exported sample timestamps. Add `--width 360` for a narrow viewport. No third-party video is included.

To run the optional integration check with Chrome and FFmpeg installed, run `.venv/Scripts/python tests/recording.py` against the local stack. It uses a repeated still and changing measurements to isolate policy behavior.

## Timestamped input

1. Generate a random session identifier per client and send it in the X-Session header. POST /api/inputs with source set to stream. Follow the Input schema. Set requestId and sourceId to unique identifiers of at most 32 letters, digits, underscores or hyphens. image contains just the Base64 bytes. Specify cameraAt and sensorAt on the observation and observedAt on each position as UTC Unix milliseconds.
2. Keep the returned run ID. Each subsequent POST /api/runs/{id}/observations contains one complete Observation, including all current positions. Use a new sourceId for each cycle. Reusing the same observation is idempotent. A changed payload with the same source ID is rejected. Timestamps must advance. Send the next batch after the previous decision if every decision is needed. A newer observation supersedes an unfinished older one.
3. Poll GET /api/runs/{id}/snapshot. The oldest source expires at six seconds. The observations must be less than two seconds apart. Vehicle positions expire at two seconds. Delay in SAM can invalidate a position before the claim. Refresh inputs instead of assuming eligibility. A stream client supplies its own audio receiver for the monitored ID. The dashboard only starts inspection and replay sessions.
4. For an eligible monitored warning only, POST an empty JSON object to /api/warnings/{key}/claim. A successful claim is single-use. Check remainingMs against transport delay and cancel if expired. Send started and ended, or blocked, to /api/warnings/{key}/receipts. The grant ends at the earliest of evidence expiry, estimated zone entry and (for measured tracks) position expiry. Retry receipts only. An unclaimed authorization may be replaced by a fresh eligible decision with a new key. A claimed authorization is never retried. An expired authorization without a start is marked `expired`. A start receipt arriving after the deadline is marked `late` and has no published lead or latency. A late receipt cannot establish the actual start time. Other eligible vehicles have no playback confirmation.
5. Export GET /api/runs/{id}/audit while the session is active. It contains the latest 100 evaluations, input metadata, vehicle IDs and receipts. The raw image is excluded. Never publish an export with identifiable fleet data.

## Limits

A session is a local correlation key, not authenticated identity. Use one Uvicorn worker and keep both services on 127.0.0.1. Runs expire from the active registry after 30 minutes idle. Restarting a process does not resume a run. Limits are 32 active sessions and eight outstanding tasks. Capacity errors use HTTP 429. SQLite history stays under .local and has no automatic retention policy. The 500-vehicle check in [stack_load.py](../tests/stack_load.py) is a single functional batch, not a throughput SLA. No production deployment or safety certification is implied.
