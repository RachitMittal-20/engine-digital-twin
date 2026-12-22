// The Overview's large chart (step 7, ADR-0029). Two views behind a toggle:
//   "Top 3 RUL"  (default): predicted RUL of the three engines first in the service plan, on a shared "cycles before
//                now" axis, from the per-engine history cache (fleetStore.histories, seeded over REST, ADR-0030), with
//                the planner's safety margin as a dashed reference line. Each engine keeps its colour while it stays
//                in the top three (assignSlots).
//   "Status mix": engines per status each cycle as a stacked area, from the client-built trend (fleetStore.trend).
// Fleet-mean health is deliberately NOT plotted here (it sits near 50 and reads as a flat line); it is a KPI sparkline.
// The x window follows the TopBar's time range (uiStore.range). Both views draw through EChart (ADR-0025).
import { Layers, LineChart as LineIcon, Loader } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { EChart, type ChartTable } from '../../charts/EChart'
import { lineSeriesStyle, seriesColors, stackedAreaStyle } from '../../charts/echartsTheme'
import { EmptyState } from '../../components/EmptyState'
import { GlassCard } from '../../components/GlassCard'
import { SectionHeader } from '../../components/SectionHeader'
import { SegmentedControl, type SegmentedOption } from '../../components/SegmentedControl'
import { Skeleton } from '../../components/Skeleton'
import { cssVar } from '../../lib/cssVar'
import { assignSlots, livePlan, rangeCycles, rulLines, statusMix } from '../../lib/fleetMetrics'
import { formatNumber } from '../../lib/format'
import { useFleetStore } from '../../state/fleetStore'
import { useUiStore } from '../../state/uiStore'

type View = 'rul' | 'mix'

const VIEWS: SegmentedOption<View>[] = [
  { value: 'rul', label: 'Top 3 RUL', icon: LineIcon, description: 'Predicted RUL of the three engines first in the service plan' },
  { value: 'mix', label: 'Status mix', icon: Layers, description: 'Engines per status each cycle' },
]

/** Plot height; the empty and loading states use the same height so switching never shifts the page. */
const PLOT_HEIGHT = 288

const HEADINGS: Record<View, { title: string; description: string }> = {
  rul: { title: 'Predicted RUL, top 3 engines', description: 'Cycles left, for the first three running engines in the service plan' },
  mix: { title: 'Fleet status mix', description: 'Number of engines per status each cycle, since this page opened' },
}

// Shared axis look: "cycles before now", with 0 printed as "now".
const cycleAxis = (min: number) => ({
  type: 'value',
  min,
  max: 0,
  name: 'Cycles before now',
  nameLocation: 'middle',
  nameGap: 28,
  minInterval: 1,
  splitLine: { show: false },
  axisLabel: { formatter: (v: number) => (v === 0 ? 'now' : String(v)) },
})

export function HeroChartCard() {
  const [view, setView] = useState<View>('rul')
  const range = useUiStore((s) => s.range)
  const maxCycles = rangeCycles(range)
  const heading = HEADINGS[view]

  return (
    <GlassCard className="flex h-full flex-col gap-4">
      <SectionHeader
        title={heading.title}
        description={heading.description}
        actions={<SegmentedControl legend="Chart view" options={VIEWS} value={view} onChange={setView} />}
      />
      {view === 'rul' ? <TopRulChart maxCycles={maxCycles} /> : <StatusMixChart maxCycles={maxCycles} />}
    </GlassCard>
  )
}

// A block the size of the plot, for loading and empty states.
function PlotPlaceholder({ children }: { children: ReactNode }) {
  return (
    <div className="grid place-items-center" style={{ height: PLOT_HEIGHT }}>
      {children}
    </div>
  )
}

// ---- Top 3 RUL -------------------------------------------------------------------------------------------------

function TopRulChart({ maxCycles }: { maxCycles: number }) {
  const plan = useFleetStore((s) => s.maintenance.plan)
  const planError = useFleetStore((s) => s.maintenance.error)
  const histories = useFleetStore((s) => s.histories)
  const engines = useFleetStore((s) => s.snapshot?.engines)

  // The top three RUNNING engines of the plan (livePlan skips any serviced since the last poll), as a new array only
  // when the ids themselves change.
  const idsKey = livePlan(plan, engines)
    .slice(0, 3)
    .map((i) => i.engineId)
    .join(',')
  const ids = useMemo(() => (idsKey ? idsKey.split(',').map(Number) : []), [idsKey])

  // Colour slots carried over from the previous top three, so a colour follows an engine, not a rank. Updated during
  // render when the ids change (React's "adjust state when a prop changes" pattern), so the chart never draws a frame
  // with stale colours.
  const [assigned, setAssigned] = useState<{ key: string; slots: Record<number, number> }>({ key: '', slots: {} })
  if (assigned.key !== idsKey) setAssigned({ key: idsKey, slots: assignSlots(assigned.slots, ids) })
  const slots = assigned.key === idsKey ? assigned.slots : assignSlots(assigned.slots, ids)

  const lines = useMemo(() => rulLines(histories, ids, maxCycles), [histories, ids, maxCycles])
  const margin = plan?.safetyMarginCycles ?? null

  const chart = useMemo(() => {
    if (lines.length === 0 || margin === null) return null
    const colors = seriesColors()
    const ink2 = cssVar('--ink-2', '#c2bdd8')
    const span = Math.max(1, ...lines.map((l) => -(l.points[0]?.[0] ?? 0)))
    const names = lines.map((l) => `Engine ${l.id}`)

    const series = lines.map((line, i) => ({
      type: 'line',
      name: names[i],
      data: line.points,
      showSymbol: false,
      z: 3 - (slots[line.id] ?? 0),
      // Lines only: overlapping area washes of lines that start at different cycles drew an unlabeled band.
      ...lineSeriesStyle(colors[slots[line.id] ?? 0] ?? colors[0]!, { area: false }),
      // The safety margin, drawn once (on the first line): service is due when predicted RUL reaches it (ADR-0015).
      ...(i === 0 && {
        markLine: {
          silent: true,
          symbol: 'none',
          lineStyle: { type: 'dashed', width: 1.5, color: ink2, shadowBlur: 0 },
          label: { formatter: `Service due at ${margin}`, color: ink2, position: 'insideStartTop', fontSize: 11 },
          data: [{ yAxis: margin }],
        },
      }),
    }))

    const option = {
      grid: { left: 44, right: 16, top: 40, bottom: 44 },
      legend: { top: 0, right: 0, data: names },
      tooltip: { trigger: 'axis', valueFormatter: (v: number) => `${formatNumber(v, 0)} cycles` },
      xAxis: cycleAxis(-span),
      // Units are in the title and tooltip; an axis name here collides with the legend. Rounded up to 25 (125 = the cap).
      yAxis: { type: 'value', min: 0, max: (extent: { max: number }) => Math.max(25, Math.ceil(extent.max / 25) * 25), interval: 25 },
      series,
    }

    // "Show data": one row every 10 cycles back from now, one column per engine.
    const byX = lines.map((l) => new Map(l.points))
    const rows: string[][] = []
    for (let x = 0; x >= -span; x -= 10) rows.push([x === 0 ? 'now' : String(x), ...byX.map((m) => (m.has(x) ? formatNumber(m.get(x), 0) : '–'))])
    const table: ChartTable = { caption: 'Predicted RUL in cycles, every 10 cycles', columns: ['Cycles before now', ...names], rows }

    const description = `Predicted remaining useful life of ${names.join(', ')}, the first three engines in the service plan, over the last ${span} cycles. A line starts at that engine's first cycle. The dashed line marks ${margin} cycles, where service is due.`
    return { option, table, description }
  }, [lines, slots, margin])

  if (!plan) {
    return planError ? (
      <PlotPlaceholder>
        <EmptyState icon={LineIcon} tone="error" title="The service plan did not load" description={`${planError}. It is requested again within 5 s.`} />
      </PlotPlaceholder>
    ) : (
      <Skeleton className="w-full" style={{ height: PLOT_HEIGHT }} />
    )
  }
  if (!chart) {
    return (
      <PlotPlaceholder>
        <EmptyState icon={Loader} title="Loading engine history" description="The first three engines' predicted RUL arrives in a moment." />
      </PlotPlaceholder>
    )
  }
  return <EChart option={chart.option} height={PLOT_HEIGHT} description={chart.description} table={chart.table} />
}

// ---- Status mix ------------------------------------------------------------------------------------------------

function StatusMixChart({ maxCycles }: { maxCycles: number }) {
  const trend = useFleetStore((s) => s.trend)
  const mix = useMemo(() => statusMix(trend, maxCycles), [trend, maxCycles])

  const chart = useMemo(() => {
    if (mix.x.length < 2) return null
    // Status colours ARE the right encoding here: the bands are the statuses (design-system.md, ADR-0029).
    // Stacked bottom to top: Critical, Watch, Healthy, then Serviced only when an engine is waiting.
    const bands = [
      { name: 'Critical', values: mix.critical, color: cssVar('--status-critical', '#f4527a') },
      { name: 'Watch', values: mix.watch, color: cssVar('--status-watch', '#f5b13d') },
      { name: 'Healthy', values: mix.healthy, color: cssVar('--status-healthy', '#3fd49a') },
      ...(mix.serviced.some((n) => n > 0) ? [{ name: 'Serviced', values: mix.serviced, color: cssVar('--status-serviced', '#8c87a3') }] : []),
    ]
    const total = (i: number) => bands.reduce((n, b) => n + (b.values[i] ?? 0), 0)

    const option = {
      grid: { left: 44, right: 16, top: 40, bottom: 44 },
      legend: { top: 0, right: 0, data: ['Healthy', 'Watch', 'Critical', ...(bands.length > 3 ? ['Serviced'] : [])] },
      tooltip: { trigger: 'axis', valueFormatter: (v: number) => `${v} engines` },
      xAxis: cycleAxis(mix.x[0] ?? 0),
      yAxis: { type: 'value', min: 0, max: total(mix.x.length - 1) || undefined, minInterval: 1 },
      series: bands.map((b) => ({
        type: 'line',
        name: b.name,
        stack: 'status',
        data: b.values.map((v, i) => [mix.x[i], v]),
        ...stackedAreaStyle(b.color),
      })),
    }
    const rows = mix.x
      .map((x, i) => [x === 0 ? 'now' : String(x), ...bands.map((b) => String(b.values[i] ?? 0))])
      .reverse()
      .filter((_, i) => i % 5 === 0)
    const table: ChartTable = { caption: 'Engines per status, every 5 cycles', columns: ['Cycles before now', ...bands.map((b) => b.name)], rows }
    const last = mix.x.length - 1
    const description = `Engines per status over the last ${-(mix.x[0] ?? 0)} cycles. Now: ${mix.healthy[last]} Healthy, ${mix.watch[last]} Watch, ${mix.critical[last]} Critical.`
    return { option, table, description }
  }, [mix])

  if (!chart) {
    return (
      <PlotPlaceholder>
        <EmptyState
          icon={Layers}
          title="Collecting the status mix"
          description={`One point per cycle from when this page opened; ${mix.x.length} so far. The chart starts at two.`}
        />
      </PlotPlaceholder>
    )
  }
  return <EChart option={chart.option} height={PLOT_HEIGHT} description={chart.description} table={chart.table} />
}
