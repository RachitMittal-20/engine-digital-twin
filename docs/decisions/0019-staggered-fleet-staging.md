# ADR-0019: Stage the opening fleet from true-RUL targets, with a minimum runway

- **Date:** 2026-12-22
- **Status:** Superseded by ADR-0021 (in part: engines no longer restart at cycle 25 after service; a different test engine is staged by the same rules and swapped in. The opening staging below stands)

## Context
The brief asks for a fleet that opens with a mix of Healthy, Watch and Critical engines. The statuses come from the health formula (ADR-0013): Critical is a score below 40, which with no anomalies means a predicted RUL below 50, and Healthy is a score of 70 or more, a RUL of 87.5 or more. The 100 FD003 test engines stop at very different points (38 to 475 cycles; true RUL after the last cycle 6 to 145), so starting each engine at the same cycle, or at a random one, gives an arbitrary mix. The replay also ends an engine's life when its recorded data ends, so an engine staged very close to its end is "Serviced" almost at once.

## Options considered
| Option | For | Against |
|---|---|---|
| A. Spread target true RULs evenly between a minimum and a maximum; give each target the unused engine that can start closest to it; keep a minimum runway to the end of the data | Deterministic, explainable in one sentence, and the mix of statuses follows from the target range | Uses ground truth (the true RUL) to choose where engines start, which must be disclosed. A low target is reached only as closely as the trajectory allows |
| B. Seeded random start cycle per engine | No ground truth used | The mix is luck. A seed that looks good today is not an argument |
| C. Start every engine at the same early cycle | Simple | The first minutes show 20 Healthy engines, and the interesting parts arrive late |
| D. Start each engine at a fixed fraction of its length (engine i at i/N of its trajectory) | No ground truth | Test lengths vary from 38 to 475 cycles, and most engines stop with a true RUL of 100 or more, so few engines are ever near failure |

## Decision
Option A, in `FleetSelector` (Core, pure). Defaults in `FleetOptions`:
- 20 targets spread evenly from true RUL 10 to 130 (just above the model's cap of 125, ADR-0005).
- The start cycle that hits a target is `length - (target - RUL_FD003 value)`, clamped to between 30 cycles (a baseline plus most of a feature window) and `length - 15` (`MinRunwayCycles`).
- Targets are filled from the lowest up; each takes the unused engine whose achievable true RUL is closest, ties to the lower engine id.
- The staging uses true RUL only to choose a starting point. The model never sees it, and the predictions on screen are the model's.

## Why this is the best choice here
What was observed on the real test set (start-up log of the service and `RealFleetTests`):
- First run, targets 10 to 150, no runway: 8 of 20 engines were "Serviced" after 7 ticks, because the lowest targets sit a few cycles from the end of the data.
- With a 15-cycle runway and targets 10 to 130: the fleet opened with 9 Healthy, 5 Watch and 6 Critical. `RealFleetTests` asserts at least 3 of each, so a change that loses a colour fails a test (skipped where `data/raw` is absent, as in CI).

The staging is therefore tuned by looking at the real set, and the test keeps it from silently breaking.

## Trade-offs we accept
- Ground truth picks the scenario. A reviewer could say the fleet is "set up to look interesting". The accurate description is "scenario staged so all three states are visible"; the UI should say so.
- With the runway, no engine starts below a true RUL of 21 (the smallest end-of-data RUL in `RUL_FD003.txt` is 6, plus 15 cycles of runway), not 10. The fleet therefore contains no engine within a few cycles of failure at the start, even though some exist in the data.
- The opening mix does not last. Engines that restart after service begin again at cycle 25, which looks Healthy. In one run at speed 20, tick 718 showed 13 Healthy / 2 Watch / 3 Critical / 2 Serviced. A dashboard that is left running shows a calmer fleet than the one it opened with. (Resolved by ADR-0021: a finished engine is replaced by a different, freshly staged one.)

## How we would revisit it
If the panel prefers an unscripted fleet, add a `Fleet:Staging = Random` option with a seed, and label it. If the health bands (ADR-0013) move, recompute the default range: it was chosen against today's 70 and 40.
