// The Fleet page's component health map (step 7, ADR-0031): a HeatGrid with the seven parts as rows (gas-path order, each
// tagged "root cause" or "derived" like the twin's ComponentList) and the engines as columns, in the same filter and sort
// as the cards above. "Root cause" is short for root-cause candidate (ADR-0015). Cells show
// indicative component health on the one-hue heat ramp; the row of the part the page is filtered by is ringed.
// Engine numbers in the header are links to /engines/:id.
import { useMemo } from 'react'
import { Link } from 'react-router'
import type { ComponentId, ComponentsInfo, EngineSnapshot } from '../../api/types'
import { GlassCard } from '../../components/GlassCard'
import { HeatGrid, type HeatLegendStep } from '../../components/HeatGrid'
import { SectionHeader } from '../../components/SectionHeader'
import { SkeletonText } from '../../components/Skeleton'
import { heatStep, type ComponentFilter } from '../../lib/fleetMetrics'
import { formatNumber } from '../../lib/format'

const LEGEND: HeatLegendStep[] = [
  { step: 0, label: '90+' },
  { step: 1, label: '70' },
  { step: 2, label: '40' },
  { step: 3, label: '20' },
  { step: 4, label: '<20' },
]

export interface ComponentHeatCardProps {
  engines: EngineSnapshot[]
  info: ComponentsInfo | null
  highlighted: ComponentFilter
}

export function ComponentHeatCard({ engines, info, highlighted }: ComponentHeatCardProps) {
  const byId = useMemo(() => new Map(engines.map((e) => [String(e.id), e])), [engines])

  return (
    <GlassCard className="flex flex-col gap-4">
      <SectionHeader
        level={2}
        title="Component health map"
        description={`Each part of the ${engines.length} engines shown above, in the same order. Brighter means more degraded.`}
      />
      {info ? (
        <HeatGrid
          caption="Indicative component health by engine"
          rows={info.components.map((c) => ({
            id: c.id,
            label: c.name,
            tag: c.role === 'Derived' ? 'derived' : 'root cause',
            highlighted: highlighted === c.id,
          }))}
          columns={engines.map((e) => ({
            id: String(e.id),
            name: `Engine ${e.id}`,
            header: (
              // The visible text is only the number, so the label says what it is a number of.
              <Link to={`/engines/${e.id}`} aria-label={`Engine ${e.id}`} className="rounded-control px-1 hover:text-ink-1">
                {e.id}
              </Link>
            ),
          }))}
          value={(row, column) => byId.get(column)?.components[row as ComponentId] ?? null}
          step={heatStep}
          format={(v) => formatNumber(v, 0)}
          describe={(row, column, v) =>
            `${column.name} · ${row.label}${row.tag ? ` (${row.tag})` : ''} · health ${v === null ? '–' : formatNumber(v, 0)}`
          }
          legend={LEGEND}
          legendTitle="Health"
        />
      ) : (
        <SkeletonText lines={7} />
      )}
      {info && <p className="text-caption text-ink-3">{info.disclaimer}</p>}
    </GlassCard>
  )
}
