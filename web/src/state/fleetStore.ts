// The live fleet store (Zustand, ADR-0026). Owns the ONE SignalR connection to /hubs/fleet and keeps:
//   connection  : status for the TopBar's live indicator (connecting / live / reconnecting / offline)
//   snapshot    : the latest FleetSnapshot pushed by FleetReplayService (ADR-0018)
//   trend       : fleet-level numbers per tick, for sparklines and trend charts (fleetReducers.ts)
//   events      : service events log (ADR-0021)
//   maintenance : GET /api/maintenance, refreshed at most every MAINTENANCE_REFRESH_MS while snapshots arrive
// The HubConnection object lives in module scope, not in state: it is not data, and components never touch it.
// Started once by main.tsx (connectFleet), read everywhere through selectors (useFleetStore(s => s.snapshot)).
import {
  HttpTransportType,
  HubConnection,
  HubConnectionBuilder,
  HubConnectionState,
  LogLevel,
} from '@microsoft/signalr'
import { create } from 'zustand'
import { getMaintenance } from '../api/client'
import { HubEvents, HubMethods, type EngineHistory, type FleetSnapshot, type MaintenancePlan, type SensorId } from '../api/types'
import { backoffDelay } from './backoff'
import { appendEvents, appendTrend, type LoggedServiceEvent, type TrendPoint } from './fleetReducers'

/** What the live indicator shows. "idle" only before connectFleet() is called. */
export type ConnectionStatus = 'idle' | 'connecting' | 'live' | 'reconnecting' | 'offline'

export interface ConnectionInfo {
  status: ConnectionStatus
  /** Failed attempts since the last successful connection. */
  attempt: number
  /** Epoch ms of the next retry while offline, or null. */
  nextRetryAt: number | null
  /** Last connection error, shown in the indicator's tooltip. */
  lastError: string | null
  /** Epoch ms when the last snapshot arrived; the TopBar marks data stale when this falls behind the tick interval. */
  lastMessageAt: number | null
}

export interface MaintenanceSlice {
  plan: MaintenancePlan | null
  /** Epoch ms of the last successful fetch. */
  fetchedAt: number | null
  error: string | null
}

export interface FleetStore {
  connection: ConnectionInfo
  snapshot: FleetSnapshot | null
  trend: TrendPoint[]
  events: LoggedServiceEvent[]
  maintenance: MaintenanceSlice
}

/** Hub path, proxied to the API by vite.config.ts in development. */
const HUB_URL = '/hubs/fleet'

/** The schedule changes slowly; refreshing it every 5 s is plenty and keeps request volume flat at 20x speed. */
export const MAINTENANCE_REFRESH_MS = 5_000

const initialState: FleetStore = {
  connection: { status: 'idle', attempt: 0, nextRetryAt: null, lastError: null, lastMessageAt: null },
  snapshot: null,
  trend: [],
  events: [],
  maintenance: { plan: null, fetchedAt: null, error: null },
}

/** The store hook. Use a selector: useFleetStore(s => s.connection.status). */
export const useFleetStore = create<FleetStore>()(() => initialState)

// ---- Module-scope connection plumbing (not state) ---------------------------------------------------------------

let connection: HubConnection | null = null
let retryTimer: ReturnType<typeof setTimeout> | null = null
let maintenanceInFlight = false

// Merges a partial connection update into state.
function setConnection(patch: Partial<ConnectionInfo>) {
  useFleetStore.setState((s) => ({ connection: { ...s.connection, ...patch } }))
}

// Handler of the hub's "snapshot" event (and of the first message after every (re)connect, FleetHub.OnConnectedAsync).
function applySnapshot(snapshot: FleetSnapshot) {
  useFleetStore.setState((s) => {
    const restarted = s.snapshot !== null && snapshot.tick < s.snapshot.tick // API restarted: start the logs over
    return {
      snapshot,
      trend: appendTrend(restarted ? [] : s.trend, snapshot),
      events: appendEvents(restarted ? [] : s.events, snapshot),
      connection: { ...s.connection, status: 'live', attempt: 0, nextRetryAt: null, lastError: null, lastMessageAt: Date.now() },
    }
  })
  void refreshMaintenance()
}

/** Fetches the schedule if the last copy is older than MAINTENANCE_REFRESH_MS (or `force`). Errors are kept, not thrown. */
export async function refreshMaintenance(force = false): Promise<void> {
  const { fetchedAt } = useFleetStore.getState().maintenance
  if (maintenanceInFlight || (!force && fetchedAt !== null && Date.now() - fetchedAt < MAINTENANCE_REFRESH_MS)) return
  maintenanceInFlight = true
  try {
    const plan = await getMaintenance()
    useFleetStore.setState({ maintenance: { plan, fetchedAt: Date.now(), error: null } })
  } catch (error) {
    useFleetStore.setState((s) => ({ maintenance: { ...s.maintenance, error: messageOf(error) } }))
  } finally {
    maintenanceInFlight = false
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

// Builds the connection once. Automatic reconnect uses the same backoff as the start loop and never gives up.
function build(): HubConnection {
  const hub = new HubConnectionBuilder()
    .withUrl(HUB_URL, { transport: HttpTransportType.WebSockets | HttpTransportType.ServerSentEvents | HttpTransportType.LongPolling })
    .withAutomaticReconnect({
      nextRetryDelayInMilliseconds: (context) => {
        setConnection({ attempt: context.previousRetryCount + 1, lastError: context.retryReason?.message ?? null })
        return backoffDelay(context.previousRetryCount)
      },
    })
    .configureLogging(LogLevel.Warning)
    .build()

  hub.on(HubEvents.snapshot, applySnapshot)
  hub.onreconnecting((error) => setConnection({ status: 'reconnecting', lastError: error?.message ?? null }))
  // After a reconnect the hub re-sends the latest snapshot (OnConnectedAsync), which sets status to 'live'.
  hub.onreconnected(() => setConnection({ status: 'live', attempt: 0, nextRetryAt: null }))
  // onclose fires after stop() or if the server closes for good; the start loop takes over unless we are stopping.
  hub.onclose((error) => {
    if (connection === hub) scheduleStart(error?.message ?? 'connection closed')
  })
  return hub
}

// The first start (and any restart after onclose) is not covered by withAutomaticReconnect; retry it with backoff.
async function start() {
  const hub = connection
  if (!hub || hub.state !== HubConnectionState.Disconnected) return
  setConnection({ status: useFleetStore.getState().connection.attempt === 0 ? 'connecting' : 'reconnecting', nextRetryAt: null })
  try {
    await hub.start()
    setConnection({ status: 'live', attempt: 0, nextRetryAt: null, lastError: null })
  } catch (error) {
    scheduleStart(messageOf(error))
  }
}

function scheduleStart(reason: string) {
  if (retryTimer) clearTimeout(retryTimer)
  const attempt = useFleetStore.getState().connection.attempt
  const delay = backoffDelay(attempt)
  setConnection({ status: 'offline', attempt: attempt + 1, lastError: reason, nextRetryAt: Date.now() + delay })
  retryTimer = setTimeout(() => {
    retryTimer = null
    void start()
  }, delay)
}

/** Opens the hub connection (idempotent). Called once by main.tsx. */
export function connectFleet(): void {
  if (connection) return
  connection = build()
  void start()
}

/** Closes the connection and stops retrying. Used by Vite hot reload and tests. */
export async function disconnectFleet(): Promise<void> {
  const hub = connection
  connection = null
  if (retryTimer) clearTimeout(retryTimer)
  retryTimer = null
  if (hub) await hub.stop()
  setConnection({ status: 'idle', nextRetryAt: null })
}

/** Hub call GetHistory: the same data as GET /api/engines/{id}/history, over the open connection. */
export async function fetchHistoryOverHub(engineId: number, sensors: SensorId[] = [], last?: number): Promise<EngineHistory> {
  if (!connection || connection.state !== HubConnectionState.Connected) throw new Error('The live connection is not open.')
  return connection.invoke<EngineHistory>(HubMethods.getHistory, engineId, sensors, last ?? null)
}

// Vite hot reload: close the old connection before the new module opens its own.
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    void disconnectFleet()
  })
}
