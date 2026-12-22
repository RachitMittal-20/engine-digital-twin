# ADR-0024: Back-fill an engine's history from cycle 1 when it joins the fleet, in one batched call

- **Date:** 2026-12-23
- **Status:** Accepted

## Context
Engines join the fleet at a staggered cycle, not at cycle 1: at least cycle 30 at the opening (ADR-0019), and wherever the staging puts a replacement after a swap (ADR-0021). Until now `FleetState` recorded only the cycles the replay itself played, so a chart opened on an engine that had just joined showed one point, and a Critical engine that joined at cycle 300 showed no degradation curve at all. Step 6 onwards builds charts (RUL against truth, health, sensors), and with 276 swaps in 500 ticks (`docs/performance.md`) a fresh engine appears more often than every other tick. The history ring also held 200 cycles, while FD003 test trajectories run to 475 cycles, so even a back-filled engine would lose its early life. Constraints: `EngineTwin.Core` does no I/O; the model call is the expensive step; the per-tick latency figure on the model card must stay a measure of the tick call.

## Options considered
| Option | For | Against |
|---|---|---|
| A. Back-fill in the simulator: when an engine joins, score cycles 1..start-1 of every joining engine in ONE extra batched call, and seed `FleetState` with them | One call per joining tick whatever the number of joiners; each point is computed exactly as a live tick at that cycle would be (same features, model, baseline, active anomalies), which a test proves; Core stays pure (the points travel in `TickResult`) | Ticks with a join do more work: up to 1,116 rows on one tick in the measured run |
| B. Compute history lazily on the first history request for that engine | No work for engines nobody opens | First chart open pays the cost on a request thread; needs a second code path that rebuilds the anomaly tracker state outside the simulator, so parity with the live loop is easy to break; the PDF report and hub `GetHistory` would each need it too |
| C. Score one row per joining engine per call (a loop of calls) | Simplest code | Up to 20 calls at the opening and several on busy ticks; ONNX per-call overhead dominates at these sizes |
| D. Put the back-fill rows into the tick's own batch | Strictly one model call per tick | The p50/p95 on the model card would then mix 20-row and 1,000-row calls on more than 40% of ticks, so it would stop measuring the steady-state tick |
| E. No back-fill; the browser shows only what the replay played | No change | Charts of new engines start empty or near-empty, the opposite of what step 6+ needs |

## Decision
Option A. `FleetSimulator` collects every engine that joins on a tick (all of them in `Start`, a replacement after a swap, an engine restarting after service), builds features for cycles 1..start-1 with `FeatureBuilder.BuildAll`, makes one `PredictBatch` call through a separate back-fill predictor, and scores each cycle with `HealthScorer.Assess` and the anomalies that were active at that cycle. `TickResult.Backfills` carries the points; `FleetState.Publish` restarts the engine's ring with them before the live cycle. The Api passes the untimed `OnnxRulPredictor` as the back-fill predictor, so `GET /api/model` latency still measures the per-tick call only. `ReplayOptions.HistoryLength` goes from 200 to 500 so a whole FD003 test life (longest 475 cycles) fits.

## Why this is the best choice here
- Correctness is checked, not argued: `FleetBackfillTests.Backfilled_cycles_equal_what_the_live_loop_computes_at_the_same_cycles` runs the real ONNX model on a drifting engine and shows cycles 1..60 back-filled equal, exactly, cycles 1..29 back-filled plus 30..60 played live, anomaly penalty included.
- The cost is small (measured, `docs/performance.md`): 3,278 back-filled cycles for the opening 20 engines, `Start()` 24 ms with a warm session; a tick with a join has a p50 of about 1.1 ms against 0.3 ms for a quiet tick, far below the 37.5 ms tick at 20x speed.
- One call per joining tick follows the batching rule of ADR-0017; keeping it out of the tick's own batch keeps the model-card latency honest.
- The existing status-mix test gives the same numbers as before (9/5/6 at tick 0, 276 swaps in 500 ticks): the back-fill changes what is remembered, not what happens.

## Trade-offs we accept
- Ticks with a join take longer and vary more (p95 about 3.5 ms, max 7.6 ms in the measured run). This is invisible at the default 750 ms tick and fine at 37.5 ms; it would matter at a fleet size of hundreds.
- History payloads grow with the longer ring: a 391-cycle engine is 7,067 bytes for RUL, true RUL and health, against 3,389 bytes at 200 cycles. Clients that only want recent cycles should pass `last=`.
- Memory: 20 engines × 500 small records that share the loaded sensor rows. Negligible.
- A back-filled cycle before cycle 20 is scored against the baseline of cycles 1..20, which the live system would not have had yet. The live loop never runs before cycle 25, so no live value is affected; the earliest points of a chart are an after-the-fact view.

## How we would revisit it
If the fleet grows past about 100 engines or the max tick time approaches the tick interval at 20x, move the back-fill off the tick loop (option B, computed once per join on a worker) or cap it to the last `HistoryLength` cycles. If a dashboard needs more than 500 cycles, raise `HistoryLength` and re-measure the history payload.
