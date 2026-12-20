# Kohra — One fog bank. Three cabs. One warning.

Two trucks are equally close to fog. Only one is driving toward it. A dispatcher needs to know which driver should hear a warning and whether the cab actually started playing it.

Kohra replays a short NH-44 scenario using recorded road images, simulated positions and independently scripted visibility readings. A local weather classifier identifies possible fog or haze. A matching visibility reading lets the dispatcher distinguish supporting evidence from a conflicting signal.

A Python Lambda, invoked through AWS SAM on one laptop, evaluates the paired observations and each cab’s route. Cab A’s browser plays “Aage ghana kohra hai.” Cab B is moving away. Cab C has passed the zone. The dispatcher sees each reason and a separate browser receipt. A duplicate cannot repeat the audio. Stopping the feed changes the status to Unknown after six seconds.

[NHAI has already announced mobile warnings](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2197466&lang=2&reg=48). Kohra focuses on a dispatcher's ability to inspect a decision for a particular cab and distinguish an authorization from an actual playback event.

The React dashboard, FastAPI replay coordinator, SQLite log, local model and SAM endpoint run on one machine. The scenario is simulated. A browser receipt cannot prove that a driver heard the message. Model results on these stills are not a field evaluation.

[Watch the demo](evidence/Kohra.mp4) · [Judge guide](JUDGING.md) · [Ready-to-use test samples](samples/) · [SAM decision logs](evidence/guided-sam.json) · [Matching browser receipt](evidence/guided-audit.json) · [Southbound audit](evidence/south-audit.json)

The submitted measurements use SAM local. The repository also includes a [Docker replay and an optional private Lambda configuration](docs/deployment.md). The cloud configuration has been exercised against the SAM Lambda emulator. The separate [standalone AWS package](docs/deployment.md#standalone-aws-package) supports only the synthetic replay. The submission uses no live AWS deployment and reports no hosted performance figures.

## Changing the result

The input form accepts a photo and independent visibility reading, editable road bounds, direction and vehicle positions. For a second browser test we switched to the southbound carriageway, changed the affected stretch and monitored HR27. Only HR27 played audio. The local API also supports timestamped batches, rejects stale inputs, and exports an audit without the source image.

## Team

- **Aditya Goyal** ([@SynthReaper](https://github.com/SynthReaper)) owns the backend, AWS integration and frontend review.
- **Jatin Pandey** ([@JayDev-27](https://github.com/JayDev-27)) owns the frontend, video and backend review.

## Observed results

On a Ryzen 9 9955HX laptop using Chrome, CPU inference and a warm local SAM container, all 20 local and 20 saved-mode trials reached playback in A with no starts in B or C at the observation point. These are repeated trials of one synthetic scenario.

| Mode | Playback starts | Median | p95 |
| --- | ---: | ---: | ---: |
| Local model | 20/20 | 1,609 ms | 1,809 ms |
| Saved predictions | 20/20 | 1,408 ms | 1,419 ms |

The browser timed input release through the first playing event. The estimated lead time shown separately assumes constant speed. See the [trial records](evidence/trials.json) and [measurement protocol](README.md#measurement-boundaries).

## Credits

OpenAI Codex assisted with planning, development, tests and the demo. Local vision uses prithivMLmods/Weather-Image-Classification. gTTS produced the Hindi warning and synthetic English narration. The recorded demo includes a synchronized copy of the warning clip. See [credits](frontend/public/credits.txt) for authors and image licences.
