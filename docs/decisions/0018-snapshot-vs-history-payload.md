# ADR-0018: A compact snapshot is pushed every tick; history is sent only on request

- **Date:** 2026-12-22
- **Status:** Superseded by ADR-0024 (in part: history now starts at cycle 1 and 500 cycles are kept, not 200) and by ADR-0034 (in part: the maintenance plan is now inside the snapshot, which is about 10.9 KB, not 4.5 KB)

## Context
The dashboard needs two kinds of data. The fleet table and the 3D twin need the current state of all 20 engines, updated every tick (750 ms by default, as fast as 37.5 ms at 20x). The charts need the last up to 200 cycles of one engine at a time: RUL against truth, health, and a few chosen sensors. The data volume of these two differs by orders of magnitude, and the push channel (SignalR) reaches every connected browser.

## Options considered
| Option | For | Against |
|---|---|---|
| A. Push everything every tick: current state plus each engine's history | The client never has to ask | Per-engine history is 3.4 KB for RUL and health, and 30.6 KB with all 21 sensors (measured, `docs/performance.md`). All 21 sensors for 20 engines would be about 600 KB per tick, mostly bytes the client already has |
| B. Push a compact snapshot (current state only) every tick; serve history on request (REST and a hub method) | The per-tick message is 4.5 KB for 20 engines. Charts fetch only the engine and sensors on screen. The browser can build its own recent history from the snapshots it receives, and ask for the server's 200 cycles when it opens a chart | The client has two code paths (live updates and a fetch). A new chart needs a round trip |
| C. Push deltas (only fields that changed) | Smallest steady-state traffic | Health and RUL change on every tick for every running engine, so the saving is small. A client that misses a message is left with a wrong state and needs resync logic |
| D. REST polling only, no push | Simplest server | The JD asks for live monitoring. Polling at 750 ms is wasteful, and the hub is the part of the stack the panel will expect to see |

## Decision
Option B.
- **Pushed:** SignalR event `snapshot` (wire name pinned with `[HubMethodName]`, because the .NET client matches names case-sensitively) carries `FleetSnapshotDto`: tick, time, speed, tick interval, status counts, and per engine: id, cycle, total cycles, RUL (1 decimal), `rulAtCap`, health (1 decimal), status, a component-id to score map (7 numbers, indicative), and the anomalies raised this tick. A new connection receives the latest snapshot immediately, then one per tick.
- **On request:** `GET /api/engines/{id}` (full detail with per-sensor drift and the engine's schedule line), `GET /api/engines/{id}/history?sensors=s2,s3&last=100`, and the hub method `GetHistory(engineId, sensors, last)`. History is **columnar**: one array per series, so a sensor costs one array and not one object per cycle. `FleetState` keeps the last 200 cycles per engine and starts over when an engine restarts after service, so a chart never joins two lives.
- **Not in the snapshot:** the maintenance plan and per-component sensor drift. The plan is `GET /api/maintenance`.

Test `Fleet_snapshot_stays_small` fails if the snapshot passes 16 KB.

## Why this is the best choice here
- Measured: snapshot 4,476 to 4,704 bytes for 20 engines; history of one engine, 200 cycles: 3,389 B (RUL, true RUL, health), 7,534 B with 3 sensors, 30,602 B with all 21 (`docs/performance.md`, one run). The live message stays small however many sensors a chart wants.
- Components go out as a score map because the twin needs one number per part to set its glow; per-sensor detail is needed only for tooltips and troubleshooting, so it waits for a request.
- Pinning the wire name means the browser (`on("snapshot")`) and the test client agree without a case convention to remember.

## Trade-offs we accept
- The dashboard has to poll `GET /api/maintenance` (or recompute) to refresh the schedule; the push does not carry it. If this proves awkward in step 6 and later, add a small `plan` summary to the snapshot and supersede this record.
- A client that connects late must fetch history for any chart it opens. The server never sends a chart's data unprompted.
- Rounding (1 decimal for health and RUL, 2 for z-scores) means the values on screen are not the full-precision values the model produced.

## How we would revisit it
If the browser needs sub-second chart updates for many sensors, add a second hub event with only the sensor values of the selected engine. If the fleet grows past about 100 engines, send changed engines only, with a periodic full snapshot for resync (option C).
