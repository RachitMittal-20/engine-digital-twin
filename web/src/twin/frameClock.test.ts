// FrameClock must behave like the THREE.Clock it replaces inside React Three Fiber (ADR-0054). Both run through the same
// steps on a hand-moved performance.now(), and every reading must agree.
import { Clock } from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FrameClock } from './frameClock'

let now = 0

beforeEach(() => {
  now = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.spyOn(console, 'warn').mockImplementation(() => {}) // Clock's own deprecation warning
})
afterEach(() => vi.restoreAllMocks())

/** What a sequence of steps reads from a clock: delta and elapsed after each. */
function run(clock: Clock | FrameClock): number[] {
  const seen: number[] = []
  const frame = (ms: number) => {
    now += ms
    seen.push(clock.getDelta(), clock.elapsedTime)
  }
  frame(500) // the first frame starts the clock and reads 0
  frame(16)
  frame(17)
  // What fiber's setFrameloop does when the tab is hidden and shown again.
  now += 5
  clock.stop()
  clock.elapsedTime = 0
  frame(3000) // stopped: nothing is counted
  clock.start()
  clock.elapsedTime = 0
  frame(16) // the pause must not come out as one huge step
  now += 20
  seen.push(clock.getElapsedTime())
  return seen
}

describe('FrameClock', () => {
  it('reads the same as THREE.Clock through start, frames, stop and restart', () => {
    const expected = run(new Clock())
    now = 1000
    const actual = run(new FrameClock())
    expect(actual).toHaveLength(expected.length)
    actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i]!, 9))
  })

  it('does not warn', () => {
    new FrameClock().getDelta()
    expect(console.warn).not.toHaveBeenCalled()
  })
})
