# ADR-0009: Features computed in C# and guarded by a parity test, not exported inside the ONNX graph

- **Date:** 2026-12-22
- **Status:** Accepted

## Context
The model takes 64 window features: last, mean, std and slope of 16 sensors over a trailing 30-cycle window (ADR-0006, ADR-0010). At run time the C# service has only raw sensor rows, arriving one cycle at a time from the replay. Something has to turn those rows into the same 64 numbers Python trained on. ADR-0001 accepted that features would exist twice. This record states how that duplication is controlled and why the alternatives lost.

## Options considered
| Option | For | Against |
|---|---|---|
| A. C# `FeatureBuilder` mirrors `ml/features.py`, driven by `feature_spec.json`, and is checked by parity tests in CI on Linux and Windows | About 60 lines of readable C#, each block commented with the numpy line it mirrors. The spec fixes sensor list, window, order and noise floor, so nothing is hard-coded twice. The same features are reused by step 3 health scoring and troubleshooting, which need per-sensor std and slope outside the model | Two implementations can drift. Exactness depends on the parity test being strict enough |
| B. Compute the features inside the ONNX graph: the model input becomes the raw `[N, 30, 16]` window plus a length mask, and ReduceSum, Sub, Mul and Sqrt nodes run before the tree ensemble | One implementation of the maths | The window still has to be cut from each engine's history in C#, so duplication moves rather than disappears. Partial windows (1 to 29 cycles) need padding and mask arithmetic that is harder to read and debug than a loop. ORT's ReduceSum order differs from numpy's too, so the float32 rounding question from ADR-0010 comes back unless training also goes through the graph. Step 3 needs the features outside the model anyway |
| C. Precompute features in Python and ship them as a table with the replay | No C# maths | Works only for rows seen offline. Any new or edited data, such as guided troubleshooting what-ifs, cannot be scored. The table would hold 41,316 rows × 64 values that the raw data already implies |
| D. A Python feature service called at run time | One implementation | Same deployment problem as ADR-0008 option C: Python on the demo laptop and no single exe |

## Decision
Option A.
- `FeatureBuilder` receives the `FeatureSpec` object; `EngineTwin.Api` loads the file.
- It rejects a spec whose feature names, stats or noise floor don't match its own maths.
- Two test groups guard it:
  - **Value parity:** all 50 samples within 1e-4.
  - **Float32 identity:** all 3,200 model inputs equal after the float32 cast.
- Edge-case tests cover short histories, constant sensors and empty histories.

## Why this is the best choice here
- The test is stricter than the 1e-4 rule because tree models need it to be. Two values can agree within 1e-4 in float64 and still round to different float32 values on either side of a split.
- The float32 identity test exists because the 1e-4 check alone passed while a prediction was off by 0.19 cycles (ADR-0010). Measured now: 0 mismatches out of 3,200, and identical predictions (`docs/performance.md`).
- The duplication costs about 60 lines plus tests. Option B would replace those lines with a harder-to-debug graph and would not remove the C# windowing code.
- The same features are needed for explanations in step 3. Computing them in C# means they are computed once and reused.

## Trade-offs we accept
- Any change to `ml/features.py` must be made in `FeatureBuilder.cs` in the same commit, and CI only catches a miss if the parity samples are regenerated.
- The parity samples cover 50 rows, not all 41,316. A rare float32 edge case outside them could slip through; ADR-0010's noise floor removes the one systematic source we know of.

## How we would revisit it
- Move to option B, or to a model that takes raw windows, if either of these happens:
  - the parity test fails more than once for reasons other than a deliberate feature change (the trigger already named in ADR-0001);
  - the feature set grows beyond closed-form window statistics, for example to sequence models (ADR-0006 option E).
