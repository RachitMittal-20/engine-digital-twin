// What the twin page works out from live data, as pure functions (twinData.test.ts): which engine to show, which sensor
// explains a part's score, and which anomalies belong to a part. Used by pages/TwinPage.tsx and pages/twin/*.
import type { ActiveAnomaly, ComponentId, EngineSnapshot, SensorDrift, ServiceRecommendation } from '../api/types'

/** DOM id of a part's button in the component list; the drawer gives focus back to it (TwinPage). */
export const partButtonId = (id: ComponentId): string => `twin-part-${id}`

/** ?engine= as typed in the URL: no value, a usable id, or something that is not an engine number. */
export type EngineParam = { kind: 'none' } | { kind: 'id'; id: number } | { kind: 'invalid'; raw: string }

export function parseEngineParam(raw: string | null): EngineParam {
  if (raw === null || raw.trim() === '') return { kind: 'none' }
  const text = raw.trim()
  return /^[1-9]\d{0,5}$/.test(text) ? { kind: 'id', id: Number(text) } : { kind: 'invalid', raw: text }
}

/** An engine the page chooses by itself has, if possible, this much replay left: about 45 s at 1x, a tick being 750 ms (ADR-0045). */
export const MIN_CYCLES_LEFT = 60

/** The fields of a snapshot engine that say how much of its recorded trajectory is still to be replayed. */
type Replayed = Pick<EngineSnapshot, 'id' | 'cycle' | 'totalCycles'>

/**
 * The engine the page chooses by itself (ADR-0045): when the URL names none, and after the shown one was serviced.
 * Three steps, the first that finds one wins:
 *   1. the most urgent engine of the maintenance plan that is not Healthy and stays at least MIN_CYCLES_LEFT more cycles;
 *   2. the not-Healthy engine that stays longest, the more urgent one on a tie;
 *   3. the most urgent engine, which is Healthy because every engine is.
 * Null while there is no plan line. Called by TwinPage on first load and by its follow-on timer.
 */
export function pickDefaultEngine(plan: readonly ServiceRecommendation[], engines: readonly Replayed[]): number | null {
  const cycles = new Map(engines.map((e) => [e.id, e.totalCycles - e.cycle]))
  const left = (r: ServiceRecommendation) => cycles.get(r.engineId) ?? 0 // not in the fleet list: nothing left to show
  const ranked = [...plan].sort((a, b) => a.rank - b.rank)
  const unhealthy = ranked.filter((r) => r.status !== 'Healthy')
  const staying = unhealthy.find((r) => left(r) >= MIN_CYCLES_LEFT)
  // Strictly more, so the first and therefore more urgent engine keeps a tie.
  const longest = unhealthy.reduce<ServiceRecommendation | undefined>((best, r) => (best && left(best) >= left(r) ? best : r), undefined)
  return (staying ?? longest ?? ranked[0])?.engineId ?? null
}

/** The sensor that moves a part's score most: the largest weight x |z|, the term HealthScorer sums (ADR-0013). */
export function topSensor(sensors: readonly SensorDrift[]): SensorDrift | null {
  let top: SensorDrift | null = null
  for (const s of sensors) if (top === null || s.weight * Math.abs(s.z) > top.weight * Math.abs(top.z)) top = s
  return top
}

/** Active anomalies on any sensor linked to the part, strongest first. The same anomaly can belong to several parts. */
export function anomaliesOf(anomalies: readonly ActiveAnomaly[], id: ComponentId): ActiveAnomaly[] {
  return anomalies.filter((a) => a.component === id || a.components.includes(id)).sort((a, b) => Math.abs(b.z) - Math.abs(a.z))
}
