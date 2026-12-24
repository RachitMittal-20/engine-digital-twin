// What the twin page works out from live data, as pure functions (twinData.test.ts): which engine to show, which sensor
// explains a part's score, and which anomalies belong to a part. Used by pages/TwinPage.tsx and pages/twin/*.
import type { ActiveAnomaly, ComponentId, SensorDrift, ServiceRecommendation } from '../api/types'

/** DOM id of a part's button in the component list; the drawer gives focus back to it (TwinPage). */
export const partButtonId = (id: ComponentId): string => `twin-part-${id}`

/** ?engine= as typed in the URL: no value, a usable id, or something that is not an engine number. */
export type EngineParam = { kind: 'none' } | { kind: 'id'; id: number } | { kind: 'invalid'; raw: string }

export function parseEngineParam(raw: string | null): EngineParam {
  if (raw === null || raw.trim() === '') return { kind: 'none' }
  const text = raw.trim()
  return /^[1-9]\d{0,5}$/.test(text) ? { kind: 'id', id: Number(text) } : { kind: 'invalid', raw: text }
}

/**
 * The engine to show when the URL names none (ADR-0044): the most urgent one in the current maintenance plan. The plan
 * ranks by urgency and not by health band, so Healthy engines are passed over while any other is planned; only an
 * all-Healthy fleet opens on its first one. Null while there is no plan line.
 */
export function pickDefaultEngine(plan: readonly ServiceRecommendation[]): number | null {
  const ranked = [...plan].sort((a, b) => a.rank - b.rank)
  return (ranked.find((r) => r.status !== 'Healthy') ?? ranked[0])?.engineId ?? null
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
