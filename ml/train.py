"""Train, compare and export the RUL model for C-MAPSS FD003 (step 1).

Run from the repo root:  .venv/bin/python ml/train.py

Steps
  1. Load FD003, detect constant sensors, build features with features.build_features (the one feature function).
  2. Check that each exportable model converts to ONNX within 1e-4 (measured, not assumed).
  3. 5-fold GroupKFold cross-validation on TRAIN engines, grouped by unit id (ADR-0004).
  4. Fit every model on all train engines and score the official test set: last cycle of each test engine
     against RUL_FD003.txt (RMSE and PHM08 score).
  5. Pick the exportable model with the lowest mean CV RMSE (ADR-0007), export it to rul_model.onnx,
     write feature_spec.json and metrics.json.

Outputs (ml/artifacts/): rul_model.onnx, feature_spec.json, metrics.json, rul_model.joblib (git-ignored,
read by export_parity.py as the scikit-learn reference).
"""
from __future__ import annotations

import json
import platform
import sys
from datetime import datetime, timezone
from importlib.metadata import version

import joblib
import numpy as np
import onnx
import onnxruntime as ort
from onnx import TensorProto, helper
from skl2onnx import to_onnx
from skl2onnx.common.data_types import DoubleTensorType
from sklearn.base import clone
from sklearn.dummy import DummyRegressor
from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.linear_model import Ridge
from sklearn.model_selection import GroupKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from data import ARTIFACTS_DIR, RUL_CAP, SENSOR_COLUMNS, load_fd003, piecewise_rul, train_targets
from features import NOISE_FLOOR, STATS, WINDOW, build_features, detect_constant_sensors, feature_names
from scoring import clamp_rul, mean_error, phm08_score, rmse

N_SPLITS = 5                      # GroupKFold folds over the 100 training engines (20 engines per fold)
PARITY_TOL = 1e-4                 # ONNX vs scikit-learn tolerance, same as the C# parity test (the project rules)
ONNX_INPUT_NAME = "features"      # single float32 input [N, F]; read by OnnxRulPredictor (step 2)
ONNX_OUTPUT_NAME = "rul"          # single float32 output [N, 1], raw (unclamped) RUL in cycles
TARGET_OPSET = {"": 18, "ai.onnx.ml": 3}  # pinned so the C# ONNX Runtime package can load the graph


def to_model_input(x: np.ndarray) -> np.ndarray:
    """The float32 boundary. Features are rounded to float32 (exactly what ONNX Runtime receives from the
    C# service) but held in a float64 array, so scikit-learn computes in float64 on the same numbers the
    ONNX graph's double core sees. Every model is fitted, validated and scored on these values, so the CV
    and test numbers describe the deployed model (ADR-0006, ADR-0007)."""
    return np.asarray(x, dtype=np.float32).astype(np.float64)


def candidate_models() -> dict[str, dict]:
    """The models compared in ADR-0007. Hyperparameters are fixed up front (no tuning on the test set)."""
    return {
        "baseline_mean": {
            "description": "Predicts the mean capped training RUL for every row",
            "estimator": DummyRegressor(strategy="mean"),
            "exportable": False,  # reference only, never deployed
        },
        "ridge": {
            "description": "StandardScaler + Ridge linear regression (alpha=1.0)",
            "estimator": make_pipeline(StandardScaler(), Ridge(alpha=1.0)),
            "exportable": True,
        },
        "hist_gradient_boosting": {
            "description": "HistGradientBoostingRegressor (300 iters, lr 0.05, 15 leaves, min 40 per leaf, l2 1.0)",
            "estimator": HistGradientBoostingRegressor(
                max_iter=300, learning_rate=0.05, max_leaf_nodes=15, min_samples_leaf=40,
                l2_regularization=1.0, early_stopping=False, random_state=0,
            ),
            "exportable": True,
        },
        "random_forest": {
            "description": "RandomForestRegressor (150 trees, depth 10, min 10 per leaf, 1/3 features per split)",
            "estimator": RandomForestRegressor(
                n_estimators=150, max_depth=10, min_samples_leaf=10, max_features=0.33,
                n_jobs=-1, random_state=0,
            ),
            "exportable": True,
        },
    }


def convert(model, n_features: int) -> onnx.ModelProto:
    """Convert a fitted scikit-learn model to ONNX: float32 input [N, F] named ONNX_INPUT_NAME,
    float32 output [N, 1] named ONNX_OUTPUT_NAME.

    Inside the graph the float32 input is cast to double and the model runs in double (skl2onnx's
    double converters), then the result is cast back to float32. Why: scikit-learn evaluates trees
    and sums them in float64. A pure-float32 graph matched only to ~8e-5 on single-row calls (the
    float32 summation order changes with batch size), too close to the 1e-4 parity limit. With the
    double core, the only gap is the final float32 rounding of the output. See ADR-0007.
    """
    core = to_onnx(
        model,
        initial_types=[("features_f64", DoubleTensorType([None, n_features]))],
        target_opset=TARGET_OPSET,
    )
    graph = core.graph
    core_out = graph.output[0].name
    graph.node.insert(0, helper.make_node(  # float32 boundary -> double core
        "Cast", [ONNX_INPUT_NAME], ["features_f64"], to=TensorProto.DOUBLE, name="cast_input_to_double"))
    graph.node.append(helper.make_node(     # double core -> float32 boundary
        "Cast", [core_out], [ONNX_OUTPUT_NAME], to=TensorProto.FLOAT, name="cast_output_to_float"))
    del graph.input[:]
    graph.input.append(helper.make_tensor_value_info(ONNX_INPUT_NAME, TensorProto.FLOAT, ["N", n_features]))
    del graph.output[:]
    graph.output.append(helper.make_tensor_value_info(ONNX_OUTPUT_NAME, TensorProto.FLOAT, ["N", 1]))
    graph.name = "rul_model"
    onnx.checker.check_model(core, full_check=True)
    return core


def onnx_predict(onnx_bytes: bytes, x: np.ndarray) -> np.ndarray:
    """Run an ONNX model with onnxruntime; rows are cast to float32 at the input (lossless for values from
    to_model_input). Returns a flat float64 array of raw, unclamped predictions."""
    sess = ort.InferenceSession(onnx_bytes, providers=["CPUExecutionProvider"])
    return sess.run(None, {ONNX_INPUT_NAME: np.asarray(x, dtype=np.float32)})[0].reshape(-1).astype(np.float64)


def conversion_check(name: str, estimator, x_train: np.ndarray, y: np.ndarray, x_all: np.ndarray) -> dict:
    """Does skl2onnx convert this model reliably in the installed versions? Measured on real data.

    Fits on float32 training features, converts, and compares ONNX against scikit-learn on every train
    and test row (both on the same float32 inputs). For tree models also measures how far a model trained
    on float64 features would drift once its inputs are cast to float32 (why we train on float32).
    """
    result: dict = {}
    try:
        model = clone(estimator).fit(to_model_input(x_train), y)
        onnx_bytes = convert(model, x_train.shape[1]).SerializeToString()
        x32 = to_model_input(x_all)
        diff = np.abs(onnx_predict(onnx_bytes, x32) - model.predict(x32))
        result.update(
            converted=True,
            rows_checked=int(len(x32)),
            max_abs_diff=float(diff.max()),
            rows_over_tolerance=int((diff > PARITY_TOL).sum()),
            within_tolerance=bool(diff.max() <= PARITY_TOL),
            onnx_size_bytes=len(onnx_bytes),
        )
        if name in ("hist_gradient_boosting", "random_forest"):
            m64 = clone(estimator).fit(x_train, y)  # same model trained on float64 features
            drift = np.abs(onnx_predict(convert(m64, x_train.shape[1]).SerializeToString(), x32) - m64.predict(x_all))
            result["if_trained_on_float64"] = {
                "max_abs_diff_onnx_vs_sklearn_float64": float(drift.max()),
                "rows_over_tolerance": int((drift > PARITY_TOL).sum()),
            }
    except Exception as exc:  # a converter failure is a result, not a crash
        result.update(converted=False, within_tolerance=False, error=f"{type(exc).__name__}: {exc}")
    print(f"  [onnx] {name}: {result.get('max_abs_diff', result.get('error'))}")
    return result


def cross_validate(estimator, x: np.ndarray, y: np.ndarray, groups: np.ndarray) -> dict:
    """GroupKFold by unit id: every cycle of an engine sits in the same fold (ADR-0004).
    Scored with clamped predictions on all rows of the held-out engines, against the capped target."""
    fold_rmse = []
    for train_idx, val_idx in GroupKFold(n_splits=N_SPLITS).split(x, y, groups):
        assert not set(groups[train_idx]) & set(groups[val_idx]), "engine leaked across folds"
        model = clone(estimator).fit(to_model_input(x[train_idx]), y[train_idx])
        fold_rmse.append(rmse(y[val_idx], clamp_rul(model.predict(to_model_input(x[val_idx])))))
    return {
        "rmse_per_fold": [round(v, 4) for v in fold_rmse],
        "rmse_mean": float(np.mean(fold_rmse)),
        "rmse_std": float(np.std(fold_rmse)),
    }


def test_metrics(pred: np.ndarray, truth: np.ndarray) -> dict:
    """Official test evaluation: one prediction per test engine (its last cycle) vs RUL_FD003.txt."""
    return {
        "rmse": rmse(truth, pred),                                     # primary: uncapped truth
        "phm08_score": phm08_score(truth, pred),                       # primary: uncapped truth
        "mean_error": mean_error(truth, pred),                         # >0 means late on average
        "rmse_vs_capped_truth": rmse(piecewise_rul(truth), pred),      # secondary: truth capped at 125
        "phm08_score_vs_capped_truth": phm08_score(piecewise_rul(truth), pred),
    }


def honest_summary(models: dict, selected: str) -> str:
    """Plain-language verdict built from the numbers, so the README never rounds away the truth."""
    base = models["baseline_mean"]["test"]["rmse"]
    lin = models["ridge"]["test"]["rmse"]
    sel = models[selected]["test"]["rmse"]
    gain_base = 100.0 * (base - sel) / base
    gain_lin = 100.0 * (lin - sel) / lin
    parts = [
        f"Selected '{selected}' by lowest mean CV RMSE among models that convert to ONNX within {PARITY_TOL:g}.",
        f"On the 100 test engines its RMSE is {sel:.2f} cycles vs {base:.2f} for the mean baseline "
        f"({gain_base:.1f}% lower) and {lin:.2f} for the linear model ({gain_lin:.1f}% lower).",
    ]
    if gain_lin < 10.0:
        parts.append("The gain over the linear model is modest; most of the skill comes from the features, not the model class.")
    cv_sorted = sorted(
        (m["cv"]["rmse_mean"], n) for n, m in models.items() if m.get("selectable")
    )
    if len(cv_sorted) > 1 and cv_sorted[1][0] - cv_sorted[0][0] < models[selected]["cv"]["rmse_std"]:
        parts.append(
            f"The CV gap to the runner-up ('{cv_sorted[1][1]}') is smaller than the fold-to-fold spread, "
            "so the ranking between the top two is not statistically firm."
        )
    # If another selectable model scores better on the test set, say so, and say why it does not change the choice.
    better_on_test = [n for n, m in models.items()
                      if m.get("selectable") and n != selected and m["test"]["rmse"] < sel]
    for n in better_on_test:
        parts.append(
            f"'{n}' has a lower test RMSE ({models[n]['test']['rmse']:.2f}) than the selected model; the choice still "
            "follows CV RMSE only, because picking by test score would leak the test set into model selection."
        )
    parts.append("Data is simulated (C-MAPSS turbofan); these numbers say nothing about real engines.")
    return " ".join(parts)


def main() -> None:
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Data, constant-sensor detection and features (training rows: every cycle of every train engine).
    train, test, true_rul = load_fd003()
    dropped = detect_constant_sensors(train)
    kept = [s for s in SENSOR_COLUMNS if s not in dropped]
    names = feature_names(kept)
    print(f"dropped constant sensors: {dropped}; kept {len(kept)} sensors -> {len(names)} features")

    train_feats = build_features(train, kept)
    x = train_feats[names].to_numpy()
    y = train_targets(train)
    groups = train_feats["unit"].to_numpy()

    test_feats_all = build_features(test, kept)
    test_last = test_feats_all.groupby("unit").tail(1).sort_values("unit")  # last cycle of each test engine
    x_test = test_last[names].to_numpy()
    y_test = true_rul.loc[test_last["unit"]].to_numpy()  # uncapped official truth

    models = candidate_models()
    report: dict[str, dict] = {}

    for name, spec in models.items():
        print(f"model: {name}")
        entry: dict = {"description": spec["description"], "params": _params(spec["estimator"])}

        # 2. ONNX conversion fidelity (exportable models only).
        if spec["exportable"]:
            entry["onnx_conversion"] = conversion_check(
                name, spec["estimator"], x, y, np.vstack([x, test_feats_all[names].to_numpy()])
            )
        entry["selectable"] = bool(spec["exportable"] and entry.get("onnx_conversion", {}).get("within_tolerance", False))

        # 3. Cross-validation grouped by engine.
        entry["cv"] = cross_validate(spec["estimator"], x, y, groups)

        # 4. Fit on all training engines, evaluate on the official test set.
        fitted = clone(spec["estimator"]).fit(to_model_input(x), y)
        entry["test"] = test_metrics(clamp_rul(fitted.predict(to_model_input(x_test))), y_test)
        spec["fitted"] = fitted
        print(f"  cv rmse {entry['cv']['rmse_mean']:.3f} ± {entry['cv']['rmse_std']:.3f} | "
              f"test rmse {entry['test']['rmse']:.3f} | phm08 {entry['test']['phm08_score']:.1f}")
        report[name] = entry

    # 5. Selection: lowest mean CV RMSE among models that convert reliably. The test set plays no part.
    selectable = {n: e for n, e in report.items() if e["selectable"]}
    if not selectable:
        raise SystemExit("no model converts to ONNX within tolerance; nothing to export")
    selected = min(selectable, key=lambda n: selectable[n]["cv"]["rmse_mean"])
    final = models[selected]["fitted"]
    print(f"selected: {selected}")

    # Export the selected model and confirm parity on every train and test row.
    onnx_model = convert(final, len(names))
    onnx_bytes = onnx_model.SerializeToString()
    (ARTIFACTS_DIR / "rul_model.onnx").write_bytes(onnx_bytes)
    joblib.dump(final, ARTIFACTS_DIR / "rul_model.joblib")  # scikit-learn reference for export_parity.py
    x_all32 = to_model_input(np.vstack([x, test_feats_all[names].to_numpy()]))
    final_diff = np.abs(onnx_predict(onnx_bytes, x_all32) - final.predict(x_all32))
    if final_diff.max() > PARITY_TOL:
        raise SystemExit(f"exported model fails parity: max diff {final_diff.max()}")
    sess = ort.InferenceSession(onnx_bytes, providers=["CPUExecutionProvider"])

    # feature_spec.json: everything the C# FeatureBuilder and OnnxRulPredictor need (step 2).
    spec_json = {
        "dataset": "NASA C-MAPSS FD003 (simulated turbofan)",
        "raw_columns": ["unit", "cycle", "setting1", "setting2", "setting3", *SENSOR_COLUMNS],
        "all_sensors": SENSOR_COLUMNS,
        "dropped_sensors": dropped,
        "dropped_sensors_rule": "sensor has exactly one distinct value in train_FD003.txt",
        "kept_sensors": kept,
        "operational_settings_used": False,
        "window": WINDOW,
        "window_rule": "trailing n = min(window, rows so far) rows of the same unit, ordered by cycle, current row included",
        "stats_per_sensor": list(STATS),
        "stat_definitions": {
            "last": "y[n-1]",
            "mean": "sum(y) / n",
            "std": "sqrt(sum((y - mean)^2) / n)  (population, ddof=0, two-pass; 0 when n=1; 0 when below noise_floor)",
            "slope": "sum((x - xbar)(y - mean)) / sum((x - xbar)^2), x = 0..n-1, xbar = (n-1)/2; 0 when n=1; 0 when |slope| below noise_floor",
        },
        "noise_floor": NOISE_FLOOR,
        "noise_floor_rule": "std and slope with |value| < noise_floor are set to exactly 0 (rounding noise of constant windows, ADR-0010)",
        "feature_count": len(names),
        "feature_names": names,
        "feature_order_rule": "for each kept sensor in s1..s21 order: last, mean, std, slope",
        "compute_dtype": "float64",
        "rul_cap": RUL_CAP,
        "target": "piecewise-linear RUL = min(cycles to failure, rul_cap)",
        "model": {
            "file": "rul_model.onnx",
            "type": selected,
            "input_name": ONNX_INPUT_NAME,
            "input_dtype": "float32",
            "input_shape": ["N", len(names)],
            "output_name": sess.get_outputs()[0].name,
            "output_dtype": "float32",
            "internal_compute": "input cast to double inside the graph; model evaluated in double; output cast to float32",
            "output_shape": ["N", 1],
            "postprocess": f"clamp output to [0, {RUL_CAP}]",
            "opset": TARGET_OPSET,
        },
        "parity_tolerance": PARITY_TOL,
    }
    (ARTIFACTS_DIR / "feature_spec.json").write_text(json.dumps(spec_json, indent=2) + "\n")

    # metrics.json: every number quoted in the README and ADRs comes from here.
    metrics = {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "step": "Step 1; retrained in step 2 with the std/slope noise floor (ADR-0010)",
        "dataset": {
            "name": "C-MAPSS FD003 (simulated turbofan)",
            "train_engines": int(train["unit"].nunique()),
            "train_rows": int(len(train)),
            "test_engines": int(test["unit"].nunique()),
            "test_rows": int(len(test)),
            "train_engine_cycles": {"min": int(train.groupby("unit")["cycle"].max().min()),
                                    "max": int(train.groupby("unit")["cycle"].max().max())},
            "test_engine_cycles": {"min": int(test.groupby("unit")["cycle"].max().min()),
                                   "max": int(test.groupby("unit")["cycle"].max().max())},
        },
        "target": {"type": "piecewise-linear", "cap": RUL_CAP},
        "features": {"window": WINDOW, "count": len(names), "noise_floor": NOISE_FLOOR,
                     "dropped_sensors": dropped, "kept_sensors": kept},
        "validation": {
            "scheme": f"GroupKFold(n_splits={N_SPLITS}) grouped by unit id on all training rows",
            "target": "capped RUL", "predictions": f"clamped to [0, {RUL_CAP}]",
        },
        "test_evaluation": {
            "rows": "last recorded cycle of each of the 100 test engines",
            "truth": "RUL_FD003.txt, uncapped (primary); *_vs_capped_truth uses min(truth, 125)",
            "rmse_scored_against": f"TRUE RUL from RUL_FD003.txt, NOT capped: test.rmse, test.phm08_score, test.mean_error. "
                                   f"Capped at {RUL_CAP}: test.rmse_vs_capped_truth, test.phm08_score_vs_capped_truth only",
            "predictions": f"clamped to [0, {RUL_CAP}]",
            "phm08_score": "sum(exp(-d/13)-1) for d<0, sum(exp(d/10)-1) for d>=0, d = predicted - true",
            "true_rul_max": float(y_test.max()),
            "engines_with_true_rul_over_cap": int((y_test > RUL_CAP).sum()),  # unreachable by a capped model
        },
        "models": report,
        "selected_model": selected,
        "selection_rule": f"lowest mean CV RMSE among models whose ONNX output matches scikit-learn within {PARITY_TOL:g}",
        "exported_model_parity": {
            "rows_checked": int(len(x_all32)),
            "max_abs_diff": float(final_diff.max()),
            "tolerance": PARITY_TOL,
        },
        "summary": honest_summary(report, selected),
        "environment": {
            "python": platform.python_version(),
            "platform": platform.platform(),
            "packages": {p: version(p) for p in
                         ["numpy", "pandas", "scikit-learn", "skl2onnx", "onnx", "onnxruntime", "matplotlib"]},
        },
    }
    (ARTIFACTS_DIR / "metrics.json").write_text(json.dumps(metrics, indent=2) + "\n")
    print(metrics["summary"])


def _params(estimator) -> dict:
    """JSON-safe hyperparameters for metrics.json (nested pipeline steps are flattened by name)."""
    out = {}
    for k, v in estimator.get_params(deep=True).items():
        if isinstance(v, (int, float, str, bool)) or v is None:
            out[k] = v
    return out


if __name__ == "__main__":
    sys.exit(main())
