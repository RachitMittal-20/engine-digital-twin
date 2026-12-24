// Every number the Overview and Fleet pages derive from live data, as pure functions (tested in fleetMetrics.test.ts).
// Pages pass in store slices (fleetStore: snapshot, trend, histories, components) and render the result; nothing here
// reads a store, the clock or the network, so each rule is checked once instead of in every component.
import type {
  ComponentId,
  ComponentInfo,
  ComponentsInfo,
  EngineSnapshot,
  EngineStatus,
  MaintenancePlan,
  ModelMetrics,
  ServicePriority,
  ServiceRecommendation,
  StatusCounts,
} from '../api/types'
import { HISTORY_LENGTH, type EngineHistories, type TrendPoint } from '../state/fleetReducers'
import type { TimeRange } from '../state/uiStore'
import { formatCycles, formatDate } from './format'

/** Health bands of the server (HealthOptions defaults, ADR-0013). Component scores use the same bands. */
export const HEALTHY_MIN = 70
export const WATCH_MIN = 40

/** KPI window in cycles (one tick advances every engine one cycle, so ticks and cycles are the same count). */
export const KPI_WINDOW = 50

/** Columns of the availability strip under the gauge. */
export const STRIP_TICKS = 24

/** The model's RUL cap (ADR-0005): predictions never exceed it, so it is the shared top of every RUL scale. */
export const RUL_CAP = 125

// ---- Header ----------------------------------------------------------------------------------------------------

/**
 * The local hour each greeting starts at. Morning 05:00-11:59, afternoon 12:00-16:59, evening 17:00-04:59 (it wraps
 * past midnight, so someone still up at 02:30 is greeted with "Good evening"). The one place these boundaries live.
 */
export const GREETING_STARTS = { morning: 5, afternoon: 12, evening: 17 } as const

/** The TopBar greeting for a moment in local time (OverviewPage passes the current time, re-read every minute). */
export function greeting(now: Date): string {
  const hour = now.getHours()
  if (hour >= GREETING_STARTS.morning && hour < GREETING_STARTS.afternoon) return 'Good morning'
  if (hour >= GREETING_STARTS.afternoon && hour < GREETING_STARTS.evening) return 'Good afternoon'
  return 'Good evening'
}

/** Engines that need attention: Watch plus Critical (the "engines at risk" KPI uses the same count). */
export function needsAttention(counts: Pick<StatusCounts, 'watch' | 'critical'>): number {
  return counts.watch + counts.critical
}

// ---- KPI cards -------------------------------------------------------------------------------------------------

export interface Kpi {
  value: number
  /** Change against the point `span` cycles ago (levels) or the previous window (anomalies); null when there is none yet. */
  delta: number | null
  /** Values for the sparkline, oldest first. */
  spark: number[]
}

export interface KpiSet {
  /** Cycles between the latest point and the one the level deltas compare against (at most KPI_WINDOW). */
  span: number
  /** Points summed for the anomaly count (at most KPI_WINDOW). Below KPI_WINDOW means "since this page opened". */
  anomalyWindow: number
  health: Kpi
  atRisk: Kpi
  meanRul: Kpi
  anomalies: Kpi
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

/**
 * The four Overview KPIs from the client-built trend (ADR-0026). Nothing is padded: with fewer than KPI_WINDOW points
 * the deltas compare against the oldest point there is, and `span` / `anomalyWindow` say how far back that is, so the
 * captions can say so. The anomaly delta needs two full windows. Returns null before the first snapshot.
 */
export function fleetKpis(trend: readonly TrendPoint[], window = KPI_WINDOW): KpiSet | null {
  const last = trend.at(-1)
  if (!last) return null
  const span = Math.min(window, trend.length - 1)
  const ago = trend[trend.length - 1 - span] ?? last
  const recent = trend.slice(-window)

  const level = (pick: (p: TrendPoint) => number): Kpi => ({
    value: pick(last),
    delta: span > 0 ? pick(last) - pick(ago) : null,
    spark: recent.map(pick),
  })

  const counts = trend.map((p) => p.newAnomalies)
  const current = counts.slice(-window)
  const previous = trend.length >= 2 * window ? counts.slice(-2 * window, -window) : null
  // Sparkline: a 10-cycle rolling count, so isolated events read as bumps rather than single spikes.
  const rolling = counts.map((_, i) => sum(counts.slice(Math.max(0, i - 9), i + 1))).slice(-window)

  return {
    span,
    anomalyWindow: current.length,
    health: level((p) => p.meanHealth),
    atRisk: level((p) => p.watch + p.critical),
    meanRul: level((p) => p.meanRul),
    anomalies: { value: sum(current), delta: previous ? sum(current) - sum(previous) : null, spark: rolling },
  }
}

// ---- Availability ----------------------------------------------------------------------------------------------

export interface Availability {
  available: number
  total: number
  /** 0 to 1. */
  fraction: number
}

/** Engines running and not Critical (Healthy + Watch) over all engines. Serviced engines are not running, so not available. */
export function availability(counts: Pick<StatusCounts, 'healthy' | 'watch' | 'critical' | 'serviced'>): Availability {
  const total = counts.healthy + counts.watch + counts.critical + counts.serviced
  const available = counts.healthy + counts.watch
  return { available, total, fraction: total === 0 ? 0 : available / total }
}

/** Availability of the last `n` ticks, oldest first (the gauge's bar strip). */
export function availabilityStrip(trend: readonly TrendPoint[], n = STRIP_TICKS): number[] {
  return trend.slice(-n).map((p) => availability(p).fraction)
}

// ---- Components (ADR-0015, ADR-0031) ---------------------------------------------------------------------------

export interface ComponentScore {
  id: ComponentId
  name: string
  score: number
}

/** Name of a component from /api/components, or its id until that has loaded. */
export function componentName(info: ComponentsInfo | null, id: ComponentId): string {
  return info?.components.find((c) => c.id === id)?.name ?? id
}

/**
 * A part's name for an accessible label: "LPC — Low-pressure compressor". It starts with the name printed on the button,
 * so a person using voice control can say what they see; a part whose two names are the same is named once.
 */
export function spokenPartName(name: string, label: string): string {
  return name === label ? name : `${name} — ${label}`
}

/**
 * The lowest-scoring ROOT-CAUSE candidate of one engine (Fan or HPC in FD003): what "worst component" means since
 * ADR-0015. Ties go to gas-path order. Null until component roles are known.
 */
export function worstRootCause(components: Record<ComponentId, number>, info: ComponentsInfo | null): ComponentScore | null {
  if (!info) return null
  let worst: ComponentScore | null = null
  for (const c of info.components) {
    if (c.role !== 'RootCauseCandidate') continue
    const score = components[c.id]
    if (worst === null || score < worst.score) worst = { id: c.id, name: c.name, score }
  }
  return worst
}

export interface ComponentCount {
  id: ComponentId
  name: string
  count: number
}

export interface Degradation {
  /** Engines running (not Serviced): the scale of every bar. */
  running: number
  /** Per root-cause candidate: running engines whose worst root cause is this part and is not Healthy. */
  rootCause: ComponentCount[]
  /** Per derived part: running engines where this part is not Healthy ("affected", ADR-0015). */
  derived: ComponentCount[]
}

/**
 * "Degradation by component" (ADR-0031). Root-cause candidates count the engines whose WORST root cause they are, among
 * engines where that worst part has left the Healthy band (an all-healthy engine has no meaningful "worst"). Derived parts
 * are never called worst; they count the engines where they read below Healthy. Parts keep gas-path order.
 */
export function degradation(engines: readonly EngineSnapshot[], info: ComponentsInfo | null): Degradation | null {
  if (!info) return null
  const running = engines.filter((e) => e.status !== 'Serviced')
  const count = (c: ComponentInfo, n: number): ComponentCount => ({ id: c.id, name: c.name, count: n })
  const rootCause = info.components
    .filter((c) => c.role === 'RootCauseCandidate')
    .map((c) =>
      count(
        c,
        running.filter((e) => {
          const worst = worstRootCause(e.components, info)
          return worst?.id === c.id && worst.score < HEALTHY_MIN
        }).length,
      ),
    )
  const derived = info.components
    .filter((c) => c.role === 'Derived')
    .map((c) => count(c, running.filter((e) => e.components[c.id] < HEALTHY_MIN).length))
  return { running: running.length, rootCause, derived }
}

/** Step 0 to 4 of the heat-map ramp (--heat-0..4): 90+, 70-90, 40-70, 20-40, below 20. Brighter = more degraded. */
export function heatStep(score: number): 0 | 1 | 2 | 3 | 4 {
  if (score >= 90) return 0
  if (score >= HEALTHY_MIN) return 1
  if (score >= WATCH_MIN) return 2
  if (score >= 20) return 3
  return 4
}

// ---- Service plan ----------------------------------------------------------------------------------------------

/**
 * The plan's lines, in rank order, for engines that are running in the latest snapshot. Since ADR-0034 the plan comes
 * inside the snapshot, so both describe the same tick and this filter mostly changes nothing; it still drops an engine
 * that is "Serviced" (waiting to restart, ADR-0021), so the top-3 chart and the tables list only engines that run.
 */
export function livePlan(plan: MaintenancePlan | null, engines: readonly EngineSnapshot[] | undefined): ServiceRecommendation[] {
  if (!plan || !engines) return []
  const running = new Set(engines.filter((e) => e.status !== 'Serviced').map((e) => e.id))
  return plan.items.filter((item) => running.has(item.engineId))
}

/** One line of the Overview's "Priority engines" table, every value ready to print. */
export interface PriorityRow {
  /** 1..N by position in the table, never the plan's own rank (that one has gaps once an engine leaves). */
  rank: number
  engineId: number
  health: number
  status: EngineStatus
  /** "45 cycles" / "125+ cycles". */
  rulText: string
  /** The planner's reason with its RUL rewritten from the same value as rulText: "HPC drift + RUL 45". */
  reason: string
  /** "Now" when service is due, otherwise the date ("Thu, Dec 24"). */
  serviceText: string
  priority: ServicePriority
}

/**
 * The planner writes the RUL into its reason with floor() (MaintenancePlanner.Reason) while the table prints RUL with
 * Math.round (formatCycles), so 44.7 would read "RUL 44" beside "45 cycles". This drops the planner's "RUL n" part and
 * appends one built from the row's own value and rounding, so a row can only ever show one RUL.
 */
export function reasonWithRul(reason: string, rul: number, atCap: boolean): string {
  const parts = reason.split(' + ').filter((part) => part !== '' && !/^RUL \d+\+?$/.test(part))
  parts.push(`RUL ${Math.round(rul)}${atCap ? '+' : ''}`)
  return parts.join(' + ')
}

/**
 * The rows of "Priority engines": the first `limit` running engines of the plan. Every number in a row comes from the
 * same plan line, i.e. from one tick of the server (plan.tick): health, status, RUL, reason and service date never
 * mix two ticks. Rank is the row's position, so it stays 1..N after an engine rotates out.
 */
export function priorityRows(plan: MaintenancePlan | null, engines: readonly EngineSnapshot[] | undefined, limit: number): PriorityRow[] {
  return livePlan(plan, engines)
    .slice(0, limit)
    .map((item, i) => {
      const atCap = item.predictedRul >= RUL_CAP // the plan clamps to [0, cap], so the cap itself means "at or above"
      return {
        rank: i + 1,
        engineId: item.engineId,
        health: item.health,
        status: item.status,
        rulText: formatCycles(item.predictedRul, atCap),
        reason: reasonWithRul(item.reason, item.predictedRul, atCap),
        serviceText: item.cyclesUntilService === 0 ? 'Now' : formatDate(item.serviceDate),
        priority: item.priority,
      }
    })
}

// ---- Hero chart ------------------------------------------------------------------------------------------------

/** Cycles shown for a time-range choice. "All" is everything kept (500, ADR-0024). */
export function rangeCycles(range: TimeRange): number {
  return range === 'all' ? HISTORY_LENGTH : Number(range)
}

/**
 * Gives each engine of the top three a colour slot (0..slots-1) that it keeps while it stays in the top three, so a
 * colour follows the engine, not its rank (dataviz: colour follows the entity). Newcomers take the lowest free slot.
 */
export function assignSlots(previous: Readonly<Record<number, number>>, ids: readonly number[], slots = 3): Record<number, number> {
  const next: Record<number, number> = {}
  for (const id of ids) {
    const slot = previous[id]
    if (slot !== undefined && slot < slots) next[id] = slot
  }
  const used = new Set(Object.values(next))
  for (const id of ids) {
    if (next[id] !== undefined) continue
    let free = 0
    while (used.has(free)) free++
    if (free >= slots) break
    next[id] = free
    used.add(free)
  }
  return next
}

export interface RulLine {
  id: number
  /** [cycles before now (0 = latest, negative = past), predicted RUL]. */
  points: [number, number][]
}

/**
 * Predicted-RUL lines of the given engines on a shared "cycles before now" axis (ADR-0029). Engines sit at different
 * cycles, but every engine advances one cycle per tick, so aligning each engine's latest cycle at 0 puts the lines on
 * one time axis. Engines with no series yet are left out.
 */
export function rulLines(histories: EngineHistories, ids: readonly number[], maxCycles: number): RulLine[] {
  const lines: RulLine[] = []
  for (const id of ids) {
    const series = histories[id]
    const now = series?.cycles.at(-1)
    if (!series || now === undefined) continue
    const points: [number, number][] = []
    series.cycles.forEach((cycle, i) => {
      const x = cycle - now
      if (x >= -maxCycles) points.push([x, series.rul[i] ?? 0])
    })
    lines.push({ id, points })
  }
  return lines
}

export interface StatusMix {
  /** Cycles before now, one per trend point (0 = latest). */
  x: number[]
  healthy: number[]
  watch: number[]
  critical: number[]
  serviced: number[]
}

/** Engines per status per tick for the stacked area, limited to the last `maxCycles` ticks. */
export function statusMix(trend: readonly TrendPoint[], maxCycles: number): StatusMix {
  const lastTick = trend.at(-1)?.tick ?? 0
  const shown = trend.filter((p) => p.tick >= lastTick - maxCycles)
  return {
    x: shown.map((p) => p.tick - lastTick),
    healthy: shown.map((p) => p.healthy),
    watch: shown.map((p) => p.watch),
    critical: shown.map((p) => p.critical),
    serviced: shown.map((p) => p.serviced),
  }
}

// ---- Fleet page filters ----------------------------------------------------------------------------------------

export type StatusFilter = 'all' | EngineStatus
export type ComponentFilter = 'all' | ComponentId
export type FleetSort = 'engine' | 'rul' | 'health'

export interface FleetQuery {
  status: StatusFilter
  /** Engines where this part reads below Healthy. */
  component: ComponentFilter
  /** RUL and health sort worst first; ties fall back to engine id, so the order is stable between ticks. */
  sort: FleetSort
}

export function filterEngines(engines: readonly EngineSnapshot[], query: FleetQuery): EngineSnapshot[] {
  const { status, component, sort } = query
  const kept = engines.filter(
    (e) => (status === 'all' || e.status === status) && (component === 'all' || e.components[component] < HEALTHY_MIN),
  )
  const key = sort === 'rul' ? (e: EngineSnapshot) => e.rul : sort === 'health' ? (e: EngineSnapshot) => e.health : (e: EngineSnapshot) => e.id
  return kept.sort((a, b) => key(a) - key(b) || a.id - b.id)
}

/** The newest `n` predicted-RUL values of one engine, for its card's sparkline. */
export function recentRul(histories: EngineHistories, id: number, n = KPI_WINDOW): number[] {
  return histories[id]?.rul.slice(-n) ?? []
}

// ---- Model card ------------------------------------------------------------------------------------------------

/**
 * Test RMSE of the selected model, read from metrics.json as served by GET /api/model (project rule: never retyped).
 * Path: models[selected_model].test.rmse. Null if any step is missing, so the card shows a dash instead of a guess.
 */
export function testRmse(metrics: ModelMetrics | null | undefined): number | null {
  const selected = metrics?.selected_model
  const models = metrics?.['models']
  if (typeof selected !== 'string' || typeof models !== 'object' || models === null) return null
  const model = (models as Record<string, unknown>)[selected]
  const test = typeof model === 'object' && model !== null ? (model as Record<string, unknown>)['test'] : undefined
  const rmse = typeof test === 'object' && test !== null ? (test as Record<string, unknown>)['rmse'] : undefined
  return typeof rmse === 'number' && Number.isFinite(rmse) ? rmse : null
}
