import { describe, expect, it } from 'vitest'
import { onSlow, startResolution } from './resolution'

describe('resolution', () => {
  it('starts at the pixel ratio of the screen, within 1 and 2', () => {
    expect([0.8, 1, 1.5, 2, 3].map((r) => startResolution(r).dpr)).toEqual([1, 1, 1.5, 2, 2])
  })
  it('lowers it while that raises the frame rate', () => {
    const first = onSlow(startResolution(2), 20)
    expect(first.dpr).toBe(1.5)
    const second = onSlow(first, 30)
    expect(second.dpr).toBe(1)
    expect(onSlow(second, 38)).toMatchObject({ dpr: 1, settled: true, slow: true }) // the floor
  })
  it('goes back to full sharpness when the browser caps the rate, and stays there', () => {
    const back = onSlow(onSlow(startResolution(2), 30), 30)
    expect(back).toMatchObject({ dpr: 2, settled: true, slow: false })
    expect(onSlow(back, 12)).toBe(back)
  })
  it('undoes only the step that did not help', () => {
    expect(onSlow(onSlow(onSlow(startResolution(2), 20), 30), 30)).toMatchObject({ dpr: 1.5, settled: true })
  })
  it('changes nothing on a screen that is already at 1, but tells a slow machine from a 30 fps cap', () => {
    expect(onSlow(startResolution(1), 20)).toMatchObject({ dpr: 1, settled: true, slow: true })
    expect(onSlow(startResolution(1), 30)).toMatchObject({ dpr: 1, settled: true, slow: false })
  })
})
