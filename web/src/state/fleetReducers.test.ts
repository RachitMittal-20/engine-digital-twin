// fleetReducers (state/fleetReducers.ts): trend points, duplicate ticks, server restarts, the event log, and the
// per-engine history cache (ADR-0030): live appends, REST seeds meeting live points, rotation and pruning.
import { describe, expect, it } from 'vitest'
import type { EngineHistory, EngineSnapshot, FleetSnapshot } from '../api/types'
import {
  EVENT_LOG_LENGTH,
  HISTORY_LENGTH,
  TREND_LENGTH,
  appendEvents,
  appendHistories,
  appendTrend,
  mergeSeed,
  planIsStale,
  toTrendPoint,
  type EngineHistories,
} from './fleetReducers'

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
    expect(p).toMatchObject({ tick: 7, meanHealth: 60, meanRul: 75, healthy: 1, watch: 1, critical: 0, serviced: 1, newAnomalies: 3 })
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


// An engine at a given cycle (the live point the snapshot carries).
const at = (id: number, cycle: number, rul = 100 - cycle, health = 90) => ({ ...engine(id, health, rul), cycle })

// The REST answer of GET /api/engines/{id}/history for cycles from..to.
function rest(id: number, from: number, to: number): EngineHistory {
  const cycles = Array.from({ length: to - from + 1 }, (_, i) => from + i)
  return { id, lifecycle: 1, cycles, rul: cycles.map((c) => 100 - c), trueRul: cycles.map(() => 0), health: cycles.map(() => 90), sensors: {} }
}

describe('appendHistories', () => {
  it('starts an unseeded series and appends one point per new cycle', () => {
    let h: EngineHistories = {}
    h = appendHistories(h, snapshot(1, [at(1, 10)]))
    h = appendHistories(h, snapshot(2, [at(1, 11)]))
    expect(h[1]).toEqual({ cycles: [10, 11], rul: [90, 89], health: [90, 90], seeded: false })
  })

  it('replaces the last point for the same cycle and keeps the object when nothing changed', () => {
    const h = appendHistories({}, snapshot(1, [at(1, 10)]))
    expect(appendHistories(h, snapshot(1, [at(1, 10)]))[1]).toBe(h[1])
    expect(appendHistories(h, snapshot(1, [at(1, 10, 42)]))[1]?.rul).toEqual([42])
  })

  it('restarts a series whose cycle goes backwards and drops engines that left the fleet', () => {
    let h = appendHistories({}, snapshot(1, [at(1, 50), at(2, 20)]))
    h = { ...h, 1: { ...h[1]!, seeded: true } }
    h = appendHistories(h, snapshot(2, [at(1, 3)]))
    expect(h[1]).toEqual({ cycles: [3], rul: [97], health: [90], seeded: false })
    expect(h[2]).toBeUndefined()
  })

  it('keeps at most HISTORY_LENGTH cycles per engine', () => {
    let h: EngineHistories = {}
    for (let c = 1; c <= HISTORY_LENGTH + 3; c++) h = appendHistories(h, snapshot(c, [at(1, c)]))
    expect(h[1]?.cycles).toHaveLength(HISTORY_LENGTH)
    expect(h[1]?.cycles[0]).toBe(4)
  })
})

describe('mergeSeed', () => {
  it('puts the REST history first and keeps live points newer than it', () => {
    let h = appendHistories({}, snapshot(1, [at(1, 40)]))
    h = appendHistories(h, snapshot(2, [at(1, 41)]))
    const merged = mergeSeed(h, rest(1, 1, 40)) // the answer covers cycle 40, live has 40 and 41
    expect(merged[1]?.cycles).toEqual([...Array.from({ length: 40 }, (_, i) => i + 1), 41])
    expect(merged[1]?.seeded).toBe(true)
  })

  it('ignores an answer for an engine that left the fleet, or one from an older life', () => {
    const h = appendHistories({}, snapshot(1, [at(1, 2)]))
    expect(mergeSeed(h, rest(9, 1, 30))).toBe(h)
    expect(mergeSeed(h, rest(1, 5, 30))).toBe(h) // live restarted at cycle 2, the answer starts at 5
    expect(mergeSeed(h, rest(1, 1, 300))).toBe(h) // the answer ends far past the live cycle: the previous life
  })

  it('trims the merged series to HISTORY_LENGTH', () => {
    const h = appendHistories({}, snapshot(1, [at(1, HISTORY_LENGTH + 10)]))
    const merged = mergeSeed(h, rest(1, 1, HISTORY_LENGTH + 9))
    expect(merged[1]?.cycles).toHaveLength(HISTORY_LENGTH)
    expect(merged[1]?.cycles.at(-1)).toBe(HISTORY_LENGTH + 10)
  })
})

describe('planIsStale', () => {
  it('asks for a plan once per tick, and again after a restart', () => {
    expect(planIsStale(null, 5)).toBe(true) // nothing fetched yet
    expect(planIsStale(5, 5)).toBe(false) // this tick's plan is in hand: no second request
    expect(planIsStale(5, 6)).toBe(true) // the fleet moved on
    expect(planIsStale(900, 3)).toBe(true) // the API restarted
    expect(planIsStale(null, null)).toBe(false) // no snapshot yet
  })
})
