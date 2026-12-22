"""Write ml/artifacts/parity_samples.json: the contract the C# parity tests (step 2) check against.

Run after train.py, from the repo root:  .venv/bin/python ml/export_parity.py

For 50 seeded test-set rows (unit, cycle) it stores:
  - the raw history of that engine from cycle 1 up to and including `cycle` (all 3 settings, all 21 sensors),
  - the feature vector features.build_features() computes from exactly that history (last row),
  - the ONNX prediction (raw and clamped) and the scikit-learn prediction for the same float32 input.
The C# FeatureBuilder must reproduce `features` from `history`, and OnnxRulPredictor must reproduce
`expected_prediction`, both within `tolerance`.
"""
from __future__ import annotations

import json

import joblib
import numpy as np
import onnxruntime as ort

from data import ARTIFACTS_DIR, SENSOR_COLUMNS, SETTING_COLUMNS, load_fd003
from features import build_features
from scoring import clamp_rul

SEED = 2026          # fixed so the sample set is stable across runs
N_SAMPLES = 50
N_SHORT = 12         # rows with fewer than `window` cycles of history (exercises the n < 30 path)
N_LAST = 13          # rows at the engine's last recorded cycle (the official test-evaluation point)


def choose_rows(test, window: int, rng: np.random.Generator) -> list[tuple[int, int]]:
    """Pick 50 (unit, cycle) pairs from 50 distinct test engines: 12 short histories (one at cycle 1),
    13 at the last cycle, 25 at a random cycle >= window. Sorted by unit for a readable file."""
    last_cycle = test.groupby("unit")["cycle"].max()
    units = rng.choice(last_cycle.index.to_numpy(), size=N_SAMPLES, replace=False)
    rows = []
    for i, unit in enumerate(units):
        last = int(last_cycle[unit])
        if i == 0:
            cycle = 1                                         # single-row history: std = slope = 0
        elif i < N_SHORT:
            cycle = int(rng.integers(2, window))              # 2..window-1 rows of history
        elif i < N_SHORT + N_LAST:
            cycle = last                                      # end of the test trajectory
        else:
            cycle = int(rng.integers(window, last + 1))       # full window somewhere mid-life
        rows.append((int(unit), cycle))
    return sorted(rows)


def main() -> None:
    spec = json.loads((ARTIFACTS_DIR / "feature_spec.json").read_text())  # written by train.py
    kept, names, window = spec["kept_sensors"], spec["feature_names"], spec["window"]
    input_name = spec["model"]["input_name"]

    sess = ort.InferenceSession(str(ARTIFACTS_DIR / "rul_model.onnx"), providers=["CPUExecutionProvider"])
    sk_model = joblib.load(ARTIFACTS_DIR / "rul_model.joblib")  # same fitted model, scikit-learn side

    _, test, _ = load_fd003()
    full_feats = build_features(test, kept).set_index(["unit", "cycle"])  # whole-history features, for a cross-check

    samples = []
    max_feature_gap = 0.0
    max_pred_diff = 0.0
    for unit, cycle in choose_rows(test, window, np.random.default_rng(SEED)):
        history = test[(test["unit"] == unit) & (test["cycle"] <= cycle)]  # what a live system knows at `cycle`
        feats = build_features(history, kept)[names].to_numpy()[-1]          # THE feature function, last row

        # Truncating the history must not change the features (no look-ahead in build_features).
        max_feature_gap = max(max_feature_gap, float(np.abs(feats - full_feats.loc[(unit, cycle), names].to_numpy()).max()))

        x32 = feats.astype(np.float32).reshape(1, -1)                         # the float32 ONNX boundary
        onnx_pred = float(sess.run(None, {input_name: x32})[0].reshape(-1)[0])
        sk_pred = float(sk_model.predict(x32.astype(np.float64))[0])  # float64 math on the float32 values, as in train.py
        max_pred_diff = max(max_pred_diff, abs(onnx_pred - sk_pred))

        samples.append({
            "unit": unit,
            "cycle": cycle,
            "history_length": int(len(history)),
            "history": {  # row i = cycle history.cycles[i]; settings/sensors in raw column order
                "cycles": history["cycle"].astype(int).tolist(),
                "settings": history[SETTING_COLUMNS].to_numpy().tolist(),
                "sensors": history[SENSOR_COLUMNS].to_numpy().tolist(),
            },
            "features": feats.tolist(),
            "expected_prediction": onnx_pred,
            "expected_prediction_clamped": float(clamp_rul(np.array([onnx_pred]))[0]),
            "sklearn_prediction": sk_pred,
        })

    if max_feature_gap > 1e-12:
        raise SystemExit(f"truncated-history features differ from full-history features by {max_feature_gap}")
    if max_pred_diff > spec["parity_tolerance"]:
        raise SystemExit(f"ONNX vs scikit-learn parity failed: max diff {max_pred_diff}")

    out = {
        "description": "Parity contract for the C# FeatureBuilder and OnnxRulPredictor (step 2). "
                       "Rebuild `features` from `history` using feature_spec.json, then run rul_model.onnx.",
        "source": "test_FD003.txt",
        "seed": SEED,
        "tolerance": spec["parity_tolerance"],
        "feature_names": names,
        "sensor_columns": SENSOR_COLUMNS,
        "setting_columns": SETTING_COLUMNS,
        "max_abs_diff_onnx_vs_sklearn": max_pred_diff,
        "samples": samples,
    }
    path = ARTIFACTS_DIR / "parity_samples.json"
    path.write_text(json.dumps(out, indent=1) + "\n")
    short = sum(s["history_length"] < window for s in samples)
    print(f"wrote {len(samples)} samples ({short} with < {window} cycles) to {path} "
          f"({path.stat().st_size / 1e6:.2f} MB); max ONNX vs sklearn diff {max_pred_diff:.3g}")


if __name__ == "__main__":
    main()
