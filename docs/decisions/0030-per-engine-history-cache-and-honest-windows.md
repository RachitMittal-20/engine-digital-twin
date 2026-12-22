# ADR-0030: Per-engine history cache in the fleet store; plan fetched once per tick; fleet trend stays client-built with honest window captions

- **Date:** 2026-12-23
- **Status:** Superseded by ADR-0034 (in part: the plan is no longer fetched once per tick; it arrives inside the snapshot. The per-engine history cache, the honest captions and `livePlan`/`priorityRows` still stand)

## Context
ADR-0026 kept only a fleet-level `trend` in the browser and said per-engine history would be requested on demand. Step 7 needs per-engine series in two places:
- the top-3 RUL chart (ADR-0029)
- a RUL sparkline on each of the 20 fleet cards

Fetching history on every render is out of the question at 20x speed (a tick every 37.5 ms).

The fleet-level KPIs (deltas over 50 cycles, the anomaly count for the last 50 cycles, the 24-tick availability strip, the status mix) still need a fleet trend, and the API does not serve one. On page load that trend is empty. The project honesty rules forbid padding or simulating the missing part.

A second problem showed up in testing. The maintenance plan was polled every 5 s (ADR-0026). The fleet rotates an engine about every second tick (ADR-0021), so the plan could list engines that had already left: the first build showed 2 lines in a "top 3" chart. In review, the priority table also mixed ticks: its reason text ("RUL 41") came from a plan up to 5 s old while the RUL column came from the live snapshot (45 cycles), and its rank numbers had gaps once an engine left.

## Options considered
| Option | For | Against |
|---|---|---|
| A. `histories` slice in `fleetStore`: seeded once per engine from `GET /api/engines/{id}/history`, then appended from each snapshot, with pure reducers | One request per engine, ever; full curves on first paint (history is back-filled from cycle 1, ADR-0024); every component reads the same data; reducers can be tested without a server | About 20 requests of 3 to 7 kB on load; seed and live points must be merged without gaps or duplicates |
| B. Each chart or card fetches its own history and polls it | No store changes | 20 cards polling is 20 requests every few seconds; curves lag the snapshot; duplicated logic |
| C. Extend the SignalR snapshot with the last N points per engine | No extra requests | Snapshot grows from about 4.6 kB to tens of kB every tick, for pages that may not need it; contradicts ADR-0018 |
| D. Add a fleet-trend endpoint now and seed `trend` from it | KPIs full on load | Server work and a new data shape for a demo where the page is usually left open; the per-engine need remains anyway |

## Decision
Option A for per-engine history, and keep the fleet `trend` client-built (ADR-0026) with honest captions.
- `EngineSeries {cycles, rul, health, seeded}` per engine id. At most 500 points are kept, matching the server (ADR-0024).
- `appendHistories`:
  - adds a point on a new cycle, and replaces it when the cycle repeats (a reconnect re-sends a snapshot);
  - resets an unseeded engine if its cycle goes backwards;
  - prunes engines that have left the fleet.
- `mergeSeed`:
  - puts the REST points first, then the live points newer than the seed;
  - ignores the seed if the engine is gone, if the seed starts after the live data, or if the seed's last cycle is more than 100 cycles past the live data (a stale response from before a restart).
- The store tracks in-flight and failed seeds, and retries a failed seed after 5 s. A server restart (lower tick) clears everything.
- KPI captions state the real window while it fills, for example "Raised in the last 12 cycles, since this page opened". A delta is shown only once two full windows exist.
- **Plan freshness:** `GET /api/maintenance` is fetched again whenever a snapshot arrives for a tick the stored plan does not describe (`planIsStale`). One request is in flight at a time, and a tick that arrives meanwhile asks for one more fetch when it ends, so it runs at most once per tick and skips ticks at 20x. A failure waits 5 s.
- **One tick per row:** `livePlan(plan, engines)` keeps only plan items whose engine is running in the snapshot. Each priority-table row then takes every value from its plan line, which is one server tick: health, status, RUL, reason and date (`priorityRows`). The reason's "RUL n" is rebuilt from the same value and rounding as the RUL column, because the server floors it while the column rounds. Rank is the row's position (1..N). Tests cover all three.

## Why this is the best choice here
- Seeding from the back-filled history is what makes the RUL chart useful the moment the page opens. That was the point of ADR-0024.
- Appending from snapshots costs nothing extra: the data is already arriving.
- Pure reducers keep the tricky cases (overlap, restart, rotation, stale seed) in unit tests (`fleetReducers.test.ts`) instead of in the browser.
- Honest captions are cheaper than a new endpoint and obey the rule against padded numbers.

## Trade-offs we accept
- About 20 history requests on first load, and one more per engine that joins the fleet.
- Fleet KPIs and the status mix start empty and fill in over the first 50 ticks (about 37 s at 1x speed, 2 s at 20x).
- Memory: at most 20 engines × 500 points × 3 numbers, which is negligible.
- One plan request per tick: about 6.2 kB each (measured with curl on the running API). That is 80 requests a minute at 1x (one per 750 ms tick) and up to about 26 a second at 20x, on localhost. The priority table can trail the KPI cards by one request (milliseconds).

ADR-0026 is superseded in part: its trade-off "history endpoint used only for per-engine charts" still holds, but the store now also caches per-engine series.

## How we would revisit it
If the fleet grows past about 100 engines, the seeding requests become noticeable: batch them in one endpoint. If a page needs fleet KPIs filled in on first load, add the fleet-trend endpoint (option D).
