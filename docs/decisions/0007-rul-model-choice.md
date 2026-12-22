# ADR-0007: HistGradientBoostingRegressor as the RUL model, exported with a double-precision ONNX core

- **Date:** 2026-12-22
- **Status:** Superseded by ADR-0010

## Context
We need one model that predicts capped RUL (ADR-0005) from 64 window features (ADR-0006). The C# service (ADR-0001) runs it through ONNX Runtime, and its output must match scikit-learn within 1e-4. The build plan allowed scikit-learn's HistGradientBoostingRegressor or RandomForestRegressor, "whichever skl2onnx converts reliably in the installed versions". We were to check this rather than assume it, and to compare against a mean baseline and a linear model. The selection rule is lowest mean CV RMSE with 5-fold GroupKFold by engine (ADR-0004), among models whose ONNX export passes the 1e-4 check on every training and test row. Hyperparameters were fixed before any evaluation. Versions: scikit-learn 1.9.1, skl2onnx 1.21.0, onnxruntime 1.32.0.

## Options considered
All numbers are from `ml/artifacts/metrics.json`. Test = the last cycle of each of the 100 test engines against `RUL_FD003.txt`, with predictions clamped to [0, 125].

| Option | CV RMSE (mean ± std) | Test RMSE | Test PHM08 score | ONNX max abs diff (41,316 rows) | ONNX size | For | Against |
|---|---|---|---|---|---|---|---|
| A. Baseline: mean training RUL | 40.63 ± 0.00 | 45.07 | 57,949.6 | not exported | n/a | Floor to beat | Ignores the sensors |
| B. StandardScaler + Ridge | 17.44 ± 0.77 | 19.61 | 811.2 | 7.6e-6 | 2 KB | Tiny and transparent | Cannot model the knee where degradation starts. Clearly worse |
| C. HistGradientBoostingRegressor (300 iters, lr 0.05, 15 leaves) | **11.14 ± 0.69** | **14.53** | **356.3** | 7.8e-6 | 327 KB | Best CV and test scores. Small file | Sensitive to float32 rounding of its inputs (see below) |
| D. RandomForestRegressor (150 trees, depth 10) | 12.09 ± 0.69 | 15.59 | 629.2 | 6.2e-6 | 4.97 MB | Robust and converts cleanly | Worse CV, test RMSE and PHM08 score. 15× larger file |
| E. Sequence networks (1D-CNN / LSTM) | not run | not run | not run | n/a | n/a | State of the art on C-MAPSS | New toolchain and parity surface. Out of scope (ADR-0006) |

**Conversion check (measured, not assumed).** HGB and RF both convert with skl2onnx 1.21.0. Two things surfaced while testing:
1. **HGB and float32 rounding.** Trained on float64 features, HGB's ONNX predictions moved by up to 12.33 cycles on 19,649 of 41,316 rows once its inputs were rounded to float32. RF moved by only 6.2e-6, because scikit-learn trees already cast inputs to float32 internally (`if_trained_on_float64` in `metrics.json`). The fix: all models are trained and scored on float32-rounded features (ADR-0006).
2. **Float32 summation.** In an exploratory run, a pure-float32 ONNX graph matched scikit-learn on the batch, but on single-row calls it used most of the 1e-4 budget. The likely cause is that ONNX Runtime adds up the tree outputs in float32, in an order that depends on the batch size. We did not confirm this in its source. Either way, the margin is not stable enough for the C# test.

## Decision
Option C: HistGradientBoostingRegressor, refit on all 100 training engines. It is exported to `ml/artifacts/rul_model.onnx` as follows:
- **Input:** `features`, float32 [N, 64], in `feature_spec.json` order.
- **Inside the graph:** the input is cast to double, the tree ensemble runs in double (skl2onnx's double converter, ai.onnx.ml opset 3), and the result is cast back to float32.
- **Output:** `rul`, float32 [N, 1], raw. The C# side clamps it to [0, 125].

ONNX matches scikit-learn within 7.8e-6 on all 41,316 train and test rows, and within 3.95e-6 on the 50 parity samples. The limit is 1e-4.

## Why this is the best choice here
- C has the lowest CV RMSE. On the untouched test set it also has the lowest RMSE, the lowest PHM08 score and the smallest late bias (mean error +1.16 cycles, against +2.73 for RF). The CV ranking and the test ranking agree.
- Its ONNX file is 327 KB against 4.97 MB for RF, which matters for a self-contained Windows exe and for load time.
- The double-core export keeps the input contract at a single float32 tensor and leaves about 10× headroom under the parity tolerance in any batch size.

## Trade-offs we accept
- **The gains, stated plainly:**
  - Against the mean baseline, test RMSE is 67.8% lower: a large, real gain.
  - Against the linear model, it is 25.9% lower: solid, not dramatic.
  - Against RF, the CV gap is 0.95 cycles. That is about 1.4 times the fold-to-fold std, so the ranking is likely but not firm. The test result agrees with it.
- Test RMSE (14.53) is higher than CV RMSE (11.14). The two sets weight early and late life differently (ADR-0004).
- Gradient boosting is less transparent than a linear model. Explanations in the UI must come from the sensor and health logic (step 3), not from model coefficients.
- Training on float32-rounded features ties the model to float32 input precision.
- The data is simulated. No claim carries over to real engines.

## How we would revisit it
- If a tuned RF or HGB, or a sequence model, beats this one on grouped CV by more than the fold spread and still passes parity, replace it with a new ADR.
- If a future ONNX Runtime drops double support for TreeEnsemble in C#, fall back to a pure-float32 graph and re-measure parity on single-row calls.
