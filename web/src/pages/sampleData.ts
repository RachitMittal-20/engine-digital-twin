// Made-up values for /styleguide ONLY. They exist to show components at realistic sizes; they are not measurements
// and must never be quoted as results (project rules, "Never invent numbers"). The styleguide labels them as samples.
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
