// /styleguide samples for the components added in step 7 for the Overview and Fleet pages: AnimatedNumber, FadeIn,
// HealthRing, SegmentedControl, Select, StatTile, BarList, TickStrip, DataTable, HeatGrid and the new skeleton shapes.
// Every value here is SAMPLE data (sampleData.ts), not a measurement. Rendered by StyleguidePage inside its
// "Dashboard parts" section.
import { CircleCheck, Eye, Layers, OctagonAlert, RefreshCw, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import type { EngineStatus } from '../../api/types'
import { AnimatedNumber } from '../../components/AnimatedNumber'
import { BarList } from '../../components/BarList'
import { Button } from '../../components/Button'
import { DataTable } from '../../components/DataTable'
import { FadeIn } from '../../components/FadeIn'
import { GlassCard } from '../../components/GlassCard'
import { HealthRing } from '../../components/HealthRing'
import { HeatGrid } from '../../components/HeatGrid'
import { SectionHeader } from '../../components/SectionHeader'
import { SegmentedControl } from '../../components/SegmentedControl'
import { Select } from '../../components/Select'
import { EngineCardSkeleton, GaugeCardSkeleton, TableSkeleton } from '../../components/Skeleton'
import { StatTile } from '../../components/StatTile'
import { StatusPill } from '../../components/StatusPill'
import { TickStrip } from '../../components/TickStrip'
import { heatStep } from '../../lib/fleetMetrics'
import { formatNumber } from '../../lib/format'
import { SAMPLE_AVAILABILITY, SAMPLE_HEAT_ENGINES, SAMPLE_HEAT_PARTS, SAMPLE_PRIORITY, sampleHeat } from '../sampleData'

const oneDecimal = (v: number | null) => formatNumber(v, 1)
type SampleFilter = 'all' | 'Healthy' | 'Watch' | 'Critical'
type SampleSort = 'engine' | 'rul' | 'health'

export function DashboardParts() {
  // AnimatedNumber: a button steps through sample values, so the count can be watched (instant under reduced motion).
  const steps = [72.4, 48.9, 91.2]
  const [stepIndex, setStepIndex] = useState(0)
  // FadeIn: a key bump replays the entrance.
  const [fadeKey, setFadeKey] = useState(0)
  // Controls keep their own sample state.
  const [filter, setFilter] = useState<SampleFilter>('all')
  const [sort, setSort] = useState<SampleSort>('rul')
  const [part, setPart] = useState<string>('all')

  return (
    <div className="flex flex-col gap-4">
      {/* ---- Numbers, rings, tiles ---- */}
      <div className="grid gap-4 lg:grid-cols-3">
        <GlassCard className="flex flex-col gap-4">
          <SectionHeader title="AnimatedNumber" description="Counts to each new value in about 450 ms; instant under reduced motion" />
          <AnimatedNumber value={steps[stepIndex] ?? null} format={oneDecimal} className="text-figure font-medium text-ink-1" />
          <Button variant="glass" size="sm" icon={RefreshCw} onClick={() => setStepIndex((i) => (i + 1) % steps.length)}>
            Next sample value
          </Button>
        </GlassCard>
        <GlassCard className="flex flex-col gap-4">
          <SectionHeader title="HealthRing" description="Engine health in its status colour, with the number inside" />
          <div className="flex items-center gap-5">
            <HealthRing value={88} status="Healthy" size={56} />
            <HealthRing value={55} status="Watch" size={56} />
            <HealthRing value={21} status="Critical" size={56} />
            <HealthRing value={42} status="Watch" />
          </div>
        </GlassCard>
        <GlassCard className="flex flex-col gap-4">
          <SectionHeader title="StatTile" description="A labelled figure inside a card (the model card)" />
          <dl className="grid grid-cols-2 gap-3">
            <StatTile label="Test RMSE" value="15.6" unit="cycles" caption="Sample value" />
            <StatTile label="Latency p50" value="0.5" unit="ms" />
          </dl>
        </GlassCard>
      </div>

      {/* ---- Controls ---- */}
      <GlassCard className="flex flex-col gap-4">
        <SectionHeader title="SegmentedControl and Select" description="Native radios and a native select, styled as glass" />
        <div className="flex flex-wrap items-end gap-4">
          <SegmentedControl<SampleFilter>
            legend="Status"
            showLegend
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All' },
              { value: 'Healthy', label: 'Healthy', icon: CircleCheck },
              { value: 'Watch', label: 'Watch', icon: Eye },
              { value: 'Critical', label: 'Critical', icon: OctagonAlert },
            ]}
          />
          <Select
            label="Below Healthy"
            value={part}
            onChange={setPart}
            options={[{ value: 'all', label: 'Any part' }, ...SAMPLE_HEAT_PARTS.map((p) => ({ value: p, label: p }))]}
          />
          <SegmentedControl<SampleSort>
            legend="Sort"
            showLegend
            value={sort}
            onChange={setSort}
            options={[
              { value: 'engine', label: 'Engine' },
              { value: 'rul', label: 'RUL' },
              { value: 'health', label: 'Health' },
            ]}
          />
        </div>
      </GlassCard>

      {/* ---- Bars and strips ---- */}
      <div className="grid gap-4 lg:grid-cols-2">
        <GlassCard className="flex flex-col gap-4">
          <SectionHeader title="BarList" description="Grouped horizontal bars; the value is text at the row's end. Sample counts." />
          <BarList
            max={10}
            groups={[
              {
                title: 'Worst root cause',
                note: 'Engines below Healthy',
                tone: 1,
                items: [
                  { id: 'hpc', label: 'HPC', value: 7, valueLabel: '7 engines' },
                  { id: 'fan', label: 'Fan', value: 4, valueLabel: '4 engines' },
                ],
              },
              {
                title: 'Affected (derived)',
                tone: 2,
                items: [
                  { id: 'comb', label: 'Combustor', value: 6, valueLabel: '6 engines' },
                  { id: 'hpt', label: 'HPT', value: 3, valueLabel: '3 engines' },
                ],
              },
            ]}
          />
        </GlassCard>
        <GlassCard className="flex flex-col gap-4">
          <SectionHeader title="TickStrip" description="One column per recent tick, newest at full strength; empty slots keep the width" />
          <TickStrip values={SAMPLE_AVAILABILITY} label="Sample availability over 24 ticks, 70% to 85%" />
          <TickStrip values={SAMPLE_AVAILABILITY.slice(0, 9)} label="Sample availability over 9 ticks, still filling" tone={1} />
        </GlassCard>
      </div>

      {/* ---- Table ---- */}
      <GlassCard className="flex flex-col gap-4">
        <SectionHeader title="DataTable" description="Typed columns. On the Overview a row click opens that engine, and the engine cell is a real link." />
        <DataTable
          caption="Sample priority engines"
          rowKey={(r) => r.id}
          rows={SAMPLE_PRIORITY}
          columns={[
            { id: 'engine', header: 'Engine', cell: (r) => <span className="num text-ink-1">Engine {r.id}</span> },
            { id: 'health', header: 'Health', cell: (r) => <HealthRing value={r.health} status={r.status as EngineStatus} /> },
            { id: 'rul', header: 'RUL', align: 'right', cell: (r) => <span className="num">{r.rul}</span> },
            { id: 'status', header: 'Status', cell: (r) => <StatusPill status={r.status} size="sm" /> },
            { id: 'issue', header: 'Top issue', cell: (r) => r.issue },
          ]}
        />
      </GlassCard>

      {/* ---- Heat map ---- */}
      <GlassCard className="flex flex-col gap-4">
        <SectionHeader title="HeatGrid" description="One-hue ramp (--heat-0 to --heat-4), the value in every cell, a readout line on hover or focus" />
        <HeatGrid
          caption="Sample component health by engine"
          rows={SAMPLE_HEAT_PARTS.map((p, i) => ({ id: String(i), label: p, tag: p === 'Fan' || p === 'HPC' ? undefined : 'derived', highlighted: p === part }))}
          columns={SAMPLE_HEAT_ENGINES.map((id, i) => ({ id: String(i), name: `Engine ${id}`, header: <span className="num">{id}</span> }))}
          value={(row, column) => sampleHeat(Number(row), Number(column))}
          step={heatStep}
          format={(v) => formatNumber(v, 0)}
          describe={(row, column, v) => `${column.name} · ${row.label} · health ${v === null ? '–' : formatNumber(v, 0)} (sample)`}
          legend={[
            { step: 0, label: '90+' },
            { step: 1, label: '70' },
            { step: 2, label: '40' },
            { step: 3, label: '20' },
            { step: 4, label: '<20' },
          ]}
          legendTitle="Health"
        />
      </GlassCard>

      {/* ---- Motion and loading ---- */}
      <div className="grid gap-4 lg:grid-cols-[1fr_1fr_2fr]">
        <GlassCard className="flex flex-col gap-4">
          <SectionHeader title="FadeIn" description="4px rise and fade, staggered by index; static under reduced motion" />
          <div key={fadeKey} className="flex flex-col gap-2">
            {[0, 1, 2].map((i) => (
              <FadeIn key={i} index={i}>
                <div className="flex items-center gap-2 rounded-inner bg-white/6 px-3 py-2 text-label text-ink-2">
                  <Layers aria-hidden className="size-4" /> Card {i + 1}
                </div>
              </FadeIn>
            ))}
          </div>
          <Button variant="ghost" size="sm" icon={RotateCcw} onClick={() => setFadeKey((k) => k + 1)}>
            Replay
          </Button>
        </GlassCard>
        <EngineCardSkeleton />
        <GaugeCardSkeleton />
      </div>
      <TableSkeleton rows={4} />
    </div>
  )
}
