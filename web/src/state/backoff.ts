// Reconnect delays for the SignalR client (used by fleetStore.ts for both the first start and automatic reconnects).
// Exponential with a cap and jitter: quick retries when the API restarts, no hammering when it stays down, and
// several open dashboards do not retry in lock-step. Pure: the random source is passed in (tested in backoff.test.ts).

export interface BackoffOptions {
  /** Delay of the first retry before jitter, in ms. */
  baseMs: number
  /** Growth per attempt. */
  factor: number
  /** Largest delay before jitter, in ms. */
  capMs: number
  /** Jitter as a fraction of the delay: 0.2 means the result lies in [0.8 d, 1.2 d]. */
  jitter: number
}

/** 0.5 s, 1 s, 2 s, 4 s, 8 s, then 15 s forever, each +-20%. Never gives up: a demo screen should heal by itself. */
export const DEFAULT_BACKOFF: BackoffOptions = { baseMs: 500, factor: 2, capMs: 15_000, jitter: 0.2 }

/**
 * Delay before retry number `attempt` (0 for the first retry). `random` returns a number in [0, 1).
 * Called by fleetStore's start loop and by the SignalR retry policy (previousRetryCount is the attempt).
 */
export function backoffDelay(attempt: number, random: () => number = Math.random, options: BackoffOptions = DEFAULT_BACKOFF): number {
  const n = Math.max(0, Math.floor(attempt))
  const raw = Math.min(options.capMs, options.baseMs * options.factor ** n)
  const spread = 1 - options.jitter + 2 * options.jitter * random()
  return Math.round(raw * spread)
}
