# ADR-0006: 30-cycle trailing window; last, mean, std and slope per non-constant sensor

- **Date:** 2026-12-22
- **Status:** Superseded by ADR-0010

## Context
Single sensor readings in C-MAPSS are noisy. Degradation shows up as slow drifts that one reading hides. The features have to be computed twice, once in Python (`ml/features.py`) for training and once in C# (`EngineTwin.Core`, step 2) for live inference, and the two must agree within 1e-4 (ADR-0001). That pushes us towards a small set of simple, exactly defined statistics. Constraints:
- Live replay starts at cycle 1, so the features must work with very short histories.
- FD003 has one operating condition, so the three operational settings carry no condition information.
- The shortest test engine has 38 cycles (`dataset.test_engine_cycles` in `ml/artifacts/metrics.json`).

## Options considered
| Option | For | Against |
|---|---|---|
| A. 30-cycle trailing window. Per kept sensor: last value, mean, population std, least-squares slope (64 features) | Captures level, noise and trend. Every statistic has a closed form that is easy to mirror in C#. 30 cycles always fit inside every test engine's history | 64 inputs. The window length was not tuned |
| B. Last value only (16 features) | Trivial parity | Sensor noise goes straight into the prediction, and the drift (trend) signal is lost |
| C. A shorter (15) or longer (50) window | 15 reacts faster. 50 smooths more | Not tuned either. 50 exceeds the shortest test history (38), so more evaluation points would run on partial windows |
| D. Exponentially weighted statistics | Smooth and reacts quickly | Depend on the whole history and the starting state, so parity is harder to reason about and test |
| E. Sequence models on raw windows (1D-CNN / LSTM) | The strongest results in the C-MAPSS literature use them | A different toolchain (PyTorch). ONNX parity covers the whole network. Too much for the time box |
| F. Also add operational settings and/or the cycle count | Cycle count is a strong predictor on C-MAPSS | Settings are a single condition plus measurement noise in FD003. Cycle count teaches the fleet-average lifetime rather than the condition of this engine, so it was left out to keep the features as sensor evidence |

## Decision
Option A, defined exactly in the docstring of `ml/features.py::build_features` and in `ml/artifacts/feature_spec.json`:
- **Constant sensors** are detected from data: a sensor with exactly one distinct value in `train_FD003.txt` is dropped. For FD003 that is `s1, s5, s16, s18, s19`. Near-constant sensors are kept, because they are not strictly constant. The 16 kept sensors give 64 features, ordered by sensor: for each one, `last, mean, std, slope`.
- **Window:** the last `n = min(30, rows so far)` rows of the same engine, current row included. Only past and current cycles are used, never later ones.
- **Statistics, in float64:**
  - `mean = Σy/n`
  - `std = sqrt(Σ(y−mean)²/n)`: population, two-pass, 0 when n = 1
  - `slope = Σ(x−x̄)(y−mean)/Σ(x−x̄)²` with `x = 0..n−1`, 0 when n = 1
- **Float32 boundary:** features are computed in float64 and rounded to float32 at the ONNX input. Models are trained and scored on the rounded values (see below).

## Why this is the best choice here
- The four statistics cover the three ways a sensor shows wear: where it is (last, mean), how unsteady it is (std) and where it is heading (slope).
- They have closed forms with no hidden state, so the C# port is direct and the 1e-4 parity test is achievable.
- The defined behaviour for 1 to 29 cycles means a replayed engine gets a prediction from its first cycle. Twelve of the 50 parity samples cover that case.
- A 30-cycle window is shorter than the shortest test engine, so every official test point uses a full window.
- Detecting constant sensors from the data, instead of copying a list from a paper, means a rerun on other data drops the right sensors automatically.

**Why we train on float32-rounded features.** The C# service passes float32 to ONNX, and float32 has a step of about 0.001 near sensor values of around 9,000. Neighbouring window means can be closer together than that. We trained HistGradientBoosting on float64 features as a check. Once its inputs were rounded to float32, its predictions changed by up to 12.33 cycles, and 19,649 of 41,316 rows changed by more than 1e-4 (`models.hist_gradient_boosting.onnx_conversion.if_trained_on_float64` in `metrics.json`). Training on the rounded values removes the gap: the CV and test numbers describe what the C# service will actually compute.

## Trade-offs we accept
- The window length and the statistics were chosen in advance, not tuned. A different choice might score better.
- Rounding to float32 discards precision below about 0.001 on the largest sensors. The model is trained with this loss, so it is consistent, but it is lost information.
- Features are duplicated in Python and C# and kept in step by a parity test, not exported inside the ONNX graph. The reasoning is step 2's ADR.
- Which engine part a sensor belongs to plays no role in the features. The sensor-to-part mapping (step 3) is separate and only indicative.

## How we would revisit it
- If error analysis shows the model reacting late to fast faults, compare windows of 15, 30 and 50 with grouped CV (ADR-0004).
- If parity becomes fragile, move feature computation into the ONNX graph.
- If we add FD002/FD004 (six operating conditions), the features must be normalised per condition first.
