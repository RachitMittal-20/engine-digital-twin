// Sensor trends of the Engine page (step 8, ADR-0036): small multiples, one chart per sensor of the selected component
// (at most six). Every chart has the same scale logic: the sensor line, a shaded band for the engine's own healthy range
// (mean +/- 3 baseline standard deviations of its first 20 cycles, from GET /api/engines/{id}/baseline) and a diamond on
// each cycle outside the band. A point outside the band is the anomaly rule's "out of range" cycle; the rule raises an
// anomaly after 3 in a row (ADR-0012), which is why a lone diamond is not yet an alarm. Sensor-to-component links are an
// indicative heuristic (ADR-0011). Window = the TopBar range.
import { Activity } from 'lucide-react'
import { useMemo } from 'react'
import type { EngineBaseline, EngineHistory, SensorBaseline, SensorDrift } from '../../api/types'
import { EChart, type ChartTable } from '../../charts/EChart'
import { cyclePointer, lineSeriesStyle, seriesColors } from '../../charts/echartsTheme'
import { EmptyState } from '../../components/EmptyState'
import { GlassCard } from '../../components/GlassCard'
import { SectionHeader } from '../../components/SectionHeader'
import { Skeleton } from '../../components/Skeleton'
import { formatTick } from '../../lib/axis'
import { cssVar } from '../../lib/cssVar'
import { formatSensor, sensorTrend, type SensorTrend } from '../../lib/sensorTrend'
import { formatSigned } from '../../lib/format'
import { FinalStateTag } from './DepartedBanner'

const PLOT_HEIGHT = 176

export interface SensorTrendsProps {
  componentName: string
  sensors: SensorDrift[]
  history: EngineHistory | null
  baseline: EngineBaseline | null
  baselineError: string | null
  maxCycles: number
  /** The engine has left the fleet: the lines end at its final cycle (ADR-0039). */
  final: boolean
}

export function SensorTrends({ componentName, sensors, history, baseline, baselineError, maxCycles, final }: SensorTrendsProps) {
  const bySensor = useMemo(() => new Map(baseline?.sensors.map((b) => [b.sensor, b])), [baseline])

  return (
    <GlassCard className="flex flex-col gap-4">
      <SectionHeader
        title={<>Sensor trends: {componentName}{final && <FinalStateTag />}</>}
        description="Shaded band: this engine's own healthy range (first 20 cycles, ±3 standard deviations). Diamonds: cycles outside it; 3 in a row raise an anomaly. Sensor-to-part links are indicative."
      />
      {!baseline && baselineError ? (
        <EmptyState
          icon={Activity}
          title="The healthy band is not available yet"
          description={`${baselineError}. The band needs the first 20 cycles of this engine's current life; it is requested again every 30 s.`}
        />
      ) : sensors.length === 0 ? (
        <Skeleton className="w-full" style={{ height: PLOT_HEIGHT }} />
      ) : (
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label={`Sensors of ${componentName}`}>
          {sensors.map((s) => (
            <li key={s.sensor}>
              <SensorChart drift={s} history={history} baseline={bySensor.get(s.sensor)} threshold={baseline?.zThreshold ?? 3} maxCycles={maxCycles} />
            </li>
          ))}
        </ul>
      )}
    </GlassCard>
  )
}

function SensorChart({
  drift,
  history,
  baseline,
  threshold,
  maxCycles,
}: {
  drift: SensorDrift
  history: EngineHistory | null
  baseline: SensorBaseline | undefined
  threshold: number
  maxCycles: number
}) {
  const trend = useMemo(() => (history && baseline ? sensorTrend(history, drift.sensor, baseline, threshold, maxCycles) : null), [history, baseline, drift.sensor, threshold, maxCycles])
  const chart = useMemo(() => (trend && baseline ? build(trend, baseline, maxCycles) : null), [trend, baseline, maxCycles])

  return (
    <figure className="flex flex-col gap-2 rounded-inner bg-white/4 p-3 ring-1 ring-inset ring-white/6">
      <figcaption className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="num block text-label font-semibold text-ink-1">
            {drift.symbol} <span className="text-caption font-normal text-ink-3">{drift.sensor}</span>
          </span>
          <span className="block truncate text-caption text-ink-3" title={baseline?.description}>
            {baseline ? `${baseline.description} (${baseline.units})` : 'Loading'}
          </span>
        </span>
        {trend?.latest && (
          <span className="shrink-0 text-right">
            <span className="num block text-label text-ink-1">{formatSensor(trend.latest.value)}</span>
            <span className="num block text-caption text-ink-3">z {formatSigned(trend.latest.z, 1)}</span>
          </span>
        )}
      </figcaption>
      {chart ? (
        <EChart option={chart.option} height={PLOT_HEIGHT} description={chart.description} table={chart.table} />
      ) : (
        <Skeleton className="w-full" style={{ height: PLOT_HEIGHT }} />
      )}
    </figure>
  )
}

// The ECharts option, accessible description and data table of one sensor.
function build(trend: SensorTrend, baseline: SensorBaseline, maxCycles: number) {
  const colors = seriesColors()
  const ink3 = cssVar('--ink-3', '#aaa3c6')
  const surface = cssVar('--bg-2', '#191723')
  const units = baseline.units === '-' ? '' : ` ${baseline.units}`

  const option = {
    grid: { left: 52, right: 10, top: 10, bottom: 24 },
    tooltip: { trigger: 'axis', valueFormatter: (v: number) => `${formatSensor(v)}${units}` },
    xAxis: { type: 'value', min: 'dataMin', max: 'dataMax', minInterval: 1, splitLine: { show: false }, axisPointer: cyclePointer, axisLabel: { fontSize: 10, hideOverlap: true, showMinLabel: false, showMaxLabel: false } }, // The odd first and last cycles (51, 248) would crowd the round ticks, so only those are labelled.
    yAxis: { type: 'value', min: trend.yMin, max: trend.yMax, interval: trend.yStep, axisLabel: { formatter: (v: number) => formatTick(v, trend.yStep), fontSize: 10 } }, // Bounds are whole steps (lib/axis.ts).
    series: [
      {
        type: 'line',
        name: baseline.symbol,
        data: trend.points,
        showSymbol: false,
        z: 3,
        ...lineSeriesStyle(colors[0]!, { area: false }),
        // The healthy band, and its centre as a dotted line.
        markArea: {
          silent: true,
          itemStyle: { color: 'rgba(255,255,255,0.07)', borderColor: 'rgba(255,255,255,0.2)', borderWidth: 1, borderType: 'dashed' },
          data: [[{ yAxis: trend.low }, { yAxis: trend.high }]],
        },
        markLine: { silent: true, symbol: 'none', lineStyle: { type: 'dotted', width: 1, color: ink3, shadowBlur: 0 }, label: { show: false }, data: [{ yAxis: trend.mean }] },
      },
      {
        // Marks only: the line is drawn with width 0, so just the diamonds show.
        type: 'line',
        name: 'Out of range',
        data: trend.outOfRange,
        symbol: 'diamond',
        symbolSize: 9,
        z: 4,
        lineStyle: { width: 0 },
        itemStyle: { color: colors[2], borderColor: surface, borderWidth: 1 },
        emphasis: { focus: 'none' },
      },
    ],
  }

  const rows = trend.points
    .slice(-10)
    .map(([c, v]) => [String(c), formatSensor(v), formatSigned((v - baseline.mean) / baseline.std, 1), Math.abs((v - baseline.mean) / baseline.std) >= 3 ? 'out of range' : ''])
    .reverse()
  const table: ChartTable = { caption: `${baseline.symbol}, newest 10 cycles`, columns: ['Cycle', baseline.units === '-' ? 'Value' : `Value (${baseline.units})`, 'z', ''], rows }
  const first = trend.points[0]?.[0]
  const last = trend.points.at(-1)?.[0]
  const description = `${baseline.description} from cycle ${first} to ${last} (at most ${maxCycles} cycles). Healthy band ${formatSensor(trend.low)} to ${formatSensor(trend.high)}. ${trend.outOfRange.length} cycles are outside it.`
  return { option, table, description }
}
