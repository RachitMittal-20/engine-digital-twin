# ADR-0035: Engine page data flow: live header from the snapshot, charts from one polled history request

- **Date:** 2026-12-23
- **Status:** Superseded by ADR-0039 (only what the page does when its engine leaves the fleet)

## Context
The Engine page (`/engines/:id`) shows two kinds of data:
- Numbers that must match the fleet beside them tick by tick: status, health, predicted RUL, component scores, the engine's line in the plan.
- Time series for charts: the RUL curve and the sensors of one component, from cycle 1 up to now.

The SignalR snapshot (ADR-0018, ADR-0034) holds the first kind and, by design, no history. History comes from `GET /api/engines/{id}/history` (columnar, at most 500 cycles, chosen sensors, ADR-0024). Which sensors belong to which component, and the active anomalies, come from `GET /api/engines/{id}`. At 20x speed a cycle lasts about 37 ms, so a chart cannot be redrawn per tick without wasting the browser.

## Options considered
| Option | For | Against |
|---|---|---|
| A. Header and bars from the snapshot; charts from polled REST every 2 s (detail, history); baseline every 30 s | The header always agrees with the rest of the app (one tick). One history request serves the RUL chart and every sensor chart. No new protocol. Polling stops when the page unmounts or the id changes | Charts trail the header by up to 2 s; at 20x they show a window, not every cycle |
| B. Everything from REST, including the header | One source for the page | Header disagrees with the sidebar badge and the Fleet table for up to 2 s; a second copy of the status and health logic is not needed but the numbers would drift |
| C. Append each snapshot's engine row to a client-side series | No history request, charts update every tick | The snapshot carries no sensor values (ADR-0018), so sensor charts cannot be built; RUL would start at the moment the page opened. ADR-0030 already keeps such a cache for the fleet trend only |
| D. A new hub group per engine pushing sensor rows | Truly live charts | A new protocol and server state for a demo; the Overview and Fleet pages do not need it |
| E. One request per sensor chart | Simple components | Up to six requests per poll instead of one, six times the overhead at 2 s |

## Decision
Option A. `useEngineData` (in `web/src/pages/engine/`) polls three things with the existing `usePolled`: engine detail every 2 s, history (RUL, true RUL and the selected component's sensors, `last` from the TopBar range) every 2 s, baseline every 30 s. The header, the component bars and the engine's plan line read the snapshot through `useFleetStore` and `selectPlan`.

The RUL chart draws the model's predicted RUL as the line and the planner's safety margin as a dashed "service due" line. It also draws the replay's true RUL as a thin dotted line, labelled "replay ground truth, which a real fleet would not have", capped at 125 as the dataset's convention for the training target. There is no confidence band: the model gives a point prediction and a band would be invented (the service plan itself says its dates come from a point prediction with no interval).

## Why this is the best choice here
- The audience compares the page against the Fleet table. Header numbers from the same snapshot cannot disagree with it.
- Sensor values exist only in the history endpoint, so charts have to poll; one shared request keeps the cost at one JSON body per 2 s (measured: a 6-sensor, 500-cycle history body is 15,581 B in one request on a local API, one read).
- Showing the ground truth line is honest: it lets a reviewer see the model's error instead of only its smooth output. Labelling it avoids implying a real fleet would have it.

## Trade-offs we accept
- Charts lag the live header by up to 2 s, and at high replay speed skip cycles. The captions say "last N cycles" and the chart is not advertised as tick-exact.
- Three poll loops per open page. They are aborted on unmount or on an id change; a slow answer for an old id is dropped by `usePolled`.
- If an engine leaves the fleet while its page is open (ADR-0021 rotation), the page switches to a "not in the fleet" state and the REST polls fail quietly; they stop with the page.

## How we would revisit it
If a demo at high speed needs sensor charts that move every tick, add a per-engine sensor row to the hub (option D) and supersede this record. If the history body grows (more sensors per chart), reduce the points server-side before changing the polling.
