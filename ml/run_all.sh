#!/usr/bin/env bash
# Runs the whole step 1 ML pipeline end to end from a clean checkout (data must be in data/raw/).
# Usage, from anywhere:  ml/run_all.sh
set -euo pipefail

cd "$(dirname "$0")/.."                       # repo root
if [ ! -x .venv/bin/python ]; then            # first run: create the venv and install pinned packages
  python3 -m venv .venv
  .venv/bin/pip install --quiet -r ml/requirements.txt
fi
PY=.venv/bin/python

$PY ml/train.py                # features, CV, test metrics, ONNX export, feature_spec.json, metrics.json
$PY ml/export_parity.py        # parity_samples.json for the C# tests
$PY ml/plots.py                # docs/img/*.png
$PY ml/report.py               # metrics table in ml/README.md
$PY -m pytest ml/tests -q      # feature definitions and parity-file self-consistency
