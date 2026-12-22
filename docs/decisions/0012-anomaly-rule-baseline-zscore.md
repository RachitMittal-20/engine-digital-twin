# ADR-0012: Anomalies: per-engine baseline z-score, 3 cycles to raise, 3 to clear

- **Date:** 2026-12-22
- **Status:** Accepted

## Context
The live feed (step 4) must report anomaly events: which sensor, which component, at which cycle, and how far out of range (z). These events lower engine health (ADR-0013), feed the maintenance reason text (ADR-0014) and pre-answer troubleshooting steps (step 5).

Constraints:
- **Pure and streaming.** The logic lives in `EngineTwin.Core`: pure, unit-tested, and updated one cycle per engine per tick.
- **Explainable.** A technician must be able to understand an alarm.
- **No labels.** C-MAPSS has no anomaly labels and does not label when degradation starts. It only says every trajectory starts in normal operation (`data/raw/readme.txt`).
- **Unit-to-unit variation.** Each engine starts with different, unknown initial wear and manufacturing variation (same readme).
- **Time box.** This is one part of one day's plan.

## Options considered
| Option | For | Against |
|---|---|---|
| A. Per-engine baseline z-score, per sensor, with persistence: \|z\| ≥ 3 for 3 consecutive cycles raises one event; 3 in-range cycles clear it | Each engine compared with its own healthy start, so initial-wear offsets cancel. Every event names one sensor, so it maps to a component directly. Streams in O(sensors) per cycle with no model. Explainable in one sentence | Univariate, so it misses faults visible only in sensor combinations. Assumes the first 20 cycles are healthy |
| B. Isolation forest on the sensor vector (scikit-learn, exported to ONNX) | Multivariate; a standard unsupervised detector | Scores a whole row, not a sensor, so it gives no sensor or component per event without an extra attribution step. A second exported model needs its own parity contract like ADR-0009. Its `contamination` setting must be chosen without labels. Fitted on the fleet, it learns fleet-wide spread rather than each engine's own baseline. Does not fit the time box |
| C. Fleet-wide z-score: one baseline for all engines | One set of statistics | Unit-to-unit offsets widen the spread, so it is less sensitive, and engines that start high sit near the threshold from cycle 1 |
| D. CUSUM or EWMA control charts | Better at detecting small persistent shifts | Two extra parameters each (k and h; λ and L) to choose without labels. "Cumulative sum exceeded h" is harder to explain to a technician than "3 sigma for 3 cycles". Kept as the revisit candidate |
| E. Single-cycle \|z\| ≥ 3 (no persistence) | Earliest alarm | Measured below: about 20× more alarms while the engine is still healthy |
| F. Mahalanobis distance over all 16 sensors | Multivariate; accounts for correlation | A 16×16 covariance from 20 cycles is close to singular. No per-sensor attribution |

## Decision
**Option A.**

**Baseline (`BaselineProfile`).**
- Window: the first **20** cycles of each engine.
- Statistics: the mean and the **sample** std (n − 1) of each mapped sensor. The baseline estimates noise, so the unbiased estimator is right. It is not a model feature, so it need not match `features.py`.
- Floor: `effective std = max(std, resolution)`, where `resolution` is the sensor's recording step from `components.json`: 0.01 for most sensors, 0.0001 for s15 and s21, 1 for s17.
- Short histories: the baseline is only built once 20 cycles exist. All FD003 test trajectories have at least 38 (`metrics.json` → `dataset.test_engine_cycles.min`).

**Rule (`AnomalyDetector`, `AnomalyTracker`).** Settings are in `AnomalyOptions`: `ZThreshold` 3.0, `ConsecutiveCycles` 3, `ClearCycles` 3.
1. Each cycle after the baseline, compute z = (reading − mean) / effective std.
2. **Out of range** means \|z\| ≥ 3, with ≥ inclusive, so exactly 3.0 counts. The test is on absolute z, so a sensor alternating +4, −4, +4 also counts.
3. Three out-of-range cycles in a row raise **one** event, on the third cycle. The event records the start cycle of the run and the signed z at the cycle that confirmed it.
4. The anomaly stays active, with no repeat events, until 3 in-range cycles in a row clear it. A later run raises a new event.

Batch (`Scan`) and streaming (`CreateTracker`) give identical results, and a test checks this.

**Measured** (`docs/performance.md`, `HealthCalibrationTests`):

| Rule | Train: events while true RUL > 125 | Train: first-event true RUL, median | Test: events while true RUL > 125 | Test: first-event true RUL, median |
|---|---|---|---|---|
| 1 consecutive | 2,746 (16.96 per 1,000 sensor-cycles) | 185.5 | 2,632 (17.48) | 187.0 |
| 2 consecutive | 392 (2.42) | 117.5 | 376 (2.50) | 144.5 |
| **3 consecutive (chosen)** | **134 (0.83)** | **94.5** | **135 (0.90)** | **113.5** |
| 5 consecutive | 57 (0.35) | 85.0 | 60 (0.40) | 105.0 |

With the chosen rule:
- Every train engine is flagged before it fails: 0 of 100 are never flagged.
- Train first-event true RUL has p10 = 50 cycles, so 9 in 10 engines get at least 50 cycles of warning.
- 34 of 100 test engines are never flagged. This is expected: test trajectories stop before failure, many of them early.

**The floor is needed** (train baselines):
- s10 epr: std below its resolution in 100 of 100 engines, and constant in 98.
- s6 P15: below resolution in 100, constant in 41.
- s17 htBleed: below resolution in 70.

Without the floor, the first 0.01 step on s10 would give an infinite z.

## Why this is the best choice here
- **Fits the events we must produce.** One event = one sensor, which maps straight to a component through ADR-0011's map. B and F would need an extra attribution step to say which sensor alarmed.
- **The 3-cycle persistence is the knee of the trade-off.** Going from 1 to 3 cuts healthy-phase alarms about 20× (16.96 → 0.83 per 1,000 sensor-cycles on train). It still leaves a median of 94.5 cycles of warning on train and 113.5 on test. Going to 5 halves the alarms again but takes 9.5 cycles of median warning off train.
- **The per-engine baseline uses the one guarantee the dataset gives:** each engine starts healthy. It removes the initial-wear offset that would blur a fleet-wide baseline (C).
- **No new model.** No second ONNX file, no second parity contract, nothing to tune without labels. That fits the time box, and it keeps Core pure.
- **Floor from the data's own resolution.** It is not a tuned epsilon. A reading one recording step off a perfectly constant baseline gives z = 1, well under the threshold.

## Trade-offs we accept
- **Alarms while still "healthy".** With the default rule, 32 of 100 train engines and 30 of 100 test engines raise at least one event while true RUL > 125. C-MAPSS does not label degradation onset, and long-lived engines may degrade slowly well before RUL 125. So these counts are an **upper bound** on false alarms, not a measured false-alarm rate.
- **Univariate.** A fault that shifts several sensors by 2σ each, and none by 3σ, raises nothing. Component drift (ADR-0013) still shows it.
- **Assumes a healthy start.** If an engine started already degraded, its baseline would hide that.
- **Coarse sensors are less sensitive.** s10, s6 and s17 are recorded in coarse steps, so the floor makes them less sensitive than the finely recorded sensors.

## How we would revisit it
- If the panel or users want earlier, quieter detection of slow drifts, try EWMA or CUSUM (D) on the same per-engine baseline and compare with the table above.
- If multivariate faults matter (for example on FD004), add a Mahalanobis or isolation-forest score as a second, engine-level signal. Keep the per-sensor events for attribution.
- If a dataset labels degradation onset, measure the real false-alarm and detection rates and re-tune the threshold and persistence against them.
