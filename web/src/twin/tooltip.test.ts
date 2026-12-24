import { describe, expect, it } from 'vitest'
import { TOOLTIP, tooltipPlace } from './tooltip'

/** Distance from the centre of the lens to the nearest point of the tooltip. */
const clearance = (x: number, y: number, p: { left: number; top: number }) =>
  Math.hypot(Math.max(p.left - x, 0, x - p.left - TOOLTIP.width), Math.max(p.top - y, 0, y - p.top - TOOLTIP.height))

describe('tooltipPlace', () => {
  it('stands right of the pointer, and left of it at the edge or beside the drawer', () => {
    expect(tooltipPlace(300, 200, 1100, 700).left).toBe(316)
    expect(tooltipPlace(1000, 200, 1100, 700).left).toBe(1000 - 16 - TOOLTIP.width)
    expect(tooltipPlace(600, 200, 700, 700).left).toBe(600 - 16 - TOOLTIP.width)
  })
  it.each([[1100, 700, 119], [290, 466, 80]])('never covers the lens where a stage of %i x %i has room', (width, height, lens) => {
    for (const x of [0.2, 0.5, 0.8]) for (const y of [0.3, 0.5, 0.9]) {
      const p = tooltipPlace(x * width, y * height, width, height, lens)
      expect(clearance(x * width, y * height, p), `${x}, ${y}`).toBeGreaterThanOrEqual(lens)
      expect(p.top).toBeGreaterThanOrEqual(0)
      expect(p.top + TOOLTIP.height).toBeLessThanOrEqual(height)
    }
  })
})
