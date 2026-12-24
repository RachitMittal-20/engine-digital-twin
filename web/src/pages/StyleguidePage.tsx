// /styleguide: every design-system component on one page, so the look can be judged in one place (step 6 item 5).
// Sections: tokens (with the step 7 heat ramp), KPI cards, status and deltas, gauges, chart, controls, the step 7 dashboard
// parts (styleguide/DashboardParts.tsx), empty and loading states, and a "Live data"
// panel that exercises the real data layer (hub store + REST helpers). Everything else is SAMPLE data from sampleData.ts
// and is labelled as such on the page, except the trend chart, which turns live after 10 ticks and says so.
import type { EChartsCoreOption } from 'echarts/core'
import { Activity, AlertTriangle, CloudOff, Gauge, HeartPulse, Inbox, RefreshCw, Timer } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { getHistory, getModel, reportUrl } from '../api/client'
import type { EngineHistory, EngineStatus, ModelCard, ServicePriority } from '../api/types'
import { EChart } from '../charts/EChart'
import { lineSeriesStyle, seriesColors, withAlpha } from '../charts/echartsTheme'
import { Button } from '../components/Button'
import { DeltaPill } from '../components/DeltaPill'
import { EmptyState } from '../components/EmptyState'
import { GlassCard } from '../components/GlassCard'
import { KpiCard } from '../components/KpiCard'
import { LiveIndicator } from '../components/LiveIndicator'
import { PriorityPill } from '../components/PriorityPill'
import { RadialGauge } from '../components/RadialGauge'
import { SectionHeader } from '../components/SectionHeader'
import { ChartCardSkeleton, KpiCardSkeleton, Skeleton, SkeletonText } from '../components/Skeleton'
import { Sparkline } from '../components/Sparkline'
import { StatusPill } from '../components/StatusPill'
import { TimeRangePill } from '../components/TimeRangePill'
import { cssVar } from '../lib/cssVar'
import { formatAgo, formatCycles, formatMs, formatNumber } from '../lib/format'
import { selectPlan, useFleetStore } from '../state/fleetStore'
import { usePageHeader, type TimeRange } from '../state/uiStore'
import { SAMPLE_CONNECTIONS, SAMPLE_KPIS, SAMPLE_TREND } from './sampleData'
import { DashboardParts } from './styleguide/DashboardParts'

// ---- Page-local helpers ------------------------------------------------------------------------------------------

// A labelled section of the styleguide: an h2 and its content.
function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <SectionHeader id={id} level={2} size="page" title={title} description={description} />
      {children}
    </section>
  )
}

// One colour token: swatch, name, value.
function Swatch({ token, note }: { token: `--${string}`; note?: string }) {
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden className="size-9 shrink-0 rounded-inner ring-1 ring-inset ring-white/12" style={{ background: `var(${token})` }} />
      <span className="min-w-0">
        <code className="num block truncate text-label text-ink-1">{token}</code>
        {note && <span className="block text-caption text-ink-3">{note}</span>}
      </span>
    </div>
  )
}

// Every service priority, most urgent first, for the PriorityPill samples.
const PRIORITY_LEVELS: ServicePriority[] = ['Immediate', 'High', 'Medium', 'Low']

const last = (values: number[]) => values[values.length - 1] ?? 0
const change = (values: number[]) => last(values) - (values[0] ?? 0)

// ---- Page ----------------------------------------------------------------------------------------------------------

export function StyleguidePage() {
  const snapshot = useFleetStore((s) => s.snapshot)

  // Export: the PDF of the engine in the worst state right now (live), so the TopBar button does something real.
  const worst = useMemo(() => {
    if (!snapshot) return undefined
    return [...snapshot.engines].sort((a, b) => a.health - b.health)[0]
  }, [snapshot])
  const worstId = worst?.id
  const exportAction = useMemo(
    () => ({ label: 'Export report', href: worstId ? reportUrl(worstId) : '#', disabled: !worstId }),
    [worstId],
  )
  usePageHeader({
    title: 'Design system',
    subtitle: 'Every component with sample data, plus a live check of the data layer',
    exportAction,
  })

  const [range, setRange] = useState<TimeRange>('200')

  return (
    <div className="flex flex-col gap-10 pb-16">
      <p className="max-w-prose rounded-inner bg-violet/10 px-4 py-3 text-body text-ink-2 ring-1 ring-inset ring-violet/25">
        Values on this page are samples to show the components at a realistic size. Only the <strong className="text-ink-1">Live data</strong> section
        and the trend chart (after 10 ticks) read the running API.
      </p>

      <LiveDataSection />

      {/* ---- Tokens ---- */}
      <Section id="sg-tokens" title="Tokens" description="All values live in src/styles/tokens.css and are documented in docs/design-system.md.">
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <GlassCard>
            <SectionHeader title="Surfaces and text" />
            <div className="mt-4 flex flex-col gap-3">
              <Swatch token="--bg-0" note="Page" />
              <Swatch token="--bg-1" note="Rail, glass fallback" />
              <Swatch token="--ink-1" note="Primary text" />
              <Swatch token="--ink-2" note="Secondary text" />
              <Swatch token="--ink-3" note="Captions, axis ticks" />
            </div>
          </GlassCard>
          <GlassCard>
            <SectionHeader title="Accents" description="Glows, active states, focus" />
            <div className="mt-4 flex flex-col gap-3">
              <Swatch token="--accent-violet" />
              <Swatch token="--accent-teal" />
              <Swatch token="--accent-magenta" />
              <Swatch token="--accent-amber" />
            </div>
          </GlassCard>
          <GlassCard>
            <SectionHeader title="Chart series" description="Marks only, in this order" />
            <div className="mt-4 flex flex-col gap-3">
              <Swatch token="--series-1" note="1 violet" />
              <Swatch token="--series-2" note="2 teal" />
              <Swatch token="--series-3" note="3 amber" />
              <Swatch token="--series-4" note="4 magenta, never next to teal" />
            </div>
          </GlassCard>
          <GlassCard>
            <SectionHeader title="Status" description="Always with an icon and a word" />
            <div className="mt-4 flex flex-col gap-3">
              <Swatch token="--status-healthy" note="Healthy" />
              <Swatch token="--status-watch" note="Watch" />
              <Swatch token="--status-critical" note="Critical" />
              <Swatch token="--status-serviced" note="Serviced" />
            </div>
          </GlassCard>
        </div>

        {/* Priority (step 8, ADR-0040): the colour says how urgent; used by PriorityPill and the services-per-day bar. */}
        <GlassCard>
          <SectionHeader title="Service priority" description="Urgency, not health: always with its icon and word. All pairs pass the colour-blind check." />
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Swatch token="--priority-immediate" note="Immediate, the critical red" />
            <Swatch token="--priority-high" note="High, the watch amber" />
            <Swatch token="--priority-medium" note="Medium, violet" />
            <Swatch token="--priority-low" note="Low, muted grey" />
          </div>
        </GlassCard>

        {/* Heat ramp (step 7, ADR-0031): one hue, --series-1 mixed into --bg-2, for the component health map. */}
        <GlassCard>
          <SectionHeader title="Heat ramp" description="Sequential, one hue: brighter means more degraded. Cells always carry their value as text." />
          <div className="mt-4 grid gap-3 sm:grid-cols-5">
            <Swatch token="--heat-0" note="90 and up" />
            <Swatch token="--heat-1" note="70 to 90" />
            <Swatch token="--heat-2" note="40 to 70" />
            <Swatch token="--heat-3" note="20 to 40" />
            <Swatch token="--heat-4" note="Below 20" />
          </div>
        </GlassCard>

        <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
          <GlassCard>
            <SectionHeader title="Type" description="IBM Plex Sans for words, IBM Plex Mono with tabular figures for numbers" />
            <div className="mt-4 flex flex-col gap-3">
              <p className="num text-hero font-medium text-ink-1">87.4</p>
              <p className="num text-figure font-medium text-ink-1">1,284 cycles</p>
              <p className="text-h1 font-semibold text-ink-1">Page title, 24</p>
              <p className="text-h2 font-semibold text-ink-1">Section title, 20</p>
              <p className="text-h3 font-semibold text-ink-1">Card title, 16</p>
              <p className="text-body text-ink-2">Body text, 14. Engine 23 shows rising HPC outlet temperature over the last 40 cycles.</p>
              <p className="text-label text-ink-2">Label, 13</p>
              <p className="text-caption text-ink-3">Caption, 12</p>
            </div>
          </GlassCard>
          <GlassCard>
            <SectionHeader title="Radii" description="One per level of the hierarchy" />
            <div className="mt-4 grid grid-cols-2 gap-3">
              {(
                [
                  ['rounded-card', '20, cards'],
                  ['rounded-inner', '12, tiles and rows'],
                  ['rounded-control', '10, buttons'],
                  ['rounded-pill', 'pills, badges'],
                ] as const
              ).map(([cls, note]) => (
                <div key={cls} className="flex flex-col gap-1.5">
                  <span aria-hidden className={`h-12 bg-white/6 ring-1 ring-inset ring-glass-border-strong ${cls}`} />
                  <span className="text-caption text-ink-3">{note}</span>
                </div>
              ))}
            </div>
          </GlassCard>
        </div>
      </Section>

      {/* ---- KPI cards ---- */}
      <Section id="sg-kpi" title="KPI cards" description="Icon, label, figure, delta against a named reference, sparkline. Sample values.">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard
            icon={HeartPulse}
            label="Fleet health"
            value={formatNumber(last(SAMPLE_KPIS.health), 1)}
            unit="/ 100"
            delta={{ value: change(SAMPLE_KPIS.health), goodDirection: 'up', comparedTo: '24 ticks ago' }}
            caption="Mean of running engines, vs 24 ticks ago"
            trend={SAMPLE_KPIS.health}
            tone="--series-1"
          />
          <KpiCard
            icon={AlertTriangle}
            label="Engines at risk"
            value={formatNumber(last(SAMPLE_KPIS.atRisk))}
            unit="of 20"
            delta={{ value: change(SAMPLE_KPIS.atRisk), goodDirection: 'down', digits: 0, comparedTo: '24 ticks ago' }}
            caption="Watch plus Critical"
            trend={SAMPLE_KPIS.atRisk}
            tone="--series-2"
          />
          <KpiCard
            icon={Timer}
            label="Mean RUL"
            value={formatNumber(last(SAMPLE_KPIS.rul))}
            unit="cycles"
            delta={{ value: change(SAMPLE_KPIS.rul), goodDirection: 'up', comparedTo: '24 ticks ago' }}
            caption="Predicted; the model caps at 125"
            trend={SAMPLE_KPIS.rul}
            tone="--series-3"
          />
          <KpiCard
            icon={Activity}
            label="Anomalies"
            value={formatNumber(last(SAMPLE_KPIS.anomalies))}
            unit="last 50 cycles"
            delta={{ value: change(SAMPLE_KPIS.anomalies), goodDirection: 'down', digits: 0, comparedTo: '24 ticks ago' }}
            caption="Sensors past 3 sigma for 3 cycles"
            trend={SAMPLE_KPIS.anomalies}
            tone="--series-4"
          />
        </div>
      </Section>

      {/* ---- Status and deltas ---- */}
      <Section id="sg-status" title="Status, priority and change" description="A status or a priority is never colour alone; a delta says whether the change is good news.">
        <GlassCard className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-3">
            {(['Healthy', 'Watch', 'Critical', 'Serviced'] as EngineStatus[]).map((s) => (
              <StatusPill key={s} status={s} withMeaning />
            ))}
            <span aria-hidden className="mx-1 h-5 w-px bg-glass-border" />
            {(['Healthy', 'Watch', 'Critical', 'Serviced'] as EngineStatus[]).map((s) => (
              <StatusPill key={s} status={s} size="sm" />
            ))}
          </div>
          {/* PriorityPill beside StatusPill: red and amber are shared, the icon and word tell them apart (ADR-0040). */}
          <div className="flex flex-wrap items-center gap-3">
            {PRIORITY_LEVELS.map((p) => (
              <PriorityPill key={p} priority={p} />
            ))}
            <span aria-hidden className="mx-1 h-5 w-px bg-glass-border" />
            {PRIORITY_LEVELS.map((p) => (
              <PriorityPill key={p} priority={p} size="sm" />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <DeltaPill value={4.2} goodDirection="up" comparedTo="last week" />
            <DeltaPill value={-6.8} goodDirection="up" unit=" cyc" comparedTo="50 cycles ago" />
            <DeltaPill value={-3} digits={0} goodDirection="down" comparedTo="50 cycles ago" />
            <DeltaPill value={2} digits={0} goodDirection="none" comparedTo="50 cycles ago" />
            <DeltaPill value={0} goodDirection="up" />
          </div>
        </GlassCard>
      </Section>

      {/* ---- Gauges ---- */}
      <Section id="sg-gauge" title="Radial gauge" description="A compressor stage seen end-on: lit blades up to the value. Sample values.">
        <GlassCard className="flex flex-wrap items-start justify-around gap-6">
          <RadialGauge value={85} label="Availability" valueText="85%" caption="17 of 20 engines" tone="--series-1" />
          <RadialGauge value={92} label="Health" valueText="92" status="Healthy" />
          <RadialGauge value={58} label="Health" valueText="58" status="Watch" />
          <RadialGauge value={23} label="Health" valueText="23" status="Critical" size={140} />
        </GlassCard>
      </Section>

      {/* ---- Chart ---- */}
      <Section id="sg-chart" title="Chart" description="ECharts with the token theme: hairline grid, glowing 2px line, gradient area, crosshair tooltip, data table.">
        <TrendChartCard />
      </Section>

      {/* ---- Controls ---- */}
      <Section id="sg-controls" title="Controls">
        <GlassCard className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" icon={RefreshCw}>
              Refresh plan
            </Button>
            <Button variant="glass">Export report</Button>
            <Button variant="ghost">View all</Button>
            <Button variant="glass" disabled>
              Disabled
            </Button>
            <Button variant="glass" size="sm">
              Small
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <TimeRangePill value={range} onChange={setRange} />
            <span className="text-label text-ink-3">Selected: {range === 'all' ? 'all cycles' : `${range} cycles`}</span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {SAMPLE_CONNECTIONS.map((s) => (
              <LiveIndicator key={s.label} connection={s.connection} speed={1} />
            ))}
          </div>
          <SectionHeader
            title="Section header"
            description="Title, one-line description, actions on the right"
            actions={
              <Button variant="ghost" size="sm">
                View all
              </Button>
            }
          />
        </GlassCard>
      </Section>

      {/* ---- Step 7 dashboard parts (styleguide/DashboardParts.tsx) ---- */}
      <Section id="sg-dashboard" title="Dashboard parts" description="Components the Overview and Fleet pages are built from. Sample values.">
        <DashboardParts />
      </Section>

      {/* ---- Empty and loading ---- */}
      <Section id="sg-empty" title="Empty, error and loading states">
        <div className="grid gap-4 md:grid-cols-2">
          <GlassCard>
            <EmptyState
              icon={Inbox}
              title="No anomalies in the last 50 cycles"
              description="Sensors are within 3 sigma of each engine's baseline. New ones appear here as they are raised."
            />
          </GlassCard>
          <GlassCard>
            <EmptyState
              tone="error"
              icon={CloudOff}
              title="The API is not reachable"
              description="Start it with: dotnet run --project server/src/EngineTwin.Api. The page reconnects by itself."
              action={
                <Button variant="glass" size="sm" icon={RefreshCw}>
                  Try again
                </Button>
              }
            />
          </GlassCard>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCardSkeleton />
          <KpiCardSkeleton />
          <GlassCard as="div" aria-busy="true" aria-label="Loading" className="flex flex-col gap-3">
            <Skeleton className="h-4 w-32" />
            <SkeletonText lines={4} />
          </GlassCard>
          <GlassCard as="div" aria-busy="true" aria-label="Loading" className="grid place-items-center">
            <Skeleton className="size-28 rounded-pill" />
          </GlassCard>
        </div>
        <ChartCardSkeleton height={160} />
      </Section>
    </div>
  )
}

// ---- Chart sample: live mean health once 10 ticks have arrived, sample data before that ---------------------------

function TrendChartCard() {
  const trend = useFleetStore((s) => s.trend)
  const live = trend.length >= 10
  const points = useMemo(
    () => (live ? trend.map((t) => ({ x: t.tick, y: t.meanHealth })) : SAMPLE_TREND.map((p) => ({ x: p.cycle, y: p.health }))),
    [live, trend],
  )
  const color = seriesColors()[0] ?? '#9d7cff'
  const ink2 = cssVar('--ink-2', '#c2bdd8')

  const option = useMemo<EChartsCoreOption>(
    () => ({
      grid: { left: 36, right: 104, top: 16, bottom: 40 },
      tooltip: { trigger: 'axis', valueFormatter: (v: unknown) => formatNumber(Number(v), 1) },
      // A value axis, not a category axis: round tick numbers instead of one label per tick.
      xAxis: { type: 'value', min: 'dataMin', max: 'dataMax', name: live ? 'Tick' : 'Cycle', nameLocation: 'middle', nameGap: 26, splitLine: { show: false }, minInterval: 1, axisLabel: { showMinLabel: false, showMaxLabel: false } },
      yAxis: { type: 'value', min: 0, max: 100, interval: 25 },
      series: [
        {
          name: 'Mean health',
          type: 'line',
          data: points.map((p) => [p.x, Number(p.y.toFixed(1))]),
          showSymbol: false,
          // 2px line with a soft glow, gradient area from 35% to nothing (echartsTheme.ts, tokens --chart-*).
          ...lineSeriesStyle(color),
          // Reference line: the Healthy band starts at 70 (ADR-0013). Dashed, secondary ink, named and numbered; no glow.
          markLine: {
            symbol: 'none',
            silent: true,
            lineStyle: { type: [6, 4], width: 1.5, color: withAlpha(ink2, 0.7), shadowBlur: 0 },
            label: { position: 'end', formatter: 'Healthy from 70', color: ink2, fontSize: 11 },
            data: [{ yAxis: 70 }],
          },
        },
      ],
    }),
    [points, color, ink2, live],
  )

  return (
    <GlassCard className="flex flex-col gap-4">
      <SectionHeader
        title="Fleet health"
        description={live ? `Live: mean health of running engines over the last ${trend.length} ticks` : 'Sample data until 10 live ticks have arrived'}
      />
      <EChart
        option={option}
        height={220}
        description={`Line chart of mean fleet health from 0 to 100 over ${points.length} ${live ? 'ticks' : 'sample cycles'}, with a reference line at 70.`}
        table={{
          caption: 'Mean fleet health',
          columns: [live ? 'Tick' : 'Cycle (sample)', 'Mean health'],
          rows: points.slice(-60).map((p) => [String(p.x), formatNumber(p.y, 1)]),
        }}
      />
    </GlassCard>
  )
}

// ---- Live data: proves the store, the hub and the REST helpers against the running API -------------------------

function LiveDataSection() {
  const connection = useFleetStore((s) => s.connection)
  const snapshot = useFleetStore((s) => s.snapshot)
  const trend = useFleetStore((s) => s.trend)
  const events = useFleetStore((s) => s.events)
  const plan = useFleetStore(selectPlan)

  // REST helpers: the model card (again after each reconnect), and the history of the first engine once the fleet is known.
  const [model, setModel] = useState<ModelCard | null>(null)
  const [modelError, setModelError] = useState<string | null>(null)
  const [history, setHistory] = useState<EngineHistory | null>(null)
  const firstId = snapshot?.engines[0]?.id

  useEffect(() => {
    const abort = new AbortController()
    getModel(abort.signal).then(setModel, (e: unknown) => {
      if (!abort.signal.aborted) setModelError(e instanceof Error ? e.message : String(e))
    })
    return () => abort.abort()
  }, [connection.status])

  useEffect(() => {
    if (firstId === undefined) return
    const abort = new AbortController()
    getHistory(firstId, {}, abort.signal).then(setHistory, () => undefined)
    return () => abort.abort()
  }, [firstId])

  return (
    <Section id="sg-live" title="Live data" description="Read from the running API through the fleet store (SignalR) and the REST helpers.">
      {!snapshot ? (
        connection.status === 'offline' ? (
          <GlassCard>
            <EmptyState
              tone="error"
              icon={CloudOff}
              title="The API is not reachable"
              description={
                <>
                  Start it with <code className="num text-ink-1">dotnet run --project server/src/EngineTwin.Api</code>. This page retries by
                  itself ({connection.lastError ?? 'no response'}).
                </>
              }
            />
          </GlassCard>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCardSkeleton />
            <KpiCardSkeleton />
            <KpiCardSkeleton />
            <KpiCardSkeleton />
          </div>
        )
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <GlassCard className="flex flex-col gap-4">
            <SectionHeader title="Hub" description={`Tick ${formatNumber(snapshot.tick)}, ${snapshot.speed}× speed, every ${formatMs(snapshot.tickIntervalMs)}`} />
            <div className="flex flex-wrap gap-2">
              <StatusPill status="Healthy" count={snapshot.counts.healthy} />
              <StatusPill status="Watch" count={snapshot.counts.watch} />
              <StatusPill status="Critical" count={snapshot.counts.critical} />
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-label text-ink-2">Mean health, last {trend.length} ticks</span>
              <Sparkline values={trend.map((t) => t.meanHealth)} domain={[0, 100]} width={140} />
            </div>
            <p className="text-caption text-ink-3">
              Last snapshot {connection.lastMessageAt ? formatAgo(connection.lastMessageAt) : 'not yet'}
            </p>
          </GlassCard>

          <GlassCard className="flex flex-col gap-3">
            <SectionHeader title="Service events" description="Newest first, the last 50 are kept" />
            {events.length === 0 ? (
              <p className="text-body text-ink-3">No engine has finished yet. Each swap appears here.</p>
            ) : (
              <ul className="flex flex-col gap-1.5 text-label">
                {events.slice(0, 5).map((e) => (
                  <li key={`${e.tick}-${e.engineId}`} className="flex justify-between gap-3 text-ink-2">
                    <span>
                      Engine <span className="num text-ink-1">{e.engineId}</span> serviced, engine{' '}
                      <span className="num text-ink-1">{e.replacedBy}</span> joined
                    </span>
                    <span className="num text-ink-3">t{e.tick}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-auto text-caption text-ink-3">
              Maintenance plan: {plan ? `${plan.items.length} items, in the snapshot of tick ${plan.tick}` : 'waiting for the first snapshot'}
            </p>
          </GlassCard>

          <GlassCard className="flex flex-col gap-3" aria-busy={!model && !modelError}>
            <SectionHeader title="REST" description="GET /api/model and /api/engines/{id}/history" />
            {modelError ? (
              <p role="alert" className="text-body text-critical-ink">
                {modelError}
              </p>
            ) : !model ? (
              <SkeletonText lines={3} />
            ) : (
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-label">
                <dt className="text-ink-3">Model</dt>
                <dd className="truncate text-ink-1">{model.metrics?.selected_model ?? model.model.type}</dd>
                <dt className="text-ink-3">Inference p50 / p95</dt>
                <dd className="num text-ink-1">
                  {formatMs(model.inference.p50Ms)} / {formatMs(model.inference.p95Ms)}
                </dd>
                <dt className="text-ink-3">Calls / predictions</dt>
                <dd className="num text-ink-1">
                  {formatNumber(model.inference.totalCalls)} / {formatNumber(model.inference.totalPredictions ?? null)}
                </dd>
                <dt className="text-ink-3">History, engine {history?.id ?? firstId}</dt>
                <dd className="num text-ink-1">
                  {history ? `cycle ${history.cycles[0]} to ${history.cycles.at(-1)} (${formatCycles(history.cycles.length)})` : 'loading'}
                </dd>
              </dl>
            )}
            <div className="mt-auto flex items-center gap-2 text-caption text-ink-3">
              <Gauge aria-hidden className="size-3.5" /> Latency is measured on the server, per tick.
            </div>
          </GlassCard>
        </div>
      )}
    </Section>
  )
}
