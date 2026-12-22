"""Save the two step 1 figures to docs/img/. Run after train.py:  .venv/bin/python ml/plots.py

  rul_pred_vs_true.png   predicted vs true RUL at the last cycle of each of the 100 test engines
  rul_over_cycles.png    predicted vs true RUL across the history of 3 example test engines

Predictions come from the exported ml/artifacts/rul_model.onnx through onnxruntime (the deployed model,
not the in-memory scikit-learn object); quoted metrics are read from ml/artifacts/metrics.json.
"""
from __future__ import annotations

import json

import matplotlib

matplotlib.use("Agg")  # file output only, no display needed
import matplotlib.pyplot as plt
import numpy as np
import onnxruntime as ort

from data import ARTIFACTS_DIR, IMG_DIR, load_fd003, piecewise_rul, test_rul_per_row
from features import build_features
from scoring import clamp_rul

# Light-surface roles from the dataviz reference palette: one categorical hue (slot 1) for model
# predictions, neutral inks for truth/reference lines, recessive grid.
SURFACE = "#ffffff"
TEXT_PRIMARY = "#191919"
TEXT_SECONDARY = "#666666"
GRID = "#e6e6e6"
SERIES_1 = "#257de0"     # predicted RUL
REFERENCE = "#8c8c8c"    # true RUL / ideal line


def style_axes(ax) -> None:
    """Recessive axes: no top/right spines, light grid behind the data, secondary-ink tick labels."""
    ax.set_facecolor(SURFACE)
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)
    for side in ("left", "bottom"):
        ax.spines[side].set_color(GRID)
    ax.tick_params(colors=TEXT_SECONDARY, labelsize=9)
    ax.grid(True, color=GRID, linewidth=0.8)
    ax.set_axisbelow(True)


def predict(sess, input_name: str, x: np.ndarray) -> np.ndarray:
    """Deployed-model prediction: float32 in, raw output clamped to [0, cap] as the C# service will."""
    return clamp_rul(sess.run(None, {input_name: x.astype(np.float32)})[0].reshape(-1))


def main() -> None:
    IMG_DIR.mkdir(parents=True, exist_ok=True)
    spec = json.loads((ARTIFACTS_DIR / "feature_spec.json").read_text())
    metrics = json.loads((ARTIFACTS_DIR / "metrics.json").read_text())
    names, kept, cap = spec["feature_names"], spec["kept_sensors"], spec["rul_cap"]
    sess = ort.InferenceSession(str(ARTIFACTS_DIR / "rul_model.onnx"), providers=["CPUExecutionProvider"])
    input_name = spec["model"]["input_name"]

    _, test, true_rul = load_fd003()
    feats = build_features(test, kept)  # every cycle of every test engine
    feats["pred"] = predict(sess, input_name, feats[names].to_numpy())
    feats["true"] = test_rul_per_row(test, true_rul)  # rows align: both sorted by (unit, cycle)

    # ---- Figure 1: predicted vs true at each test engine's last cycle (the official evaluation point).
    last = feats.groupby("unit").tail(1)
    sel = metrics["selected_model"]
    tm = metrics["models"][sel]["test"]
    fig, ax = plt.subplots(figsize=(6.4, 6.0), dpi=150, facecolor=SURFACE)
    style_axes(ax)
    lim = max(last["true"].max(), cap) + 10
    ax.plot([0, lim], [0, lim], color=REFERENCE, linewidth=1.2, linestyle="--", zorder=1)
    # Label the diagonal in the empty band above the cap, clear of the data points.
    ax.text(cap - 14, cap + 3, "perfect prediction", color=TEXT_SECONDARY, fontsize=8.5, rotation=45, rotation_mode="anchor")
    ax.axhline(cap, color=REFERENCE, linewidth=1.0, linestyle=":", zorder=1)
    ax.text(3, cap + 2, f"prediction cap ({cap} cycles)", color=TEXT_SECONDARY, fontsize=8.5)
    ax.scatter(last["true"], last["pred"], s=42, color=SERIES_1, edgecolors=SURFACE, linewidths=1.2, zorder=3)
    ax.set_xlim(0, lim)
    ax.set_ylim(0, lim)
    ax.set_aspect("equal")
    ax.set_xlabel("True RUL (cycles, RUL_FD003.txt)", color=TEXT_PRIMARY, fontsize=10)
    ax.set_ylabel("Predicted RUL (cycles)", color=TEXT_PRIMARY, fontsize=10)
    ax.set_title("Predicted vs true RUL, 100 FD003 test engines", color=TEXT_PRIMARY, fontsize=11.5, loc="left", pad=22)
    ax.text(0, 1.015, f"{sel.replace('_', ' ')} · RMSE {tm['rmse']:.2f} · PHM08 score {tm['phm08_score']:.0f} · "
            "above the dashed line = late (riskier)", transform=ax.transAxes, color=TEXT_SECONDARY, fontsize=8.5)
    fig.tight_layout()
    fig.savefig(IMG_DIR / "rul_pred_vs_true.png", facecolor=SURFACE)
    plt.close(fig)

    # ---- Figure 2: RUL over cycles for 3 test engines that end close to failure (true end RUL <= 20),
    # picked deterministically as the shortest, median-length and longest of those engines.
    ends = last[last["true"] <= 20].sort_values("cycle")
    picks = [ends.iloc[0]["unit"], ends.iloc[len(ends) // 2]["unit"], ends.iloc[-1]["unit"]]
    fig, axes = plt.subplots(1, 3, figsize=(13.0, 4.2), dpi=150, sharey=True, facecolor=SURFACE)
    for ax, unit in zip(axes, picks):
        style_axes(ax)
        eng = feats[feats["unit"] == unit]
        ax.plot(eng["cycle"], piecewise_rul(eng["true"], cap), color=REFERENCE, linewidth=2, linestyle="--", zorder=2)
        ax.plot(eng["cycle"], eng["pred"], color=SERIES_1, linewidth=2, zorder=3)
        end = eng.iloc[-1]
        # Direct labels just right of each line's end (identity never relies on colour alone);
        # nudged apart vertically when the two end values are close.
        gap = 8 if end["pred"] >= end["true"] else -8
        ax.annotate(f"predicted {end['pred']:.0f}", (end["cycle"], end["pred"]), xytext=(6, gap),
                    textcoords="offset points", ha="left", va="center", color=TEXT_PRIMARY, fontsize=8.5)
        ax.annotate(f"true {end['true']:.0f}", (end["cycle"], piecewise_rul(end["true"], cap)), xytext=(6, -gap),
                    textcoords="offset points", ha="left", va="center", color=TEXT_SECONDARY, fontsize=8.5)
        ax.set_xlim(0, end["cycle"] * 1.28)  # room on the right for the end labels
        ax.set_title(f"Test engine {int(unit)} · {int(end['cycle'])} cycles", color=TEXT_PRIMARY, fontsize=10, loc="left")
        ax.set_xlabel("Cycle", color=TEXT_PRIMARY, fontsize=9.5)
        ax.set_ylim(0, cap + 15)
    axes[0].set_ylabel("RUL (cycles)", color=TEXT_PRIMARY, fontsize=9.5)
    handles = [plt.Line2D([], [], color=SERIES_1, linewidth=2, label="Predicted RUL (ONNX model)"),
               plt.Line2D([], [], color=REFERENCE, linewidth=2, linestyle="--", label=f"True RUL, capped at {cap}")]
    fig.legend(handles=handles, loc="upper right", ncol=2, frameon=False, fontsize=9, labelcolor=TEXT_PRIMARY)
    fig.suptitle("RUL across the history of three FD003 test engines", x=0.01, ha="left", color=TEXT_PRIMARY, fontsize=11.5)
    fig.tight_layout(rect=(0, 0, 1, 0.95))
    fig.savefig(IMG_DIR / "rul_over_cycles.png", facecolor=SURFACE)
    plt.close(fig)
    print(f"wrote {IMG_DIR / 'rul_pred_vs_true.png'} and {IMG_DIR / 'rul_over_cycles.png'} (engines {[int(u) for u in picks]})")


if __name__ == "__main__":
    main()
