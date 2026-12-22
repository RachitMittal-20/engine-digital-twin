// What the LiveIndicator shows for a connection: the store's status, or "stale" when the hub is connected but no
// snapshot arrived for 3 tick intervals (at least 5 s). Kept out of the component file so fast refresh works.
import type { ConnectionInfo } from '../state/fleetStore'

export type ShownConnection = 'live' | 'stale' | 'connecting' | 'reconnecting' | 'offline' | 'idle'

export function shownState(connection: ConnectionInfo, tickIntervalMs: number | undefined, now: number): ShownConnection {
  if (connection.status !== 'live') return connection.status
  const limit = Math.max(5_000, 3 * (tickIntervalMs ?? 750))
  return connection.lastMessageAt !== null && now - connection.lastMessageAt > limit ? 'stale' : 'live'
}
