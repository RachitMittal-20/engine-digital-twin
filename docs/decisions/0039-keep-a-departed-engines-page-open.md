# ADR-0039: Keep a serviced engine's page open on its final state

- **Date:** 2026-12-24
- **Status:** Superseded by ADR-0045 (in part: the twin page moves on) and by ADR-0050 (in part: a reload no longer loses a departed engine)

## Context
An engine that reaches the end of its data is swapped out in one tick (ADR-0021): the snapshot drops it, and carries a `Serviced` event for that tick only. The first step 8 build then replaced the whole Engine page with "not in the fleet, or the id does not exist". That is wrong twice. The engine did exist, and the person may have been reading its charts or halfway through a troubleshooting walk, which is most likely exactly then, because an engine about to be serviced is the one worth looking at. The server also forgot the engine at once, so its report and history answered 404.

## Options considered
| Option | For | Against |
|---|---|---|
| A. Browser keeps the last-known engine from the previous snapshot; server keeps the final state, plan line and history of engines that left | Header, charts and report all work and show the real final cycle. A page opened later in the session (from a banner link, or Back) works too | The server holds up to one extra record per engine id. A second meaning for `GET /api/engines/{id}`, so it needs a flag |
| B. Browser only: freeze whatever the page last fetched | No server change | The report link answers 404. Charts end up to 2 s before the end (about 50 cycles at 20x). Choosing another component finds no sensor data |
| C. Browser only, and download the PDF as a blob while the engine is alive | The report survives | A PDF render on every visit (or every tick, to be current) for a file most people never ask for |
| D. Redirect to the replacement engine | Nothing to freeze | Swaps the page under the reader and throws the walk away |
| E. Keep the engine in the snapshot for a while as `Serviced` | No new state in the browser | Every fleet view, count and plan would have to filter it out, and ADR-0021's fleet of 20 would become 21 or more |

## Decision
Option A.
- **Server:** `FleetState.Publish` moves an engine that left to a departed record: its last `EngineState`, plan line, history and `ServiceEvent`. Detail, history, baseline and report fall back to it. The detail says `inFleet: false`, and the PDF header says "Final state: serviced at cycle X and replaced by engine M". The live fleet always wins, so an engine that rotates back in is live again. `GET /api/troubleshoot/{id}/{component}` still answers 404, because a new walk needs a running engine.
- **Browser:** `recordDepartures` (`web/src/state/departures.ts`) compares each snapshot with the one before and keeps the engine, its plan line and its event. The Engine page shows a banner with a link to the replacement, tags its cards "Final state", fetches each REST piece once more and stops polling.
- **Troubleshooting:** an open walk goes on, since its facts were frozen on the server when it started (ADR-0022). Start and the component choice go away, and the panel keeps its component even if the reader looks at another part's charts.
- **The generic card** is only for an id with no live engine and no departure in this session, for example `/engines/9999`.

## Why this is the best choice here
- The moment an engine is serviced is the moment its report matters. An answer of 404 there undercuts the maintenance story the demo tells.
- The data was already in memory; the change is to stop throwing it away. FD003 has 100 test engines, so there are at most 100 records of at most 500 cycles each.

## Trade-offs we accept
- "Seen in this session" ends with a page reload. After a reload, a departed engine's URL shows the generic card, although the server still has its final state.
- The event is sent once. If the connection was down at that moment, the banner says that the replacement is not known, and does not guess.
- After an API restart the server has no departed records. The open page keeps what it already loaded, but its report link answers 404.
- Only the latest departure per engine id is kept.

## How we would revisit it
If people need a service history (which engines were serviced, when, with their reports), store departures and events in a database and give them a page. If links to departed engines should survive a reload, let the page ask the detail endpoint and use `inFleet`.
