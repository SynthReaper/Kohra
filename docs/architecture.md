# Engineering notes

## Why each boundary exists

```mermaid
flowchart LR
    Replay[Bundled replay] --> Intake
    Photo[Operator photo and readings] --> Intake
    Batch[Timestamped batch API] --> Intake
    Intake[Validate and bind observations] --> Vision[Local SigLIP model]
    Vision --> Pair[Pair evidence and positions]
    Intake --> Pair
    Pair --> SAM[AWS SAM HTTP endpoint]
    SAM --> Policy[Python Lambda]
    Policy --> Commit[Recheck time and direction]
    Commit --> DB[(SQLite WAL)]
    DB --> UI[Dispatcher and selected cab]
    UI --> Claim[Atomic claim]
    Claim --> Audio[Browser playback]
    Audio --> DB
```

**Inputs.** The included replay is a deterministic exercise. Photo inspection accepts operator-supplied images, positions, carriageway and bounds. The stream API accepts measured timestamps and does not generate new positions. The [input contract](inputs.md) describes all three modes. The frame remains in memory during inference. The API audit stores its hash and normalized observations, including the supplied vehicle identifiers.

**Decision.** One Lambda handles a batch of 1–500 unique vehicles. It independently checks screen-independent evidence fields and performs a linear pass over the fleet. The prior-warning set prevents scanning the entire history for every cab. An affirmative decision requires paired evidence and a fresh position in the correct segment, ahead of the vehicle and within the configured range. Bounds use increasing northbound metres. Southbound approach is measured from the high end of the zone.

**Commit.** The coordinator uses a monotonic deadline and rejects superseded responses. It executes model and SAM work outside the database transaction. Before issuing, it checks the latest positions again. Decisions and pending warnings commit together. The browser polls for a newer snapshot and independently ages it between successful polls.

**Deployment.** The diagram describes the full SAM walkthrough. The [Docker profile](deployment.md) uses saved predictions and calls the same handler in process or through an IAM-authenticated Lambda invocation. The selected provider is recorded in the audit.

**Delivery.** A database uniqueness constraint permits one warning row per run and vehicle. A newer eligible sample may replace an unclaimed authorization for the monitored cab with a new key. Earlier decisions remain in the sample history. A claimed key can never be replaced. The default incident has a single monitored cab. A claim can succeed once. A second claim returns 409. Playback starts, failures and completions are separate events. A lost claim response can prevent delivery. An absent playback receipt remains unconfirmed. No receipt proves that a person heard the message.

## Test evidence

| Evidence | What it measures |
| --- | --- |
| [Browser trials](../evidence/trials.json) | 20 warm runs per mode using real Chrome and local SAM |
| [Decision load](../evidence/policy.json) | 1,000 timed batches at each fleet size after 20 warmups, in-process only |
| [HTTP batch](../evidence/stack.json) | One 500-vehicle photo request through the local model and SAM with a single claim |
| [Inspection](../evidence/inspection.png) | A southbound case with a different zone, ID and monitored player |
| [Negative cases](../tests/test_inputs.py) | Capture conflicts, clock skew, invalid sizes, session isolation and saturation |

The 500-vehicle integration case took 1,723 ms from sending the request through observing the result. Of those vehicles 167 qualified. This was not a test of 500 delivery devices, 500 concurrent users or continuous throughput.

## Before any field pilot

1. Establish authorized camera and sensor feeds with signed provenance, synchronized clocks and validated segment matching. Evaluate over independent roads, seasons, glare and poor camera conditions. Calibrate the abstention threshold and measure false alerts and missed events.
2. Replace session keys with authenticated operator and device identities. Add retention, encryption, privacy review and protected audit access.
3. Partition ingestion by incident and corridor, move the single writer to shared durable storage with conditional operations, and use a durable delivery queue. Test restart recovery, overload and network partitions with independent receivers and explicit expiry.
4. Validate human factors and safety with fleet operators before any real driver receives a warning. The six-second expiry and two-second position limit are exercise settings.
