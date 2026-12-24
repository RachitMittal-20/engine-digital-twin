// The TopBar's connection state: a dot plus a word, from fleetStore.connection. "Live" pulses (not under reduced
// motion); "Stale" means connected but no snapshot for 3 tick intervals; "Offline" counts down to the next retry.
// While a sleeping server starts (serverStore, ADR-0055) failed attempts are expected, so it says "Connecting", not "Offline".
// The word is in a polite live region, so a screen reader hears changes of state, not every tick.
import { useFleetStore, type ConnectionInfo } from '../state/fleetStore'
import { useServerStore } from '../state/serverStore'
import { cn } from '../lib/cn'
import { useNow } from '../lib/useNow'
import { shownState, type ShownConnection } from '../lib/connectionState'

const LOOK: Record<ShownConnection, { dot: string; word: string }> = {
  live: { dot: 'bg-healthy', word: 'Live' },
  stale: { dot: 'bg-watch', word: 'Stale' },
  connecting: { dot: 'bg-ink-3', word: 'Connecting' },
  reconnecting: { dot: 'bg-watch', word: 'Reconnecting' },
  offline: { dot: 'bg-critical', word: 'Offline' },
  idle: { dot: 'bg-ink-3', word: 'Not connected' },
}

export interface LiveIndicatorProps {
  /** Overrides the store (styleguide samples). */
  connection?: ConnectionInfo
  speed?: number
  className?: string
}

export function LiveIndicator({ connection: given, speed: givenSpeed, className }: LiveIndicatorProps) {
  const stored = useFleetStore((s) => s.connection)
  const tickIntervalMs = useFleetStore((s) => s.snapshot?.tickIntervalMs)
  const storedSpeed = useFleetStore((s) => s.snapshot?.speed)
  const waking = useServerStore((s) => s.phase === 'waking')
  const now = useNow(1000)

  const connection = given ?? stored
  const speed = givenSpeed ?? storedSpeed
  const state = shownState(connection, tickIntervalMs, now)
  const shown = !given && waking && state !== 'live' ? 'connecting' : state
  const look = LOOK[shown]
  const retryIn = shown === 'offline' && connection.nextRetryAt ? Math.max(0, Math.ceil((connection.nextRetryAt - now) / 1000)) : null

  return (
    <div
      className={cn('glass inline-flex h-9 items-center gap-2 rounded-pill pl-3 pr-3.5 text-label', className)}
      title={connection.lastError ?? undefined}
    >
      <span aria-hidden className="relative flex size-2.5">
        {shown === 'live' && <span className={cn('absolute inset-0 animate-ping rounded-full opacity-60', look.dot)} />}
        <span className={cn('relative size-2.5 rounded-full', look.dot)} />
      </span>
      <span role="status" aria-live="polite" className="font-medium text-ink-1">
        {look.word}
      </span>
      {retryIn !== null && <span className="num text-caption text-ink-3">retry in {retryIn} s</span>}
      {shown === 'live' && speed !== undefined && (
        <span className="num text-caption text-ink-3" title="Replay speed">
          {speed}×
        </span>
      )}
    </div>
  )
}
