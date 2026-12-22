"""Write the metrics table into ml/README.md from ml/artifacts/metrics.json (never typed by hand).

Run after train.py:  .venv/bin/python ml/report.py
Replaces everything between the <!-- metrics:start --> and <!-- metrics:end --> markers in ml/README.md.
"""
from __future__ import annotations

import json
import re

from data import ARTIFACTS_DIR, REPO_ROOT

README = REPO_ROOT / "ml" / "README.md"
START, END = "<!-- metrics:start -->", "<!-- metrics:end -->"
LABELS = {  # display names for the README
    "baseline_mean": "Baseline (mean training RUL)",
    "ridge": "Linear (StandardScaler + Ridge)",
    "hist_gradient_boosting": "HistGradientBoostingRegressor",
    "random_forest": "RandomForestRegressor",
}


def render(m: dict) -> str:
    """Markdown block: one row per model, the selected one in bold, then the honest summary."""
    lines = [
        f"_Generated from `ml/artifacts/metrics.json` ({m['generated_at']}); scikit-learn "
        f"{m['environment']['packages']['scikit-learn']}, skl2onnx {m['environment']['packages']['skl2onnx']}, "
        f"onnxruntime {m['environment']['packages']['onnxruntime']}._",
        "",
        f"| Model | CV RMSE (5-fold by engine, capped target) | Test RMSE (vs true RUL, uncapped) | Test PHM08 score (uncapped) "
        f"| Test mean error (uncapped) | Test RMSE vs truth capped at {m['target']['cap']} | ONNX max abs diff |",
        "|---|---|---|---|---|---|---|",
    ]
    for name, e in m["models"].items():
        label = LABELS.get(name, name)
        if name == m["selected_model"]:
            label = f"**{label} (selected)**"
        conv = e.get("onnx_conversion")
        onnx_cell = f"{conv['max_abs_diff']:.1e}" if conv and conv.get("converted") else "n/a (not exported)"
        t = e["test"]
        lines.append(
            f"| {label} | {e['cv']['rmse_mean']:.2f} ± {e['cv']['rmse_std']:.2f} | {t['rmse']:.2f} | "
            f"{t['phm08_score']:.1f} | {t['mean_error']:+.2f} | {t['rmse_vs_capped_truth']:.2f} | {onnx_cell} |"
        )
    te = m["test_evaluation"]
    lines += [
        "",
        f"Test set: last cycle of each of the {m['dataset']['test_engines']} test engines. **Test RMSE, PHM08 and mean error are "
        f"scored against the true RUL in `RUL_FD003.txt`, not capped**; only the last column caps the truth at {m['target']['cap']}. "
        f"{te['engines_with_true_rul_over_cap']} engines have a true RUL above the {m['target']['cap']}-cycle cap, "
        "which a capped model cannot reach. Predictions clamped to "
        f"[0, {m['target']['cap']}]. Mean error > 0 means late (over-estimates RUL). Lower is better for every column.",
        "",
        f"**Verdict:** {m['summary']}",
    ]
    return "\n".join(lines)


def main() -> None:
    m = json.loads((ARTIFACTS_DIR / "metrics.json").read_text())
    text = README.read_text()
    block = f"{START}\n{render(m)}\n{END}"
    new, n = re.subn(re.escape(START) + r".*?" + re.escape(END), lambda _: block, text, flags=re.S)
    if n != 1:
        raise SystemExit(f"expected one metrics block in {README}, found {n}")
    README.write_text(new)
    print(render(m))


if __name__ == "__main__":
    main()
