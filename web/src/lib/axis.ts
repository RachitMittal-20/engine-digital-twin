// Round y-axis bounds and tick labels for charts whose range follows the data (the Engine page's sensor charts).
// ECharts draws a label at each given min and max; with raw data bounds those end labels are odd numbers squeezed against
// the first round tick, or print the same text as it. Bounds on whole steps leave only evenly spaced, distinct ticks.
// Used by lib/sensorTrend.ts (bounds) and pages/engine/SensorTrends.tsx (labels). Tested in axis.test.ts.

export interface NiceAxis {
  min: number
  max: number
  /** Distance between ticks: 1, 2 or 5 times a power of ten. min and max are whole multiples of it. */
  step: number
}

// 0.1 * 3 = 0.30000000000000004: drop the binary noise so ticks land exactly on the bounds.
const clean = (v: number) => Number(v.toPrecision(12))

/** The smallest round range that contains [lo, hi], split into at most `intervals` + 1 steps. Needs hi > lo. */
export function niceAxis(lo: number, hi: number, intervals = 4): NiceAxis {
  const raw = (hi - lo) / intervals
  const power = 10 ** Math.floor(Math.log10(raw))
  const step = clean((([1, 2, 5].find((m) => m * power >= raw * (1 - 1e-9))) ?? 10) * power)
  return { min: clean(Math.floor(clean(lo / step)) * step), max: clean(Math.ceil(clean(hi / step)) * step), step }
}

/** A tick label with exactly the decimals the step needs, so neighbouring ticks never print the same text. */
export function formatTick(value: number, step: number): string {
  return value.toFixed(Math.max(0, -Math.floor(Math.log10(step) + 1e-9)))
}
