# ADR-0017: One tick loop, one batched ONNX call per tick, speed changes the interval

- **Date:** 2026-12-22
- **Status:** Superseded by ADR-0021 (in part: the Serviced pause and restart from cycle 25 now applies only when no replacement engine is available. The tick loop, the single batched call and the speed rule stand)

## Context
The live feed advances a fleet of 20 engines. Each step must compute features, predict RUL, update health, anomalies and the maintenance plan, store the state, and push it to browsers. The brief asks for a default tick of 750 ms, a configurable interval, a speed multiplier, a single batched ONNX call per tick, and a latency measurement the dashboard can show later (the JD asks for deployed analytics, so inference behaviour should be visible and measurable).

## Options considered
| Option | For | Against |
|---|---|---|
| A. One loop, one tick: advance all engines, one `PredictBatch` for the whole fleet, then publish | One model call of shape [N, 64] per tick. All engines are always on the same tick, so a snapshot is internally consistent. The loop is easy to reason about and to test with a fake predictor | A slow tick delays the whole fleet (not a concern at about 1 ms of inference) |
| B. A timer or task per engine, each calling `Predict` | Looks like independent assets | 20 `Session.Run` calls per tick instead of 1. Engines drift apart in time, so a snapshot mixes moments. Shared state needs locking everywhere |
| C. Precompute every prediction offline and replay a table | Zero inference at run time | Not a deployed model, so no live latency to show and nothing for "deployed analytics". The table would hold one row per engine cycle |
| D. Channels or Rx pipelines per stage | Decoupled stages | Much more machinery than a 20-engine demo needs, and harder to read in an interview |

Speed multiplier:

| Option | For | Against |
|---|---|---|
| S1. Interval = base interval / speed; every tick still advances one cycle | Each engine sees every cycle, so the anomaly rule (3 consecutive cycles) and the 30-cycle features see exactly the data they were designed for. Charts have no gaps | At 20x the tick is 37.5 ms; the browser must keep up |
| S2. Fixed interval, advance `speed` cycles per tick | Constant message rate | Skipped cycles break the consecutive-cycle rule and make chart lines jump. Fractional speeds need carry-over bookkeeping |

## Decision
Option A with S1. `FleetSimulator` (in `EngineTwin.Core`, pure: the clock and the predictor are passed in) advances every running engine one cycle, builds features, makes one `IRulPredictor.PredictBatch` call for the engines that moved, then assesses health and re-plans maintenance. `FleetReplayService` (a `BackgroundService` in the Api) owns the timer, stores each result in `FleetState`, and broadcasts a snapshot through SignalR. Speed is accepted in 0.1 to 20 and divides the configured tick interval (default 750 ms).

Related choices made in the same design:
- **Serviced engines:** when an engine passes the last recorded cycle it becomes `Serviced` for `Fleet:ServicedPauseTicks` ticks (default 8, counted in ticks so it scales with speed), then restarts from cycle 25 with a fresh anomaly state and a new lifecycle number. Serviced engines are excluded from the prediction batch and from the maintenance plan.
- **Opening state:** tick 0 is evaluated inside `StartAsync`, before the host serves requests, so `GET /api/fleet` never sees an empty fleet and a missing data folder stops the app with a clear message.
- **Latency:** `TimedRulPredictor` wraps the ONNX predictor with a Stopwatch and feeds a rolling window of 500 samples; p50 and p95 use the nearest-rank method. It measures tensor packing plus `InferenceSession.Run` only, not feature building. The first call is discarded because it includes session warm-up.
- **Failure policy:** an exception inside a tick is logged and the tick is skipped; the loop keeps running so a demo does not die on one bad tick.

## Why this is the best choice here
- ONNX Runtime has a per-call overhead; batching 20 rows into one call is what a deployed service would do, and the measured cost is small: p50 0.529 ms and p95 0.840 ms for a 20-row batch (`docs/performance.md`, one run on an Apple M1).
- Keeping the brain in Core makes the tick logic unit-testable without a timer, a model or a server (`FleetSimulatorTests` asserts "one batch per tick containing every running engine").
- S1 keeps the ML and anomaly logic honest at any speed: nothing is skipped.

## Trade-offs we accept
- The numbers are one batched call on one machine at speed 20; they are not a load test, and they exclude feature building and JSON.
- At 20x, snapshots arrive every 37.5 ms (about 4.5 KB each, ADR-0018). That is fine for a local demo and would need throttling for a remote browser.
- Skipping a failed tick can show one engine cycle jump forward; acceptable for a demo, not for a monitoring product.
- `FleetSimulator` is not thread-safe by design. Only the tick loop touches it; everything else reads `FleetState`.

## How we would revisit it
Switch to per-engine scheduling or a message queue if the fleet grows past a few hundred engines or if inference becomes slow enough that one batch no longer fits inside the tick. If remote viewers join, coalesce snapshots when the speed is high.
