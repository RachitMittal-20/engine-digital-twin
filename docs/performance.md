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
