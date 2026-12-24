# Measured performance and parity

Every number here came from code that ran. Each one names its source, so it can be measured again. Model accuracy numbers live in `ml/artifacts/metrics.json`. This file holds everything else.

## Python ↔ C# parity (step 2, 2026-12-22)

Measured by `dotnet test --solution server/EngineTwin.sln -c Release --output Detailed --show-live-output on` on macOS arm64, .NET SDK 10.0.405, ONNX Runtime 1.32.0. The parity contract is `ml/artifacts/parity_samples.json`: 50 test-set rows, 12 of them with fewer than 30 cycles of history. The tolerance is 1e-4.

| What | Result | Test |
|---|---|---|
| Features: C# `FeatureBuilder` vs Python `build_features`, max abs diff over 50 × 64 values | 3.638e-12 (max relative diff 9.664e-16) | `FeatureParityTests.Reports_max_feature_difference_across_all_samples` |
| Features after the float32 cast (what the model receives) | 0 mismatches out of 3,200 | `FeatureParityTests.Features_are_identical_after_the_float32_cast` |
| Predictions: C# features → C# ONNX Runtime vs Python's recorded ONNX output, single and batch | max abs diff 0 | `PredictorParityTests.End_to_end_csharp_features_match_expected_predictions` |
| Predictions: Python features → C# ONNX Runtime | within 1e-4 on all 50, raw and clamped | `PredictorParityTests.Single_calls_…`, `Batch_call_…` |
| ONNX vs scikit-learn, all 41,316 train and test rows | max abs diff 7.9e-6 | `metrics.json` → `exported_model_parity` |

## Defect found by the parity test (before ADR-0010)

These numbers describe the step 1 model (commit `56d001a`) and were measured on 2026-12-22 while that model was still in place. The C# summation order was mirrored in a throwaway Python script, and the fitted trees were read from `rul_model.joblib`. ADR-0010 records the fix.

| What | Result |
|---|---|
| C# vs Python features in float64, max abs diff | 3.6e-12 (passes 1e-4) |
| float32 inputs that differed between C# and Python | 54 out of 3,200, all `s6_std` or `s10_std` |
| Worst prediction gap, unit 2 at cycle 25 | 0.1915 cycles (C# 113.8836 vs Python 113.6921), fails 1e-4 |
| Tree splits with a threshold inside the rounding-noise band (0 < t < 1e-9) | 144: 126 on `s10_std`, 18 on `s6_std`, thresholds 1.1e-16 to 8.9e-15 |
| Emulating numpy's pairwise summation instead (rejected option) | std and mean bit-identical on 800 of 800 values |
| Same split count after the fix (shipped model) | 0 |

## Health, anomaly and planner calibration (step 3, 2026-12-22)

Measured by `HealthCalibrationTests` on macOS arm64, .NET SDK 10.0.405, with every step 3 option at its default and the shipped `server/src/EngineTwin.Api/Data/components.json`. The tests replay each FD003 engine cycle by cycle through the same Core classes the live service uses, and compare against the **true** remaining life:
- Train engines run to failure, so true RUL at cycle c = last cycle − c.
- Test engines stop early, so true RUL at cycle c = `RUL_FD003.txt`[unit] + last cycle − c.
- Only cycles after the 20-cycle baseline are scored and counted.
- **"Worst" means worst root-cause component since ADR-0015.** Only Fan and HPC (the two FD003 fault modes) can be named. The per-component medians are unchanged: derived parts keep their scores. The last-cycle tables also show the older view with derived parts included. Re-measured 2026-12-22 after ADR-0015; the anomaly, rule-variant and per-component numbers are identical to the first step 3 run.

The defaults were chosen by looking at **train** only; the **test** tables are the held-out check. "True RUL > 125" is used as a proxy for "still healthy", but degradation onset is not labelled in C-MAPSS, so some of those cycles may already be degrading: the alarm counts there are an upper bound on false alarms. The planner table runs the shipped ONNX model through the C# `FeatureBuilder` and `OnnxRulPredictor`.

Reproduce (needs `data/raw/`, skipped in CI):

```
dotnet test --solution server/EngineTwin.sln -c Release --output Detailed --show-live-output on -- --filter-class EngineTwin.Tests.HealthCalibrationTests
```

#### train_FD003 (100 engines, run to failure)

| True RUL | Cycles | Median worst root-cause score (Fan, HPC) | Worst root cause Healthy / Watch / Critical | Fan median | LPC median | HPC median | Combustor median | HPT median | LPT median | Nozzle/Bypass median |
|---|---|---|---|---|---|---|---|---|---|---|
| RUL > 125 | 10121 | 100.0 | 97.6% / 2.4% / 0.1% | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 |
| RUL 88-125 | 3799 | 96.6 | 81.9% / 13.7% / 4.3% | 100.0 | 100.0 | 97.7 | 90.9 | 99.0 | 100.0 | 100.0 |
| RUL 50-87 | 3800 | 71.1 | 51.4% / 24.2% / 24.4% | 85.1 | 89.8 | 73.3 | 59.3 | 72.6 | 85.3 | 100.0 |
| RUL 11-49 | 3900 | 10.8 | 8.6% / 24.2% / 67.2% | 49.6 | 56.6 | 12.1 | 2.5 | 12.6 | 44.1 | 86.5 |
| RUL 0-10 | 1100 | 0.0 | 0.0% / 3.5% / 96.5% | 11.0 | 17.0 | 0.0 | 0.0 | 0.0 | 0.0 | 65.8 |

| Anomaly rule (defaults: abs(z) >= 3 for 3 cycles, clear after 3) | Value |
|---|---|
| Post-baseline engine-cycles with true RUL > 125 | 10121 |
| Events raised in those cycles | 134 (0.83 per 1,000 sensor-cycles) |
| Engines with at least one event while true RUL > 125 | 32 of 100 |
| Engines never flagged | 0 of 100 |
| True RUL at each engine's first event: p10 / median / p90 | 50 / 94.5 / 178 |
| All events by primary component (1812) | HPC 625, LPT 278, HPT 249, Fan 239, Combustor 151, Nozzle/Bypass 142, LPC 128 |
| Worst root-cause component at each engine's last cycle | Fan 67, HPC 33 |
| Lowest-scoring component at each engine's last cycle, derived parts included (the ADR-0011 view) | Fan 53, HPC 24, Combustor 18, LPC 3, HPT 1, LPT 1 |

| Rule variant (abs(z) >= 3) | Events while true RUL > 125 | Engines flagged while RUL > 125 | Engines never flagged | First-event true RUL p10 / median / p90 |
|---|---|---|---|---|
| 1 consecutive, clear after 1 | 2746 (16.96 per 1,000 sensor-cycles) | 96 of 100 | 0 of 100 | 134 / 185.5 / 325 |
| 2 consecutive, clear after 2 | 392 (2.42 per 1,000 sensor-cycles) | 43 of 100 | 0 of 100 | 63 / 117.5 / 216 |
| 3 consecutive, clear after 3 | 134 (0.83 per 1,000 sensor-cycles) | 32 of 100 | 0 of 100 | 50 / 94.5 / 178 |
| 5 consecutive, clear after 5 | 57 (0.35 per 1,000 sensor-cycles) | 22 of 100 | 0 of 100 | 37 / 85.0 / 172 |

Baseline std below resolution (floor applied): s6 P15 (resolution 0.01): floored in 100 of 100, constant in 41; s10 epr (resolution 0.01): floored in 100 of 100, constant in 98; s17 htBleed (resolution 1): floored in 70 of 100, constant in 0. All other sensors: 0 engines.

#### test_FD003 (100 engines, stop before failure)

| True RUL | Cycles | Median worst root-cause score (Fan, HPC) | Worst root cause Healthy / Watch / Critical | Fan median | LPC median | HPC median | Combustor median | HPT median | LPT median | Nozzle/Bypass median |
|---|---|---|---|---|---|---|---|---|---|---|
| RUL > 125 | 9410 | 100.0 | 98.1% / 1.8% / 0.1% | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 |
| RUL 88-125 | 2719 | 97.1 | 81.1% / 14.0% / 4.9% | 100.0 | 100.0 | 98.5 | 92.6 | 100.0 | 100.0 | 100.0 |
| RUL 50-87 | 1717 | 71.0 | 51.0% / 22.0% / 27.0% | 87.4 | 91.4 | 73.1 | 55.6 | 75.8 | 87.4 | 100.0 |
| RUL 11-49 | 732 | 0.0 | 12.4% / 13.3% / 74.3% | 43.7 | 60.4 | 0.0 | 0.0 | 0.6 | 51.1 | 84.0 |
| RUL 0-10 | 18 | 0.0 | 0.0% / 0.0% / 100.0% | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 57.6 |

| Anomaly rule (defaults: abs(z) >= 3 for 3 cycles, clear after 3) | Value |
|---|---|
| Post-baseline engine-cycles with true RUL > 125 | 9410 |
| Events raised in those cycles | 135 (0.90 per 1,000 sensor-cycles) |
| Engines with at least one event while true RUL > 125 | 30 of 100 |
| Engines never flagged | 34 of 100 |
| True RUL at each engine's first event: p10 / median / p90 | 72 / 113.5 / 185 |
| All events by primary component (621) | HPC 231, HPT 102, Fan 90, Combustor 73, LPT 71, Nozzle/Bypass 42, LPC 12 |
| Worst root-cause component at each engine's last cycle | Fan 53, HPC 47 |
| Lowest-scoring component at each engine's last cycle, derived parts included (the ADR-0011 view) | Combustor 47, Fan 23, HPT 12, HPC 11, LPT 5, LPC 2 |

| Rule variant (abs(z) >= 3) | Events while true RUL > 125 | Engines flagged while RUL > 125 | Engines never flagged | First-event true RUL p10 / median / p90 |
|---|---|---|---|---|
| 1 consecutive, clear after 1 | 2632 (17.48 per 1,000 sensor-cycles) | 93 of 100 | 1 of 100 | 133 / 187.0 / 325 |
| 2 consecutive, clear after 2 | 376 (2.50 per 1,000 sensor-cycles) | 51 of 100 | 24 of 100 | 84 / 144.5 / 251 |
| 3 consecutive, clear after 3 | 135 (0.90 per 1,000 sensor-cycles) | 30 of 100 | 34 of 100 | 72 / 113.5 / 185 |
| 5 consecutive, clear after 5 | 60 (0.40 per 1,000 sensor-cycles) | 20 of 100 | 41 of 100 | 67 / 105.0 / 180 |

#### Planner safety margin vs model error, test_FD003 (shipped ONNX model, clamped predictions)

A planned service is LATE when predicted RUL - margin > true RUL, i.e. the engine would fail first. The default margin is **30 cycles** since ADR-0015 (it was 20 in ADR-0014). Both columns were measured again on 2026-12-22 and match the first run.

| Rows | Count | Late at margin 0 | 10 | 16 | 20 | 30 |
|---|---|---|---|---|---|---|
| Last cycle of each engine (as in metrics.json) | 100 | 61.0% | 23.0% | 17.0% | 10.0% | 6.0% |
| All cycles with true RUL <= 60 (where planning matters) | 1140 | 63.2% | 20.4% | 12.7% | 10.3% | 6.0% |
| All cycles with true RUL <= 125 | 5209 | 59.6% | 28.5% | 17.9% | 13.5% | 5.6% |

**Late-service rate at the 30-cycle default, stated plainly.** Raising the margin from 20 to 30 cut late plans from 10.0% to 6.0% of engines at their last cycle (10 of 100 to 6 of 100), from 10.3% to 6.0% of cycles with true RUL <= 60, and from 13.5% to 5.6% of cycles with true RUL <= 125. **Late plans are not gone.** At margin 30, about 6 in 100 test engines would still be serviced after they fail, if the schedule were followed exactly. That is the cost of a point estimate with no prediction interval (test RMSE 15.63, mean error +2.07: `ml/artifacts/metrics.json`). It is acceptable for a demo on simulated data and not for a real fleet. The effect of 30 on how many engines are Immediate or High priority has not been measured.

## Live replay: inference latency and payload sizes (step 4, 2026-12-22)

Measured by running the API (`dotnet run -c Release`, `ASPNETCORE_ENVIRONMENT=Development`) on a Mac with an Apple M1 (macOS arm64), .NET SDK 10.0.405, ONNX Runtime 1.32.0, against the real FD003 test set. The replay ran at speed 20 (a 37.5 ms tick) for about 28 seconds, then `GET /api/model` and `GET /api/engines/{id}/history` were read with curl. **One run on one machine; not repeated on Windows.**

| What | Result | Source |
|---|---|---|
| Inference latency of one batched call (20 rows × 64 features): p50 / p95 / max over the last 500 ticks | 0.529 ms / 0.840 ms / 2.465 ms | `GET /api/model` → `inference` (Stopwatch in `TimedRulPredictor`; tensor packing plus `InferenceSession.Run`; feature building is not included; the first, cold call is discarded) |
| Fleet snapshot, 20 engines (what SignalR pushes each tick) | 4,476 to 4,704 bytes | `GET /api/fleet`, two reads |
| One engine in full | 2,969 bytes | `GET /api/engines/1` |
| History of one engine, 200 cycles, RUL + true RUL + health only | 3,389 bytes | `GET /api/engines/21/history` |
| Same, plus 3 sensors (s2, s3, s11) | 7,534 bytes | `…/history?sensors=s2,s3,s11` |
| Same, plus all 21 sensors | 30,602 bytes | `…/history?sensors=s1,…,s21` |
| Opening mix of the staged fleet on the real test set (ADR-0019) | 9 Healthy / 5 Watch / 6 Critical | start-up log line of `FleetReplayService`; `RealFleetTests` asserts at least 3 of each |

Speed 20 packs ticks closer together than the default 750 ms, so the latency above may differ slightly at speed 1. The sizes are uncompressed JSON as served by Kestrel.

**Since ADR-0034 the snapshot also carries the maintenance plan, so the snapshot size in the table above is out of date: see "Snapshot with the maintenance plan" below.** The other rows still hold.

## Fleet rotation: status mix over 500 ticks (ADR-0021, 2026-12-22)

Measured by `RealFleetTests.After_500_ticks_the_status_mix_is_in_the_same_range_as_at_tick_0` (needs `data/raw/`, skipped in CI) on macOS arm64, .NET SDK 10.0.405, ONNX Runtime 1.32.0: the real FD003 test set, the shipped model, every option at its default, no I/O or timer (the simulator is ticked directly, so this is 500 cycles, not 500 x 750 ms). One run, deterministic: the staging has no randomness.

Reproduce:

```
dotnet test --solution server/EngineTwin.sln -c Release --output Detailed --show-live-output on -- --filter-class EngineTwin.Tests.RealFleetTests
```

| Status | Tick 0 | Tick 500 | Min / max over ticks 0 to 500 | Mean over 501 ticks |
|---|---|---|---|---|
| Healthy | 9 | 7 | 4 / 12 | 7.61 |
| Watch | 5 | 4 | 0 / 8 | 4.45 |
| Critical | 6 | 9 | 5 / 11 | 7.94 |

Engines swapped in 500 ticks: 276. Engines left in the reserve: 78. Design runs that were rejected (same harness, throwaway test, not kept): a replacement that inherits the old slot's target had 2 Healthy / 5 Watch / 13 Critical at tick 500 and 5 / 2 / 13 at tick 1000; the gap-filling rule without lifting unreachable rungs averaged 6.38 / 3.74 / 9.89 over 500 ticks (Healthy 3 to 10, Watch 0 to 9, Critical 6 to 15).

## PDF report and troubleshooting endpoints (step 5, 2026-12-22)

Measured by running the API (`dotnet run -c Release`, `ASPNETCORE_ENVIRONMENT=Development`) on a Mac with an Apple M1 (macOS arm64), .NET SDK 10.0.405, QuestPDF 2026.9.2, against the real FD003 test set, then calling the endpoints with `curl -w "%{time_total}"` on localhost. **One run on one machine, five requests; not a load test, and not repeated on Windows.** The report was for one engine with 90 history points (Critical, 3 active anomalies, in the maintenance plan).

| What | Result | Source |
|---|---|---|
| `GET /api/engines/14/report.pdf`: first request / next four | 13.4 ms / 7.4 to 9.0 ms | `curl` `time_total` |
| Size of that report, one A4 page | 79,069 bytes | `curl` `size_download` |
| Size of the sample file written to `docs/img/sample-report.pdf` (engine 14 at cycle 159, a different request) | 78,989 bytes | `ls -l` |
| `GET /api/troubleshoot/14/{component}` for each of the 7 components | 0.6 to 1.2 ms each | `curl` `time_total`, one call each |
| Steps in the shipped troubleshooting file | 59 nodes: 31 decision (24 with an auto rule, 7 for the technician) and 28 leaves | counted from `Data/troubleshooting.json` |
| HPC session for engine 98 at cycle 165 (Critical): steps answered by data | 3 of 4 (T30 +2.3 std, P30 -3.9, Ps30 +4.0); the fourth, a borescope check, waits for the technician | `GET /api/troubleshoot/98/Hpc` |

## Back-fill when an engine joins the fleet (ADR-0024, 2026-12-23)

Measured by `RealFleetTests.Join_cost_of_the_backfill_on_the_real_fleet` (needs `data/raw/`, skipped in CI) on a Mac with an Apple M1 (macOS arm64), .NET SDK 10.0.405, ONNX Runtime 1.32.0: the real FD003 test set, the shipped model, every option at its default, the ONNX session warmed with one call first. The simulator is ticked directly (no timer), 500 ticks. **Two runs on one machine; the table shows the first, the second is in brackets where it differed. Not repeated on Windows.** Timings are a `Stopwatch` around `FleetSimulator.Start` / `Tick` (features, the batched calls, health scoring and planning) and around the back-fill `PredictBatch` call alone.

Reproduce:

```
dotnet test --solution server/EngineTwin.sln -c Release --output Detailed --show-live-output on -- --filter-class EngineTwin.Tests.RealFleetTests
```

| What | Result |
|---|---|
| Opening back-fill: cycles scored for the 20 engines | 3,278 |
| `Start()` in total (back-fill plus tick 0), warm session | 24.04 ms (23.89) |
| of which the one back-fill ONNX call (3,278 rows) | 7.46 ms (7.62) |
| Ticks with no engine joining: n / p50 / p95 / max | 281 / 0.30 / 1.36 / 3.10 ms (p95 1.22, max 2.87) |
| Ticks with an engine joining: n / p50 / p95 / max | 219 / 1.19 / 3.54 / 7.64 ms (1.07 / 3.36 / 7.36) |
| Back-fill ONNX call on joining ticks: p50 / p95 / max | 0.18 / 0.62 / 4.31 ms (0.17 / 0.61 / 1.07) |
| Back-filled rows per joining tick: min / median / max | 32 / 148 / 1,116 |
| Status mix and swaps over the same 500 ticks | unchanged from the ADR-0021 table above (9/5/6 at tick 0, 276 swaps) |

From the running API (`dotnet run -c Release`, Development, default settings, one start):

| What | Result | Source |
|---|---|---|
| Opening back-fill, cold ONNX session (includes session warm-up) | 3,278 cycles for 20 engines in 90.6 ms | start-up log line of `FleetReplayService` |
| History of an engine that joined at a late cycle, RUL + true RUL + health | 391 cycles from cycle 1, 7,067 bytes | `GET /api/engines/23/history` |
| Same, plus 3 sensors (s2, s3, s11) | 15,158 bytes | `…/history?sensors=s2,s3,s11` |
| History of an engine read twice, 153 cycles | starts at cycle 1, contiguous, 2,657 bytes | `GET /api/engines/20/history` |
| Per-tick inference latency after the change (13 ticks only) | p50 0.722 ms, p95 0.837 ms | `GET /api/model` → `inference`; the back-fill call is not in this tracker |


## Web bundle (step 6, 2026-12-23)

Measured from `npx vite build` in `web/` (Vite 8.4.5, Rolldown) on macOS arm64, Node 24.14.0. Sizes as printed by the build; gzip is Vite's own estimate. **One build (re-run after the glow, glass and chart-glow changes of ADR-0028); no network or load-time measurement yet.**

| What | Size | gzip |
|---|---|---|
| App shell chunk (React, React Router, framer-motion, SignalR client, Zustand, icons, components) | 548.93 kB | 174.69 kB |
| `/styleguide` chunk, loaded on demand (ECharts core with line, bar, grid, tooltip, mark line, aria and the canvas renderer, plus the page) | 587.73 kB | 198.46 kB |
| CSS (Tailwind output and tokens) | 35.71 kB | 7.55 kB |
| Fonts, Latin subset: Plex Sans variable / Plex Mono 400 / Plex Mono 500 | 45.7 / 14.6 / 14.9 kB (woff2) | n/a |

## Web bundle (step 7, 2026-12-23)

Measured from `npx vite build` in `web/` (Vite 8.4.5, Rolldown) on macOS arm64, Node 24.14.0, after the step 7 pages and the review fixes. Sizes as printed by the build; gzip is Vite's own estimate. One build. Rolldown names a shared chunk after one of its modules, so the names below are descriptions, not file names.

| What | Size | gzip |
|---|---|---|
| App shell chunk (React, React Router, framer-motion, SignalR client, Zustand, icons, shell components) | 552.16 kB | 175.71 kB |
| Shared chart chunk, loaded with the first page that needs it (ECharts core with line, bar, grid, tooltip, legend, mark line, aria and the canvas renderer, plus shared dashboard components; file `DataTable-*.js`) | 586.54 kB | 198.36 kB |
| Shared small components (status pill, health ring, the fleet metrics and others; file `StatusPill-*.js`) | 31.97 kB | 11.72 kB |
| Overview page chunk | 16.22 kB | 5.84 kB |
| Fleet page chunk | 5.93 kB | 2.43 kB |
| `/styleguide` page chunk | 23.96 kB | 7.94 kB |
| CSS (Tailwind output and tokens) | 41.54 kB | 8.44 kB |

The chart chunk is under ADR-0025's 300 kB gzip revisit line.

## Frame rate of the live pages (step 7, 2026-12-23)

Measured with a throwaway script (not kept in the repo) that drives headless Chromium through playwright-core 1.63.0 with default launch flags, which means software compositing. Setup:
- Viewport 1440 × 1000.
- Production build served by `vite preview`, talking to the API (`dotnet run -c Release`, Development) on the same Mac with an Apple M1 (macOS arm64).
- Each page loads, waits 5 s, then counts `requestAnimationFrame` callbacks for 10 s. Long tasks come from a `PerformanceObserver`.
- Replay speed set with `POST /api/replay/speed`. At 1x a tick is 750 ms, at 20x it is 37.5 ms.
- "Blur off" injects `backdrop-filter: none` into the page.

**One machine, one run per row, headless only.** A real GPU-composited browser was not measured: an attempt with GPU flags capped every page at about 30 fps, including the idle /settings page, so it was discarded. Load average is given because other apps were running and it moved the numbers a lot.

Glass blur, same session, load average 4.8 to 5.3:

| Build and mode, 1x | Overview | Fleet | Idle /settings |
|---|---|---|---|
| Blur on (as built in step 6) | 7.3 fps | 5.8 fps (1 long task) | 58.3 fps |
| Blur off (style injected) | 60.0 fps | 60.1 fps | 60.1 fps |

First build without the blur (ADR-0033: no blur on glass, count-up frames written to the DOM), load average 3.0 at the start and 10.6 at the end:

| Speed | Overview | Fleet |
|---|---|---|
| 1x | 60.0 fps, p95 frame 16.8 ms, 0 long tasks | 60.0 fps, p95 frame 16.8 ms, 0 long tasks |
| 20x | 59.5 fps, p95 frame 16.8 ms, 0 long tasks | 47.1 fps, p95 frame 33.5 ms, 0 long tasks |

Shipped build, after the review fixes: ECharts animation off for every chart (it replayed on each tick), the plan fetched once per tick, and a line-only top-3 chart. Load average 2.5 at the start and 4.8 at the end:

| Speed | Overview | Fleet |
|---|---|---|
| 1x | 60.1 fps, p95 frame 16.8 ms, 0 long tasks | 60.1 fps, p95 frame 16.8 ms, 0 long tasks |
| 20x | 60.1 fps, p95 frame 16.7 ms, 0 long tasks | 59.8 fps, p95 frame 16.7 ms, 0 long tasks |

The change from 47 to 60 fps on Fleet at 20x between the two builds was not split between the fixes; the chart animation (which restarted every 37.5 ms) is the likely main part, but that was not measured on its own.

What changed visually when the blur went: two screenshots of the same frozen page were compared (reduced motion, network cut so no tick arrives between them).

| Page | Mean difference per channel (0 to 255) | Pixels more than 4 levels apart | Largest difference |
|---|---|---|---|
| Overview | 1.40 | 1.85% | 26 |
| Fleet | 1.61 | 1.96% | 163 (one small spot; the pages look the same side by side) |

Earlier runs, kept for the record but not comparable with the tables above:
- A first blur-on run, load not recorded: Overview 29.9 and Fleet 28.1 fps at 1x, 17.5 and 13.3 fps at 20x. The dev server gave similar numbers.
- The count-up change was measured at 20x with the blur off, under load averages of about 10 to 28: Overview 43.8 and Fleet 26.9 fps before, 37.0 and 30.2 after. At that load the effect cannot be separated from noise. ADR-0033 keeps the change because it removes work by construction.

## Snapshot with the maintenance plan (ADR-0034, 2026-12-23)

Measured by running the built API (`dotnet build -c Release`, then `EngineTwin.Api.dll` with `ASPNETCORE_ENVIRONMENT=Development`) on a Mac with an Apple M1 (macOS arm64), .NET SDK 10.0.405, against the real FD003 test set, default settings (1x, a 750 ms tick). Sizes are `curl -w "%{size_download}"` of the uncompressed JSON body as served by Kestrel; each of the 20 reads was taken about 0.8 s apart, so they fall on different ticks. **One run on one machine. The sizes are the REST bodies of `/api/fleet` and `/api/maintenance`; the SignalR message was not measured on a socket (it carries the same JSON plus a few bytes of framing).**

| What | Result | Source |
|---|---|---|
| Fleet snapshot with the plan, 20 engines (what SignalR now pushes each tick): min / median / max over 20 reads | 10,734 / 10,944 / 11,314 B | `GET /api/fleet` |
| The plan alone, 20 lines: min / median / max over 20 reads | 6,136 / 6,247 / 6,374 B | `GET /api/maintenance` |
| Snapshot before ADR-0034, for comparison (earlier run, step 4, two reads, not repeated) | 4,476 to 4,704 B | the step 4 table above |
| Limit asserted by `Fleet_snapshot_stays_small` | 16,384 B (unchanged) | `FleetApiTests` |
| Size per engine at the largest read, and the fleet size at which that limit would be reached | 566 B per engine, about 29 engines | arithmetic from the rows above |
| Requests to `/api/maintenance` made by the Overview page in 12 s of live replay (headless Chromium, Vite dev server, one load) | 0 | throwaway script that counted request paths; not kept in the repo |
| Per-tick inference latency in the same run | p50 0.53 ms, p95 0.985 ms | `GET /api/model` → `inference` (a few dozen ticks only) |

What this does and does not show:
- The poll it replaces fetched the same plan (about 6.2 to 6.4 KB) once per tick, so the bytes per tick are about the same; the saving is the request, and the plan now always belongs to the tick of the engines beside it. That the old build requested the plan once per tick follows from the code (`planIsStale`, ADR-0030); it was not counted again in a browser for this entry.
- Rule of thumb at 20x (a 37.5 ms tick): about 27 messages a second times about 10.9 KB is about 290 KB/s per connected browser. This is arithmetic, not a measured transfer rate.
- The extra cost of mapping the plan on the server each tick was not timed on its own.

## Web bundle and baseline endpoint, step 8 (2026-12-23, bundle re-measured 2026-12-24)

Measured from one `npx vite build` (production build, Vite, no changes between build and these numbers) and `curl -w "%{size_download}"` against the running API (one engine, 3 reads for the baseline, 1 read for the history body). **One run on one machine; sizes are uncompressed (gzip in brackets where Vite prints it).**

| What | Result | Source |
|---|---|---|
| Engine page chunk (lazy) | 23.66 kB (8.39 kB gzip) | `vite build` output |
| Maintenance page chunk (lazy) | 9.24 kB (3.59 kB gzip) | `vite build` output |
| `PriorityPill` chunk | 1.91 kB (0.92 kB gzip) | `vite build` output |
| App shell chunk `index` | 556.09 kB (177.01 kB gzip) | `vite build` output |
| ECharts chunk (shared by all chart pages) | 582.86 kB (196.70 kB gzip) | `vite build` output |
| CSS | 44.38 kB (8.87 kB gzip) | `vite build` output |
| `GET /api/engines/39/baseline`, 16 sensors | 2,147 B (same on 3 reads) | curl |
| `GET /api/engines/39/history`, 6 sensors, `last=500` | 15,581 B (1 read) | curl |
| Requests to `/api/maintenance` while the Maintenance page was open for the run (headless Chromium, one CSV click) | 1, from the click | throwaway script, not kept in the repo |

The Engine page polls history every 2 s, so a 6-sensor page at the full 500-cycle window moves about 7.8 KB/s of JSON from the local API; this is arithmetic from the one read above, not a measured transfer rate. No frame-rate or load-time measurement was taken for the new pages.

## 3D twin (step 9, 2026-12-24)

Measured with a throwaway script (not kept in the repo) that drives headless Chrome 159 with GPU rendering (ANGLE on Metal) through playwright-core. Setup:
- Mac with an Apple M1 (macOS arm64), on battery at 15%, load average 3.3 to 3.8. Production build from `vite preview`, talking to the API (`dotnet run -c Release`, Development) at 1x.
- Viewport 1440 × 900, pixel ratio 2, so the canvas is 2272 × 1496 pixels.
- Draw calls and triangles are counted by wrapping the WebGL 2 draw functions, so **every pass is included** (scene, outline, bloom, final). Each row is the mean over 4 s.
- **Frame limit off** (`--disable-frame-rate-limit --disable-gpu-vsync`): this shows how fast the machine can draw the page, not what a screen shows.

| State, frame limit off | Frames per second | p95 frame | Draw calls per frame | Triangles per frame |
|---|---|---|---|---|
| Idle, cutaway | 101.7 | 10.9 ms | 42 | 55,088 |
| One part outlined | 100.2 | 17.7 ms | 67 | 110,154 |
| Drawer open, part outlined | 76.6 | 20.1 ms | 67 | 110,155 |
| Idle, closed casing | 85.3 | 17.9 ms | 42 | 57,814 |

What this does and does not show:
- The budget of ADR-0043 (60 fps, 150 draw calls, 150,000 triangles) is met on this machine **on average**. In three of the four states the slowest 5% of frames take longer than the 16.7 ms of a 60 fps frame, so an occasional dropped frame is possible.
- One run per row. An earlier run the same day, before the materials were revised (ADR-0042) and at a load average of 2.1 to 2.5, gave 99.6, 108.9, 97.0 and 100.9 frames per second in the same order. Load and shaders both changed, so the difference cannot be put down to either.
- **With the normal frame limit this session showed 30.1 fps, and an empty page showed 30.1.** The cap comes from the machine, not the page; the low battery is the likely reason, but that was not isolated. The canvas kept its full resolution, as `resolution.ts` intends. Earlier the same day the development overlay read 59 to 61 fps on this Mac. That is an overlay reading, not a formal run.
- **No Intel or AMD GPU, and no Windows machine, was measured.** The M1's GPU is integrated, but strong.

Bundle, from one `npx vite build`:

| What | Size | gzip |
|---|---|---|
| three.js chunk, loaded only on `/twin` | 746.05 kB | 187.68 kB |
| Twin page chunk (page, model, React Three Fiber, drei, effects), only on `/twin` | 418.40 kB | 135.08 kB |
| App shell, now in two chunks (`index` and `GlassCard`) | 227.94 + 329.36 kB | 72.09 + 106.10 kB |
| ECharts chunk | 582.76 kB | 196.69 kB |

`r3f-perf` is not in the build: a search of `dist/` for it and for `stats-gl` finds nothing.

Default engine (ADR-0044): the time the plan's first engine has left comes from 149 reads of `GET /api/fleet` over 705 ticks at 20x. The rejected 40-cycle rule was sampled 139 times over 885 ticks in the same way.

## Default engine of the twin (ADR-0045, 2026-12-24)

Which engine each rule would open the twin on, and how long that engine stays. A throwaway script (not kept in the repo) read `GET /api/fleet` every 0.1 s for 75 s from a freshly started API (built in Release) at 20x, and saved every tick it saw: **522 ticks between tick 1 and tick 1,272**. The rules were then applied to the same saved ticks. FD003 test set, default options, one run. "Cycles left" is `totalCycles - cycle`; a cycle is 750 ms at 1x.

| Rule | Cycles left, p10 / median / p90 | Healthy engine chosen | Under 60 left | Under 27 left (20 s at 1x) |
|---|---|---|---|---|
| Plain highest rank (ADR-0044) | 1 / 5 / 14 | 0% | 100% | 100% |
| At least 60, else plain | 3 / 65 / 84 | 49% | 29% | 29% |
| At least 40, else plain | 41 / 49 / 70 | 29% | 78% | 2% |
| At least 30, else plain | 31 / 38 / 55 | 7% | 93% | 0% |
| At least 20, else plain | 21 / 26 / 39 | 0% | 100% | 54% |
| **Not Healthy with 60, else the longest-staying not Healthy, else plain (shipped)** | 31 / 47 / 75 | 0% | 77% | 3% |

Only 44 of these ticks fall in the first 100, the part a demo sees after a fresh start. There the rule "at least 60, else plain" had a median of 17 cycles left, chose a Healthy engine in 34% of ticks and had to fall back in 55%. With so few samples these are rough figures. The shipped rule was not evaluated separately for that part.
