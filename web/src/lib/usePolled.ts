// Fetches a REST resource now and then every `intervalMs` while the calling component is mounted. The last good answer
// is kept through a failed poll, so a card does not blank out on one hiccup; `error` carries the server's message.
// `once` stops after the first good answer (a failure is still retried): for data that can no longer change.
// A null fetcher asks for nothing: the twin page has no engine until the fleet arrives or the URL names a real one (step 9).
// Used by the Overview's model card (GET /api/model, 5 s, step 7) and the Engine and twin pages (pages/engine/useEngineData.ts), which
// switches to `once` when its engine leaves the fleet, so one last request picks up the final cycle (ADR-0039).
import { useEffect, useState } from 'react'

export interface Polled<T> {
  data: T | null
  error: string | null
}

export function usePolled<T>(fetcher: ((signal: AbortSignal) => Promise<T>) | null, intervalMs: number, once = false): Polled<T> {
  const [state, setState] = useState<Polled<T>>({ data: null, error: null })

  useEffect(() => {
    if (!fetcher) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    // One poll, then schedule the next; requests never overlap.
    const run = async () => {
      try {
        const data = await fetcher(controller.signal)
        setState({ data, error: null })
        if (once) return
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
  }, [fetcher, intervalMs, once])

  return state
}
