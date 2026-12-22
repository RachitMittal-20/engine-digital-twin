// backoffDelay (state/backoff.ts): the SignalR reconnect schedule used by fleetStore.
import { describe, expect, it } from 'vitest'
import { DEFAULT_BACKOFF, backoffDelay } from './backoff'

const mid = () => 0.5 // no jitter: spread = 1

describe('backoffDelay', () => {
  it('doubles from 500 ms and stops at the 15 s cap', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 20].map((a) => backoffDelay(a, mid))).toEqual([500, 1000, 2000, 4000, 8000, 15000, 15000, 15000])
  })

  it('keeps jitter within +-20%', () => {
    expect(backoffDelay(3, () => 0)).toBe(3200)
    expect(backoffDelay(3, () => 0.999999)).toBe(4800)
  })

  it('treats negative or fractional attempts as the nearest valid attempt', () => {
    expect(backoffDelay(-4, mid)).toBe(DEFAULT_BACKOFF.baseMs)
    expect(backoffDelay(2.9, mid)).toBe(2000)
  })
})
