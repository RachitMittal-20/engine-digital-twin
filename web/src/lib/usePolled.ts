// Fetches a REST resource now and then every `intervalMs` while the calling component is mounted. The last good answer
// is kept through a failed poll, so a card does not blank out on one hiccup; `error` carries the server's message.
// Used by the Overview's model card for GET /api/model (step 7): latency and predictions served change every tick, but a
// 5 s refresh is plenty and is not pushed by the hub (ADR-0018).
import { useEffect, useState } from 'react'

export interface Polled<T> {
  data: T | null
  error: string | null
}

export function usePolled<T>(fetcher: (signal: AbortSignal) => Promise<T>, intervalMs: number): Polled<T> {
  const [state, setState] = useState<Polled<T>>({ data: null, error: null })

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    // One poll, then schedule the next; requests never overlap.
    const run = async () => {
      try {
        const data = await fetcher(controller.signal)
        setState({ data, error: null })
      } catch (error) {
        if (controller.signal.aborted) return
        setState((s) => ({ data: s.data, error: error instanceof Error ? error.message : String(error) }))
      }
      if (!controller.signal.aborted) timer = setTimeout(run, intervalMs)
    }
    void run()
    return () => {
      controller.abort()
      if (timer) clearTimeout(timer)
    }
  }, [fetcher, intervalMs])

  return state
}
