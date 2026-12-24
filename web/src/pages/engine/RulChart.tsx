// "RUL over cycles" on the Engine page (step 8, ADR-0035): the model's predicted RUL for every cycle in the TopBar range,
// with the planner's "service due" level as a dashed line. No confidence band: the model gives a point estimate only
// (metrics.json has no interval), so drawing one would invent a number. The replay's ground truth is drawn as a thin
// dashed line so the model's error is visible; it is labelled as replay-only, and capped at 125 like the training
// target (ADR-0005), because the model cannot be asked about more. Data: the history poll (useEngineData).
import { LineChart as LineIcon } from 'lucide-react'
import { useMemo } from 'react'
import type { EngineHistory } from '../../api/types'
import { EChart, type ChartTable } from '../../charts/EChart'
import { cyclePointer, lineSeriesStyle, seriesColors } from '../../charts/echartsTheme'
import { EmptyState } from '../../components/EmptyState'
import { GlassCard } from '../../components/GlassCard'
import { SectionHeader } from '../../components/SectionHeader'
import { Skeleton } from '../../components/Skeleton'
import { cssVar } from '../../lib/cssVar'
import { RUL_CAP } from '../../lib/fleetMetrics'
import { formatNumber } from '../../lib/format'
import { FinalStateTag } from './DepartedBanner'

const PLOT_HEIGHT = 300
const PREDICTED = 'Predicted RUL'
const TRUTH = 'Replay ground truth (capped at 125)'

export interface RulChartProps {
  history: EngineHistory | null
  error: string | null
  /** Safety margin in cycles, for the "service due" line. */
  margin: number | null
  /** The engine has left the fleet: the curve ends at its final cycle (ADR-0039). */
  final: boolean
}

export function RulChart({ history, error, margin, final }: RulChartProps) {
  const chart = useMemo(() => {
    if (!history || history.cycles.length < 2) return null
    const colors = seriesColors()
    const ink2 = cssVar('--ink-2', '#c2bdd8')
    const ink3 = cssVar('--ink-3', '#aaa3c6')
    const predicted = history.cycles.map((c, i): [number, number] => [c, history.rul[i]!])
    const truth = history.cycles.map((c, i): [number, number] => [c, Math.min(history.trueRul[i]!, RUL_CAP)])

    const option = {
      grid: { left: 44, right: 16, top: 40, bottom: 44 },
      legend: { top: 0, right: 0, data: [PREDICTED, TRUTH] },
      tooltip: { trigger: 'axis', valueFormatter: (v: number) => `${formatNumber(v, 0)} cycles` },
      xAxis: { type: 'value', min: 'dataMin', max: 'dataMax', minInterval: 1, name: 'Cycle', nameLocation: 'middle', nameGap: 28, splitLine: { show: false }, axisPointer: cyclePointer, axisLabel: { hideOverlap: true, showMinLabel: false, showMaxLabel: false } }, // Same reason as SensorTrends: no crowded end ticks.
      yAxis: { type: 'value', min: 0, max: (extent: { max: number }) => Math.max(25, Math.ceil(extent.max / 25) * 25), interval: 25 },
      series: [
        {
          type: 'line',
          name: PREDICTED,
          data: predicted,
          showSymbol: false,
          z: 3,
          ...lineSeriesStyle(colors[0]!, { area: false }),
          ...(margin !== null && {
            markLine: {
              silent: true,
              symbol: 'none',
              lineStyle: { type: 'dashed', width: 1.5, color: ink2, shadowBlur: 0 },
              label: { formatter: `Service due at ${margin}`, color: ink2, position: 'insideStartTop', fontSize: 11 },
              data: [{ yAxis: margin }],
            },
          }),
        },
        {
          type: 'line',
          name: TRUTH,
          data: truth,
          showSymbol: false,
          z: 2,
          lineStyle: { width: 1.5, type: 'dotted', color: ink3 },
          itemStyle: { color: ink3 },
          emphasis: { focus: 'none' },
        },
      ],
    }

    // "Show data": about 12 rows, newest first.
    const step = Math.max(1, Math.ceil(history.cycles.length / 12))
    const rows = history.cycles
      .map((c, i) => [String(c), formatNumber(history.rul[i], 0), formatNumber(truth[i]![1], 0)])
      .reverse()
      .filter((_, i) => i % step === 0)
    const table: ChartTable = { caption: `Predicted and replay ground-truth RUL, about every ${step} cycles`, columns: ['Cycle', 'Predicted RUL', 'Ground truth (capped)'], rows }
    const description = `Predicted remaining useful life of this engine from cycle ${history.cycles[0]} to ${history.cycles.at(-1)}${margin !== null ? `, with a dashed line at ${margin} cycles where service is due` : ''}, beside the replay's ground truth. No confidence band: the model gives a single estimate.`
    return { option, table, description }
  }, [history, margin])

  return (
    <GlassCard className="flex h-full flex-col gap-4">
      <SectionHeader title={<>RUL over cycles{final && <FinalStateTag />}</>} description="Predicted remaining useful life; the dotted line is replay ground truth, which a real fleet would not have" />
      {chart ? (
        <EChart option={chart.option} height={PLOT_HEIGHT} description={chart.description} table={chart.table} />
      ) : error && !history ? (
        <div style={{ height: PLOT_HEIGHT }} className="grid place-items-center">
          <EmptyState icon={LineIcon} tone="error" title="The history did not load" description={`${error}. It is requested again within 2 s.`} />
        </div>
      ) : (
        <Skeleton className="w-full" style={{ height: PLOT_HEIGHT }} />
      )}
    </GlassCard>
  )
}
