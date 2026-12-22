# ADR-0026: Two Zustand stores: a live fleet store that owns the SignalR connection, and a UI store

- **Date:** 2026-12-23
- **Status:** Superseded by ADR-0030 (in part) and by ADR-0034 (in part: the maintenance plan is no longer REST-polled; it is read from the snapshot)

## Context
The browser receives a fleet snapshot on every tick over SignalR (ADR-0018). The sidebar badges, the TopBar's live indicator, KPI sparklines, the fleet table and the 3D twin all read from it, while the maintenance plan comes from REST and is not pushed. Some state is pure view preference (the time range, the page header). Constraints: up to 26 ticks a second at 20x speed, so a tick must not re-render components that do not use the changed data; the connection must reconnect by itself after an API restart; the brief names Zustand.

## Options considered
| Option | For | Against |
|---|---|---|
| A. One Zustand store per concern: `useFleetStore` (connection, snapshot, trend, events, maintenance) and `useUiStore` (range, header). The HubConnection object lives in module scope, outside state | Components subscribe with selectors, so a tick re-renders only what reads the snapshot; persisting the range touches no server data; the connection is not serialisable data, so it stays out of state; pure reducers can be unit-tested | Two stores to learn; cross-store reads need two hooks |
| B. One Zustand store holding everything, including the connection | One import | Persisting part of it needs care; the connection object in state is awkward for devtools; UI and live data concerns mix |
| C. React context with useReducer | No dependency | Every consumer of a context re-renders on every tick unless the context is split many ways; this is the main performance risk at 20x |
| D. TanStack Query for REST plus a small store for the hub | Caching, retries and polling for REST come free | A second state library for three endpoints; the push data, which is most of what the UI needs, still needs a store |

## Decision
Option A.
- `useFleetStore`: `connection` {status: idle, connecting, live, reconnecting or offline; attempt; nextRetryAt; lastError; lastMessageAt}, `snapshot`, `trend` (one point per tick: mean health, mean RUL, status counts, new anomalies; 500 kept), `events` (service events, newest first, 50 kept), `maintenance` {plan, fetchedAt, error}, refreshed at most every 5 s while snapshots arrive. `connectFleet()` is called once by `main.tsx`.
- Transitions are pure functions in `fleetReducers.ts` (tested): a repeated tick replaces the last trend point instead of adding one (a reconnect re-sends the latest snapshot), and a lower tick means the API restarted, so the logs start over.
- Reconnect: `withAutomaticReconnect` with a custom policy plus a start loop for the first connection, both using `backoffDelay` (0.5 s doubling to a 15 s cap, plus or minus 20% jitter, never gives up; tested).
- `useUiStore`: `range` (persisted in localStorage) and `header` (set by each page with `usePageHeader`, drawn by the TopBar).

## Why this is the best choice here
- Selector subscriptions are what make 20x speed safe: the sidebar badge re-renders only when the Critical count changes, not on every tick.
- Keeping the trend in the store means KPI sparklines need no history request, and the server's history endpoint (ADR-0024) is used only for per-engine charts.
- A demo screen must heal by itself when the API restarts; a retry that never gives up, with jitter, does that without hammering the server.

## Trade-offs we accept
- The trend is built in the browser, so it starts empty on page load (fleet-level history is not served by the API). Sparklines fill in over the first ticks.
- The maintenance plan can be up to 5 s behind the snapshot.
- Module-scope connection state means a single connection per tab, which is what we want, but it cannot be made per-component.

## How we would revisit it
If step 7+ needs fleet-level history on first load, add a small fleet-trend endpoint and seed `trend` from it. If REST calls multiply (troubleshooting, reports, settings), reconsider TanStack Query for them (option D).
