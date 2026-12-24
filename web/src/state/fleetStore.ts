// The live fleet store (Zustand, ADR-0026). Owns the ONE SignalR connection to /hubs/fleet and keeps:
//   connection  : status for the TopBar's live indicator (connecting / live / reconnecting / offline)
//   snapshot    : the latest FleetSnapshot pushed by FleetReplayService (ADR-0018). Since ADR-0034 it carries the
//                 maintenance plan of the same tick (snapshot.maintenance; read it with selectPlan), so there is no
//                 plan request and the plan can never be a tick behind the engines.
//   trend       : fleet-level numbers per tick, for sparklines and trend charts (fleetReducers.ts)
//   events      : service events log (ADR-0021)
//   histories   : recent cycles per engine (RUL, health), seeded once from GET /api/engines/{id}/history and grown by
//                 one point per snapshot (ADR-0030). Read by the Overview's top-3 RUL chart and the Fleet sparklines.
//   departures  : engines serviced out while we watched, as last seen, with their Serviced event (ADR-0039, departures.ts)
//   components  : GET /api/components (names, roles; ADR-0015, ADR-0031), loaded once, retried on later snapshots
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
import { HUB_URL } from '../api/base'
import { getComponents, getHistory } from '../api/client'
import {
  HubEvents,
  HubMethods,
  type ComponentsInfo,
  type EngineHistory,
  type FleetSnapshot,
  type MaintenancePlan,
  type SensorId,
} from '../api/types'
import { backoffDelay } from './backoff'
import { recordDepartures, type Departures } from './departures'
import {
  HISTORY_LENGTH,
  appendEvents,
  appendHistories,
  appendTrend,
  mergeSeed,
  type EngineHistories,
  type LoggedServiceEvent,
  type TrendPoint,
} from './fleetReducers'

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

export interface FleetStore {
  connection: ConnectionInfo
  snapshot: FleetSnapshot | null
  trend: TrendPoint[]
  events: LoggedServiceEvent[]
  histories: EngineHistories
  /** Engines that left the fleet in this session, by id. Read by EnginePage. */
  departures: Departures
  /** Null until GET /api/components answers (or if the API is older than step 7). */
  components: ComponentsInfo | null
  /** Why /api/components failed last (e.g. an API older than step 7); cleared on success. */
  componentsError: string | null
}

/** A failed history or components request is not repeated sooner than this, so a broken API is not hammered at 20x. */
export const RETRY_AFTER_MS = 5_000

const initialState: FleetStore = {
  connection: { status: 'idle', attempt: 0, nextRetryAt: null, lastError: null, lastMessageAt: null },
  snapshot: null,
  trend: [],
  events: [],
  histories: {},
  departures: {},
  components: null,
  componentsError: null,
}

/** The store hook. Use a selector: useFleetStore(s => s.connection.status). */
export const useFleetStore = create<FleetStore>()(() => initialState)

/**
 * The maintenance plan of the latest snapshot, or null before the first one (ADR-0034). The same object reference stays
 * until the next snapshot, so `useFleetStore(selectPlan)` re-renders once per tick, like any snapshot reader.
 * Used by the Sidebar badge, the Overview cards and the Maintenance page.
 */
export const selectPlan = (s: FleetStore): MaintenancePlan | null => s.snapshot?.maintenance ?? null

// ---- Module-scope connection plumbing (not state) ---------------------------------------------------------------

let connection: HubConnection | null = null
let retryTimer: ReturnType<typeof setTimeout> | null = null
// History seeding (ADR-0030): ids with a request in flight, and ids whose last request failed (epoch ms of the failure).
const seedInFlight = new Set<number>()
const seedFailedAt = new Map<number, number>()
let componentsInFlight = false
let componentsFailedAt = 0

// Merges a partial connection update into state.
function setConnection(patch: Partial<ConnectionInfo>) {
  useFleetStore.setState((s) => ({ connection: { ...s.connection, ...patch } }))
}

// Handler of the hub's "snapshot" event (and of the first message after every (re)connect, FleetHub.OnConnectedAsync).
function applySnapshot(snapshot: FleetSnapshot) {
  useFleetStore.setState((s) => {
    const restarted = s.snapshot !== null && snapshot.tick < s.snapshot.tick // API restarted: start the logs over
    if (restarted) seedFailedAt.clear()
    return {
      snapshot,
      trend: appendTrend(restarted ? [] : s.trend, snapshot),
      events: appendEvents(restarted ? [] : s.events, snapshot),
      histories: appendHistories(restarted ? {} : s.histories, snapshot),
      departures: recordDepartures(s.departures, s.snapshot, snapshot), // kept through an API restart: it is what this page saw
      connection: { ...s.connection, status: 'live', attempt: 0, nextRetryAt: null, lastError: null, lastMessageAt: Date.now() },
    }
  })
  seedHistories()
  void loadComponents()
}

/**
 * Requests the REST history of every engine whose series is not seeded yet (new on page load, or joined the fleet).
 * One request per engine at a time; a failure waits RETRY_AFTER_MS. The answer is merged by mergeSeed, which keeps
 * live points that arrived meanwhile. Called after every snapshot; cheap when everything is seeded.
 */
function seedHistories() {
  const { histories } = useFleetStore.getState()
  const now = Date.now()
  for (const [key, series] of Object.entries(histories)) {
    const id = Number(key)
    if (series.seeded || seedInFlight.has(id) || now - (seedFailedAt.get(id) ?? -Infinity) < RETRY_AFTER_MS) continue
    seedInFlight.add(id)
    getHistory(id, { last: HISTORY_LENGTH })
      .then((history) => {
        seedFailedAt.delete(id)
        useFleetStore.setState((s) => ({ histories: mergeSeed(s.histories, history) }))
      })
      .catch(() => seedFailedAt.set(id, Date.now()))
      .finally(() => seedInFlight.delete(id))
  }
}

/** Loads component names and roles once. Kept null on failure (an API older than step 7 has no /api/components). */
async function loadComponents(): Promise<void> {
  if (useFleetStore.getState().components || componentsInFlight || Date.now() - componentsFailedAt < RETRY_AFTER_MS) return
  componentsInFlight = true
  try {
    useFleetStore.setState({ components: await getComponents(), componentsError: null })
  } catch (error) {
    componentsFailedAt = Date.now()
    useFleetStore.setState({ componentsError: messageOf(error) })
  } finally {
    componentsInFlight = false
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

/** Retries now instead of at the end of the backoff delay. Called by serverStore.ts once a sleeping server has answered. */
export function reconnectNow(): void {
  if (!retryTimer) return // connected, or an attempt is already under way
  clearTimeout(retryTimer)
  retryTimer = null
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
