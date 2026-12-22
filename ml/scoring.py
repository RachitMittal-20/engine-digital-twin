"""Evaluation metrics for RUL predictions. Used by train.py (CV and test metrics) and plots.py (labels)."""
from __future__ import annotations

import numpy as np

from data import RUL_CAP


def clamp_rul(pred: np.ndarray, cap: float = RUL_CAP) -> np.ndarray:
    """Clamp predictions to [0, cap], as the C# OnnxRulPredictor does (step 2). All reported metrics use this."""
    return np.clip(np.asarray(pred, dtype=float), 0.0, float(cap))


def rmse(y_true: np.ndarray, y_pred: np.ndarray) -> float:
    """Root mean squared error in cycles."""
    d = np.asarray(y_pred, dtype=float) - np.asarray(y_true, dtype=float)
    return float(np.sqrt(np.mean(d * d)))


def phm08_score(y_true: np.ndarray, y_pred: np.ndarray) -> float:
    """PHM08 data-challenge asymmetric score (Saxena et al. 2008; also Eq. 1 in Babu et al. 2016).

    d = predicted - true.  S = sum( exp(-d/13) - 1 ) for d < 0 (early)
                             + sum( exp( d/10) - 1 ) for d >= 0 (late).
    Late predictions are penalised harder than early ones. Lower is better; 0 is perfect.
    """
    d = np.asarray(y_pred, dtype=float) - np.asarray(y_true, dtype=float)
    return float(np.sum(np.where(d < 0, np.exp(-d / 13.0) - 1.0, np.exp(d / 10.0) - 1.0)))


def mean_error(y_true: np.ndarray, y_pred: np.ndarray) -> float:
    """Mean of (predicted - true): positive means the model is late (over-estimates RUL) on average."""
    return float(np.mean(np.asarray(y_pred, dtype=float) - np.asarray(y_true, dtype=float)))
