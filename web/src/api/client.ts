// Typed fetch helpers for the REST endpoints (server/src/EngineTwin.Api/Endpoints/*.cs). Same origin: the Vite dev
// server proxies /api to the API (vite.config.ts), and the built app is served from the API's origin (ADR-0001).
// Every helper throws ApiError on a non-2xx answer, with the server's message, so callers show it as is.
import type {
  ComponentId,
  ComponentsInfo,
  EngineBaseline,
  EngineDetail,
  EngineHistory,
  FleetSnapshot,
  MaintenancePlan,
  ModelCard,
  SensorId,
  SpeedResult,
  TroubleshootSession,
} from './types'

/** A non-2xx answer. `message` is the server's text (minimal API endpoints return plain strings or ProblemDetails). */
export class ApiError extends Error {
  readonly status: number
  readonly url: string

  constructor(status: number, url: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.url = url
  }
}

// Reads the error body: ProblemDetails ("detail"/"title"), a JSON string, or plain text.
async function errorMessage(response: Response): Promise<string> {
  const text = await response.text()
  if (!text) return `${response.status} ${response.statusText}`
  try {
    const body: unknown = JSON.parse(text)
    if (typeof body === 'string') return body
    if (body && typeof body === 'object') {
      const problem = body as { detail?: unknown; title?: unknown }
      if (typeof problem.detail === 'string') return problem.detail
      if (typeof problem.title === 'string') return problem.title
    }
  } catch {
    // not JSON: fall through to the raw text
  }
  return text
}

// The one place that calls fetch. `signal` lets a component cancel when it unmounts.
async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { Accept: 'application/json', ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...init?.headers },
  })
  if (!response.ok) throw new ApiError(response.status, url, await errorMessage(response))
  return (await response.json()) as T
}

/** GET /api/fleet: the same message the hub pushes each tick. Used as a fallback before the hub connects. */
export const getFleet = (signal?: AbortSignal) => request<FleetSnapshot>('/api/fleet', { signal })

/** GET /api/engines/{id}: one engine in full. */
export const getEngine = (id: number, signal?: AbortSignal) => request<EngineDetail>(`/api/engines/${id}`, { signal })

/** GET /api/engines/{id}/history: columnar history from cycle 1 (ADR-0024); `last` trims to the newest N cycles. */
export function getHistory(id: number, options: { sensors?: SensorId[]; last?: number } = {}, signal?: AbortSignal) {
  const query = new URLSearchParams()
  if (options.sensors?.length) query.set('sensors', options.sensors.join(','))
  if (options.last !== undefined) query.set('last', String(options.last))
  const suffix = query.size > 0 ? `?${query}` : ''
  return request<EngineHistory>(`/api/engines/${id}/history${suffix}`, { signal })
}

/** GET /api/engines/{id}/baseline: the healthy band the anomaly rule uses (ADR-0036). 409 until 20 cycles of this life are held. */
export const getBaseline = (id: number, signal?: AbortSignal) => request<EngineBaseline>(`/api/engines/${id}/baseline`, { signal })

/**
 * GET /api/maintenance: the ranked service schedule. The browser does not poll it: the plan arrives inside every
 * snapshot (ADR-0034, read it with selectPlan). It is kept for a one-off read, the Maintenance page's CSV export.
 */
export const getMaintenance = (signal?: AbortSignal) => request<MaintenancePlan>('/api/maintenance', { signal })

/** GET /api/model: model contract, metrics.json and live inference latency. */
export const getModel = (signal?: AbortSignal) => request<ModelCard>('/api/model', { signal })

/** GET /api/components: component names and roles (ADR-0015). Loaded once by the fleet store. */
export const getComponents = (signal?: AbortSignal) => request<ComponentsInfo>('/api/components', { signal })

/** POST /api/replay/speed: 0.1x to 20x; applies from the next tick. */
export const setReplaySpeed = (speed: number) =>
  request<SpeedResult>('/api/replay/speed', { method: 'POST', body: JSON.stringify({ speed }) })

/** GET /api/troubleshoot/{engineId}/{component}: starts a guided session; data-answerable steps come back answered. */
export const startTroubleshooting = (engineId: number, component: ComponentId) =>
  request<TroubleshootSession>(`/api/troubleshoot/${engineId}/${component}`)

/** POST /api/troubleshoot/{sessionId}/answer: answers the pending step. `nodeId` guards against answering a stale step (409). */
export const answerTroubleshooting = (sessionId: string, answer: 'yes' | 'no', nodeId?: string) =>
  request<TroubleshootSession>(`/api/troubleshoot/${encodeURIComponent(sessionId)}/answer`, {
    method: 'POST',
    body: JSON.stringify({ answer, nodeId }),
  })

/** URL of an engine's one-page PDF report (GET /api/engines/{id}/report.pdf). Used as a download link, not fetched. */
export const reportUrl = (engineId: number) => `/api/engines/${engineId}/report.pdf`
