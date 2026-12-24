// What the twin page works out from live data, as pure functions (twinData.test.ts): which engine to show, which sensor
// explains a part's score, and which anomalies belong to a part. Used by pages/TwinPage.tsx and pages/twin/*.
import { HEALTHY_MIN } from '../lib/fleetMetrics'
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

/** What the rule needs of a snapshot engine: how much of its trajectory is still to be replayed, and its parts' health. */
type Candidate = Pick<EngineSnapshot, 'id' | 'cycle' | 'totalCycles' | 'components'>

/** Whether the Fan or the HPC, the root-cause candidates of FD003 (ADR-0015), glows at full strength on the model. */
const rootCauseGlows = (e: Candidate) => Math.min(e.components.Fan, e.components.Hpc) < HEALTHY_MIN

/**
 * The engine the page chooses by itself (ADR-0045): when the URL names none or one that is not in the fleet, and after the
 * shown one was serviced. Only engines whose worse root-cause part is not Healthy count, so something always glows and the
 * opening shot always looks at glowing blades. Three steps, the first that finds one wins:
 *   1. the most urgent of them in the maintenance plan that stays at least MIN_CYCLES_LEFT more cycles;
 *   2. the one of them that stays longest, the more urgent one on a tie;
 *   3. when there is none, the most urgent engine of the plan.
 * The engine's overall status does not matter: a Healthy engine with a failing fan is a good one to look at.
 * Null while there is no plan line. Called by TwinPage.
 */
export function pickDefaultEngine(plan: readonly ServiceRecommendation[], engines: readonly Candidate[]): number | null {
  const byId = new Map(engines.map((e) => [e.id, e]))
  const ranked = [...plan].sort((a, b) => a.rank - b.rank)
  const glowing = ranked.flatMap((r) => byId.get(r.engineId) ?? []).filter(rootCauseGlows)
  const left = (e: Candidate) => e.totalCycles - e.cycle
  const staying = glowing.find((e) => left(e) >= MIN_CYCLES_LEFT)
  // Strictly more, so the first and therefore more urgent engine keeps a tie.
  const longest = glowing.reduce<Candidate | undefined>((best, e) => (best && left(best) >= left(e) ? best : e), undefined)
  return (staying ?? longest)?.id ?? ranked[0]?.engineId ?? null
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
