# ADR-0029: Overview hero chart: predicted RUL of the top 3 priority engines, with a status-mix toggle

- **Date:** 2026-12-23
- **Status:** Accepted

## Context
The Overview needs one large chart that shows the fleet changing over time. The obvious choice, mean fleet health over ticks, hardly moves. Engines rotate in and out (ADR-0021), so the mean stays within about 48 to 53, and on a 0 to 100 axis it reads as a flat line. The owner ruled it out in the step 7 review. Health already appears as the "Fleet health" KPI sparkline.

Constraints:
- Engines in the fleet sit at different cycles. Engine 14 may be at cycle 180 and engine 7 at cycle 60, so a shared "cycle" axis would put their curves far apart.
- The data has to be on screen as the page opens. A chart that fills up over minutes is a poor first impression in a panel demo.
- The dataviz rules apply: colour follows the entity and never its rank, a legend for 2 or more series, at most 3 series where every pair must be told apart (teal and magenta are never adjacent, see design-system.md), and no dual axis.

## Options considered
| Option | For | Against |
|---|---|---|
| A. Mean fleet health over ticks | Simple; already in `fleetStore.trend` | Flat line (48 to 53); says nothing a KPI does not; rejected by the owner |
| B. Predicted RUL of the 3 highest-priority engines on an x-axis of "cycles before now", with a toggle to the fleet status mix as a stacked area | The RUL curves fall steeply, which gives the chart shape and points at the engines that need action. "Cycles before now" lines up engines at different cycles. Per-engine history is served from cycle 1 (ADR-0024), so the curves are full on first paint | Needs a per-engine history cache in the browser (ADR-0030). The top 3 changes as engines rotate, so lines come and go |
| C. RUL of all 20 engines as thin lines | Whole fleet at once | 20 overlapping lines are a tangle; no colour scheme separates 20 series; breaks the 3-series rule |
| D. Fleet RUL distribution (histogram or box plot) per tick | Robust summary | Abstract for a panel; hides which engine is in trouble; needs a fleet-level history the API does not serve |

## Decision
Option B.
- **Default view:** the predicted RUL of the first 3 engines in the live maintenance plan (`livePlan`, priority order). The lines use series 1 to 3 (violet, teal, amber), with no area fills: overlapping washes from lines that start at different cycles drew an unlabeled band (found in review). A dashed reference line reads "Service due at 30" (the ADR-0015 margin). The x-axis is cycles before now, with 0 labelled "now", and the range comes from the TopBar pill. The y-axis runs from 0 to the highest value rounded up to the next 25. There is a legend, and a "Show data" table sampled every 10 cycles.
- **Toggle (`SegmentedControl`):** "Status mix" is a stacked area of Critical, Watch and Healthy counts per tick (plus Serviced when present), drawn in the status colours. A 2px surface-coloured line separates the bands.
- Colour slots are kept per engine id (`assignSlots`). An engine keeps its colour while it stays in the top 3, and a newcomer takes the freed slot. Survivors are never repainted.

## Why this is the best choice here
- The owner's goal was a chart with shape. Falling RUL curves, ending near the 30-cycle service line, are the most direct picture of "these engines need a service soon". That ties to the JD's maintenance scheduling ask.
- "Cycles before now" is the only shared axis that makes sense for engines at different cycles. Each curve ends at "now", which is the moment the planner reasons about.
- The status mix is the fleet-level view that does move: counts shift every few ticks as engines rotate. It is the honest alternative to the flat mean.
- Using status colours for the status mix is a deliberate exception to "status colours are never chart series". Here the series are the statuses themselves. The legend carries the status words, and design-system.md records the rule change.

## Trade-offs we accept
- The top 3 changes when the plan changes, so a line can disappear between two refreshes. The plan is refreshed at once on service events (ADR-0030) to keep this short.
- The status mix is built in the browser, so it starts empty and shows an empty state until 2 ticks have arrived. Its caption says how many ticks it covers.
- Mean health is not charted on the Overview at all, only as a KPI sparkline.

## How we would revisit it
If the panel or the owner asks for fleet-wide trends on first load, add a fleet-trend endpoint and draw the status mix from server history (see ADR-0030). If more than 3 engines need to be compared, move to small multiples instead of more lines.
