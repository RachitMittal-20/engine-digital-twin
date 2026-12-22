"""Loading NASA C-MAPSS FD003 (simulated turbofan run-to-failure data) and building the RUL target.

Used by train.py, export_parity.py and plots.py. The C# CmapssLoader (step 2) mirrors load_cmapss().
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

# Repo root, resolved from this file so scripts can be run from any working directory.
REPO_ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = REPO_ROOT / "data" / "raw"
ARTIFACTS_DIR = REPO_ROOT / "ml" / "artifacts"
IMG_DIR = REPO_ROOT / "docs" / "img"

# Column layout of every C-MAPSS text file (26 space-separated numbers, no header), per data/raw/readme.txt.
SETTING_COLUMNS = ["setting1", "setting2", "setting3"]
SENSOR_COLUMNS = [f"s{i}" for i in range(1, 22)]
COLUMNS = ["unit", "cycle", *SETTING_COLUMNS, *SENSOR_COLUMNS]

# Piecewise-linear RUL cap in cycles (ADR-0005). Also written to feature_spec.json for the C# clamp.
RUL_CAP = 125


def load_cmapss(path: Path) -> pd.DataFrame:
    """Read one C-MAPSS file into a DataFrame sorted by (unit, cycle).

    The files end each line with trailing spaces, which the whitespace separator absorbs.
    unit and cycle become int64; settings and sensors stay float64.
    """
    df = pd.read_csv(path, sep=r"\s+", header=None, names=COLUMNS)  # 26 columns, see COLUMNS
    df["unit"] = df["unit"].astype(np.int64)
    df["cycle"] = df["cycle"].astype(np.int64)
    return df.sort_values(["unit", "cycle"], kind="stable").reset_index(drop=True)


def load_fd003(raw_dir: Path = RAW_DIR) -> tuple[pd.DataFrame, pd.DataFrame, pd.Series]:
    """Return (train, test, true_rul) for FD003.

    true_rul is indexed by test unit id (1..100): line i of RUL_FD003.txt is the true RUL
    after the LAST recorded cycle of test unit i.
    """
    train = load_cmapss(raw_dir / "train_FD003.txt")
    test = load_cmapss(raw_dir / "test_FD003.txt")
    rul = pd.read_csv(raw_dir / "RUL_FD003.txt", sep=r"\s+", header=None)[0].astype(float)
    rul.index = pd.RangeIndex(1, len(rul) + 1, name="unit")  # unit ids are 1-based and in file order
    return train, test, rul


def piecewise_rul(cycles_to_failure: np.ndarray | pd.Series, cap: int = RUL_CAP) -> np.ndarray:
    """Piecewise-linear RUL target: min(cycles_to_failure, cap). See ADR-0005."""
    return np.minimum(np.asarray(cycles_to_failure, dtype=float), float(cap))


def train_targets(train: pd.DataFrame, cap: int = RUL_CAP) -> np.ndarray:
    """Capped RUL for every training row: min(last_cycle_of_unit - cycle, cap).

    Training engines run to failure, so the last recorded cycle is the failure cycle (RUL 0).
    """
    last_cycle = train.groupby("unit")["cycle"].transform("max")
    return piecewise_rul(last_cycle - train["cycle"], cap)


def test_rul_per_row(test: pd.DataFrame, true_rul: pd.Series) -> np.ndarray:
    """Uncapped true RUL for every test row: RUL_at_end(unit) + (last_cycle(unit) - cycle).

    Used by plots.py to draw the true RUL curve across a test engine's whole history.
    """
    last_cycle = test.groupby("unit")["cycle"].transform("max")
    return test["unit"].map(true_rul).to_numpy(dtype=float) + (last_cycle - test["cycle"]).to_numpy(dtype=float)
