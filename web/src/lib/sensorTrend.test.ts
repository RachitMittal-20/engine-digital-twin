// sensorTrend (lib/sensorTrend.ts): the band, the out-of-range rule (|z| >= threshold, inclusive), the window and the axis.
import { describe, expect, it } from 'vitest'
import type { EngineHistory, SensorBaseline } from '../api/types'
import { formatSensor, sensorTrend, zScore } from './sensorTrend'

const baseline: SensorBaseline = { sensor: 's3', symbol: 'T30', description: 'Total temperature at HPC outlet', units: '°R', mean: 100, std: 2 }

function history(values: number[], firstCycle = 1): EngineHistory {
  const cycles = values.map((_, i) => firstCycle + i)
  return { id: 1, lifecycle: 1, cycles, rul: cycles.map(() => 100), trueRul: cycles.map(() => 100), health: cycles.map(() => 90), sensors: { s3: values } }
}

describe('zScore', () => {
  it('is signed and measured in baseline standard deviations', () => {
    expect(zScore(106, baseline)).toBe(3)
    expect(zScore(95, baseline)).toBe(-2.5)
  })
})

describe('sensorTrend', () => {
  it('builds the band as mean -/+ threshold x std', () => {
    const t = sensorTrend(history([100, 101]), 's3', baseline, 3, 50)!
    expect([t.low, t.high, t.mean]).toEqual([94, 106, 100])
  })

  it('marks |z| >= threshold, inclusive, on both sides', () => {
    // 106 is exactly +3 sigma, 94 exactly -3: both count (ADR-0012 uses >=); 105.9 does not.
    const t = sensorTrend(history([100, 106, 105.9, 94, 93]), 's3', baseline, 3, 50)!
    expect(t.outOfRange).toEqual([[2, 106], [4, 94], [5, 93]])
  })

  it('keeps only the newest maxCycles points, with real cycle numbers', () => {
    const t = sensorTrend(history([1, 2, 3, 4, 5].map((v) => 100 + v), 10), 's3', baseline, 3, 2)!
    expect(t.points).toEqual([[13, 104], [14, 105]])
    expect(t.latest).toEqual({ cycle: 14, value: 105, z: 2.5 })
  })

  it('always fits the band and every point inside the y axis', () => {
    const t = sensorTrend(history([100, 130, 70]), 's3', baseline, 3, 50)!
    expect(t.yMin).toBeLessThan(70)
    expect(t.yMax).toBeGreaterThan(130)
    const calm = sensorTrend(history([100, 100.5]), 's3', baseline, 3, 50)!
    expect(calm.yMin).toBeLessThan(94) // the band is inside the axis even when the data is calm
    expect(calm.yMax).toBeGreaterThan(106)
  })

  it('returns null when the history has no series for the sensor', () => {
    expect(sensorTrend({ ...history([100]), sensors: {} }, 's3', baseline, 3, 50)).toBeNull()
  })

  it('has no latest point for an empty window', () => {
    const t = sensorTrend(history([]), 's3', baseline, 3, 50)!
    expect(t.points).toEqual([])
    expect(t.latest).toBeNull()
    expect(Number.isFinite(t.yMin) && Number.isFinite(t.yMax)).toBe(true)
  })
})

describe('formatSensor', () => {
  it('keeps 5 significant digits and drops trailing zeros', () => {
    expect(formatSensor(1589.30012)).toBe('1589.3')
    expect(formatSensor(0.012345678)).toBe('0.012346')
    expect(formatSensor(2388)).toBe('2388')
  })
})
