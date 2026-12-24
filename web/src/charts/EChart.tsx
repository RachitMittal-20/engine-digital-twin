// The one chart component pages use (ADR-0025). The library is in EChartCanvas.tsx and is downloaded after the first
// chart's page is on screen, so figures and tables are painted without waiting for about 200 kB of gzipped chart code
// (ADR-0049). Until it arrives a placeholder of the chart's own size stands in. Used by the chart cards of the
// Overview, Engine and Maintenance pages and /styleguide.
import type { EChartsCoreOption } from 'echarts/core'
import { useEffect, useState, type ComponentType } from 'react'
import { Skeleton } from '../components/Skeleton'
import { cn } from '../lib/cn'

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

// Not React.lazy: React holds a Suspense fallback on screen for about 300 ms once shown, which put every chart that much
// later (measured, docs/performance.md). Once loaded, the component is kept here and later charts draw at once.
let loaded: ComponentType<EChartProps> | null = null

export function EChart(props: EChartProps) {
  const [Canvas, setCanvas] = useState(() => loaded)
  const [failed, setFailed] = useState(false)

  // An effect, not an import at the top of the module: the request starts after this page's first frame is committed.
  useEffect(() => {
    if (Canvas) return
    let gone = false
    import('./EChartCanvas').then(
      (module) => {
        loaded = module.EChartCanvas
        if (!gone) setCanvas(() => module.EChartCanvas)
      },
      () => !gone && setFailed(true),
    )
    return () => {
      gone = true
    }
  }, [Canvas])

  if (Canvas) return <Canvas {...props} />

  // Same height as the chart and its "Show data" line, so nothing moves when it arrives (ADR-0032).
  const { height = 240, table, className } = props
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {failed ? (
        <p role="alert" className="grid place-items-center text-label text-ink-2" style={{ height }}>
          The chart code did not load. Reload the page to try again.
        </p>
      ) : (
        <Skeleton className="w-full" style={{ height }} />
      )}
      {table && (
        <span aria-hidden className="text-label">
          &nbsp;
        </span>
      )}
    </div>
  )
}
