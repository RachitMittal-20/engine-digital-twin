import { describe, expect, it } from 'vitest'
import { COMPONENT_IDS } from './engineLayout'
import { SWEEP, partCentre, sweepAt } from './lensRest'

describe('sweepAt', () => {
  const target = partCentre('Hpc')
  it('passes over every part and settles on the target', () => {
    const seen = Array.from({ length: 100 }, (_, i) => sweepAt((i / 99) * SWEEP.along, target))
    for (const id of COMPONENT_IDS.filter((c) => c !== 'Nozzle')) {
      expect(Math.min(...seen.map((s) => Math.abs(s - partCentre(id)))), id).toBeLessThan(0.15)
    }
    expect(sweepAt(SWEEP.along + SWEEP.back, target)).toBeCloseTo(target, 10)
    expect(sweepAt(1000, target)).toBeCloseTo(target, 10)
  })
  it('never jumps', () => {
    for (let t = 0; t < 8; t += 1 / 60) expect(Math.abs(sweepAt(t + 1 / 60, target) - sweepAt(t, target))).toBeLessThan(0.04)
  })
})
