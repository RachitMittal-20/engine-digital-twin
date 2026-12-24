// recordDepartures (state/departures.ts): what is kept when an engine is serviced out of the fleet (ADR-0039).
import { describe, expect, it } from 'vitest'
import type { EngineSnapshot, FleetSnapshot, ServiceEvent, ServiceRecommendation } from '../api/types'
import { recordDepartures } from './departures'

const engine = (id: number, cycle: number): EngineSnapshot => ({
  id, cycle, totalCycles: 100, rul: 12, rulAtCap: false, health: 9, status: 'Critical',
  components: { Fan: 1, Lpc: 1, Hpc: 1, Combustor: 1, Hpt: 1, Lpt: 1, Nozzle: 1 }, newAnomalies: [],
})
const plan = (engineId: number): ServiceRecommendation => ({
  rank: 1, engineId, currentCycle: 100, predictedRul: 12, serviceCycle: 100, cyclesUntilService: 0, daysUntilService: 0,
  serviceDate: '2026-12-24T09:00:00Z', priority: 'Immediate', status: 'Critical', health: 9, reason: 'RUL 12', affectedDerived: [],
})
const swap = (engineId: number, replacedBy: number): ServiceEvent => ({ type: 'Serviced', engineId, cycle: 100, replacedBy, replacementCycle: 40 })
const snapshot = (tick: number, engines: EngineSnapshot[], events: ServiceEvent[] = []): FleetSnapshot => ({
  tick, time: '2026-12-24T09:00:00Z', speed: 1, tickIntervalMs: 750, counts: { healthy: 0, watch: 0, critical: engines.length, serviced: 0 }, engines, events,
  maintenance: { tick, time: '2026-12-24T09:00:00Z', safetyMarginCycles: 30, cyclesPerDay: 6, items: engines.map((e) => plan(e.id)) },
})

describe('recordDepartures', () => {
  const before = snapshot(1, [engine(1, 100), engine(2, 50)])
  const after = snapshot(2, [engine(2, 51), engine(7, 40)], [swap(1, 7)])

  it('keeps the last-known engine, its plan line and the event', () => {
    expect(recordDepartures({}, before, after)).toEqual({ 1: { engine: engine(1, 100), plan: plan(1), event: swap(1, 7) } })
  })

  it('keeps the engine without an event when the event was missed during a reconnect', () => {
    expect(recordDepartures({}, before, { ...after, events: [] })[1]).toMatchObject({ engine: { id: 1 }, event: null })
  })

  it('returns the same object when nobody left or came back', () => {
    const kept = recordDepartures({}, before, after)
    expect(recordDepartures(kept, after, snapshot(3, [engine(2, 52), engine(7, 41)]))).toBe(kept)
  })

  it('forgets an engine that rotated back into the fleet', () => {
    const kept = recordDepartures({}, before, after)
    expect(recordDepartures(kept, after, snapshot(3, [engine(1, 30), engine(2, 52), engine(7, 41)]))).toEqual({})
  })

  it('records nothing for an id that was never seen, nor on the first snapshot', () => {
    expect(recordDepartures({}, null, after)).toEqual({})
    expect(recordDepartures({}, before, after)[9999]).toBeUndefined()
  })
})
