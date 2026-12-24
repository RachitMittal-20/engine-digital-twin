// niceAxis and formatTick (lib/axis.ts): bounds are round, contain the data, and every tick label is different.
import { describe, expect, it } from 'vitest'
import { formatTick, niceAxis } from './axis'

const labels = (lo: number, hi: number) => {
  const { min, max, step } = niceAxis(lo, hi)
  return Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => formatTick(min + i * step, step))
}

describe('niceAxis', () => {
  // Ranges of the size the C-MAPSS sensors really have: narrow on a large value, small ratios, wide.
  it.each([[2387.96, 2388.17], [8.3412, 8.5177], [0.0201, 0.0312], [1571.3, 1612.9], [9021, 9244], [70, 130], [-0.3, 0.3]])(
    'contains %d to %d on whole steps with 3 to 6 distinct labels',
    (lo, hi) => {
      const { min, max } = niceAxis(lo, hi)
      expect(min).toBeLessThanOrEqual(lo)
      expect(max).toBeGreaterThanOrEqual(hi)
      const ticks = labels(lo, hi)
      expect(ticks.length).toBeGreaterThanOrEqual(3)
      expect(ticks.length).toBeLessThanOrEqual(6)
      expect(new Set(ticks).size).toBe(ticks.length)
    },
  )

  it('prints the decimals of the step', () => {
    expect(labels(2387.96, 2388.17)).toEqual(['2387.9', '2388.0', '2388.1', '2388.2'])
    expect(labels(70, 130)).toEqual(['60', '80', '100', '120', '140'])
  })
})
