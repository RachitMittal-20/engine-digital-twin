// Re-renders the caller every `intervalMs` with the current time. Used by LiveIndicator for "retrying in 4 s" and
// the stale-data check, and by the waking screen (pages/ServerGate.tsx) for the seconds so far; nothing else should tick on its own (the hub drives every other update).
import { useEffect, useState } from 'react'

export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}
