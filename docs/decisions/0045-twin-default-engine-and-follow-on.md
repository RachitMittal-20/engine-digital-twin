# ADR-0045: The twin opens on an engine with a glowing root-cause part that stays a while, and moves on by itself after a service

- **Date:** 2026-12-24
- **Status:** Accepted

## Context
ADR-0044 opened the twin on the first engine of the maintenance plan. That engine is close to its end by definition: it had a median of 7 replay cycles left, about 5 s at 1x. The page then froze on its final state (ADR-0039), so a visitor's first view of the twin was usually a stopped engine under a banner. The Engine page is right to freeze, because somebody may be reading it. The twin is a live view that people leave open.

A long stay is not enough. A Healthy part has no glow (ADR-0042), and the opening shot starts at the Fan or the HPC (ADR-0047). The first version of this record asked for an engine whose overall status is not Healthy. In 28.7% of the ticks such an engine had a Healthy Fan and a Healthy HPC, so the shot opened on dark blades.

Engines leave often, so a link to `/twin?engine=ID` is soon out of date. It used to end on a card that said so, over a model without data.

## Options considered
| Question | Option | For | Against |
|---|---|---|---|
| Which engine | **Only engines whose Fan or HPC is not Healthy: of those the highest priority with at least 60 cycles left, else the one with the most cycles left; if there is none, the plain highest priority** (owner's decision) | A root-cause part always glows | Can pick an engine whose overall status is still Healthy |
| | The same steps for engines whose overall status is not Healthy (first version) | Agrees with the status pill | No root-cause part glows in 28.7% of the ticks |
| | Both conditions together | Pill and glow agree | Shorter stays: under 27 cycles in 12.8% of the ticks instead of 8.6% |
| | The plain highest priority (ADR-0044) | Same engine as on the Maintenance page | Leaves after a few seconds |
| | At least 60 cycles left (or 40, 30, 20), else the plain highest priority | Long stays | No root-cause part glows in 20% to 51% of the ticks |
| After a service | **Show the banner for 4 s, then apply the same rule again** | The twin never stays on a stopped engine; one rule for all cases | The page changes by itself |
| | Stay frozen (ADR-0039) | Nothing moves under the reader | The live view goes dead |
| | Go to the replacement engine | Follows the slot | A replacement has just joined and is often Healthy, so there is little to see |
| Link to an engine that is not in the fleet | **Apply the same rule and say so for 4 s** (owner's decision) | An old link still opens a live twin | Shows another engine than the address asked for |
| | A card without an engine (before) | Exactly what the address says | A dead end |
| Banner and notice | **Float over the stage** | The canvas does not move or change size, so the camera is not touched | Covers part of the engine for 4 s |
| | Above the stage, as before | Covers nothing | Pushes the canvas down and back up within 4 s |

The rules were compared on the same ticks of the real FD003 test fleet. The first comparison used 522 ticks, sampled from the first 1,272. It was run again with the new rule and caught **every tick from 0 to 1,898** (one run at 20x; method in `docs/performance.md`, "Default engine of the twin"). A cycle is 750 ms at 1x.

| Rule | Cycles left, p10 / median / p90 | Fan and HPC both Healthy | Overall status Healthy | Under 60 left | Under 27 left (20 s at 1x) |
|---|---|---|---|---|---|
| Plain highest priority (ADR-0044) | 1 / 5 / 15 | 4.5% | 0% | 100% | 100% |
| At least 60, else plain | 3 / 65 / 84 | 51.3% | 46.1% | 29.1% | 29.1% |
| At least 40, else plain | 41 / 49 / 72 | 41.3% | 26.1% | 76.1% | 2.1% |
| At least 30, else plain | 31 / 38 / 56 | 32.3% | 6.7% | 92.2% | 0% |
| At least 20, else plain | 20 / 26 / 39 | 19.7% | 0.1% | 99.6% | 52.8% |
| Overall status not Healthy, 60 cycles, else longest (first version) | 31 / 48 / 73 | 28.7% | 0% | 75.2% | 2.6% |
| **Fan or HPC not Healthy, 60 cycles, else longest (chosen)** | 27 / 46 / 71 | 0% | 14.3% | 79.0% | 8.6% |
| Both conditions, 60 cycles, else longest | 24 / 44 / 70 | 0% | 0% | 79.8% | 12.8% |

## Decision
The bold options. `pickDefaultEngine` in `web/src/twin/twinData.ts` holds the rule and `MIN_CYCLES_LEFT`. On a tie in step two the more urgent engine wins. `TwinPage` uses it in three cases: no engine in the address, an address whose engine is not in the fleet, and 4 seconds after the shown engine was serviced. It replaces the history entry, so Back does not return to an engine that has left. Choosing another engine stops the timer. Engine pages keep the behaviour of ADR-0039.

The notice says "Engine ID has been serviced and left the fleet; showing engine N" only when the server remembers that engine (ADR-0039). For any other number it says "is not in the fleet", because that engine may never have run. Its 4 seconds start when the opening shot is over. The card without an engine is left for an empty fleet.

## Why this is the best choice here
- It never opened without a glowing root-cause part, and kept the median stay: 46 cycles, about 35 s at 1x, against 48 for the first version.
- Step three was never needed: in all 1,899 ticks at least one engine had a Fan or HPC that was not Healthy.
- The canvas and the camera stay as they are. Only the health data changes, and the glow eases to it.

## Trade-offs we accept
- **In 14.3% of the ticks the status strip says Healthy while a root-cause part glows.** The overall status comes from the RUL and the anomalies as a whole (ADR-0013), so both are true.
- **Step two does most of the work.** In 79% of the ticks no candidate had 60 cycles left, so the twin opened on the one that stays longest, which is often not the most urgent one. The twin and the Maintenance page therefore often disagree on the first engine.
- Stays under 20 s at 1x are more frequent than with the first version (8.6% against 2.6%).
- The switch also happens while the drawer is open. The chosen part stays open for the next engine, but a troubleshooting walk starts over. Someone who needs to finish a walk should use the Engine page.
- The rule counts cycles, not seconds: at 20x, 60 cycles pass in 2.25 s.
- After a restart the server has forgotten who was serviced, and the notice uses the more careful sentence.
- The figures come from one run of one dataset. Another fleet size or dataset would shift them.

## How we would revisit it
If people ask why the twin does not open on the top line of the Maintenance page, lower `MIN_CYCLES_LEFT` so that step one succeeds more often, and measure again.
