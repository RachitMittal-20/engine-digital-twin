// Pure state transitions of the fleet store (fleetStore.ts applies them; fleetReducers.test.ts checks them).
// Kept apart from the store so the rules (what a trend point is, how long the logs are, what a server restart
// does) are plain functions with no SignalR or React in the way.
import type { FleetSnapshot, ServiceEvent } from '../api/types'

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
  /** Anomalies raised at this tick, fleet-wide. */
  newAnomalies: number
}

/** A service event with the tick it arrived on, for the event log. */
export interface LoggedServiceEvent extends ServiceEvent {
  tick: number
  time: number
}

/** Ticks of trend kept: 500, the same as the server's per-engine history (ADR-0024). */
export const TREND_LENGTH = 500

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
