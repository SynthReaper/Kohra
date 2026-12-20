# Historical evidence in Kohra

**What has been demonstrated** — Chrome can replay the published Edinburgh camera sequence and reject two incompatible weather records. No synchronized roadside warning has been validated with these files.

## Try the rejection test

Use the local app with Chrome, Playwright and FFmpeg. Keep licensed media, location records and exports private. Review [Heriot-Watt's terms](https://pro.hw.ac.uk/radiate/downloads/) before downloading the public fog sample. Check permission separately for competition use. This repository includes only the conversion and test code.

Create an empty local folder under `.local/edinburgh`. Save the original files there using these names.

| File | Publisher |
| --- | --- |
| `rad.zip` | [RADIATE downloads](https://pro.hw.ac.uk/radiate/downloads/), tiny_foggy.zip |
| `031660-aws.csv` | [NOAA 2019 Edinburgh Gogarbank](https://noaa-global-hourly-pds.s3.amazonaws.com/2019/03166099999.csv) |
| `031600-aws.csv` | [NOAA 2019 Edinburgh airport](https://noaa-global-hourly-pds.s3.amazonaws.com/2019/03160099999.csv) |

From the repository root in PowerShell with the app running, use the following commands. The converter writes PNGs, a variable-rate video and two rejection manifests in the same folder. Repeating the command replaces those generated files.

```powershell
$env:PYTHONPATH = 'backend'
.venv/Scripts/python tests/edinburgh.py .local/edinburgh
.venv/Scripts/python tests/archive_review.py .local/edinburgh/edinburgh.mp4 .local/edinburgh/reject-031660.json
.venv/Scripts/python tests/archive_review.py .local/edinburgh/edinburgh.mp4 .local/edinburgh/reject-031600.json
.venv/Scripts/python tests/camera_review.py .local/edinburgh/edinburgh.mp4
```

For a manual test, open **Sensor inputs → Video + CSV**. Select the video, then either JSON file. Expect a time mismatch, a non-roadside source rejection and disabled replay controls. Switch **Evidence matching** to **Coverage** and back to **Strict**. Both must refuse these records. The browser test checks that only preflight requests were sent. **Review video only** still works. Export the review and check for unknown conditions, null visibility, no vehicles and no warnings.

The clip contains 50 actual left-camera frames on 27 November 2019. Original frame times run from 13:02:52.427742 to 13:02:55.766505 UTC. GPS begins at 13:03:55.749949 UTC. The nearest Gogarbank observation is 13:00 UTC and lies about 4.89 km from the recorded track. The GPS trace covers a separate 64.76 m interval. The converter preserves GPS row order, including repeated timestamps, and uses the reversed trace only to orient the map northward. It leaves unavailable speeds, headings and road IDs absent. It never offsets a stream to force a match.

## Import another recording

Download the [JSON schema](http://127.0.0.1:8765/api/recordings/format) from the local console. Supply the original video and a JSON manifest from its source records. All timestamps are integer Unix UTC milliseconds. Preserve the original higher-precision records for audit. Equality here applies at millisecond precision. Conversion cannot recover precision missing in a source.

| Field | Required evidence |
| --- | --- |
| `videoSha256`, `videoStartUtcMs`, `videoSource`, `gpsSource` | Lowercase SHA-256 of the selected file, UTC origin of video time zero and HTTPS source links. A cut clip needs its actual new origin. |
| `frames` | Increasing `cameraAt` and `offsetMs` for each frame being evaluated. Camera UTC must equal origin plus presentation offset. The browser checks decoded presentation times before dispatch. |
| `cameraVehicle`, `gps` | Vehicle ID of the camera carrier and original fixes with `id`, `observedAt`, `lat`, `lon`, `speedMps`, `direction` (N or S). Each evaluated frame needs a qualifying fix for every vehicle. |
| `station` | Fixed instrument `id`, `kind` of `roadside`, independent HTTPS `source`, `lat`, `lon`, `road`, `direction`, and strictly ordered `readings` with `sensorAt` and measured `visibilityM`. Weather and airport records are diagnostic only. |
| `route` | WGS84 objects with `lat` and `lon` ordered strictly south to north. Use 10 m to 20 km with steps up to 2 km. The selected zone in metres must contain the instrument. |

## Evidence matching

Select the mode after loading the files. Each new file resets the selection to **Strict**. API clients pass `submission.mode` to both preflight and run creation. The manifest itself cannot change the mode.

| Requirement | `strict` (default) | `coverage` (opt in) |
| --- | --- | --- |
| Camera GPS | Same published coordinates as station | Within the documented radius along the route |
| GPS age for every vehicle | 0 ms | 0–500 ms |
| Roadside measurement age | 0 ms | 0–1,500 ms |
| Zone | Contains station | Contains station and fits entirely inside coverage |

Coverage requires `station.coverage.radiusM` (positive, at most 250 m) and `station.coverage.source` (HTTPS link to the coverage documentation). Use the smaller documented distance if coverage differs by direction along the road. Leave coverage absent if the operator does not document it. Visibility in metres describes atmospheric conditions and cannot supply the coverage radius. These caps are prototype design choices. No field calibration is claimed.

Each frame uses the latest observation at or before its original UTC. A source observation cannot serve two evaluated frames. Select fewer actual frames when the station samples more slowly. Source ages carry into the processing clock for expiry. The audit stores `matchMode`, `sourceArchive` and `matchedPoints`. Subtract each original `sensorAt` and vehicle `observedAt` from `cameraAt` to reproduce the ages.

Both modes require the same road and carriageway for the station and camera, a measured route, and unmodified timestamps. The 15 m map tolerance applies only to projection. Ambiguous routes and movement above 80 m/s are rejected. A camera at the instrument is already in the zone. To demonstrate targeted delivery from that position, supply another approaching vehicle's original GPS.

The limits are 256 MiB of video, 1.5 MB of manifest data, one hour, 100 evaluated frames, 500 vehicles, 5,000 fixes, 1,000 readings and 1,000 route vertices. The product of vertex count and fix count must stay within 500,000.

## Trust boundary

The browser computes the file digest and checks presentation timestamps. The local API repeats the manifest consistency checks on run creation and compares each submitted measurement against the ordered expected points. The audit includes the source archive and matched points, including exact GPS locations. Playback expiry uses a separate local processing clock. Interpolated movement is for display only.

Source links and hardware identity are declarations. Kohra does not authenticate publishers, independently measure instrument calibration, or verify the entire video on the server. A caller controlling the API can supply fabricated matching records or substitute an image. Check original files independently before relying on a match. Plain CSV, guided replay and manual inputs remain simulations.
