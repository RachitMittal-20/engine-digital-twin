// Checks the twin page's data rules (twinData.ts, ADR-0044, ADR-0045).
import { describe, expect, it } from 'vitest'
import type { ActiveAnomaly, SensorDrift, ServiceRecommendation } from '../api/types'
import { MIN_CYCLES_LEFT, anomaliesOf, parseEngineParam, pickDefaultEngine, topSensor } from './twinData'

const line = (rank: number, engineId: number, status: ServiceRecommendation['status']) => ({ rank, engineId, status }) as ServiceRecommendation
/** An engine with `left` cycles of its trajectory still to be replayed. */
const engine = (id: number, left: number) => ({ id, cycle: 200 - left, totalCycles: 200 })

describe('parseEngineParam', () => {
  it.each([[null, 'none'], ['', 'none'], ['  ', 'none'], ['14', 'id'], [' 14 ', 'id'], ['0', 'invalid'], ['-3', 'invalid'], ['1.5', 'invalid'], ['abc', 'invalid'], ['1e3', 'invalid']])('%j is %s', (raw, kind) => {
    expect(parseEngineParam(raw).kind).toBe(kind)
  })
  it('reads the number', () => expect(parseEngineParam('14')).toEqual({ kind: 'id', id: 14 }))
})

describe('pickDefaultEngine', () => {
  it('takes the first line of the plan that stays long enough, by rank and not by position', () => {
    const plan = [line(3, 7, 'Watch'), line(2, 14, 'Critical'), line(1, 46, 'Critical')]
    expect(pickDefaultEngine(plan, [engine(46, 90), engine(14, 90), engine(7, 90)])).toBe(46)
    expect(pickDefaultEngine(plan, [engine(46, 7), engine(14, 90), engine(7, 90)])).toBe(14)
  })
  it('counts exactly the limit as long enough, and one cycle less as too short', () => {
    const plan = [line(1, 46, 'Critical'), line(2, 14, 'Watch')]
    expect(pickDefaultEngine(plan, [engine(46, MIN_CYCLES_LEFT), engine(14, 90)])).toBe(46)
    expect(pickDefaultEngine(plan, [engine(46, MIN_CYCLES_LEFT - 1), engine(14, 90)])).toBe(14)
  })
  it('passes over a Healthy engine, however urgent and however long it stays', () => {
    const plan = [line(1, 5, 'Healthy'), line(2, 9, 'Healthy'), line(3, 30, 'Watch')]
    expect(pickDefaultEngine(plan, [engine(5, 90), engine(9, 90), engine(30, 90)])).toBe(30)
    expect(pickDefaultEngine(plan, [engine(5, 90), engine(9, 90), engine(30, 7)])).toBe(30)
  })
  it('takes the not-Healthy engine that stays longest when none stays long enough', () => {
    const plan = [line(1, 5, 'Healthy'), line(2, 46, 'Critical'), line(3, 14, 'Watch'), line(4, 7, 'Watch')]
    expect(pickDefaultEngine(plan, [engine(5, 90), engine(46, 7), engine(14, 50), engine(7, 20)])).toBe(14)
  })
  it('keeps the more urgent engine when two stay equally long', () => {
    const plan = [line(3, 7, 'Watch'), line(2, 14, 'Critical'), line(1, 46, 'Critical')]
    expect(pickDefaultEngine(plan, [engine(46, 7), engine(14, 50), engine(7, 50)])).toBe(14)
  })
  it('treats an engine that is not in the fleet list as having nothing left', () => {
    expect(pickDefaultEngine([line(1, 46, 'Critical'), line(2, 14, 'Watch')], [engine(14, 90)])).toBe(14)
    expect(pickDefaultEngine([line(1, 46, 'Critical'), line(2, 14, 'Watch')], [engine(14, 5)])).toBe(14)
  })
  it('opens an all-Healthy fleet on its most urgent engine, and copes with an empty plan', () => {
    expect(pickDefaultEngine([line(1, 5, 'Healthy'), line(2, 9, 'Healthy')], [engine(5, 90), engine(9, 90)])).toBe(5)
    expect(pickDefaultEngine([], [])).toBeNull()
  })
})

it('topSensor weighs the drift like the server does, whatever its sign', () => {
  const s = (sensor: string, weight: number, z: number) => ({ sensor, symbol: sensor, weight, z }) as SensorDrift
  expect(topSensor([s('s3', 1, 2), s('s7', 1, -4), s('s9', 0.5, 6)])?.sensor).toBe('s7')
  expect(topSensor([])).toBeNull()
})

it('anomaliesOf finds every anomaly on a linked sensor, strongest first', () => {
  const a = (sensor: string, component: string, components: string[], z: number) => ({ sensor, component, components, z }) as ActiveAnomaly
  const list = [a('s11', 'Hpc', ['Hpc', 'Combustor'], 3.2), a('s12', 'Combustor', ['Combustor'], -5), a('s4', 'Lpt', ['Lpt'], 9)]
  expect(anomaliesOf(list, 'Combustor').map((x) => x.sensor)).toEqual(['s12', 's11'])
  expect(anomaliesOf(list, 'Fan')).toEqual([])
})
