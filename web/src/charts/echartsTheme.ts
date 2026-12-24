// The ECharts theme, built from the CSS tokens at run time (lib/cssVar.ts) so charts and HTML share one palette.
// Registered once by EChart.tsx. Chart rules from docs/design-system.md: hairline solid grid, 2px lines with a soft
// glow, area fills as a vertical gradient, series in the fixed order --series-1..4, axis text in the mono face
// (canvas has no tabular-nums; a monospace face is tabular).
import { cssVar } from '../lib/cssVar'

export const THEME_NAME = 'engine-twin'

/** Series colours in their validated order (violet, teal, amber, magenta). Never cycle past four. */
export function seriesColors(): string[] {
  return [cssVar('--series-1', '#9d7cff'), cssVar('--series-2', '#22a6b6'), cssVar('--series-3', '#cf8f26'), cssVar('--series-4', '#d957c0')]
}

/** "#9d7cff" + 0.35 -> "#9d7cff59". Colours that are not 6-digit hex are returned unchanged. */
export function withAlpha(color: string, alpha: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return color
  const byte = Math.round(Math.min(1, Math.max(0, alpha)) * 255)
  return `${color}${byte.toString(16).padStart(2, '0')}`
}

/** A numeric token such as --chart-area-top, with a fallback when the stylesheet is not applied (tests, SSR). */
function numberToken(name: `--${string}`, fallback: number): number {
  const value = Number.parseFloat(cssVar(name, String(fallback)))
  return Number.isFinite(value) ? value : fallback
}

export interface LineSeriesStyleOptions {
  /**
   * Paint the gradient area under the line (default true). Turn it off when several lines share a chart (the top-3
   * RUL chart): each area's gradient spans its own series, so lines that start at different x leave hard-edged bands
   * that read as data (step 7 review).
   */
  area?: boolean
}

/**
 * The look of a line series in one place: 2px line with a soft glow in its own colour (shadowBlur from
 * --chart-line-glow), and an area that fades from the colour at --chart-area-top down to nothing at the baseline.
 * Spread into a series: `{ type: 'line', data, ...lineSeriesStyle(color) }`. Used by the styleguide trend chart and
 * the chart cards of later pages. Static styling only, so it needs no reduced-motion handling (EChart.tsx turns
 * animation off).
 */
export function lineSeriesStyle(color: string, { area = true }: LineSeriesStyleOptions = {}): Record<string, unknown> {
  const areaTop = numberToken('--chart-area-top', 0.35)
  const glow = numberToken('--chart-line-glow', 12)
  return {
    lineStyle: { width: 2, color, shadowBlur: glow, shadowColor: withAlpha(color, 0.8), shadowOffsetY: 0 },
    itemStyle: { color },
    // Keep the glow when the line is hovered instead of ECharts' default thicker line.
    emphasis: { focus: 'none', lineStyle: { width: 2 } },
    ...(area && {
      areaStyle: {
        color: {
          type: 'linear',
          x: 0,
          y: 0,
          x2: 0,
          y2: 1,
          colorStops: [
            { offset: 0, color: withAlpha(color, areaTop) },
            { offset: 1, color: withAlpha(color, 0) },
          ],
        },
      },
    }),
  }
}

/**
 * The look of one band of a stacked area (the Overview's status mix, step 7): a flat fill in the band's colour at 55%,
 * no gradient (a gradient on stacked bands would read as a change in value), and a 2px line in the chart surface colour
 * on top of each band, which draws the surface gap between bands (dataviz: separate touching fills with a gap, not a
 * border). Spread into a series with `stack` set.
 */
export function stackedAreaStyle(color: string): Record<string, unknown> {
  const surface = cssVar('--bg-2', '#191723')
  return {
    showSymbol: false,
    lineStyle: { width: 2, color: surface },
    itemStyle: { color },
    areaStyle: { color: withAlpha(color, 0.55), opacity: 1 },
    emphasis: { focus: 'series' },
  }
}

/**
 * x-axis pointer of charts whose x is a cycle number: the tooltip is headed "Cycle 45". Without it ECharts prints a value
 * axis with two decimals ("45.00"). Used by the Engine page's RUL and sensor charts: `xAxis: { axisPointer: cyclePointer }`.
 */
export const cyclePointer = { label: { formatter: ({ value }: { value: unknown }) => `Cycle ${Math.round(Number(value))}` } }

export function buildTheme(): Record<string, unknown> {
  const ink1 = cssVar('--ink-1', '#f5f3fb')
  const ink2 = cssVar('--ink-2', '#c2bdd8')
  const ink3 = cssVar('--ink-3', '#aaa3c6')
  const grid = cssVar('--chart-grid', 'rgba(255,255,255,0.06)')
  const axis = cssVar('--chart-axis', 'rgba(255,255,255,0.16)')
  const mono = cssVar('--face-num', 'monospace')
  const sans = cssVar('--face-ui', 'sans-serif')

  // Shared by every axis type: solid hairlines, no ticks, mono labels in the tertiary ink.
  const axisCommon = {
    axisLine: { show: true, lineStyle: { color: axis, width: 1 } },
    axisTick: { show: false },
    axisLabel: { color: ink3, fontFamily: mono, fontSize: 11 },
    splitLine: { show: true, lineStyle: { color: grid, width: 1, type: 'solid' } },
    nameTextStyle: { color: ink3, fontFamily: sans, fontSize: 11 },
  }

  return {
    color: seriesColors(),
    backgroundColor: 'transparent',
    textStyle: { fontFamily: sans, color: ink2 },
    title: { textStyle: { color: ink1, fontFamily: sans }, subtextStyle: { color: ink3 } },
    // Defaults for any line series; the glow and gradient need the series colour, so they come from lineSeriesStyle().
    line: { lineStyle: { width: 2 }, symbolSize: 8, symbol: 'circle', smooth: false },
    bar: { barMaxWidth: 24, itemStyle: { borderRadius: [4, 4, 0, 0] } },
    categoryAxis: { ...axisCommon, splitLine: { show: false } },
    // precision 0: x values are whole cycles or ticks, so a tooltip heading is "45", never "45.00".
    valueAxis: { ...axisCommon, axisLine: { show: false }, axisPointer: { label: { precision: 0 } } },
    timeAxis: { ...axisCommon, splitLine: { show: false } },
    legend: { textStyle: { color: ink2, fontFamily: sans }, icon: 'roundRect', itemWidth: 12, itemHeight: 4 },
    tooltip: {
      backgroundColor: 'rgba(18, 14, 32, 0.94)',
      borderColor: cssVar('--glass-border-strong', 'rgba(255,255,255,0.16)'),
      borderWidth: 1,
      padding: [8, 12],
      textStyle: { color: ink1, fontFamily: sans, fontSize: 12 },
      extraCssText: 'border-radius: 12px; backdrop-filter: blur(12px); box-shadow: 0 12px 32px -12px rgba(0,0,0,.7);',
      axisPointer: { lineStyle: { color: ink3, width: 1 }, crossStyle: { color: ink3 } },
    },
  }
}
