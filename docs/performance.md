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

Which engine each rule would open the twin on, and how long that engine stays. A throwaway script (not kept in the repo) started a fresh API (built in Release), set it to 20x and read `GET /api/fleet` for 75 s, saving every tick. The rules were then applied to the same saved ticks. FD003 test set, default options, one run: **all 1,899 ticks from 0 to 1,898**. "Cycles left" is `totalCycles - cycle`; a cycle is 750 ms at 1x. "Nothing glows" means that the Fan and the HPC are both Healthy.

| Rule | Cycles left, p10 / median / p90 | Nothing glows | Overall status Healthy | Under 60 left | Under 27 left (20 s at 1x) |
|---|---|---|---|---|---|
| Plain highest priority (ADR-0044) | 1 / 5 / 15 | 4.5% | 0% | 100% | 100% |
| At least 60, else plain | 3 / 65 / 84 | 51.3% | 46.1% | 29.1% | 29.1% |
| At least 40, else plain | 41 / 49 / 72 | 41.3% | 26.1% | 76.1% | 2.1% |
| At least 30, else plain | 31 / 38 / 56 | 32.3% | 6.7% | 92.2% | 0% |
| At least 20, else plain | 20 / 26 / 39 | 19.7% | 0.1% | 99.6% | 52.8% |
| Overall status not Healthy, 60, else longest (first version) | 31 / 48 / 73 | 28.7% | 0% | 75.2% | 2.6% |
| **Fan or HPC not Healthy, 60, else longest (shipped)** | 27 / 46 / 71 | 0% | 14.3% | 79.0% | 8.6% |
| Both conditions, 60, else longest | 24 / 44 / 70 | 0% | 0% | 79.8% | 12.8% |

- In the first 101 ticks, the part a demo sees after a fresh start, the shipped rule had 27 / 43 / 61 cycles left and 9.9% of its picks under 27.
- An earlier run on the same day sampled 522 of the first 1,272 ticks. For the rules it covered, the new run gives nearly the same figures over the same range (first version: 31 / 47 / 75 then, 31 / 48 / 74 now).

## X-ray lens and pull-back reveal (step 10, 2026-12-24)

Throwaway scripts (not kept in the repo) with the setup of "3D twin (step 9)" above: headless Chrome with GPU rendering on the same Apple M1, production build from `vite preview`, API at 1x, 1440 × 900 at pixel ratio 2 (canvas 2272 × 1496). This time on mains power (battery at 8%, charging), load average 2.5 to 3.9. Draw calls and triangles include every pass.

**Normal frame limit, what a viewer sees.** An empty page ran at 60.0 fps. "Late" is a frame of more than 20 ms.

| State | Frames per second | Late frames | Draw calls | Triangles |
|---|---|---|---|---|
| X-ray, lens closed (2 × 2 s) | 60, 60 | 0 of 238 | 43 | 57,819 |
| X-ray, lens still over the casing (2 × 2 s) | 60, 60 | 0 of 239 | 43 | 57,823 |
| X-ray, lens still, a part outlined (2 × 2 s) | 60, 60 | 0 of 238 | 68 | 115,612 |
| X-ray, lens moving, parts outlined (2 × 2 s) | 60, 60 | 0 of 238 | 77 | 115,689 |

The intro, from the first visible picture to the end of the shot (4.1 s), one fresh browser per run:

| Start | Runs | Frames per second | Late frames |
|---|---|---|---|
| HPC | 4 | 60, 60, 60, 60 | 0 of 984 |
| Fan | 2 | 59.8, 60 | 1 of 491 (33.4 ms) |

The `r3f-perf` overlay of the development build read 60 fps in both states checked: lens closed (41 calls, 57,805 triangles) and lens on the HPC (66 calls, 115,594 triangles). It showed 0.000 ms of GPU time, so it could not measure that here.

**Frame limit off, how much room is left.** Each figure is one 2 s sample. The states of each table were measured in turn, round by round.

| State | Frames per second, by round | p95 frame (ms), by round |
|---|---|---|
| X-ray, lens closed | 98.5, 115.2, 114.6, 114.9 | 12.1, 24.6, 18.3, 26.2 |
| X-ray, lens still over the casing | 98.5, 102.2, 101.6, 101.5 | 25.0, 25.3, 12.2, 25.6 |
| X-ray, lens still, a part outlined | 153.5, 84.2, 81.7, 83.1 | 11.6, 27.0, 27.1, 26.9 |
| X-ray, lens moving, parts outlined | 81.6, 82.2, 83.9, 82.5 | 27.2, 27.1, 27.0, 26.5 |

| State (a later run) | Frames per second, by round | p95 frame (ms), by round |
|---|---|---|
| Faded | 96.3, 100.3, 100.1 | 12.7, 16.4, 16.8 |
| Faded, pointer moving, parts outlined | 73.3, 60.9, 64.3 | 12.9, 31.6, 30.8 |
| Cutaway | 103.8, 103.7, 104.2 | 16.0, 11.4, 25.2 |

**After the owner's review** the outline was clipped to what can be seen and the idle sweep was added. These were measured with the frame limit off only: the Mac was on battery at 13%, and with the normal limit an empty page ran at 30.0 fps. Load average 4.6 to 5.4. The 60 fps figures above are from before this change.

| State (battery, frame limit off) | Frames per second, by sample | Draw calls | Triangles |
|---|---|---|---|
| Idle sweep, nothing outlined | 156.6, 69.6 | 42 | 57,817 |
| X-ray, lens closed | 74.9, 169.4, 88.4 | 43 | 57,820 |
| X-ray, lens still, a part outlined | 116.2, 77.4, 74.7 | 64 | 96,105 |
| X-ray, lens moving, parts outlined | 40.6, 71.5, 67.6 | 76 | 96,173 |
| Faded, pointer moving, parts outlined | 33.6, 58.1, 63.1 | 76 | 93,759 |

What this does and does not show:
- On this machine on mains power both effects stay at 60 fps, and within the budget of ADR-0043 for draw calls (150) and triangles (150,000).
- The lens itself costs about a tenth of the frame rate and no draw call. Most of the cost while pointing at a part is the outline, which was there before.
- Faded is **not** cheaper than the lens. With a part outlined it was the slowest state, with a mean just above 60 fps.
- With the limit off, the p95 values jump between about 12 and 27 ms from round to round. They are not stable enough to compare states.
- Not used above: a first run with the limit off gave 48.8 fps for the still lens; the four later rounds did not repeat it. With the limit off the intro also had one stall of about 1.9 s in every run. With the normal limit it never appeared, so the intro is only quoted from there. With a second twin page open in the same browser the intro ran at 38 to 39 fps.
- On battery the samples scatter too much to compare states, and two samples with a moving pointer fell well below 60 fps. The clipped outline draws about 19,500 triangles less than before, because the casing is left out of its depth pass. Whether it is also faster was not shown.
- **No Intel or AMD GPU, and no Windows machine, was measured.**

Bundle, from one `npx vite build`: the twin page chunk is 430.36 kB (139.61 kB gzip), 11.9 kB more than after step 9. The three.js chunk is unchanged at 746.05 kB. `r3f-perf` and `stats-gl` are not in `dist/`.

## Step 11 baseline, before any change (2026-12-24, commit `776aa5e`)

Measured with the scripts in `tools/perf/` on a MacBook Air (Apple M1, 8 GB), macOS, .NET SDK 10.0.405, Node 24.14.0, Chrome 159. **On battery at 66 to 69%**, load average 2 to 5. Warm disk cache throughout. No Windows machine was measured.

Two builds of the API: `fd` is the framework-dependent Release publish (`dotnet EngineTwin.Api.dll`, what running from source uses); `sc` is the self-contained single-file publish for `osx-arm64` with native libraries inside, a stand-in for the Windows exe.

| What | Result | How |
|---|---|---|
| API cold start, process spawn to first 200 on `/health`, `fd`: median / p95 of 10 | 469 ms / 545 ms | `node api.mjs coldstart` |
| The same, `sc` | 473 ms / 541 ms | builds take turns; the first start of each is left out (2,207 and 3,426 ms) |
| of which the opening back-fill and tick 0, median | 86 ms (`fd`), 89 ms (`sc`) | the start-up log line |
| Dataset load (`test_FD003.txt`, 16,596 rows, and the RUL file): first call in a process / warm median of 20 | 58 to 69 ms / 33 to 41 ms over 7 processes | `dotnet run -c Release load-dataset.cs` |
| ONNX batch of 20 rows, per tick: p50 / p95 / max over 500 ticks at 1x | 0.429 / 0.714 / 3.766 ms | `node api.mjs live`, `GET /api/model` |
| SignalR message per tick, 200 frames read off a WebSocket: min / median / max | 10,605 / 10,949 / 11,486 B, not compressed (14.6 kB/s at 1x) | `node api.mjs live` |
| JavaScript a first visit to `/` downloads, gzip | 395.0 kB in 18 files with the CSS (9.5 kB) | `node web.mjs` |
| The same for `/twin` | 512.5 kB | `node web.mjs` |

Page load of the Overview, `vite preview` on localhost, fresh headless Chrome each time, median of 10:

| CPU | First contentful paint | Live values painted | Chart painted |
|---|---|---|---|
| as is | 194 ms | 192 ms | 207 ms |
| slowed 4 times | 502 ms | 639 ms | 728 ms |

The twin's frame rate is measured further down.

## Step 11 before and after (2026-12-24)

Two changes were kept (ADR-0049). *Before* is commit `776aa5e`, *after* is the step 11 `perf` commit. Both builds were kept on disk and measured in the same session, taking turns run by run, so load and power hit both alike. Same machine as the baseline, **on battery at 61 to 63%**, load average 3 to 6.

**ReadyToRun for publishes with a RuntimeIdentifier.** `node api.mjs coldstart --runs 20`, self-contained single-file `osx-arm64` builds:

| What | Before | After |
|---|---|---|
| Spawn to first 200 on `/health`, median / p95 of 20 | 471 ms / 504 ms | 373 ms / 383 ms |
| Opening back-fill and tick 0, median | 90 ms | 30 ms |
| Publish folder, zipped | 72.1 MB | 80.4 MB |

It does not apply to `dotnet run` or a publish without a RuntimeIdentifier. It has not been measured on Windows.

**The chart code loads after the page that shows it.** `node web.mjs --runs 20`, median (p95):

| Overview, `vite preview` on localhost | Before | After |
|---|---|---|
| First contentful paint | 192 ms (236) | 166 ms (208) |
| Live values painted | 192 ms (239) | 139 ms (170) |
| Chart painted | 207 ms (256) | 253 ms (324) |
| First contentful paint, CPU slowed 4 times | 508 ms (516) | 444 ms (452) |
| Live values painted, CPU slowed 4 times | 640 ms (648) | 441 ms (449) |
| Chart painted, CPU slowed 4 times | 718 ms (738) | 749 ms (774) |
| JavaScript downloaded on a first visit to `/`, gzip | 395.0 kB | 396.2 kB |

The figures and tables come earlier; the chart itself comes 31 to 46 ms later. Nothing less is downloaded: the chart code is still needed, only not first.

**Tried and not kept**

| Trial | Result | Why not |
|---|---|---|
| `React.lazy` with `Suspense` for the chart (10 runs) | Chart painted at 488 ms instead of 207 (780 against 703 at 4 times) | React holds a shown fallback for about 300 ms (the likely cause; the replacement with plain state removed the delay) |
| Parse the C-MAPSS columns in place, no string per number | First load 60 to 56 ms, warm 39 to 36 ms (7 processes each) | About 1% of cold start, within its run-to-run spread |
| Workstation garbage collector (10 runs) | 475 ms against 473 ms | No effect on cold start |

**Not changed, so not measured again:** the SignalR message (10.9 kB a tick) and the ONNX batch (p50 0.43 ms of a 750 ms tick). Neither is worth work at this size: pre-allocating tensors could save at most a part of 0.4 ms. A binary cache of the dataset was not built; the whole load is about 60 ms, so it could save no more than that.

## Twin frame rate on mains power (step 11, 2026-12-25)

**The 60 fps figure of step 10 is confirmed, now for the shipped twin** (with the clipped outline and the idle sweep, which until now had only been measured on battery).

`node twin.mjs`, three modes in one session: Apple M1 MacBook Air **on mains** (battery 21 to 22%, charging), low power mode off, load average 2.1 to 3.9. Chrome 159 drawing on the GPU (ANGLE Metal), production build, API at 1x, 1440 × 900 at pixel ratio 2 (canvas 2272 × 1496, so the pixel ratio was not lowered), engine 76. Four rounds per state. "Late" is a frame of more than 20 ms. Draw calls and triangles include every pass.

| State, normal frame limit | Headless: fps, late | Real window on screen: fps, late | p95 frame, headless / on screen | Draw calls | Triangles |
|---|---|---|---|---|---|
| Intro, 4.1 s from the first picture | 60.0, 0 of 988 | 60.0, 0 of 984 | 16.8 / 17.3 to 17.6 ms | 43 | 57,793 |
| Idle sweep, pointer never moved | 60.0, 0 of 724 | 60.0, 0 of 720 | 16.7 to 16.8 / 17.6 to 17.7 ms | 43 | 57,822 |
| Pointer crossing the casing (lens moving) | 60.0, 0 of 724 | 60.0, 0 of 720 | 16.7 to 16.8 / 16.8 to 17.2 ms | 67 | 96,126 |
| A part outlined (pointer on its row, lens resting) | 60.0, 0 of 724 | 60.0, 0 of 722 | 16.7 to 16.8 / 17.5 to 17.7 ms | 65 | 96,113 |

An empty page ran at 60.0 fps in both modes. The longest single frame was 17.8 ms.

**Frame limit and vsync off** (headless), how much room there is:

| State | Frames per second, by round | p95 frame (ms), by round |
|---|---|---|
| Intro | 114.8, 114.8, 114.2, 114.9 | 27.6, 13.1, 13.0, 13.4 |
| Idle sweep | 133.6, 101.1, 100.5, 101.4 | 11.9, 13.3, 11.0, 17.0 |
| Lens moving | 126.0, 88.8, 88.2, 88.8 | 26.1, 25.8, 26.3, 26.7 |
| Part outlined | 93.3, 93.3, 91.6, 93.2 | 26.3, 14.6, 26.6, 26.2 |

- With the limit off there were again single stalls of about 1.6 to 2 s (as in step 10). With the normal limit none appeared. The empty-page control read 57.1 fps here, so it is no yardstick in this mode.
- **Still not measured: any Intel or AMD GPU, and any Windows machine.**

## Windows package size (step 11, 2026-12-25)

`dotnet publish -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:PackageZip=true`, run on the Mac (M1, .NET SDK 10.0.405). Sizes from `unzip -l` and `ls -l`.

| Item | Bytes |
|---|---|
| `EngineDigitalTwin-1.0.0-win-x64.zip` | 75,278,956 |
| Unzipped, 78 files | 177,473,720 |
| `EngineDigitalTwin.exe` inside it | 167,100,752 |

The exe was not started on the Mac that built it. It has since run on Windows: release workflow run #1 (a manual `workflow_dispatch` run of commit `c8a8764`) passed on `windows-latest` in 6m56s, including the smoke test (the exe starts, `/health` is ok, `/api/fleet` returns 20 engines, `/` and `/twin` serve the app and its JavaScript bundle, `report.pdf` is a valid PDF) and the real-data tests. 6m56s is the whole workflow job, not the exe's start time. Start time and frame rates on Windows remain unmeasured. The 3D page has not been tested on Windows graphics hardware.

## Docker container at Render's free size (ADR-0055, 2026-12-25)

The image from `Dockerfile`, run with `docker run --cpus=0.1 --memory=512m` on the M1 Mac (Docker Desktop). The image is linux/amd64, so the Mac **emulates** it. To separate that effect, the same code published for linux-arm64 was run with the same limits and no emulation. One run each. **Neither is a measurement of Render**, whose processor is different and which adds its own time to bring a container up.

| | amd64, emulated | arm64, not emulated |
|---|---|---|
| Container start to first 200 on `/health` | 284.2 s | 28.9 s |
| of which: start to model loaded | 78 s | 12 s |
| loading data, scoring the opening fleet | 32 s | 11 s |
| to listening on the port | 11 s | 3 s |
| listening to first answer | 163 s | 3 s |
| Peak memory of 512 MB (`docker stats`, start only) | 161 MiB | 58 MiB |
| Peak memory after pages and PDFs (cgroup `memory.peak`) | 217 MiB | 87 MiB |
| Replay tick, target 750 ms | 3,188 ms | 1,492 ms |
| `/twin` opened to Live | 81 s | 12 s |
| `/twin`, longest gap between ticks | 7.8 s, shown as "Stale" | 4.4 s |
| First PDF report | 16.5 s (an earlier try, sooner after start, gave nothing in 100 s) | 21.5 s |
| Second PDF report | 2.3 s | 6.4 s |

Without a CPU limit the same images answer after 2.7 to 3.3 s (amd64) and 1.2 s (arm64).

What uses the CPU, measured without a limit:

| | CPU time by tick 7 | CPU per tick (ticks 7 to 55) |
|---|---|---|
| amd64, emulated | 4.1 s | 153 to 226 ms |
| arm64, all cores visible | 1.5 s | 89 to 111 ms |
| arm64, one core visible | 1.0 s | 75, then 53, then 36 ms |

- 0.1 CPU allows 75 ms of CPU per 750 ms tick. With all cores visible a tick needs more than that, so the replay falls behind and the ticks leave little for requests.
- With one core visible a tick settles below that limit. This fits ONNX Runtime's worker threads, one per visible core, which by default spin while they wait for work. It is an inference from this comparison; it was not profiled. One visible core did not shorten the start (26.2 s). **Later the same day** the threads were removed, which confirmed the cause and did shorten the start: see the next section.
- The first PDF is slow because its code and fonts load then.

## ONNX Runtime on one thread (ADR-0056, 2026-12-25)

Before: commit `de1e559`. After: the same with one intra-op and one inter-op thread and spinning off. Both published for linux-arm64 (no emulation) and run side by side with `--cpus=0.1 --memory=512m` on the M1 Mac.

| | Before | After |
|---|---|---|
| Container start to first 200 on `/health`, 3 runs | 22.9, 22.2, 23.0 s | 11.7, 12.5, 14.5 s |
| Scoring the opening history (3,278 rows), first run | 6,587 ms | 1,201 ms |
| Replay tick in three 15 s windows after start (target 750 ms) | 1,846, 1,400, 1,327 ms | 889, 785, 800 ms |
| CPU per tick, same windows | 172, 140, 107 ms | 60, 43, 22 ms |
| `/twin` opened to Live | 12.8 s | 2.9 s |
| `/twin` open for 2 minutes: ms per tick | 1,163 | 803 |
| longest gap between ticks | 4.2 s | 1.1 s |
| "Stale" shown | never | never |
| First and second PDF report | 29.1 s, 5.9 s | 5.4 s, 0.5 s |
| Peak memory (cgroup) | 175 MiB | 159 MiB |

`/twin` turns to "Stale" after 5 s without a tick, so the old build came close. The two `/twin` runs followed each other, the old build second.

Without a CPU limit (3 starts each, all cores): first answer after 0.8 s for both; opening history 57.2, 38.0, 50.1 ms before and 44.3, 36.2, 39.9 ms after; model call for 20 engines p50 0.60 ms before and 0.57 ms after (48 and 40 ticks after one start).

The image Render builds (linux/amd64, **emulated** on this Mac), one run after the change with the same limits: first 200 after 122.9 s (284.2 s before), 895 to 1,160 ms per tick (3,188 ms before), first PDF 28.4 s, second 2.7 s, peak memory 260 MiB.
