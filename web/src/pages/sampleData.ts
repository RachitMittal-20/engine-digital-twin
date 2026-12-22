// Made-up values for /styleguide ONLY. They exist to show components at realistic sizes; they are not measurements
// and must never be quoted as results (project rules, "Never invent numbers"). The styleguide labels them as samples.
import type { EngineStatus } from '../api/types'
import type { ConnectionInfo } from '../state/fleetStore'

/** A smooth, deterministic series: a slow decline with a gentle wobble. No randomness, so screenshots are stable. */
export function sampleSeries(length: number, start: number, end: number, wobble: number, phase = 0): number[] {
  return Array.from({ length }, (_, i) => {
    const t = i / (length - 1)
    return start + (end - start) * t + wobble * Math.sin(i * 0.55 + phase)
  })
}

export const SAMPLE_KPIS = {
  health: sampleSeries(24, 78, 72, 1.4),
  atRisk: sampleSeries(24, 9, 11, 0.8, 1),
  rul: sampleSeries(24, 92, 84, 2.2, 2),
  anomalies: sampleSeries(24, 14, 9, 1.6, 3),
}

/** Fleet health over 120 sample cycles, for the chart sample. */
export const SAMPLE_TREND = sampleSeries(120, 81, 69, 2.5).map((v, i) => ({ cycle: 300 + i, health: v }))

/** Static connection states for the LiveIndicator samples. */
export const SAMPLE_CONNECTIONS: { label: string; connection: ConnectionInfo }[] = [
  { label: 'Live', connection: { status: 'live', attempt: 0, nextRetryAt: null, lastError: null, lastMessageAt: Number.MAX_SAFE_INTEGER } },
  { label: 'Connecting', connection: { status: 'connecting', attempt: 0, nextRetryAt: null, lastError: null, lastMessageAt: null } },
  { label: 'Reconnecting', connection: { status: 'reconnecting', attempt: 2, nextRetryAt: null, lastError: 'WebSocket closed', lastMessageAt: null } },
  { label: 'Offline', connection: { status: 'offline', attempt: 4, nextRetryAt: null, lastError: 'Failed to fetch', lastMessageAt: null } },
]

// ---- Step 7 dashboard parts (DashboardPartsSection) ------------------------------------------------------------------

/** Share of engines not Critical over 24 sample ticks, 0 to 1, for the TickStrip sample. */
export const SAMPLE_AVAILABILITY = sampleSeries(24, 0.8, 0.7, 0.05, 1)

/** Rows for the DataTable sample: a short priority list. */
export const SAMPLE_PRIORITY: { id: number; health: number; status: EngineStatus; rul: number; issue: string }[] = [
  { id: 14, health: 18, status: 'Critical', rul: 22, issue: 'HPC drift' },
  { id: 7, health: 36, status: 'Critical', rul: 41, issue: 'Fan drift' },
  { id: 22, health: 58, status: 'Watch', rul: 63, issue: 'HPC drift' },
]

/** Engines x parts for the HeatGrid sample: each engine declines along the gas path at its own depth. */
export const SAMPLE_HEAT_ENGINES = [3, 7, 14, 22, 31, 40]
export const SAMPLE_HEAT_PARTS = ['Fan', 'LPC', 'HPC', 'Combustor', 'HPT', 'LPT', 'Nozzle/Bypass'] as const
export function sampleHeat(part: number, engine: number): number {
  const depth = [5, 30, 70, 45, 15, 55][engine] ?? 0 // how far each sample engine has degraded
  return Math.max(0, Math.min(100, 100 - depth * (1 - Math.abs(part - 2.5) / 4) + 6 * Math.sin(part + engine)))
}
