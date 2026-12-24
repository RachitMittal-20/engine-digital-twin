// The one ECharts wrapper (ADR-0025). Registers only the chart types and components we use (modular import keeps the
// bundle small), applies the token theme, keeps ECharts' own animation off, and renders an optional data table behind
// a "Show data" toggle so no number lives only in the canvas. Used by chart cards (step 7+) and /styleguide.
import { BarChart, LineChart } from 'echarts/charts'
import { AriaComponent, GridComponent, LegendComponent, MarkAreaComponent, MarkLineComponent, TooltipComponent } from 'echarts/components'
import * as echarts from 'echarts/core'
import type { EChartsCoreOption } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import ReactEChartsCore from 'echarts-for-react/lib/core'
import { useId, useMemo } from 'react'
import { cn } from '../lib/cn'
import { THEME_NAME, buildTheme } from './echartsTheme'

// Legend: added in step 7 for the Overview's multi-series chart (two or more series always get a legend, design-system.md).
// MarkArea: added in step 8 for the Engine page's healthy-baseline band (ADR-0036).
echarts.use([LineChart, BarChart, GridComponent, TooltipComponent, LegendComponent, MarkLineComponent, MarkAreaComponent, AriaComponent, CanvasRenderer])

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
  const tableId = useId()

  // Animation is OFF for every chart, not only under reduced motion. Every chart here redraws on each tick with
  // notMerge (so a series that leaves the top three is removed, not left behind), and ECharts treats a not-merged
  // option as a first render: its draw-in animation replayed on every tick, so at 20x lines and the dashed service
  // line never finished drawing (step 7 review). A live chart that simply shows the latest data also follows design
  // principle 5: motion answers the user, not the clock. aria gives the canvas an accessible description.
  const merged = useMemo<EChartsCoreOption>(() => ({ animation: false, aria: { enabled: true, label: { description } }, ...option }), [option, description])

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
