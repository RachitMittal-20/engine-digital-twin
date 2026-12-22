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

The defaults were chosen by looking at **train** only; the **test** tables are the held-out check. "True RUL > 125" is used as a proxy for "still healthy", but degradation onset is not labelled in C-MAPSS, so some of those cycles may already be degrading: the alarm counts there are an upper bound on false alarms. The planner table runs the shipped ONNX model through the C# `FeatureBuilder` and `OnnxRulPredictor`.

Reproduce (needs `data/raw/`, skipped in CI):

```
dotnet test --solution server/EngineTwin.sln -c Release --output Detailed --show-live-output on -- --filter-class EngineTwin.Tests.HealthCalibrationTests
```

#### train_FD003 (100 engines, run to failure)

| True RUL | Cycles | Median worst-component score | Worst component Healthy / Watch / Critical | Fan median | LPC median | HPC median | Combustor median | HPT median | LPT median | Nozzle/Bypass median |
|---|---|---|---|---|---|---|---|---|---|---|
| RUL > 125 | 10121 | 100.0 | 89.5% / 7.0% / 3.5% | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 |
| RUL 88-125 | 3799 | 86.5 | 64.6% / 13.3% / 22.1% | 100.0 | 100.0 | 97.7 | 90.9 | 99.0 | 100.0 | 100.0 |
| RUL 50-87 | 3800 | 50.3 | 34.2% / 20.7% / 45.1% | 85.1 | 89.8 | 73.3 | 59.3 | 72.6 | 85.3 | 100.0 |
| RUL 11-49 | 3900 | 0.0 | 2.5% / 15.9% / 81.6% | 49.6 | 56.6 | 12.1 | 2.5 | 12.6 | 44.1 | 86.5 |
| RUL 0-10 | 1100 | 0.0 | 0.0% / 0.0% / 100.0% | 11.0 | 17.0 | 0.0 | 0.0 | 0.0 | 0.0 | 65.8 |

| Anomaly rule (defaults: abs(z) >= 3 for 3 cycles, clear after 3) | Value |
|---|---|
| Post-baseline engine-cycles with true RUL > 125 | 10121 |
| Events raised in those cycles | 134 (0.83 per 1,000 sensor-cycles) |
| Engines with at least one event while true RUL > 125 | 32 of 100 |
| Engines never flagged | 0 of 100 |
| True RUL at each engine's first event: p10 / median / p90 | 50 / 94.5 / 178 |
| All events by primary component (1812) | HPC 625, LPT 278, HPT 249, Fan 239, Combustor 151, Nozzle/Bypass 142, LPC 128 |
| Worst component at each engine's last cycle | Fan 53, HPC 24, Combustor 18, LPC 3, HPT 1, LPT 1 |

| Rule variant (abs(z) >= 3) | Events while true RUL > 125 | Engines flagged while RUL > 125 | Engines never flagged | First-event true RUL p10 / median / p90 |
|---|---|---|---|---|
| 1 consecutive, clear after 1 | 2746 (16.96 per 1,000 sensor-cycles) | 96 of 100 | 0 of 100 | 134 / 185.5 / 325 |
| 2 consecutive, clear after 2 | 392 (2.42 per 1,000 sensor-cycles) | 43 of 100 | 0 of 100 | 63 / 117.5 / 216 |
| 3 consecutive, clear after 3 | 134 (0.83 per 1,000 sensor-cycles) | 32 of 100 | 0 of 100 | 50 / 94.5 / 178 |
| 5 consecutive, clear after 5 | 57 (0.35 per 1,000 sensor-cycles) | 22 of 100 | 0 of 100 | 37 / 85.0 / 172 |

Baseline std below resolution (floor applied): s6 P15 (resolution 0.01): floored in 100 of 100, constant in 41; s10 epr (resolution 0.01): floored in 100 of 100, constant in 98; s17 htBleed (resolution 1): floored in 70 of 100, constant in 0. All other sensors: 0 engines.

#### test_FD003 (100 engines, stop before failure)

| True RUL | Cycles | Median worst-component score | Worst component Healthy / Watch / Critical | Fan median | LPC median | HPC median | Combustor median | HPT median | LPT median | Nozzle/Bypass median |
|---|---|---|---|---|---|---|---|---|---|---|
| RUL > 125 | 9410 | 100.0 | 91.5% / 6.1% / 2.5% | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 | 100.0 |
| RUL 88-125 | 2719 | 88.2 | 65.8% / 15.4% / 18.7% | 100.0 | 100.0 | 98.5 | 92.6 | 100.0 | 100.0 | 100.0 |
| RUL 50-87 | 1717 | 45.6 | 32.2% / 20.4% / 47.4% | 87.4 | 91.4 | 73.1 | 55.6 | 75.8 | 87.4 | 100.0 |
| RUL 11-49 | 732 | 0.0 | 3.3% / 13.7% / 83.1% | 43.7 | 60.4 | 0.0 | 0.0 | 0.6 | 51.1 | 84.0 |
| RUL 0-10 | 18 | 0.0 | 0.0% / 0.0% / 100.0% | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 57.6 |

| Anomaly rule (defaults: abs(z) >= 3 for 3 cycles, clear after 3) | Value |
|---|---|
| Post-baseline engine-cycles with true RUL > 125 | 9410 |
| Events raised in those cycles | 135 (0.90 per 1,000 sensor-cycles) |
| Engines with at least one event while true RUL > 125 | 30 of 100 |
| Engines never flagged | 34 of 100 |
| True RUL at each engine's first event: p10 / median / p90 | 72 / 113.5 / 185 |
| All events by primary component (621) | HPC 231, HPT 102, Fan 90, Combustor 73, LPT 71, Nozzle/Bypass 42, LPC 12 |
| Worst component at each engine's last cycle | Combustor 47, Fan 23, HPT 12, HPC 11, LPT 5, LPC 2 |

| Rule variant (abs(z) >= 3) | Events while true RUL > 125 | Engines flagged while RUL > 125 | Engines never flagged | First-event true RUL p10 / median / p90 |
|---|---|---|---|---|
| 1 consecutive, clear after 1 | 2632 (17.48 per 1,000 sensor-cycles) | 93 of 100 | 1 of 100 | 133 / 187.0 / 325 |
| 2 consecutive, clear after 2 | 376 (2.50 per 1,000 sensor-cycles) | 51 of 100 | 24 of 100 | 84 / 144.5 / 251 |
| 3 consecutive, clear after 3 | 135 (0.90 per 1,000 sensor-cycles) | 30 of 100 | 34 of 100 | 72 / 113.5 / 185 |
| 5 consecutive, clear after 5 | 60 (0.40 per 1,000 sensor-cycles) | 20 of 100 | 41 of 100 | 67 / 105.0 / 180 |

#### Planner safety margin vs model error, test_FD003 (shipped ONNX model, clamped predictions)

A planned service is LATE when predicted RUL - margin > true RUL, i.e. the engine would fail first.

| Rows | Count | Late at margin 0 | 10 | 16 | 20 | 30 |
|---|---|---|---|---|---|---|
| Last cycle of each engine (as in metrics.json) | 100 | 61.0% | 23.0% | 17.0% | 10.0% | 6.0% |
| All cycles with true RUL <= 60 (where planning matters) | 1140 | 63.2% | 20.4% | 12.7% | 10.3% | 6.0% |
| All cycles with true RUL <= 125 | 5209 | 59.6% | 28.5% | 17.9% | 13.5% | 5.6% |
