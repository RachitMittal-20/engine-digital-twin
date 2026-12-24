// Checks the twin page's data rules (twinData.ts, ADR-0044).
import { describe, expect, it } from 'vitest'
import type { ActiveAnomaly, SensorDrift, ServiceRecommendation } from '../api/types'
import { anomaliesOf, parseEngineParam, pickDefaultEngine, topSensor } from './twinData'

const line = (rank: number, engineId: number, status: ServiceRecommendation['status']) => ({ rank, engineId, status }) as ServiceRecommendation

describe('parseEngineParam', () => {
  it.each([[null, 'none'], ['', 'none'], ['  ', 'none'], ['14', 'id'], [' 14 ', 'id'], ['0', 'invalid'], ['-3', 'invalid'], ['1.5', 'invalid'], ['abc', 'invalid'], ['1e3', 'invalid']])('%j is %s', (raw, kind) => {
    expect(parseEngineParam(raw).kind).toBe(kind)
  })
  it('reads the number', () => expect(parseEngineParam('14')).toEqual({ kind: 'id', id: 14 }))
})

describe('pickDefaultEngine', () => {
  it('takes the first line of the plan, by rank and not by position', () => {
    expect(pickDefaultEngine([line(2, 14, 'Critical'), line(1, 46, 'Critical'), line(3, 7, 'Watch')])).toBe(46)
  })
  it('passes over a Healthy engine while any other is planned', () => {
    expect(pickDefaultEngine([line(1, 5, 'Healthy'), line(2, 9, 'Healthy'), line(3, 30, 'Watch')])).toBe(30)
  })
  it('opens an all-Healthy fleet on its first line, and copes with an empty plan', () => {
    expect(pickDefaultEngine([line(1, 5, 'Healthy'), line(2, 9, 'Healthy')])).toBe(5)
    expect(pickDefaultEngine([])).toBeNull()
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
