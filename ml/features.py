"""Feature engineering for the RUL model. THE single source of truth for features.

build_features() is the ONE function that turns raw sensor history into model inputs. It is used by
  - train.py          (training rows, cross-validation and test-set evaluation)
  - export_parity.py  (the feature vectors written to ml/artifacts/parity_samples.json)
  - plots.py          (predictions over each example engine's history)
The C# FeatureBuilder (server/src/EngineTwin.Core/Features/FeatureBuilder.cs) reproduces it; the parity test
holds both sides to 1e-4. Decisions behind the feature set: ADR-0006, amended by ADR-0010 (noise floor).
"""
from __future__ import annotations

from collections.abc import Sequence

import numpy as np
import pandas as pd

from data import SENSOR_COLUMNS

# Trailing window length in cycles (ADR-0006). Written to feature_spec.json as "window".
WINDOW = 30

# Per-sensor statistics, in the order they appear in the feature vector (see feature_names()).
STATS = ("last", "mean", "std", "slope")

# std and slope with an absolute value below this are set to exactly 0 (ADR-0010). Written to
# feature_spec.json as "noise_floor"; the C# FeatureBuilder reads it from there.
# Why: on a window where a sensor is constant, the true std and slope are 0, but float64 arithmetic
# leaves rounding noise of about 1e-16 to 1e-14 whose exact value depends on summation order
# (numpy's pairwise sums vs a plain loop). The first model learned 144 tree splits inside that noise.
# Why 1e-9: C-MAPSS sensors are recorded to at most 4 decimals (resolution 1e-4), so the smallest
# real non-zero std in a 30-row window is about 1.8e-5 and the smallest real non-zero slope is about
# 2.2e-8 (= 0.5e-4 / 2247.5); 1e-9 sits well below both and far above the rounding noise.
NOISE_FLOOR = 1e-9


def detect_constant_sensors(train: pd.DataFrame) -> list[str]:
    """Return the sensors with exactly one distinct value across the whole training set.

    These carry no information and are dropped. Detected from data, never hard-coded; the result is
    recorded in feature_spec.json ("dropped_sensors") so the C# side drops the same ones.
    """
    return [s for s in SENSOR_COLUMNS if train[s].nunique(dropna=False) == 1]


def feature_names(kept_sensors: Sequence[str]) -> list[str]:
    """Feature order of the model input: for each kept sensor (in s1..s21 order), last, mean, std, slope.

    Example: ["s2_last", "s2_mean", "s2_std", "s2_slope", "s3_last", ...]. Written to
    feature_spec.json ("feature_names"); the ONNX input columns follow exactly this order.
    """
    return [f"{s}_{stat}" for s in kept_sensors for stat in STATS]


def build_features(history: pd.DataFrame, kept_sensors: Sequence[str], window: int = WINDOW) -> pd.DataFrame:
    """Build one feature vector for EVERY row of `history` (one or more engines).

    Input
        history: rows with at least "unit", "cycle" and the kept sensor columns. Rows are grouped by
        unit and ordered by cycle inside each unit. A row's features use only that row and the rows
        BEFORE it in the same unit (no look-ahead), so the last row of a truncated history gives
        exactly what a live system knows at that cycle.

    Window
        For the row at position t (0-based) in its unit, the window is the trailing block of rows
        max(0, t - window + 1) .. t, so it holds n = min(window, t + 1) rows. The window counts ROWS,
        not cycle numbers; C-MAPSS cycles are contiguous from 1, so the two agree for this data.
        With fewer than `window` rows available, the available rows are used.

    Features, per kept sensor s, with y_0..y_{n-1} the window values oldest -> newest
    (all computed in float64):
        s_last  = y_{n-1}
                  The sensor value at the current cycle.
        s_mean  = (1/n) * sum_i y_i
                  Arithmetic mean of the window.
        s_std   = sqrt( (1/n) * sum_i (y_i - s_mean)^2 )
                  POPULATION standard deviation (ddof = 0), two-pass: mean first, then squared
                  deviations. Equals 0 when n = 1.
        s_slope = sum_i (x_i - x_bar) * (y_i - s_mean) / sum_i (x_i - x_bar)^2,
                  with x_i = i (0, 1, ..., n-1) and x_bar = (n - 1) / 2.
                  Least-squares slope of the window against its position, in sensor units per cycle.
                  Defined as 0 when n = 1 (the denominator is 0).
        Noise floor (ADR-0010): s_std and s_slope with |value| < NOISE_FLOOR (1e-9) are set to exactly 0,
                  so a constant window gives exactly 0 whatever the summation order.

    Output
        DataFrame with columns ["unit", "cycle", *feature_names(kept_sensors)], one row per input
        row, in input (unit, cycle) order, index reset. Feature dtype float64; the ONNX boundary
        casts to float32.

    Raises
        ValueError if history is empty, a kept sensor column is missing, or cycles are not strictly
        increasing within a unit.
    """
    if history.empty:
        raise ValueError("history is empty: at least one cycle is needed to build features")
    missing = [s for s in kept_sensors if s not in history.columns]
    if missing:
        raise ValueError(f"history is missing sensor columns: {missing}")
    if window < 1:
        raise ValueError("window must be >= 1")

    names = feature_names(kept_sensors)
    ordered = history.sort_values(["unit", "cycle"], kind="stable")  # group rows per engine, oldest first
    blocks: list[pd.DataFrame] = []

    for unit, engine in ordered.groupby("unit", sort=True):  # one engine at a time: windows never cross units
        cycles = engine["cycle"].to_numpy()
        if np.any(np.diff(cycles) <= 0):
            raise ValueError(f"cycles of unit {unit} are not strictly increasing")
        values = engine[list(kept_sensors)].to_numpy(dtype=np.float64)  # shape (T, S)
        out = np.empty((len(engine), len(names)), dtype=np.float64)

        for t in range(len(engine)):  # each row sees only its own trailing window
            win = values[max(0, t - window + 1) : t + 1]  # shape (n, S), oldest -> newest
            n = win.shape[0]
            last = win[-1]                                   # s_last
            mean = win.sum(axis=0) / n                       # s_mean
            dev = win - mean                                 # deviations used by std and slope
            std = np.sqrt((dev * dev).sum(axis=0) / n)       # s_std, population (ddof = 0)
            if n > 1:
                x = np.arange(n, dtype=np.float64) - (n - 1) / 2.0  # centred positions x_i - x_bar
                slope = (x @ dev) / (x @ x)                  # s_slope, least squares
            else:
                slope = np.zeros_like(mean)                  # single point: slope defined as 0
            std = np.where(np.abs(std) < NOISE_FLOOR, 0.0, std)        # noise floor (ADR-0010)
            slope = np.where(np.abs(slope) < NOISE_FLOOR, 0.0, slope)  # noise floor (ADR-0010)
            # Interleave per sensor: [last, mean, std, slope] for s_a, then s_b, ... (matches feature_names)
            out[t] = np.stack([last, mean, std, slope], axis=1).reshape(-1)

        block = pd.DataFrame(out, columns=names)
        block.insert(0, "cycle", cycles)
        block.insert(0, "unit", unit)
        blocks.append(block)

    return pd.concat(blocks, ignore_index=True)
