// Whether the API is awake (Zustand, ADR-0055). Apart from fleetStore because it is about the first load only: once the
// server has answered, the live connection reports every later interruption (LiveIndicator).
// Started once by main.tsx (watchServerStart); read by pages/ServerGate.tsx and components/LiveIndicator.tsx.
import { create } from 'zustand'
import { checkHealth } from '../api/client'
import { waitForServer, type ServerPhase } from '../lib/serverWake'
import { reconnectNow } from './fleetStore'

interface ServerStore {
  phase: ServerPhase
  /** Epoch ms of the first question, for the seconds on the waking screen. */
  startedAt: number
}

export const useServerStore = create<ServerStore>()(() => ({ phase: 'checking', startedAt: Date.now() }))

/** Asks /health until it answers or 120 s have passed. Called once by main.tsx. */
export async function watchServerStart(): Promise<void> {
  useServerStore.setState({ phase: 'checking', startedAt: Date.now() })
  const answered = await waitForServer({
    probe: checkHealth,
    onWaking: () => useServerStore.setState({ phase: 'waking' }),
  })
  useServerStore.setState({ phase: answered ? 'ready' : 'failed' })
  // The hub's own retries have slowed down to one in 15 s by now. The server is up, so do not wait for the next one.
  if (answered) reconnectNow()
}
