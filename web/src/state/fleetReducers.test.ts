// fleetReducers (state/fleetReducers.ts): trend points, duplicate ticks, server restarts, the event log.
import { describe, expect, it } from 'vitest'
import type { EngineSnapshot, FleetSnapshot } from '../api/types'
import { EVENT_LOG_LENGTH, TREND_LENGTH, appendEvents, appendTrend, toTrendPoint } from './fleetReducers'

function engine(id: number, health: number, rul: number, status: EngineSnapshot['status'] = 'Healthy', anomalies = 0): EngineSnapshot {
  return {
    id, cycle: 50, totalCycles: 200, rul, rulAtCap: false, health, status,
    components: { Fan: 100, Lpc: 100, Hpc: 100, Combustor: 100, Hpt: 100, Lpt: 100, Nozzle: 100 },
    newAnomalies: Array.from({ length: anomalies }, () => ({ sensor: 's3', symbol: 'T30', component: 'Hpc', cycle: 50, z: 3.2 })),
  }
}

function snapshot(tick: number, engines: EngineSnapshot[], events: FleetSnapshot['events'] = []): FleetSnapshot {
  return {
    tick, time: new Date(Date.UTC(2026, 11, 23, 9, 0, tick)).toISOString(), speed: 1, tickIntervalMs: 750,
    counts: { healthy: engines.filter((e) => e.status === 'Healthy').length, watch: engines.filter((e) => e.status === 'Watch').length, critical: engines.filter((e) => e.status === 'Critical').length, serviced: engines.filter((e) => e.status === 'Serviced').length },
    engines, events,
  }
}

describe('toTrendPoint', () => {
  it('averages running engines only and counts new anomalies', () => {
    const p = toTrendPoint(snapshot(7, [engine(1, 80, 100, 'Healthy', 2), engine(2, 40, 50, 'Watch', 1), engine(3, 0, 0, 'Serviced')]))
    expect(p).toMatchObject({ tick: 7, meanHealth: 60, meanRul: 75, healthy: 1, watch: 1, critical: 0, newAnomalies: 3 })
  })
})

describe('appendTrend', () => {
  it('replaces the last point when the same tick arrives again (reconnect re-sends the latest snapshot)', () => {
    const one = appendTrend([], snapshot(1, [engine(1, 80, 100)]))
    const again = appendTrend(one, snapshot(1, [engine(1, 70, 90)]))
    expect(again).toHaveLength(1)
    expect(again[0]?.meanHealth).toBe(70)
  })

  it('starts over when the tick goes backwards (the API restarted)', () => {
    const trend = [1, 2, 3].reduce((t, k) => appendTrend(t, snapshot(k, [engine(1, 80, 100)])), [] as ReturnType<typeof appendTrend>)
    expect(appendTrend(trend, snapshot(0, [engine(1, 80, 100)])).map((p) => p.tick)).toEqual([0])
  })

  it('keeps at most TREND_LENGTH points, newest last', () => {
    let trend: ReturnType<typeof appendTrend> = []
    for (let k = 0; k < TREND_LENGTH + 5; k++) trend = appendTrend(trend, snapshot(k, [engine(1, 80, 100)]))
    expect(trend).toHaveLength(TREND_LENGTH)
    expect(trend.at(-1)?.tick).toBe(TREND_LENGTH + 4)
  })
})

describe('appendEvents', () => {
  const ev = (id: number) => ({ type: 'Serviced' as const, engineId: id, cycle: 200, replacedBy: id + 50, replacementCycle: 80 })

  it('adds newest first and ignores a re-sent tick', () => {
    let log = appendEvents([], snapshot(3, [], [ev(1)]))
    log = appendEvents(log, snapshot(3, [], [ev(1)]))
    log = appendEvents(log, snapshot(9, [], [ev(2), ev(4)]))
    expect(log.map((e) => [e.tick, e.engineId])).toEqual([[9, 2], [9, 4], [3, 1]])
  })

  it('keeps at most EVENT_LOG_LENGTH events', () => {
    let log: ReturnType<typeof appendEvents> = []
    for (let k = 0; k < EVENT_LOG_LENGTH + 3; k++) log = appendEvents(log, snapshot(k, [], [ev(k)]))
    expect(log).toHaveLength(EVENT_LOG_LENGTH)
  })
})
