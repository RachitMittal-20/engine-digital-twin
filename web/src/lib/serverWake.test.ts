// Tests for waiting on a sleeping server (lib/serverWake.ts, ADR-0055), on a fake clock.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { describeRouteError } from './routeError'
import { ATTEMPT_MS, LIMIT_MS, POLL_MS, ServerAsleepError, elapsedSeconds, gateView, waitForServer } from './serverWake'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

// Starts waiting and records what happens; `probe` is what one question does.
function wait(probe: (signal: AbortSignal) => Promise<boolean>) {
  const seen = { probes: 0, waking: 0, result: undefined as boolean | undefined }
  const done = waitForServer({
    probe: (signal) => {
      seen.probes += 1
      return probe(signal)
    },
    onWaking: () => {
      seen.waking += 1
    },
  }).then((answered) => {
    seen.result = answered
  })
  return { seen, done }
}

// A request the host holds open: it ends only when it is aborted.
const held = (signal: AbortSignal) =>
  new Promise<boolean>((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')))
  })

describe('waitForServer', () => {
  it('never reports waking when the server is up, and asks only once', async () => {
    const { seen, done } = wait(() => Promise.resolve(true))
    await done
    await vi.advanceTimersByTimeAsync(LIMIT_MS)
    expect(seen).toEqual({ probes: 1, waking: 0, result: true })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('reports waking at once when the first question fails, then asks every 3 s until an answer', async () => {
    let up = false
    const { seen } = wait(() => (up ? Promise.resolve(true) : Promise.reject(new TypeError('Failed to fetch'))))
    await vi.advanceTimersByTimeAsync(0)
    expect(seen).toMatchObject({ probes: 1, waking: 1 })

    await vi.advanceTimersByTimeAsync(4 * POLL_MS)
    expect(seen).toMatchObject({ probes: 5, waking: 1, result: undefined })

    up = true
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(seen).toEqual({ probes: 6, waking: 1, result: true })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('reports waking after 3 s when the host holds the first request', async () => {
    const { seen } = wait(held)
    await vi.advanceTimersByTimeAsync(POLL_MS - 1)
    expect(seen.waking).toBe(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(seen.waking).toBe(1)
  })

  it('accepts a slow answer to an earlier question and drops the others', async () => {
    const signals: AbortSignal[] = []
    const { seen } = wait((signal) => {
      signals.push(signal)
      return signals.length === 1 ? new Promise((resolve) => setTimeout(() => resolve(true), 5_000)) : held(signal)
    })
    await vi.advanceTimersByTimeAsync(5_000)
    expect(seen).toEqual({ probes: 2, waking: 1, result: true })
    expect(signals[1]!.aborted).toBe(true)
  })

  it('counts an answer that is not the ping answer as no answer', async () => {
    const { seen } = wait(() => Promise.resolve(false))
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(seen).toMatchObject({ probes: 2, waking: 1, result: undefined })
  })

  it('gives up after 120 s, not before, and leaves nothing running', async () => {
    const signals: AbortSignal[] = []
    const { seen } = wait((signal) => {
      signals.push(signal)
      return held(signal)
    })
    await vi.advanceTimersByTimeAsync(LIMIT_MS - 1)
    expect(seen.result).toBeUndefined()
    // Each question is dropped after 10 s, so at most four are open at a time.
    expect(signals.filter((s) => !s.aborted).length).toBeLessThanOrEqual(Math.ceil(ATTEMPT_MS / POLL_MS))
    await vi.advanceTimersByTimeAsync(1)
    expect(seen.result).toBe(false)
    expect(signals.every((s) => s.aborted)).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('gateView', () => {
  it('shows the page while checking, so a server that is up costs no delay', () => {
    expect(gateView('checking', false)).toBe('page')
    expect(gateView('ready', false)).toBe('page')
  })

  it('shows the waking screen, then the error, unless live data arrives', () => {
    expect(gateView('waking', false)).toBe('waking')
    expect(gateView('failed', false)).toBe('failed')
    expect(gateView('waking', true)).toBe('page')
    expect(gateView('failed', true)).toBe('page')
  })
})

describe('texts', () => {
  it('counts whole seconds from zero', () => {
    expect(elapsedSeconds(1_000, 900)).toBe(0)
    expect(elapsedSeconds(1_000, 13_999)).toBe(12)
  })

  it('ends on the "This page did not load" screen', () => {
    const text = describeRouteError(new ServerAsleepError('https://example.onrender.com/api/ping'))
    expect(text.title).toBe('This page did not load')
    expect(text.description).toContain('did not start')
    expect(text.detail).toBe('No answer from https://example.onrender.com/api/ping in 120 s')
  })
})
