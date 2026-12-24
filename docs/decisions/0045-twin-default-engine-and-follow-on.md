# ADR-0045: The twin opens on an unhealthy engine that stays a while, and moves on by itself after a service

- **Date:** 2026-12-24
- **Status:** Accepted

## Context
ADR-0044 opened the twin on the first engine of the maintenance plan. That engine is close to its end by definition: it had a median of 7 replay cycles left, about 5 s at 1x. The page then froze on its final state (ADR-0039), so a visitor's first view of the twin was usually a stopped engine under a banner. The Engine page is right to freeze, because somebody may be reading it. The twin is a live view that people leave open.

A long stay is not enough. A Healthy part has no glow (ADR-0042), so a twin that opens on a Healthy engine shows bare metal and misses its point.

## Options considered
| Question | Option | For | Against |
|---|---|---|---|
| Which engine | **The highest-priority engine that is not Healthy and has at least 60 cycles left; else the not-Healthy engine with the most cycles left; else the plain highest priority** (owner's decision) | Never a Healthy engine while another one exists; rarely one about to leave | Step two ignores the plan's order; three steps to explain |
| | The plain highest priority (ADR-0044) | Same engine as on the Maintenance page | Leaves after a few seconds |
| | At least 60 cycles left, else the plain highest priority | The longest median stay | Opened on a Healthy engine in 49% of the ticks, on one about to leave in 29% |
| | The same with a limit of 40, 30 or 20 | Fewer Healthy engines | A shorter stay; 20 often ends within 20 s |
| After a service | **Show the banner for 4 s, then apply the same rule again** | The twin never stays on a stopped engine; one rule for both cases | The page changes by itself |
| | Stay frozen (ADR-0039) | Nothing moves under the reader | The live view goes dead |
| | Go to the replacement engine | Follows the slot | A replacement has just joined and is often Healthy, so there is little to see |
| Banner | **Float it over the stage** | The canvas does not move or change size, so the camera is not touched | Covers part of the engine for 4 s |
| | Above the stage, as before | Covers nothing | Pushes the canvas down and back up within 4 s |

The rules were compared on the same 522 saved ticks of the real FD003 test fleet (one run at 20x; method in `docs/performance.md`, "Default engine of the twin"). A cycle is 750 ms at 1x.

| Rule | Cycles left, p10 / median / p90 | Healthy engine chosen | Under 60 left | Under 27 left (20 s at 1x) |
|---|---|---|---|---|
| Plain highest priority (ADR-0044) | 1 / 5 / 14 | 0% | 100% | 100% |
| At least 60, else plain | 3 / 65 / 84 | 49% | 29% | 29% |
| At least 40, else plain | 41 / 49 / 70 | 29% | 78% | 2% |
| At least 30, else plain | 31 / 38 / 55 | 7% | 93% | 0% |
| At least 20, else plain | 21 / 26 / 39 | 0% | 100% | 54% |
| **Not Healthy with 60, else the longest-staying not Healthy, else plain (chosen)** | 31 / 47 / 75 | 0% | 77% | 3% |

## Decision
The bold options. `pickDefaultEngine` in `web/src/twin/twinData.ts` holds the rule and `MIN_CYCLES_LEFT`. On a tie in step two the more urgent engine wins. `TwinPage` starts one 4-second timer when the shown engine leaves, then picks from the plan of that moment. It replaces the history entry, so Back does not return to an engine that has left. Choosing another engine stops the timer. Engine pages keep the behaviour of ADR-0039.

## Why this is the best choice here
- It is the only rule measured that chose no Healthy engine and still left at least 20 s at 1x in 97% of the ticks. The glow is what the twin is for, so a rule that opens on bare metal half the time loses even with a longer stay.
- The median stay goes from 5 to 47 cycles, about 35 s at 1x.
- The canvas and the camera stay as they are. Only the health data changes, and the glow eases to it.

## Trade-offs we accept
- **Step two does most of the work.** In 77% of the ticks no unhealthy engine had 60 cycles left, so the twin opened on the longest-staying unhealthy engine, which is often not the most urgent one. The twin and the Maintenance page therefore often disagree on the first engine.
- The switch also happens while the drawer is open. The chosen part stays open for the next engine, but a troubleshooting walk starts over. Someone who needs to finish a walk should use the Engine page.
- The rule counts cycles, not seconds: at 20x, 60 cycles pass in 2.25 s.
- The figures come from one run of one dataset. Another fleet size or dataset would shift them.

## How we would revisit it
If people ask why the twin does not open on the top line of the Maintenance page, lower `MIN_CYCLES_LEFT` so that step one succeeds more often, and measure again.
