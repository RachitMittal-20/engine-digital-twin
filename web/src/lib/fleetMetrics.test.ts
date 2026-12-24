// lib/fleetMetrics.ts: the rules behind every derived number on the Overview and Fleet pages.
import { describe, expect, it } from 'vitest'
import type { ComponentsInfo, EngineSnapshot, MaintenancePlan, ServiceRecommendation } from '../api/types'
import type { EngineHistories, TrendPoint } from '../state/fleetReducers'
import {
  assignSlots,
  availability,
  availabilityStrip,
  degradation,
  filterEngines,
  fleetKpis,
  GREETING_STARTS,
  greeting,
  livePlan,
  priorityRows,
  reasonWithRul,
  spokenPartName,
  heatStep,
  needsAttention,
  rangeCycles,
  rulLines,
  statusMix,
  testRmse,
  worstRootCause,
} from './fleetMetrics'

// The shape GET /api/components returns for FD003 (ADR-0015): Fan and HPC are root-cause candidates.
const INFO: ComponentsInfo = {
  disclaimer: 'Indicative',
  components: [
    { id: 'Fan', name: 'Fan', label: 'Fan', role: 'RootCauseCandidate' },
    { id: 'Lpc', name: 'LPC', label: 'Low-pressure compressor', role: 'Derived' },
    { id: 'Hpc', name: 'HPC', label: 'High-pressure compressor', role: 'RootCauseCandidate' },
    { id: 'Combustor', name: 'Combustor', label: 'Combustor', role: 'Derived' },
    { id: 'Hpt', name: 'HPT', label: 'High-pressure turbine', role: 'Derived' },
    { id: 'Lpt', name: 'LPT', label: 'Low-pressure turbine', role: 'Derived' },
    { id: 'Nozzle', name: 'Nozzle/Bypass', label: 'Exhaust nozzle and bypass duct', role: 'Derived' },
  ],
}

function engine(id: number, over: Partial<EngineSnapshot> = {}, parts: Partial<EngineSnapshot['components']> = {}): EngineSnapshot {
  return {
    id, cycle: 100, totalCycles: 200, rul: 80, rulAtCap: false, health: 80, status: 'Healthy',
    components: { Fan: 100, Lpc: 100, Hpc: 100, Combustor: 100, Hpt: 100, Lpt: 100, Nozzle: 100, ...parts },
    newAnomalies: [], ...over,
  }
}

function point(tick: number, over: Partial<TrendPoint> = {}): TrendPoint {
  return { tick, time: tick * 750, meanHealth: 50, meanRul: 60, healthy: 10, watch: 5, critical: 5, serviced: 0, newAnomalies: 0, ...over }
}

describe('greeting and attention', () => {
  // Local time on an arbitrary day; only the hour and minute matter.
  const at = (hour: number, minute: number) => new Date(2026, 11, 23, hour, minute)

  it('greets by local time, with the boundaries in one constant', () => {
    expect(GREETING_STARTS).toEqual({ morning: 5, afternoon: 12, evening: 17 })
    expect(greeting(at(2, 30))).toBe('Good evening') // after midnight is still evening
    expect(greeting(at(4, 59))).toBe('Good evening')
    expect(greeting(at(5, 0))).toBe('Good morning')
    expect(greeting(at(11, 59))).toBe('Good morning')
    expect(greeting(at(12, 0))).toBe('Good afternoon')
    expect(greeting(at(16, 59))).toBe('Good afternoon')
    expect(greeting(at(17, 0))).toBe('Good evening')
    expect(greeting(at(23, 59))).toBe('Good evening')
  })

  it('counts Watch plus Critical', () => {
    expect(needsAttention({ watch: 4, critical: 3 })).toBe(7)
  })
})

describe('fleetKpis', () => {
  it('is null before the first snapshot', () => {
    expect(fleetKpis([])).toBeNull()
  })

  it('compares against the oldest point there is while the window fills, and says how far back that is', () => {
    const trend = [point(1, { meanHealth: 40 }), point(2), point(3, { meanHealth: 46, watch: 7, newAnomalies: 2 })]
    const k = fleetKpis(trend)!
    expect(k.span).toBe(2)
    expect(k.health.delta).toBeCloseTo(6)
    expect(k.atRisk).toMatchObject({ value: 12, delta: 2 })
    expect(k.anomalies).toMatchObject({ value: 2, delta: null })
    expect(k.anomalyWindow).toBe(3)
  })

  it('has no delta from a single point', () => {
    expect(fleetKpis([point(1)])!.health.delta).toBeNull()
  })

  it('sums anomalies over the window and compares with the previous window once both are full', () => {
    const trend = Array.from({ length: 10 }, (_, i) => point(i, { newAnomalies: i < 5 ? 1 : 3 }))
    const k = fleetKpis(trend, 5)!
    expect(k.anomalies).toMatchObject({ value: 15, delta: 10 })
    expect(k.anomalies.spark).toHaveLength(5)
    expect(k.health.spark).toHaveLength(5)
  })
})

describe('availability', () => {
  it('counts Healthy and Watch over every engine, Serviced included in the total', () => {
    expect(availability({ healthy: 9, watch: 5, critical: 5, serviced: 1 })).toEqual({ available: 14, total: 20, fraction: 0.7 })
    expect(availability({ healthy: 0, watch: 0, critical: 0, serviced: 0 }).fraction).toBe(0)
  })

  it('keeps the last N ticks for the strip', () => {
    const trend = Array.from({ length: 30 }, (_, i) => point(i))
    expect(availabilityStrip(trend, 24)).toHaveLength(24)
  })
})

describe('components (ADR-0015)', () => {
  it('starts a spoken part name with the printed one, and does not say one name twice', () => {
    expect(spokenPartName('LPC', 'Low-pressure compressor')).toBe('LPC — Low-pressure compressor')
    expect(spokenPartName('Fan', 'Fan')).toBe('Fan')
  })

  it('names only a root-cause candidate as worst, even when a derived part scores lower', () => {
    expect(worstRootCause(engine(1, {}, { Combustor: 5, Fan: 60, Hpc: 50 }).components, INFO)).toEqual({ id: 'Hpc', name: 'HPC', score: 50 })
    expect(worstRootCause(engine(1).components, null)).toBeNull()
  })

  it('counts degraded worst root causes and affected derived parts among running engines', () => {
    const d = degradation(
      [
        engine(1, {}, { Fan: 30, Hpc: 80, Combustor: 20 }),
        engine(2, {}, { Hpc: 60 }),
        engine(3), // all healthy: no worst
        engine(4, { status: 'Serviced' }, { Fan: 0 }), // not running
      ],
      INFO,
    )!
    expect(d.running).toBe(3)
    expect(d.rootCause).toEqual([
      { id: 'Fan', name: 'Fan', count: 1 },
      { id: 'Hpc', name: 'HPC', count: 1 },
    ])
    expect(d.derived.find((c) => c.id === 'Combustor')?.count).toBe(1)
    expect(d.derived.map((c) => c.id)).toEqual(['Lpc', 'Combustor', 'Hpt', 'Lpt', 'Nozzle'])
  })

  it('bins scores into five heat steps at 90 / 70 / 40 / 20', () => {
    expect([100, 90, 89.9, 70, 69.9, 40, 39.9, 20, 19.9, 0].map(heatStep)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4])
  })
})

describe('hero chart', () => {
  it('keeps an engine on its colour slot while it stays in the top three', () => {
    const first = assignSlots({}, [14, 7, 22])
    expect(first).toEqual({ 14: 0, 7: 1, 22: 2 })
    expect(assignSlots(first, [7, 14, 3])).toEqual({ 7: 1, 14: 0, 3: 2 }) // 22 left; 3 takes its slot, 7 and 14 keep theirs
  })

  it('aligns each engine at "now" on a cycles-before-now axis and trims to the range', () => {
    const histories: EngineHistories = {
      1: { cycles: [10, 11, 12], rul: [50, 49, 48], health: [60, 60, 60], seeded: true },
      2: { cycles: [200, 201], rul: [20, 19], health: [30, 30], seeded: true },
    }
    const lines = rulLines(histories, [2, 1, 9], 1)
    expect(lines).toEqual([
      { id: 2, points: [[-1, 20], [0, 19]] },
      { id: 1, points: [[-1, 49], [0, 48]] },
    ])
  })

  it('maps the time range to cycles', () => {
    expect([rangeCycles('50'), rangeCycles('200'), rangeCycles('all')]).toEqual([50, 200, 500])
  })

  it('builds the status mix on the same axis', () => {
    const mix = statusMix([point(5), point(6, { critical: 6 }), point(7, { critical: 7 })], 1)
    expect(mix.x).toEqual([-1, 0])
    expect(mix.critical).toEqual([6, 7])
  })
})

describe('filterEngines', () => {
  const fleet = [
    engine(3, { rul: 40, health: 30, status: 'Critical' }, { Hpc: 20 }),
    engine(1, { rul: 90, health: 85 }),
    engine(2, { rul: 40, health: 55, status: 'Watch' }, { Fan: 50 }),
  ]

  it('filters by status and by a component below Healthy', () => {
    expect(filterEngines(fleet, { status: 'Critical', component: 'all', sort: 'engine' }).map((e) => e.id)).toEqual([3])
    expect(filterEngines(fleet, { status: 'all', component: 'Fan', sort: 'engine' }).map((e) => e.id)).toEqual([2])
  })

  it('sorts worst first with engine id breaking ties, and never mutates the input', () => {
    expect(filterEngines(fleet, { status: 'all', component: 'all', sort: 'rul' }).map((e) => e.id)).toEqual([2, 3, 1])
    expect(filterEngines(fleet, { status: 'all', component: 'all', sort: 'health' }).map((e) => e.id)).toEqual([3, 2, 1])
    expect(fleet.map((e) => e.id)).toEqual([3, 1, 2])
  })
})

describe('livePlan', () => {
  it('keeps plan order but drops engines that left the fleet or wait in service', () => {
    const item = (engineId: number, rank: number) => ({ engineId, rank }) as unknown as import('../api/types').ServiceRecommendation
    const plan = { tick: 1, time: '', safetyMarginCycles: 30, cyclesPerDay: 6, items: [item(46, 1), item(78, 2), item(82, 3), item(21, 4)] }
    const engines = [engine(82), engine(21), engine(78, { status: 'Serviced' })]
    expect(livePlan(plan, engines).map((i) => i.engineId)).toEqual([82, 21])
    expect(livePlan(null, engines)).toEqual([])
  })
})

describe('testRmse', () => {
  it('reads models[selected_model].test.rmse from metrics.json and nothing else', () => {
    expect(testRmse({ selected_model: 'hgb', models: { hgb: { test: { rmse: 15.63 } } } })).toBe(15.63)
    expect(testRmse({ selected_model: 'hgb', models: {} })).toBeNull()
    expect(testRmse(null)).toBeNull()
  })
})

describe('priorityRows', () => {
  // A plan line as GET /api/maintenance sends it; the reason's RUL is floor()ed by the server (MaintenancePlanner.Reason).
  function line(engineId: number, rank: number, predictedRul: number, over: Partial<ServiceRecommendation> = {}): ServiceRecommendation {
    const floor = Math.floor(predictedRul)
    return {
      rank, engineId, currentCycle: 150, predictedRul, serviceCycle: 150, cyclesUntilService: 0, daysUntilService: 0,
      serviceDate: '2026-12-24T00:00:00Z', priority: 'Immediate', status: 'Critical', health: 20,
      reason: `HPC drift + 3 sensor anomalies + RUL ${floor}${predictedRul >= 125 ? '+' : ''}`, affectedDerived: [], ...over,
    }
  }
  const planOf = (items: ServiceRecommendation[]): MaintenancePlan => ({ tick: 42, time: '', safetyMarginCycles: 30, cyclesPerDay: 6, items })
  // Every RUL a row prints: the RUL column and each "RUL n" in the reason.
  const rulsShown = (row: { rulText: string; reason: string }) => [
    Number(/^(\d+)/.exec(row.rulText)?.[1]),
    ...[...row.reason.matchAll(/RUL (\d+)/g)].map((m) => Number(m[1])),
  ]

  it('never shows two different RUL values in one row', () => {
    // 44.7 is where floor (server reason) and round (RUL column) disagree: 44 vs 45.
    const ruls = [44.7, 44.5, 44.49, 0.4, 0, 29.999, 30.5, 124.6, 125]
    const plan = planOf(ruls.map((rul, i) => line(i + 1, i + 1, rul)))
    const rows = priorityRows(plan, ruls.map((_, i) => engine(i + 1)), ruls.length)
    expect(rows).toHaveLength(ruls.length)
    for (const row of rows) {
      const shown = rulsShown(row)
      expect(shown).toHaveLength(2) // the column and exactly one in the reason
      expect(new Set(shown).size).toBe(1)
    }
    expect(rows[0]).toMatchObject({ rulText: '45 cycles', reason: 'HPC drift + 3 sensor anomalies + RUL 45' })
    expect(rows.at(-1)).toMatchObject({ rulText: '125+ cycles', reason: 'HPC drift + 3 sensor anomalies + RUL 125+' })
  })

  it('takes every value in a row from the plan line, not from a snapshot of another tick', () => {
    const plan = planOf([line(7, 1, 41.2, { health: 33, status: 'Critical' })])
    // The snapshot is a tick ahead (RUL 45, health 36, Watch); it may only decide that engine 7 is running.
    const [row] = priorityRows(plan, [engine(7, { rul: 45, health: 36, status: 'Watch' })], 6)
    expect(row).toMatchObject({ engineId: 7, health: 33, status: 'Critical', rulText: '41 cycles', reason: 'HPC drift + 3 sensor anomalies + RUL 41' })
  })

  it('numbers ranks 1..N by position after an engine rotates out', () => {
    const plan = planOf([line(46, 1, 10), line(78, 2, 20), line(82, 3, 30), line(21, 4, 40), line(5, 5, 50)])
    // 78 was serviced and 46 replaced since the plan was made.
    const rows = priorityRows(plan, [engine(82), engine(21), engine(5), engine(78, { status: 'Serviced' })], 6)
    expect(rows.map((r) => [r.rank, r.engineId])).toEqual([[1, 82], [2, 21], [3, 5]])
    expect(priorityRows(plan, [engine(46), engine(78), engine(82), engine(21), engine(5)], 3).map((r) => r.rank)).toEqual([1, 2, 3])
  })

  it('says Now when service is due and a date otherwise', () => {
    const plan = planOf([line(1, 1, 20), line(2, 2, 90, { cyclesUntilService: 60, serviceDate: '2026-12-24T12:00:00Z', priority: 'Medium' })])
    const rows = priorityRows(plan, [engine(1), engine(2)], 6)
    expect(rows[0]?.serviceText).toBe('Now')
    expect(rows[1]?.serviceText).toMatch(/Dec 2[45]/) // the date in local time
    expect(rows[1]?.priority).toBe('Medium')
  })
})

describe('reasonWithRul', () => {
  it('replaces the planner RUL and keeps the rest of the reason', () => {
    expect(reasonWithRul('Fan drift + HPC drift + RUL 20', 20.6, false)).toBe('Fan drift + HPC drift + RUL 21')
    expect(reasonWithRul('RUL 125+', 125, true)).toBe('RUL 125+')
    expect(reasonWithRul('HPC drift', 12.2, false)).toBe('HPC drift + RUL 12') // no RUL part: one is added
  })
})
