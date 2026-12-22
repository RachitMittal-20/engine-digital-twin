# ADR-0008: Run the trained model in C# with ONNX Runtime

- **Date:** 2026-12-22
- **Status:** Accepted

## Context
Step 1 trains the RUL model in Python (scikit-learn HistGradientBoosting) and exports it to `ml/artifacts/rul_model.onnx` (ADR-0007, ADR-0010). The C# service has to produce the same predictions as the Python numbers in `metrics.json`, within 1e-4. If it doesn't, the metrics in the README describe a different model from the one the dashboard shows.

Constraints:
- ADR-0001 requires a self-contained Windows x64 executable, with nothing to install on the demo laptop.
- Development happens on a Mac, and CI must also prove the build on Windows.
- The JD asks for *deployed* analytics in C#.
- There are four days.

## Options considered
| Option | For | Against |
|---|---|---|
| A. `Microsoft.ML.OnnxRuntime` 1.32.0 in-process, one `InferenceSession` as a singleton | Runs the exact graph Python exported. Same runtime version (1.32.0) that `export_parity.py` used to record the expected outputs. Native builds for win-x64, linux-x64 and osx-arm64 come in one NuGet package. `Run` is thread-safe, so one session serves the replay loop and the REST endpoints | Adds a native dependency of several MB to the exe. The double-precision tree ensemble (ai.onnx.ml opset 3) must stay supported in future versions |
| B. Retrain in C# with ML.NET (FastTree / LightGBM trainers) | Pure .NET, no model hand-off | A second training pipeline. The grouped CV, cap, float32 handling and model selection of ADR-0004 to ADR-0007 would all be redone in C#. A different algorithm gives different predictions, so `metrics.json` would no longer describe the deployed model. ML.NET's own ONNX scoring (`ApplyOnnxModel`) wraps ONNX Runtime anyway, so it would only add `IDataView` plumbing on top of A |
| C. Call Python from C# (a subprocess per batch, pythonnet, or a FastAPI sidecar) | Reuses scikit-learn directly, so parity is trivial | Needs Python plus numpy, pandas and scikit-learn on the Windows demo laptop, which breaks ADR-0001's single exe. Adds a process boundary with its own start-up and failure modes. The C# side would only relay requests, which is weak evidence of C# skill |
| D. Hand-written C# tree evaluator over trees exported as JSON | No native dependency | We would own an interpreter for HistGradientBoosting's binned trees, including its missing-value and threshold rules, plus a parity risk the ONNX converter already covers |

## Decision
Option A. `OnnxRulPredictor` in `EngineTwin.Api`:
- loads `rul_model.onnx` once and checks the input name, output name and input width against `feature_spec.json` at startup;
- sends one float32 `[N, 64]` tensor per batch;
- clamps the output to `[0, rul_cap]`.

Core logic depends only on the `IRulPredictor` interface in `EngineTwin.Core`.

## Why this is the best choice here
- **Parity is measured, not hoped for** (`docs/performance.md`). Fed C#-built features, ONNX Runtime 1.32.0 in C# reproduces Python's recorded predictions with a max abs diff of 0 on all 50 parity samples, single and batch.
- It is the only option that keeps both the trained model and the single Windows exe.
- ML stays in Python, where the tools are strongest, and C# does real deployed inference, which matches the JD.
- Pinning the same ORT version on both sides removes one source of drift. Failing fast at startup on a mismatched model turns a silent wrong prediction into a clear error.

## Trade-offs we accept
- A native library inside the exe, and a dependency on Microsoft's ORT release cadence.
- ORT versions in Python (`ml/requirements.txt`) and C# (`server/Directory.Packages.props`) must be moved together.
- We did not measure inference latency in this step. No latency claim is made until one is measured.

## How we would revisit it
- If a future ORT drops double-precision TreeEnsemble support, re-export with a float32 core and re-measure single-row parity (ADR-0007).
- If the parity test fails after an ORT upgrade, pin the previous version and investigate before upgrading.
- If the model ever needs online retraining inside the app, look again at ML.NET for that part only.
