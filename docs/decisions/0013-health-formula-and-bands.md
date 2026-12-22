# ADR-0013: Health scores: RUL-driven engine health, drift-driven component health, bands 70/40

- **Date:** 2026-12-22
- **Status:** Accepted
- **Note (ADR-0015):** "worst component" now means worst root-cause component (Fan or HPC), and the planner margin is 30, so "service at RUL − 20" below reads "RUL − 30". The formulas and bands are unchanged.

## Context
The dashboard needs one 0–100 health number and a status band (Healthy, Watch, Critical) per engine, and one per component for the 3D glow.

The inputs are:
- the model's predicted RUL, clamped to [0, 125], where the cap means "no visible degradation yet" (ADR-0005);
- the active anomalies (ADR-0012);
- each sensor's drift from the engine's baseline.

The model predicts engine RUL only, not per-component life. The component map is a heuristic (ADR-0011). Each score must be explainable in one sentence on a tooltip.

## Options considered
**Engine health**

| Option | For | Against |
|---|---|---|
| A. 100 × RUL / cap, minus 5 points per sensor with an active anomaly, at most 20; clamped to [0, 100] | RUL stays the main driver: at least 80 of the 100 points. Live anomalies still register between model updates. Linear, so "health 40 = 50 cycles left" | The penalty constants are judgement, not fitted |
| B. 100 × RUL / cap only | Simplest | Ignores live anomaly evidence. The model sees a 30-cycle window (ADR-0006), so it can lag a sudden shift |
| C. Blend of RUL score and mean component score, e.g. 0.7 / 0.3 | Uses everything | Double-counts: the model already sees the same sensors. Lets the heuristic map's errors leak into engine health, e.g. the Combustor knock-on effect in ADR-0011 |
| D. min(RUL score, worst component score) | Conservative | One heuristic component could override the model and turn the engine Critical |
| E. Non-linear transform of RUL (logistic, exponential) | Could stress the last cycles | No evidence for any particular curve. Harder to explain than linear |

**Component health**

| Option | For | Against |
|---|---|---|
| F. Weighted mean of \|smoothed z\| over the component's sensors (weights from ADR-0011), with z from a 5-cycle mean. Score 100 at drift ≤ 1σ, falling linearly to 0 at 6σ | One number in "baseline standard deviations", the same unit as the anomaly rule. Smoothing stops the 3D colours flickering | Not a remaining life. Linear scale constants chosen by calibration |
| G. Maximum \|z\| over the component's sensors | Sensitive | One noisy sensor dominates |
| H. Single-cycle z, no smoothing | Most current | Flickers: one noisy cycle repaints the twin |
| I. Per-component RUL | What a user might expect | The model does not predict it, and FD003 has no per-component labels to train it |

## Decision
**A for engines, F for components.** Every constant lives in `HealthOptions`.

**Engine health**
```
engine health = clamp(100 × clamp(RUL, 0, 125) / 125 − min(5 × active anomalous sensors, 20), 0, 100)
```
- Sensors are counted once each, however many events they have.

**Component health**
```
drift  = Σ w·|z_k| / Σ w,  where z_k = (mean of last 5 readings − baseline mean) / baseline effective std
health = 100 × clamp(1 − (drift − 1) / (6 − 1), 0, 1)
```
- So 70 ↔ drift 2.5σ, 40 ↔ 4σ, and 0 at 6σ or more.

**Bands** (one rule for engines and components)
- Healthy if score ≥ 70; Watch if 40 ≤ score < 70; Critical if score < 40.
- The band uses the unrounded score: 69.99 is Watch and 39.99 is Critical, even if the UI shows "70" and "40".
- In RUL terms, with no anomalies:
  - Healthy ⇔ RUL ≥ 87.5
  - Watch ⇔ 50 ≤ RUL < 87.5
  - Critical ⇔ RUL < 50

## Why this is the best choice here
- **The model stays in charge of engine health.** It is the only component with a measured error: test RMSE 15.63 (`ml/artifacts/metrics.json`). Anomalies can shift health by at most 20 points, which equals 25 cycles of RUL. That is enough to move an engine across a band when live sensors disagree with the window-based prediction, and not enough to override the model.
- **The bands mean something in time.** Critical (RUL < 50) means planned service at RUL − 20 (ADR-0014) is less than 30 cycles, or 5 days, away. Watch is the 5–11-day horizon. Above that the engine is Healthy.
- **The component scale tracks true remaining life** (`docs/performance.md`, `HealthCalibrationTests`, defaults). Median worst-component score by true RUL:

  | True RUL | Train | Test (held out) |
  |---|---|---|
  | > 125 | 100.0 | 100.0 |
  | 88–125 | 86.5 | 88.2 |
  | 50–87 | 50.3 | 45.6 |
  | 11–49 | 0.0 | 0.0 |

  So the component glow changes band in roughly the same RUL ranges where engine health does (87.5 and 50). The 3D twin and the KPI cards tell one story.
- **While still healthy (true RUL > 125), the worst component is Healthy in 89.5% of train cycles and 91.5% of test cycles.** Starting the scale at 1σ, not 0, is what keeps normal scatter at 100.
- **No double counting.** C and D would feed heuristic component scores back into the engine score.

## Trade-offs we accept
- **The scale constants are calibrated, not fitted.** The 5-point and 20-point penalty, and the 1σ and 6σ drift scale, were chosen by looking at train only. The test-set rows are the check, and they hold.
- **A component score is a drift indicator, not a life.** The UI must say so, beside the ADR-0011 disclaimer.
- **Components can look worse than they are.** The worst component is Critical in 3.5% of train cycles (2.5% of test) while true RUL > 125. That happens mostly on long-lived engines, which may already be degrading slowly.
- **The cap hides early life.** At RUL 125 an engine scores 100 even if it truly has 300 cycles left. That is a property of the target (ADR-0005), not a measured lifetime.

## How we would revisit it
- If users find engines crossing bands on anomalies alone confusing, lower `MaxAnomalyPenalty`. If they find the dashboard too slow to react, raise it.
- If a later model gives prediction intervals, show the interval instead of the anomaly penalty.
- If ADR-0011's map changes (for example, Combustor taken out of the ranking), re-run `HealthCalibrationTests` and update the table above.
