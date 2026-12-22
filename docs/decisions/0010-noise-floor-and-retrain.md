# ADR-0010: Std/slope noise floor of 1e-9, and the RUL model retrained on it

- **Date:** 2026-12-22
- **Status:** Accepted

## Context
This record supersedes ADR-0006, by amending the feature definition, and ADR-0007, by re-measuring the model results. Everything else in those two records still holds.

Step 2's parity test compares C#-built features and predictions with the Python reference on 50 samples, with a 1e-4 tolerance. It found a defect in the step 1 model (commit `56d001a`). Numbers are from `docs/performance.md`.

**What the parity test found:**
- All 64 features matched Python within 3.6e-12, far inside 1e-4.
- Even so, unit 2 at cycle 25 predicted **113.88 in C# vs 113.69 in Python: 0.19 cycles apart**, against a limit of 1e-4.
- After the float32 cast, **54 of the 3,200 model inputs differed**, all in `s6_std` and `s10_std`.

**The cause:**
- In those windows the sensor is constant or nearly so. The true std is 0, but float64 arithmetic leaves rounding noise of 1e-16 to 1e-14.
- The size of that noise depends on summation order. numpy sums the column pairwise, because pandas hands it a column-major array; the C# loop sums sequentially.
- Near zero, float32 keeps full relative precision, so the different noise survives the cast.
- The step 1 model had learned from it: **144 tree splits sit inside the noise band**, with thresholds between 1.1e-16 and 8.9e-15. Of these, 126 are on `s10_std` and 18 on `s6_std`.
- The model's prediction therefore depended on which summation order produced its inputs. That holds in Python too: a numpy upgrade or a different memory layout could change it.

## Options considered
| Option | For | Against |
|---|---|---|
| A. Noise floor: std and slope with \|value\| < 1e-9 become exactly 0, in Python and C#. The threshold is stored in `feature_spec.json`. Retrain and re-export | Removes the noise at the source, whatever the summation order. Constant windows give exactly 0. Measured result: 0 float32 mismatches and identical predictions. The retrained model has 0 splits in the noise band | Worse headline metrics (table below). Every step 1 artifact is regenerated |
| B. Emulate numpy's summation in C#: an 8-way unrolled pairwise sum on the column | Keeps the step 1 model and its better scores. Feasible: a prototype matched std and mean bit for bit on 800 of 800 values | **Keeps a model whose predictions depend on rounding noise.** The noise is an accident of float64 arithmetic in one numpy build, not a sensor measurement. Parity would rest on numpy internals: the pairwise block size, the memory layout pandas happens to return, and BLAS for the slope dot product. Any upgrade could break it silently in Python itself |
| C. Loosen the test: check only Python features → ONNX, or raise the tolerance | No work | Hides a real 0.19-cycle error between what we report and what we deploy |
| D. Drop `s6_std` and `s10_std` | Removes the two features involved | An ad-hoc list. It also discards real information when those sensors do vary, and does nothing about slope noise in symmetric windows |
| E. Zero std and slope only when every value in the window is exactly equal | No threshold to choose | Does not cover slope noise where the true slope is 0 but the values differ, for example a symmetric 1, 2, 1. Needs a per-window equality scan in both languages |

## Decision
**Option A.** The feature definition is ADR-0006 plus one rule:
- `std` and `slope` with an absolute value below `noise_floor = 1e-9` are set to exactly 0.
- `ml/features.py` defines the constant and `train.py` writes it to `feature_spec.json`.
- C#'s `FeatureBuilder` reads it from the spec and rejects a negative value.

**Why 1e-9:** C-MAPSS sensors are recorded to at most 4 decimals, a resolution of 1e-4.
- The smallest real non-zero std in a 30-row window is about 1.8e-5.
- The smallest real non-zero slope is about 2.2e-8, which is 0.5e-4 / 2247.5.
- 1e-9 sits 20 times below the smallest real value and about 5 orders of magnitude above the noise.
- A test checks that a real slope of 1e-8 survives the floor.

**Model selection is unchanged:** the lowest mean **cross-validation** RMSE among models whose ONNX export matches scikit-learn within 1e-4. HistGradientBoosting still wins on CV and stays selected. It keeps the double-precision ONNX core of ADR-0007.
- RandomForest now has a slightly lower test RMSE: 15.59 against 15.63.
- **We do not switch to it.** Choosing a model because it scores better on the test set is test-set leakage. The test set would then be part of model selection and would no longer be an unbiased estimate. The test set is scored once and reported; it never decides.
- The CV gap between the two is 0.58 cycles, smaller than the HGB fold-to-fold std of 0.75. So the HGB-over-RF ranking is not statistically firm, and `metrics.json` says so in its summary.

**Before and after.** Sources: `metrics.json` at commit `56d001a` (before) and the regenerated `ml/artifacts/metrics.json` (after).
- Test columns score the last cycle of each of the 100 test engines against the **true, uncapped RUL** in `RUL_FD003.txt`.
- "vs capped truth" scores against min(true RUL, 125).
- Predictions are clamped to [0, 125].

| Model | CV RMSE before | CV RMSE after | Test RMSE before | Test RMSE after | PHM08 before | PHM08 after | Mean error before | Mean error after | Test RMSE vs capped truth before → after |
|---|---|---|---|---|---|---|---|---|---|
| HistGradientBoosting (selected) | 11.14 ± 0.69 | 11.51 ± 0.75 | 14.53 | 15.63 | 356.3 | 673.6 | +1.16 | +2.07 | 13.01 → 14.26 |
| RandomForest | 12.09 ± 0.69 | 12.09 ± 0.69 | 15.59 | 15.59 | 629.2 | 629.2 | +2.73 | +2.73 | 14.08 → 14.08 |
| Ridge | 17.44 ± 0.77 | 17.44 ± 0.77 | 19.61 | 19.61 | 811.2 | 811.2 | +4.47 | +4.47 | 18.14 → 18.14 |
| Mean baseline | 40.63 ± 0.00 | 40.63 ± 0.00 | 45.07 | 45.07 | 57,949.6 | 57,949.6 | +17.82 | +17.82 | 43.70 → 43.70 |

Only the HGB numbers changed: RandomForest and Ridge did not split on the noise, so the floor didn't change them. After the fix:
- ONNX matches scikit-learn within 7.9e-6 on all 41,316 rows.
- C# and Python agree within 3.6e-12 on features, with 0 of 3,200 float32 inputs differing.
- C# reproduces Python's predictions exactly on the 50 parity samples.

## Why this is the best choice here
- **The lower score is the honest one.** The step 1 model's extra skill came from splits on values like 3.3e-16. Those are properties of one float64 summation order, not of the engine. That skill could not be delivered in C#, and was not guaranteed even in a future Python environment. The after numbers describe a model whose inputs are measurements and whose predictions are the same in both languages.
- The fix is at the source, in the feature definition. It is not a workaround in one consumer.
- Storing the threshold in `feature_spec.json` means Python and C# cannot drift on it.
- Keeping selection on CV only, and saying so in the record, protects the one unbiased number we have.

## Trade-offs we accept
- Against ADR-0007, HGB test RMSE rises from 14.53 to 15.63, PHM08 from 356.3 to 673.6, and late bias from +1.16 to +2.07 cycles. The gain over the linear model drops from 25.9% to 20.3%.
- RandomForest edges HGB on the test set, and the CV ranking between them is not firm. A reader may ask "why not RF?" The answer is the selection rule, recorded here before anyone looked for a reason to switch.
- The 1e-9 floor rests on the 4-decimal resolution of C-MAPSS. Data with finer resolution or a different scale would need the floor re-derived.

## How we would revisit it
- If a model is ever trained on data with sensor resolution near 1e-9, re-derive the floor from that resolution.
- If the float32 identity test ever fails again, look for another noise source before touching the tolerance.
- If a later CV-based comparison (a new ADR) prefers RF or a tuned model by more than the fold spread, switch then. Never because of the test set.
