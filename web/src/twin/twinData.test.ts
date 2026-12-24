// Checks the twin page's data rules (twinData.ts, ADR-0044, ADR-0045).
import { describe, expect, it } from 'vitest'
import type { ActiveAnomaly, SensorDrift, ServiceRecommendation } from '../api/types'
import { MIN_CYCLES_LEFT, anomaliesOf, parseEngineParam, pickDefaultEngine, topSensor } from './twinData'

const line = (rank: number, engineId: number) => ({ rank, engineId }) as ServiceRecommendation
/** An engine with `left` cycles still to be replayed; every part but the Fan and the HPC is Healthy. */
const engine = (id: number, left: number, fan = 20, hpc = 95) => ({ id, cycle: 200 - left, totalCycles: 200, components: { Fan: fan, Lpc: 95, Hpc: hpc, Combustor: 95, Hpt: 95, Lpt: 95, Nozzle: 95 } })

describe('parseEngineParam', () => {
  it.each([[null, 'none'], ['', 'none'], ['  ', 'none'], ['14', 'id'], [' 14 ', 'id'], ['0', 'invalid'], ['-3', 'invalid'], ['1.5', 'invalid'], ['abc', 'invalid'], ['1e3', 'invalid']])('%j is %s', (raw, kind) => {
    expect(parseEngineParam(raw).kind).toBe(kind)
  })
  it('reads the number', () => expect(parseEngineParam('14')).toEqual({ kind: 'id', id: 14 }))
})

describe('pickDefaultEngine', () => {
  const plan = [line(3, 7), line(2, 14), line(1, 46)] // engine 46 is the most urgent
  it('takes the most urgent engine that stays long enough, by rank and not by position', () => {
    expect(pickDefaultEngine(plan, [engine(46, 90), engine(14, 90), engine(7, 90)])).toBe(46)
    expect(pickDefaultEngine(plan, [engine(46, 7), engine(14, 90), engine(7, 90)])).toBe(14)
  })
  it('counts exactly the limit as long enough, and one cycle less as too short', () => {
    expect(pickDefaultEngine(plan, [engine(46, MIN_CYCLES_LEFT), engine(14, 90)])).toBe(46)
    expect(pickDefaultEngine(plan, [engine(46, MIN_CYCLES_LEFT - 1), engine(14, 90)])).toBe(14)
  })
  it('passes over engines whose Fan and HPC are both Healthy, however urgent and however long they stay', () => {
    expect(pickDefaultEngine(plan, [engine(46, 90, 70, 70), engine(14, 90, 95, 69), engine(7, 90)])).toBe(14)
    expect(pickDefaultEngine(plan, [engine(46, 90, 95, 95), engine(14, 90, 95, 95), engine(7, 5)])).toBe(7)
  })
  it('does not count a derived part: only the Fan and the HPC', () => {
    const derived = engine(46, 90, 95, 95)
    derived.components.Combustor = 0
    expect(pickDefaultEngine(plan, [derived, engine(14, 5)])).toBe(14)
  })
  it('takes the one that stays longest when none stays long enough, and the more urgent one on a tie', () => {
    expect(pickDefaultEngine(plan, [engine(46, 7), engine(14, 20), engine(7, 50)])).toBe(7)
    expect(pickDefaultEngine(plan, [engine(46, 7), engine(14, 50), engine(7, 50)])).toBe(14)
  })
  it('ignores a plan line whose engine is not in the fleet list', () => {
    expect(pickDefaultEngine(plan, [engine(14, 5)])).toBe(14)
  })
  it('opens on the most urgent engine when nothing glows anywhere, and copes with an empty plan', () => {
    expect(pickDefaultEngine(plan, [engine(46, 5, 95), engine(14, 90, 95), engine(7, 90, 95)])).toBe(46)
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
