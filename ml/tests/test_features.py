"""Unit tests for features.build_features and the metrics. Run: .venv/bin/python -m pytest ml/tests -q

These pin down the exact definitions the C# FeatureBuilder (step 2) must mirror: window edges, ddof=0 std,
slope against 0..n-1, n=1 behaviour, the 1e-9 noise floor (ADR-0010), feature order and no look-ahead.
"""
from __future__ import annotations

import json

import numpy as np
import pandas as pd
import pytest

from data import ARTIFACTS_DIR, SENSOR_COLUMNS
from features import NOISE_FLOOR, WINDOW, build_features, detect_constant_sensors, feature_names
from scoring import phm08_score, rmse


def engine(unit: int, values: dict[str, np.ndarray]) -> pd.DataFrame:
    """A synthetic engine: cycles 1..T with the given sensor columns."""
    n = len(next(iter(values.values())))
    return pd.DataFrame({"unit": unit, "cycle": np.arange(1, n + 1), **values})


def test_feature_order_is_sensor_major():
    assert feature_names(["s2", "s3"]) == [
        "s2_last", "s2_mean", "s2_std", "s2_slope", "s3_last", "s3_mean", "s3_std", "s3_slope",
    ]


def test_single_cycle_has_zero_std_and_slope():
    row = build_features(engine(1, {"s2": np.array([642.5])}), ["s2"]).iloc[0]
    assert (row["s2_last"], row["s2_mean"], row["s2_std"], row["s2_slope"]) == (642.5, 642.5, 0.0, 0.0)


def test_linear_ramp_gives_exact_slope_and_population_std():
    y = 2.0 * np.arange(1, 51) + 5.0  # slope 2 per cycle
    f = build_features(engine(1, {"s2": y}), ["s2"])
    assert np.allclose(f["s2_slope"].iloc[1:], 2.0, atol=1e-12)
    full = f.iloc[-1]  # full window: last 30 values
    assert full["s2_mean"] == pytest.approx(y[-WINDOW:].mean(), abs=1e-12)
    assert full["s2_std"] == pytest.approx(y[-WINDOW:].std(ddof=0), abs=1e-12)  # population std


def test_partial_window_uses_available_cycles():
    y = np.array([1.0, 4.0, 2.0, 8.0])
    row = build_features(engine(1, {"s2": y}), ["s2"]).iloc[-1]
    x = np.arange(4) - 1.5
    assert row["s2_mean"] == pytest.approx(3.75)
    assert row["s2_std"] == pytest.approx(np.sqrt(np.mean((y - 3.75) ** 2)))
    assert row["s2_slope"] == pytest.approx((x @ (y - 3.75)) / (x @ x))


def test_window_drops_rows_older_than_30():
    rng = np.random.default_rng(0)
    y = rng.normal(size=60)
    full = build_features(engine(1, {"s2": y}), ["s2"]).iloc[-1]
    tail = build_features(engine(1, {"s2": y[-WINDOW:]}), ["s2"]).iloc[-1]  # only the last 30 cycles
    for stat in ("last", "mean", "std", "slope"):
        assert full[f"s2_{stat}"] == pytest.approx(tail[f"s2_{stat}"], abs=1e-12)


def test_no_look_ahead_and_no_cross_unit_leakage():
    rng = np.random.default_rng(1)
    a = engine(1, {"s2": rng.normal(size=40)})
    b = engine(2, {"s2": rng.normal(size=40) + 100.0})
    both = build_features(pd.concat([b, a]), ["s2"])  # input order must not matter
    alone = build_features(a.iloc[:25], ["s2"]).iloc[-1]  # unit 1 truncated at cycle 25
    row = both[(both["unit"] == 1) & (both["cycle"] == 25)].iloc[0]
    assert np.allclose(row[feature_names(["s2"])].to_numpy(dtype=float), alone[feature_names(["s2"])].to_numpy(dtype=float))
    assert both.iloc[0]["unit"] == 1  # output sorted by unit


def test_constant_window_gives_exactly_zero_std_and_slope():
    # ADR-0010: 1589.73 is not exact in binary, so without the floor std and slope come out as ~1e-13 rounding noise.
    y = np.concatenate([np.linspace(1580.0, 1589.0, 20), np.full(40, 1589.73)])
    row = build_features(engine(1, {"s2": y}), ["s2"]).iloc[-1]  # last 30 rows are all 1589.73
    assert row["s2_std"] == 0.0 and row["s2_slope"] == 0.0


def test_noise_floor_keeps_real_small_values():
    # Smallest real slope C-MAPSS resolution allows is about 2.2e-8; 1e-8 per cycle must survive the 1e-9 floor.
    y = 1e-8 * np.arange(30) + 5.0
    row = build_features(engine(1, {"s2": y}), ["s2"]).iloc[-1]
    assert row["s2_slope"] == pytest.approx(1e-8, rel=1e-4)
    assert row["s2_std"] > NOISE_FLOOR


def test_bad_input_is_rejected():
    with pytest.raises(ValueError, match="empty"):
        build_features(pd.DataFrame(columns=["unit", "cycle", "s2"]), ["s2"])
    with pytest.raises(ValueError, match="strictly increasing"):
        build_features(pd.DataFrame({"unit": [1, 1], "cycle": [2, 2], "s2": [0.0, 1.0]}), ["s2"])
    with pytest.raises(ValueError, match="missing"):
        build_features(engine(1, {"s2": np.ones(3)}), ["s3"])


def test_constant_sensor_detection():
    df = pd.DataFrame({s: [1.0, 1.0, 1.0] for s in SENSOR_COLUMNS})
    df["s2"] = [1.0, 2.0, 3.0]
    assert detect_constant_sensors(df) == [s for s in SENSOR_COLUMNS if s != "s2"]


def test_metrics_reference_values():
    assert rmse(np.array([0.0, 0.0]), np.array([3.0, 4.0])) == pytest.approx(np.sqrt(12.5))
    # d = -13 -> e^1 - 1 ; d = +10 -> e^1 - 1
    assert phm08_score(np.array([20.0, 0.0]), np.array([7.0, 10.0])) == pytest.approx(2 * (np.e - 1))


@pytest.mark.skipif(not (ARTIFACTS_DIR / "parity_samples.json").exists(), reason="run train.py and export_parity.py first")
def test_parity_samples_rebuild_from_history():
    """The parity file is self-consistent: features rebuilt from each stored history match the stored vector."""
    data = json.loads((ARTIFACTS_DIR / "parity_samples.json").read_text())
    spec = json.loads((ARTIFACTS_DIR / "feature_spec.json").read_text())
    for s in data["samples"]:
        hist = pd.DataFrame(s["history"]["sensors"], columns=data["sensor_columns"])
        hist.insert(0, "cycle", s["history"]["cycles"])
        hist.insert(0, "unit", s["unit"])
        got = build_features(hist, spec["kept_sensors"])[spec["feature_names"]].to_numpy()[-1]
        assert np.allclose(got, s["features"], atol=1e-12, rtol=0)
