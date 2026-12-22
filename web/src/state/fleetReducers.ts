// Pure state transitions of the fleet store (fleetStore.ts applies them; fleetReducers.test.ts checks them).
// Kept apart from the store so the rules (what a trend point is, how long the logs are, how REST history and live
// points meet, what a server restart does) are plain functions with no SignalR or React in the way.
import type { EngineHistory, FleetSnapshot, ServiceEvent } from '../api/types'

/** One tick of fleet-level numbers, kept so KPI sparklines and trend charts need no extra request. */
export interface TrendPoint {
  tick: number
  /** Epoch ms of the server tick. */
  time: number
  /** Mean engine health of engines that are running (0 to 100). */
  meanHealth: number
  /** Mean predicted RUL of engines that are running, in cycles. */
  meanRul: number
  healthy: number
  watch: number
  critical: number
  /** Engines waiting to restart (ADR-0021); not running, so not available. */
  serviced: number
  /** Anomalies raised at this tick, fleet-wide. */
  newAnomalies: number
}

/** A service event with the tick it arrived on, for the event log. */
export interface LoggedServiceEvent extends ServiceEvent {
  tick: number
  time: number
}

/**
 * Recent cycles of ONE engine, columnar (index i is cycle cycles[i]), oldest first (ADR-0030).
 * Seeded once from GET /api/engines/{id}/history, then grown by one point per snapshot.
 */
export interface EngineSeries {
  cycles: number[]
  rul: number[]
  health: number[]
  /** True once the REST history has been merged in; until then only live points are held. */
  seeded: boolean
}

/** Per-engine series by engine id. Only engines in the latest snapshot are kept. */
export type EngineHistories = Record<number, EngineSeries>

/** Ticks of trend kept: 500, the same as the server's per-engine history (ADR-0024). */
export const TREND_LENGTH = 500

/** Cycles kept per engine: 500, the server's own limit (ADR-0024), so "All" on the time range means the same everywhere. */
export const HISTORY_LENGTH = 500

/** How many cycles a REST history may run ahead of the live series and still be the same life (mergeSeed). */
export const SEED_LEAD_TOLERANCE = 100

/** Service events kept in the log. */
export const EVENT_LOG_LENGTH = 50

/** Summarises one snapshot into a trend point. Serviced engines are left out of the means (they are not running). */
export function toTrendPoint(snapshot: FleetSnapshot): TrendPoint {
  const running = snapshot.engines.filter((e) => e.status !== 'Serviced')
  const mean = (values: number[]) => (values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length)
  return {
    tick: snapshot.tick,
    time: Date.parse(snapshot.time),
    meanHealth: mean(running.map((e) => e.health)),
    meanRul: mean(running.map((e) => e.rul)),
    healthy: snapshot.counts.healthy,
    watch: snapshot.counts.watch,
    critical: snapshot.counts.critical,
    serviced: snapshot.counts.serviced,
    newAnomalies: snapshot.engines.reduce((n, e) => n + e.newAnomalies.length, 0),
  }
}

/**
 * Appends a snapshot to the trend. The same tick twice (a reconnect re-sends the latest snapshot) replaces the last
 * point instead of adding one; a tick LOWER than the last means the server restarted, so the trend starts over.
 */
export function appendTrend(trend: readonly TrendPoint[], snapshot: FleetSnapshot): TrendPoint[] {
  const point = toTrendPoint(snapshot)
  const last = trend.at(-1)
  if (last && point.tick < last.tick) return [point]
  const base = last && point.tick === last.tick ? trend.slice(0, -1) : trend
  const next = [...base, point]
  return next.length > TREND_LENGTH ? next.slice(next.length - TREND_LENGTH) : next
}

/** Adds this tick's service events to the log, newest first. Duplicates from a re-sent snapshot are ignored. */
export function appendEvents(log: readonly LoggedServiceEvent[], snapshot: FleetSnapshot): LoggedServiceEvent[] {
  if (snapshot.events.length === 0) return log as LoggedServiceEvent[]
  if (log[0]?.tick === snapshot.tick) return log as LoggedServiceEvent[] // already logged this tick
  const time = Date.parse(snapshot.time)
  const added = snapshot.events.map((e) => ({ ...e, tick: snapshot.tick, time }))
  return [...added, ...log].slice(0, EVENT_LOG_LENGTH)
}

// Keeps the newest HISTORY_LENGTH points of a series.
function trim(series: EngineSeries): EngineSeries {
  const extra = series.cycles.length - HISTORY_LENGTH
  if (extra <= 0) return series
  return { ...series, cycles: series.cycles.slice(extra), rul: series.rul.slice(extra), health: series.health.slice(extra) }
}

/**
 * Adds each engine's current cycle to its series (called by fleetStore.applySnapshot on every snapshot).
 *   - a new cycle is appended; the same cycle again (re-sent snapshot) replaces the last point;
 *   - a LOWER cycle means the id started a new life (ADR-0021 rotation), so its series restarts unseeded;
 *   - an engine missing from the snapshot has left the fleet and is dropped.
 * Engines whose series did not change keep the same object, so selectors that read one engine stay stable.
 */
export function appendHistories(histories: EngineHistories, snapshot: FleetSnapshot): EngineHistories {
  const next: EngineHistories = {}
  for (const engine of snapshot.engines) {
    const series = histories[engine.id]
    const last = series?.cycles.at(-1)
    if (!series || last === undefined || engine.cycle < last) {
      next[engine.id] = { cycles: [engine.cycle], rul: [engine.rul], health: [engine.health], seeded: false }
    } else if (engine.cycle === last) {
      const i = series.cycles.length - 1
      const unchanged = series.rul[i] === engine.rul && series.health[i] === engine.health
      next[engine.id] = unchanged
        ? series
        : { ...series, rul: [...series.rul.slice(0, i), engine.rul], health: [...series.health.slice(0, i), engine.health] }
    } else {
      next[engine.id] = trim({
        cycles: [...series.cycles, engine.cycle],
        rul: [...series.rul, engine.rul],
        health: [...series.health, engine.health],
        seeded: series.seeded,
      })
    }
  }
  return next
}

/**
 * Merges the REST history of one engine into its series (called when GET /api/engines/{id}/history answers).
 * The server's points are the authority up to their last cycle; live points newer than that are kept after them,
 * so a slow answer loses nothing that arrived over SignalR meanwhile. Ignored if the engine has left the fleet, or if
 * the live series has restarted at a lower cycle than the answer covers (the answer describes an older life).
 */
export function mergeSeed(histories: EngineHistories, history: EngineHistory): EngineHistories {
  const series = histories[history.id]
  if (!series) return histories // left the fleet while the request was in flight
  const seedLast = history.cycles.at(-1)
  if (seedLast === undefined) return { ...histories, [history.id]: { ...series, seeded: true } }
  const liveFirst = series.cycles[0]
  const liveLast = series.cycles.at(-1)
  if (liveFirst !== undefined && liveFirst < (history.cycles[0] ?? 0)) return histories // a newer life than the answer
  // The answer may run a few ticks ahead of the hub (it can arrive before the next snapshot), never far ahead: an
  // answer that ends far past the live cycle belongs to the id's previous life, which ended before this one started.
  if (liveLast !== undefined && seedLast > liveLast + SEED_LEAD_TOLERANCE) return histories

  const newer = series.cycles.findIndex((c) => c > seedLast)
  const tail = newer === -1 ? 0 : series.cycles.length - newer
  const from = series.cycles.length - tail
  return {
    ...histories,
    [history.id]: trim({
      cycles: [...history.cycles, ...series.cycles.slice(from)],
      rul: [...history.rul, ...series.rul.slice(from)],
      health: [...history.health, ...series.health.slice(from)],
      seeded: true,
    }),
  }
}

// ---- Maintenance plan freshness (step 7 review) ---------------------------------------------------------------------

/**
 * Whether the plan should be fetched again: the snapshot has moved to a tick the stored plan does not describe. A
 * plan from a higher tick than the snapshot (the API restarted) is stale too. Called by fleetStore after every
 * snapshot, so the plan is requested at most once per tick and the priority table never mixes two ticks (ADR-0030).
 */
export function planIsStale(planTick: number | null, snapshotTick: number | null): boolean {
  return snapshotTick !== null && planTick !== snapshotTick
}
