# ADR-0050: The Engine page asks the API before it says an engine is not in the fleet

- **Date:** 2026-12-25
- **Status:** Accepted

## Context
The owner saw `/engines/40` show "not in the fleet" seconds after engine 40 was listed in the plan. Checked against one API: a full page load of an engine that is running shows the loading skeleton, then the page, also with the hub held back for 4 s. But an engine that left **before** the page was loaded showed "not in the fleet", although the API still held its final state (ADR-0039). That happens easily: the engines at the top of the plan have only a few cycles left (engine 40 had 3 of 313 when checked, about 2 s at 1x). ADR-0039 listed this as a trade-off and named the way out.

## Options considered
| Option | For | Against |
|---|---|---|
| **Ask `GET /api/engines/{id}` when the snapshot and this session know nothing about the id** | The server already answers with the final state and `inFleet: false`; no server change | One more request for a dead or departed link; the detail does not say who replaced the engine |
| Keep departures in `sessionStorage` | Survives a reload of the same tab | Does not help a typed or shared link, or an engine that left while no page was open; can be stale after a server restart |
| Put departed engines in the snapshot | No request | Grows every message for a rare case, and every fleet view would have to filter them out (rejected in ADR-0039) |
| Leave it, and reword the card | No code | The page would still claim less than the server knows |

## Decision
The first option. `web/src/lib/engineLookup.ts` decides: skeleton until the first snapshot; the snapshot and this session's departures come first; otherwise the API is asked, and the page stays on the skeleton until it answers. A 404 gives "not in the fleet". `inFleet: false` shows the engine's final state, as for one that left while the page was open. An API error is shown as such and retried every 2 s.

## Why this is the best choice here
- It is the revisit ADR-0039 described, and a report or link to a serviced engine now works after a reload.
- The decision is a pure function, so the web tests (which run without a browser) cover every branch.

## Trade-offs we accept
- For an engine loaded this way the banner cannot name the replacement. It says so.
- After an API restart there are no departed records, and the card appears again.

## How we would revisit it
If people need the replacement on such a page, add the service event to the detail answer of a departed engine.
