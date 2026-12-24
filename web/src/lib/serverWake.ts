// Waiting for a server that may be asleep (ADR-0055). The free hosting plan stops the API when nobody uses it, and the
// first request then takes up to a minute. waitForServer asks until it answers; state/serverStore.ts keeps the phase
// and pages/ServerGate.tsx shows it. No DOM and no fetch in here, so it is tested with a fake clock (serverWake.test.ts).

/** A new question is asked this often. */
export const POLL_MS = 3_000
/** After this long the server is given up, and the page error screen appears. */
export const LIMIT_MS = 120_000
/**
 * One question is dropped after this long. Longer than POLL_MS on purpose, so questions overlap: a host may hold a
 * request until the server is up, and a slow network may need more than 3 s for an answer.
 */
export const ATTEMPT_MS = 10_000

/**
 *   checking : first question asked, no answer yet: the page is shown as usual, so a server that is up costs no delay
 *   waking   : the first question failed or took longer than POLL_MS
 *   ready    : the server answered
 *   failed   : no answer in LIMIT_MS
 */
export type ServerPhase = 'checking' | 'waking' | 'ready' | 'failed'

export interface WaitOptions {
  /** Asks once: true when the server is up. May reject. Called with a signal that ends the attempt. */
  probe: (signal: AbortSignal) => Promise<boolean>
  /** Called at most once, when the server does not answer at once. */
  onWaking: () => void
}

/** Resolves to true when the server answers and to false after LIMIT_MS. Leaves no timer or request behind. */
export function waitForServer({ probe, onWaking }: WaitOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const open = new Set<AbortController>()
    let settled = false
    let waking = false

    const settle = (answered: boolean) => {
      if (settled) return
      settled = true
      clearInterval(poll)
      clearTimeout(limit)
      for (const attempt of open) attempt.abort()
      resolve(answered)
    }

    const notYet = () => {
      if (settled || waking) return
      waking = true
      onWaking()
    }

    const ask = async () => {
      const attempt = new AbortController()
      open.add(attempt)
      const timeout = setTimeout(() => attempt.abort(), ATTEMPT_MS)
      try {
        if (await probe(attempt.signal)) settle(true)
        else notYet()
      } catch {
        notYet() // refused, timed out, or an error page of the host without CORS headers
      } finally {
        clearTimeout(timeout)
        open.delete(attempt)
      }
    }

    const poll = setInterval(() => {
      notYet()
      void ask()
    }, POLL_MS)
    const limit = setTimeout(() => settle(false), LIMIT_MS)
    void ask()
  })
}

/** What pages/ServerGate.tsx shows. Live data proves that the server is up, whatever the health checks say. */
export function gateView(phase: ServerPhase, hasLiveData: boolean): 'page' | 'waking' | 'failed' {
  if (hasLiveData || phase === 'checking' || phase === 'ready') return 'page'
  return phase
}

/** Whole seconds since `startedAt`, never negative: the two times may come from different ticks. */
export const elapsedSeconds = (startedAt: number, now: number): number => Math.max(0, Math.floor((now - startedAt) / 1000))

/** Thrown by ServerGate when the server is given up; lib/routeError.ts words it for the error screen. */
export class ServerAsleepError extends Error {
  constructor(url: string) {
    super(`No answer from ${url} in ${LIMIT_MS / 1000} s`)
    this.name = 'ServerAsleepError'
  }
}
