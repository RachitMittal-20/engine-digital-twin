// Pure maths behind the Engine page's small-multiple sensor charts (ADR-0036). Given an engine's sensor history and
// its baseline (GET /api/engines/{id}/baseline), it returns the points to draw, the healthy band and the out-of-range
// points. The rule is the server's (ADR-0012): z = (value - mean) / std, out of range when |z| >= threshold (inclusive).
// The band is mean +/- threshold x std, so a point is out of range exactly when it lies on or outside the band.
// Used by pages/engine/SensorTrends.tsx; tested in sensorTrend.test.ts.
import type { EngineHistory, SensorBaseline, SensorId } from '../api/types'
import { niceAxis } from './axis'

/** Signed distance from the healthy mean in baseline standard deviations. */
export function zScore(value: number, baseline: Pick<SensorBaseline, 'mean' | 'std'>): number {
  return (value - baseline.mean) / baseline.std
}

/** One chart's worth of data, every x a cycle number. */
export interface SensorTrend {
  sensor: SensorId
  /** The line: [cycle, value], oldest first. */
  points: [number, number][]
  /** The cycles with |z| >= threshold, same shape. They are drawn as marks on the line. */
  outOfRange: [number, number][]
  /** Healthy band edges: mean -/+ threshold x std. */
  low: number
  high: number
  mean: number
  /** y axis limits that always include the band and every point, on whole steps of yStep (lib/axis.ts). */
  yMin: number
  yMax: number
  yStep: number
  /** The latest cycle and its z, for the card caption. Null when no point is in the window. */
  latest: { cycle: number; value: number; z: number } | null
}

/**
 * Builds the trend of one sensor over the newest `maxCycles` cycles of `history`. Returns null when the history has no
 * series for the sensor (the answer was for another set of sensors, or has not arrived yet).
 */
export function sensorTrend(
  history: EngineHistory,
  sensor: SensorId,
  baseline: SensorBaseline,
  threshold: number,
  maxCycles: number,
): SensorTrend | null {
  const values = history.sensors[sensor]
  if (!values || values.length !== history.cycles.length) return null

  const from = Math.max(0, history.cycles.length - Math.max(1, maxCycles))
  const points: [number, number][] = []
  const outOfRange: [number, number][] = []
  for (let i = from; i < values.length; i++) {
    const point: [number, number] = [history.cycles[i]!, values[i]!]
    points.push(point)
    if (Math.abs(zScore(point[1], baseline)) >= threshold) outOfRange.push(point)
  }

  const half = threshold * baseline.std
  const low = baseline.mean - half
  const high = baseline.mean + half
  const lo = Math.min(low, ...points.map((p) => p[1]))
  const hi = Math.max(high, ...points.map((p) => p[1]))
  const pad = (hi - lo) * 0.04 || Math.abs(baseline.mean) * 0.01 || 1
  const axis = niceAxis(lo - pad, hi + pad)
  const last = points.at(-1)

  return {
    sensor,
    points,
    outOfRange,
    low,
    high,
    mean: baseline.mean,
    yMin: axis.min,
    yMax: axis.max,
    yStep: axis.step,
    latest: last ? { cycle: last[0], value: last[1], z: zScore(last[1], baseline) } : null,
  }
}

/** Axis and table label for a sensor value: 5 significant digits, trailing zeros dropped ("1589.3", "0.0123"). */
export function formatSensor(value: number): string {
  if (!Number.isFinite(value)) return '–'
  return String(Number(value.toPrecision(5)))
}
