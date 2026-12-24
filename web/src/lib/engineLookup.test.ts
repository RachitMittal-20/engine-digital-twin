// lookUpEngine (engineLookup.ts): when the Engine page may say an engine is not in the fleet (ADR-0050).
import { describe, expect, it } from 'vitest'
import type { EngineDetail, EngineSnapshot, ServiceRecommendation } from '../api/types'
import { lookUpEngine, type LookupInput } from './engineLookup'

const snapshotEngine: EngineSnapshot = {
  id: 40, cycle: 310, totalCycles: 313, rul: 12, rulAtCap: false, health: 9, status: 'Critical',
  components: { Fan: 1, Lpc: 2, Hpc: 3, Combustor: 4, Hpt: 5, Lpt: 6, Nozzle: 7 }, newAnomalies: [],
}
const line: ServiceRecommendation = {
  rank: 1, engineId: 40, currentCycle: 313, predictedRul: 12, serviceCycle: 313, cyclesUntilService: 0, daysUntilService: 0,
  serviceDate: '2026-12-24T09:00:00Z', priority: 'Immediate', status: 'Critical', health: 9, reason: 'RUL 12', affectedDerived: [],
}
const detail = (inFleet: boolean): EngineDetail => ({
  id: 40, inFleet, cycle: 313, totalCycles: 313, lifecycle: 1, status: 'Critical', rul: 11, rulAtCap: false, trueRul: 20,
  health: 8, rulScore: 9, anomalyPenalty: 1, componentDisclaimer: 'Indicative.',
  components: (['Fan', 'Lpc', 'Hpc', 'Combustor', 'Hpt', 'Lpt', 'Nozzle'] as const).map((id, i) => ({
    id, name: id, role: 'Derived', score: i * 10, status: 'Critical', drift: 1, sensors: [],
  })),
  activeAnomalies: [], recommendation: line, sensors: {},
})
const input = (part: Partial<LookupInput>): LookupInput => ({ id: 40, ready: true, live: undefined, departed: undefined, answer: null, ...part })

describe('lookUpEngine', () => {
  it('is loading before the first snapshot, whatever else is known', () => {
    expect(lookUpEngine(input({ ready: false }))).toEqual({ kind: 'loading' })
    expect(lookUpEngine(input({ ready: false, answer: { id: 40, detail: null } }))).toEqual({ kind: 'loading' })
  })

  it('shows a running engine from the snapshot without asking the API', () => {
    expect(lookUpEngine(input({ live: snapshotEngine }))).toEqual({ kind: 'found', engine: snapshotEngine, departure: undefined })
  })

  it('uses the departure this page saw', () => {
    const departed = { engine: snapshotEngine, plan: line, event: null }
    expect(lookUpEngine(input({ departed }))).toEqual({ kind: 'found', engine: snapshotEngine, departure: departed })
  })

  it('stays loading until the API has answered for this id', () => {
    expect(lookUpEngine(input({}))).toEqual({ kind: 'loading' })
    expect(lookUpEngine(input({ answer: { id: 7, detail: null } }))).toEqual({ kind: 'loading' }) // the id shown before
  })

  it('says an engine is absent only after a 404', () => {
    expect(lookUpEngine(input({ answer: { id: 40, detail: null } }))).toEqual({ kind: 'absent' })
  })

  it('stays loading for an engine that has joined but is not in the snapshot yet', () => {
    expect(lookUpEngine(input({ answer: { id: 40, detail: detail(true) } }))).toEqual({ kind: 'loading' })
  })

  it('shows the final state of an engine that left before the page was loaded', () => {
    const result = lookUpEngine(input({ answer: { id: 40, detail: detail(false) } }))
    expect(result).toMatchObject({
      kind: 'found',
      engine: { id: 40, cycle: 313, rul: 11, health: 8, status: 'Critical', components: { Fan: 0, Nozzle: 60 }, newAnomalies: [] },
      departure: { plan: line, event: null },
    })
  })
})
