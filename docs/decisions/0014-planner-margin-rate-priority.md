# ADR-0014: Maintenance planner: 20-cycle safety margin, 6 cycles per day, priority then due-date ranking

- **Date:** 2026-12-22
- **Status:** Superseded by ADR-0015 (in part: the default margin is now 30, not 20. The rate, the priority windows and the ranking stand)

## Context
The JD asks for maintenance scheduling. From each engine's assessment (ADR-0013), the planner must produce a ranked schedule. Each line gives the engine, the recommended service cycle, the recommended date, a priority and a short reason such as "HPC drift + RUL 34".

Constraints:
- **RUL is a point estimate, not a guarantee.** Test RMSE is 15.63 cycles, and the mean error is **+2.07**: on average the model predicts **later** than the truth, which is the dangerous direction (`ml/artifacts/metrics.json`).
- **The model gives no prediction interval.**
- **No calendar time in C-MAPSS.** It counts cycles only.
- **Core reads no clock.** "Now" is passed in.

## Options considered
**Safety margin** (service at RUL − margin)

| Option | For | Against |
|---|---|---|
| 0 | Uses all predicted life | Measured: service would fall after the true failure for 61.0% of test engines at their last cycle |
| 16 (≈ 1 × test RMSE) | Tied to the model's error | 17.0% late at the last cycle; 12.7% of cycles with true RUL ≤ 60 |
| **20 (chosen)** | Round, ≈ 1.3 × RMSE; the value set in the build plan | 10.0% late at the last cycle; 10.3% of cycles with true RUL ≤ 60 |
| 30 (≈ 2 × RMSE) | Safer: 6.0% late in both | 10 more cycles of life thrown away on every engine. Most engines turn Immediate sooner, which crowds the schedule |
| Margin from a prediction quantile | Principled | The model has no intervals. Quantile regression would need a second model and parity contract |

**Rate** (cycles → days)

| Option | For | Against |
|---|---|---|
| **6 cycles per day, configurable (chosen)** | Gives dates days to weeks away for a 20-engine demo fleet: readable on a schedule | An assumption. C-MAPSS has no calendar |
| 1 cycle per day | Simple | RUL 125 puts the service date 105 days (about 3.5 months) out: the schedule looks empty |
| Per-engine utilisation | Realistic | No utilisation data exists for these engines |

**Ranking**

| Option | For | Against |
|---|---|---|
| **Priority bucket, then cycles until service, then health, then engine id (chosen)** | The table reads top-down by urgency. A Critical engine is never listed below a healthy one with a similar date. Ties are deterministic | One more rule to explain |
| Cycles until service only | Simplest | A Critical engine with RUL 60 would rank below a Watch engine with RUL 50, so the priority column would jump around |
| Health score only | Uses anomalies | Ignores the date the planner exists to give |

## Decision
`MaintenancePlanner`, settings in `PlannerOptions`:

**Per engine**
- `cycles until service = floor(max(0, RUL − 20))`
- `service cycle = current cycle + cycles until service`
- `service date = now + cycles until service / 6` days
- Floor, not round: never later than the margin allows.

**Priority**
- **Immediate** if cycles until service is 0 (RUL already inside the margin).
- **High** if due within 2 days (12 cycles).
- **Medium** if due within 7 days (42 cycles).
- **Low** otherwise.
- A **Critical** engine is raised to at least **High**.

**Ranking:** priority, then cycles until service, then health (lower first), then engine id. Ranks run 1..n, and duplicate engines are rejected.

**Reason**
- Starts with up to 2 non-Healthy components, worst first, written "<name> drift".
- Then "N sensor anomalies", if there are any.
- Then "RUL n", using floor(RUL), or "RUL 125+" when the prediction is at the cap.
- Example: "HPC drift + Fan drift + 2 sensor anomalies + RUL 12".

## Why this is the best choice here
- **The margin is sized from measured error,** not a guess. `HealthCalibrationTests` ran the shipped ONNX model over every test-set cycle through the same C# path the API uses (`docs/performance.md`). At 20 cycles, about 1 in 10 planned services would still come after the true failure. With no margin, it would be 6 in 10. The step from 16 to 20 removes 2.4 to 7.0 points of late plans, depending on the row set. The step from 20 to 30 removes 4.0 to 7.9 more, but costs 10 cycles of life on every engine.
- **The rate is a demo assumption, and it is labelled as one.** It is configurable, and the planner also returns cycles, which need no assumption.
- **The priority-first ranking matches how a planner reads the table.** Raising Critical engines makes the schedule agree with the dashboard colours (ADR-0013). Without it, an engine shown in red could appear as "Medium".
- **The reason text is built from the same assessment the UI shows,** so the schedule and the twin never disagree about which part is drifting.

## Trade-offs we accept
- **At margin 20, 10.0% of test engines would still be serviced after failure** (last-cycle rows), and 13.5% of all cycles with true RUL ≤ 125. In a real fleet that would be unacceptable. This is a demo on simulated data, and the number is shown rather than hidden.
- **Dates assume 6 cycles per day for every engine.**
- **Service near the cap is never brought forward.** At the cap, "RUL 125+" means the true life is unknown and may be longer. The planned date is then a lower bound.

## How we would revisit it
- If the model gains prediction intervals, replace the fixed margin with a lower quantile (for example, service at the 10th percentile of RUL).
- If the panel asks for a stricter policy, set `SafetyMarginCycles` to 30. It measured 6.0% late on both row sets; no code change is needed.
- If real utilisation data is available, make `CyclesPerDay` per engine.
