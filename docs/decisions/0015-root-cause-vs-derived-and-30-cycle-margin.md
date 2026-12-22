# ADR-0015: Root-cause vs derived components, and a 30-cycle safety margin

- **Date:** 2026-12-22
- **Status:** Accepted

Supersedes in part: ADR-0011 ("How we would revisit it": the red-combustor fix is now done) and ADR-0014 (the 20-cycle default; the rate and the ranking are unchanged).

## Context
Two findings from the step 3 calibration (`docs/performance.md`) forced a follow-up:

1. **The "worst component" was often a part the data cannot break.** FD003 has two fault modes, HPC degradation and fan degradation (`data/raw/readme.txt`). Even so, on the held-out test set the Combustor was the lowest-scoring part at the last cycle for 47 of 100 engines, and HPT, LPT and LPC for 19 more. Only 34 pointed at Fan or HPC. A planner reason such as "Combustor drift + RUL 40" would send a technician to a part that is not the cause. It would also look wrong to a panel member who knows the dataset.
2. **At a 20-cycle margin, 10.0% of test engines (last cycle) would still be serviced after failure.** ADR-0014 recorded this and named 30 as the stricter option. The model has no prediction interval and its mean error is +2.07 cycles (it predicts late), so the margin is the only protection.

Constraints: the JD asks for equipment health monitoring, maintenance scheduling and guided troubleshooting; the 3D twin (step 7) and the troubleshooting trees (step 5) are built per component, so all seven parts must stay; and the honesty rules say not to present a heuristic as physics.

## Options considered
**How to treat parts the simulation cannot degrade**

| Option | For | Against |
|---|---|---|
| A. Hide Combustor, HPT, LPT, LPC and Nozzle from the twin and the ranking | No misleading red part | The twin loses five of seven parts. Troubleshooting loses most start points. These parts' sensors do move when Fan or HPC fail, and that is real information |
| B. Keep scoring all seven, but exclude non-degradable parts from "worst" and from the reason text; give each part a **role** (RootCauseCandidate or Derived) and report non-Healthy derived parts as "affected (derived)" (chosen) | Honest about what the data can say. Nothing is hidden, and nothing is blamed wrongly. The UI can draw the two roles differently | Two kinds of part to explain. A derived part can show Critical while the root cause is Watch |
| C. Down-weight derived parts' scores (for example ×0.5) | One list, no roles | Invents a factor that was never fitted. Changes the scores the panel can check against the sensors |
| D. Infer the fault mode per engine (Fan or HPC) from the sensors and call only that part the cause | The most specific answer | FD003 labels no fault mode per engine, so nothing can validate it. ADR-0011 rejected learning from labels for the same reason |

**Which parts are root-cause candidates**

| Option | For | Against |
|---|---|---|
| Fan and HPC only, because they are the two FD003 fault modes (chosen) | Taken straight from `data/raw/readme.txt` for this dataset. A one-line rule | ADR-0011 notes that the paper's Table 1 lets five modules degrade across all C-MAPSS sets (Fan, LPC, HPC, HPT, LPT). Those other three are not degraded in FD003, so they are marked Derived here. Another dataset would need another flag |
| All five modules in Table 1 | Matches the simulator's capability | FD003 never degrades LPC, HPT or LPT, so they could be named as a cause with no support in this data |

**Safety margin**

| Option | For | Against |
|---|---|---|
| 20 (ADR-0014) | Uses 10 more cycles of life per engine | 10.0% late at last cycle, 10.3% for true RUL ≤ 60, 13.5% for true RUL ≤ 125 |
| **30 (chosen)** | About 2 × test RMSE (15.63). 6.0% / 6.0% / 5.6% late on the same three row sets | 10 more cycles of life unused. Still not zero |
| 40 or more | Safer again | Not measured in this step, and it costs even more life. The returns shrink: 16 → 20 and 20 → 30 each bought several points, so going further was left until there is an interval to size it |
| Quantile-based margin | Principled | The model has no intervals (ADR-0014) |

## Decision
1. **`components.json` gets a required field `degradableInSimulation`** on every component: `true` for Fan and HPC; `false` for LPC, Combustor, HPT, LPT and Nozzle/Bypass. A missing field fails the load with the path named (the field is `required`, so System.Text.Json rejects the file, and the loader wraps that as `InvalidDataException`).
2. **`ComponentRole` (RootCauseCandidate | Derived)** is derived from that flag and carried on `ComponentInfo` and on every `ComponentHealth`.
3. **"Worst component" means worst root-cause candidate.** `EngineAssessment.WorstRootCause` returns the lowest-scoring Fan or HPC. `MaintenancePlanner.Reason` names only non-Healthy root-cause candidates, so the reason reads "HPC drift + RUL 34" even when the Combustor scores lower.
4. **Derived parts keep their scores and bands** and are reported as "affected (derived)": `EngineAssessment.AffectedDerived` and `ServiceRecommendation.AffectedDerived` list the non-Healthy ones, worst first. The scores, thresholds and anomaly rules are unchanged, and anomalies still point at a sensor's primary component (ADR-0011), derived or not.
5. **`PlannerOptions.SafetyMarginCycles` defaults to 30** (was 20). The cycles-per-day rate (6), the priority windows and the ranking from ADR-0014 are unchanged.

## Why this is the best choice here
- **It keeps the twin and removes the false blame.** Option B is the only one that keeps all seven parts for step 5 and step 7 and also stops the planner from naming a part the simulation cannot degrade. A and C each give up something the project needs, and D cannot be checked.
- **It lines up with the data.** With roles applied, the worst root-cause part at each test engine's last cycle is Fan for 53 and HPC for 47 (train: Fan 67, HPC 33). Without roles it was Combustor 47, Fan 23, HPT 12, HPC 11, LPT 5, LPC 2 (`docs/performance.md`). This is the same heuristic map as before. It is not evidence that the engine's true fault mode was found.
- **Why 30.** The measured late rate falls from 10.0% to 6.0% at the last cycle and from 13.5% to 5.6% over all cycles with true RUL ≤ 125, for about 2 × RMSE. 30 was the stricter value ADR-0014 already named as the fallback, so no new tuning is hidden here. The numbers are the same on re-run (2026-12-22).
- **The flag lives in data, not code.** A panel member can read, in `components.json`, which parts are called root-cause candidates and change it without a rebuild. Validation makes the choice explicit for every part.

## Trade-offs we accept
- **Late plans remain.** At margin 30, **6.0% of test engines (6 of 100) at their last cycle, and 6.0% of cycles with true RUL ≤ 60, would still be serviced after failure** if the schedule were followed exactly. A real fleet could not accept that. For a demo on simulated data, we show the number instead of hiding it.
- **A margin of 30 costs life.** Every engine gives up 10 more predicted cycles than at 20. More engines will read Immediate or High sooner, and the schedule will be busier. We did not measure by how much.
- **Roles are specific to FD003.** "Degradable in simulation" is a property of this sub-dataset, not of C-MAPSS. Using FD002 or FD004 in future changes the flags (FD001 and FD002 have HPC degradation only, FD003 and FD004 have HPC and fan: `data/raw/readme.txt`).
- **A derived part can score worse than the cause.** The twin and the UI must show the role (for example a different outline and the words "affected (derived)") and keep the ADR-0011 "indicative" disclaimer. That UI work is step 7. Until then, the data carries the role and the UI is not yet changed.
- **The HPC and Fan split is still a heuristic.** Naming Fan or HPC does not say which fault mode a given engine has (option D). It says which of the two candidates has drifted more.
- **ADR-0013 text is out of date in two places.** It says Critical means service at "RUL − 20", and its median table covers all parts, not only root-cause candidates. The formulas and bands there are unchanged. The current numbers are in `docs/performance.md`.

## How we would revisit it
- **If a prediction interval or quantile model is added,** replace the fixed margin with a quantile of RUL (ADR-0014's revisit point still applies).
- **If a per-engine fault-mode signal can be validated** (for example a labelled dataset), name the single most likely cause instead of two candidates (option D).
- **If the panel asks for a stricter policy than 6%,** raise the margin and measure the priority mix at the same time. `SafetyMarginCycles` needs no code change.
- **If another C-MAPSS subset is loaded,** review each `degradableInSimulation` flag against that subset's fault modes.
