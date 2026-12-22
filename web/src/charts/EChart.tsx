// The one ECharts wrapper (ADR-0025). Registers only the chart types and components we use (modular import keeps the
// bundle small), applies the token theme, turns animation off under prefers-reduced-motion, and renders an optional
// data table behind a "Show data" toggle so no number lives only in the canvas. Used by chart cards (step 7+) and /styleguide.
import { useReducedMotion } from 'framer-motion'
import { BarChart, LineChart } from 'echarts/charts'
import { AriaComponent, GridComponent, MarkLineComponent, TooltipComponent } from 'echarts/components'
import * as echarts from 'echarts/core'
import type { EChartsCoreOption } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import ReactEChartsCore from 'echarts-for-react/lib/core'
import { useId, useMemo } from 'react'
import { cn } from '../lib/cn'
import { THEME_NAME, buildTheme } from './echartsTheme'

echarts.use([LineChart, BarChart, GridComponent, TooltipComponent, MarkLineComponent, AriaComponent, CanvasRenderer])

let themeRegistered = false
// Lazily, at first render: by then styles/index.css is applied and the CSS variables can be read.
function ensureTheme() {
  if (themeRegistered) return
  echarts.registerTheme(THEME_NAME, buildTheme())
  themeRegistered = true
}

/** Columns and rows of the accessible table view. Values are pre-formatted strings. */
export interface ChartTable {
  caption: string
  columns: string[]
  rows: string[][]
}

export interface EChartProps {
  option: EChartsCoreOption
  /** Plot height in px. */
  height?: number
  /** One sentence describing what the chart shows; read by screen readers (ECharts aria). */
  description: string
  table?: ChartTable
  className?: string
}

export function EChart({ option, height = 240, description, table, className }: EChartProps) {
  ensureTheme()
  const reduced = useReducedMotion() ?? false
  const tableId = useId()

  // Animation follows the user's motion setting; aria gives the canvas an accessible description.
  const merged = useMemo<EChartsCoreOption>(
    () => ({ animation: !reduced, animationDuration: 300, aria: { enabled: true, label: { description } }, ...option }),
    [option, reduced, description],
  )

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <ReactEChartsCore echarts={echarts} option={merged} theme={THEME_NAME} notMerge lazyUpdate style={{ height, width: '100%' }} />
      {table && (
        <details className="group text-label text-ink-3">
          <summary className="w-fit cursor-pointer rounded-control px-1 hover:text-ink-1" aria-controls={tableId}>
            Show data
          </summary>
          <div id={tableId} className="mt-2 max-h-56 overflow-auto rounded-inner ring-1 ring-inset ring-glass-border">
            <table className="w-full text-left">
              <caption className="sr-only">{table.caption}</caption>
              <thead className="sticky top-0 bg-bg-1">
                <tr>
                  {table.columns.map((c) => (
                    <th key={c} scope="col" className="px-3 py-1.5 font-medium text-ink-2">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="num">
                {table.rows.map((row, i) => (
                  <tr key={i} className="border-t border-glass-border">
                    {row.map((cell, j) => (
                      <td key={j} className="px-3 py-1 text-ink-2">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  )
}
