# ADR-0034: The maintenance plan travels inside every SignalR snapshot; the browser stops polling /api/maintenance

- **Date:** 2026-12-23
- **Status:** Accepted

## Context
ADR-0018 kept the maintenance plan out of the per-tick snapshot, to keep that message small (4.5 KB for 20 engines), and said: "If this proves awkward in step 6 and later, add a small `plan` summary to the snapshot and supersede this record." It did prove awkward. ADR-0030 (step 7) already worked around it:
- The store fetched `GET /api/maintenance` after every snapshot, one request at a time. At 20x speed (a tick every 37.5 ms) ticks were skipped, not queued.
- A plan could therefore be one request behind the engines. The priority table needed `livePlan` and `priorityRows` to avoid mixing two ticks.
- The store carried in-flight, wanted and failed-at flags, a `planIsStale` rule, and an error state with its own "The service plan did not load" panels.

Step 8 adds two more readers of the plan: the Engine page (the engine's service date and reason) and the Maintenance page (timeline, stacked bar, table). Both would sit on the same polling. Constraints: the plan is about 6 KB for 20 engines, the demo runs on localhost, and `GET /api/maintenance` is still wanted for the Maintenance page's CSV export and for the tests.

## Options considered
| Option | For | Against |
|---|---|---|
| A. Keep polling `GET /api/maintenance` once per tick (ADR-0030) | No change to the snapshot size | One request per tick for every open tab. Ticks skipped at 20x. The plan can trail the engines by a request. Fetch, retry and error state to maintain in the store and in every page that reads the plan |
| B. Put the plan in the snapshot, every tick | Plan and engines are one message, so always the same tick. No request, no retry, no error state. Every tick's plan is delivered, even at 20x. One shared DTO (`MaintenanceDto`) for the snapshot and the REST endpoint | Snapshot grows from about 4.6 KB to about 11 KB. Pages that do not show the plan receive it anyway |
| C. A second hub event `plan` each tick | Snapshot stays small for clients that do not listen | Two messages per tick can arrive apart, so the client must match ticks. A second event name on the contract. Same bytes on the wire as B |
| D. Send the plan only when it changes | Smaller steady-state traffic | The plan changes every tick (every running engine's RUL, days and date move). The saving is close to zero, and a client that misses a message holds a wrong plan (the same argument that rejected deltas in ADR-0018) |
| E. Send only the top few lines in the snapshot; fetch the full plan on the Maintenance page | Smaller snapshot | The Maintenance page and the Engine page need the whole plan live, so the fetch and its staleness come back. Two sources for one table |
| F. Re-implement `MaintenancePlanner` in TypeScript and compute it in the browser | No payload | A third copy of the planner next to C# and the Python reference. The project rules want one computation; the parity test exists to prevent exactly this drift |

## Decision
Option B.
- `FleetSnapshotDto` has a new last field `Maintenance` of type `MaintenanceDto`, the same record `GET /api/maintenance` returns: tick, time, `SafetyMarginCycles`, `CyclesPerDay`, `Items`. Its `Tick` and `Time` repeat the snapshot's (about 60 bytes), which is kept so the browser type `MaintenancePlan` and `livePlan` need no change.
- `FleetMapper.ToMaintenance(tick, plannerOptions)` builds it. `ToSnapshot` takes the planner options as a parameter and the REST endpoint calls the same method, so the two cannot differ in shape or rounding.
- The web store loses its plan fetch (`refreshMaintenance`, the in-flight and failure flags, `planIsStale`) and its `maintenance` slice. Components read the plan with `selectPlan`, which returns `snapshot.maintenance`.
- `GET /api/maintenance` stays, with the `GetMaintenance` name and the same shape. It is used by the Maintenance page's CSV export (one request on click) and by the tests.
- `Fleet_snapshot_stays_small` keeps its 16 KB limit. Two new tests check that the snapshot's plan is the plan of its own tick and contains only running engines (`Fleet_snapshot_carries_the_plan_of_its_own_tick`, `A_hub_client_gets_the_plan_in_each_snapshot_for_the_same_tick`), and one that the snapshot and the endpoint builder agree (`The_snapshots_plan_is_the_same_object_the_maintenance_endpoint_builds`).

## Why this is the best choice here
- Measured (`docs/performance.md`, 20 reads of the running API): snapshot with plan 10,944 B median (10,734 to 11,314); the plan alone from `GET /api/maintenance` 6,247 B median (6,136 to 6,374). The old poll cost the same 6 KB of body on every tick plus a request, so the bytes per tick are about the same (a little more headroom is spent on one WebSocket message, a little less on HTTP headers). What goes away is the requests: in a headless browser the Overview made 0 requests to `/api/maintenance` in 12 s, where the step 7 build asked once per tick.
- Atomicity is the real gain. Every table, chart and badge that reads the plan now reads the tick of the engines beside it. The code that existed to repair a mismatch (the stale check, the retry timer, the error panels) goes away.
- Two more pages are about to read the plan. One shared selector is cheaper than a third loading state.
- Option F is out on principle (one planner), and option D and C add protocol without saving bytes.

## Trade-offs we accept
- The snapshot is about 2.4 times larger: from 4,476 to 4,704 B (step 4 measurement, one run) to about 10.9 KB. At 20x speed that is about 27 messages a second (1000 / 37.5), roughly 290 KB/s, to every connected browser, whether or not the page it shows uses the plan. Fine on localhost; ADR-0017 already says a remote browser would need throttling. This is not measured over a real socket, only as the JSON body of `GET /api/fleet`.
- Headroom under the 16 KB test limit (16,384 B) is about 5 KB against the largest read (11,314 B). At about 566 B per engine, the limit is reached near 29 engines. Raising the fleet size means raising the limit on purpose.
- `/api/fleet` (the REST fallback) grows by the same amount.
- Serialisation work per tick grows (the plan is mapped once per tick, not per client). Not measured separately; inference stays at p50 0.53 ms, p95 0.985 ms in the same run (`GET /api/model`).
- The plan can no longer be refreshed on its own: a client that wants it faster than ticks cannot. Nothing needs that.

## How we would revisit it
If the fleet grows past about 29 engines, or the dashboard is served to a remote browser, send changed lines only with a periodic full snapshot (option D, with resync), or send the plan on its own event at a lower rate (option C). If a page needs only the top lines, add a `GET /api/maintenance?top=N` and drop them from the snapshot (option E).
