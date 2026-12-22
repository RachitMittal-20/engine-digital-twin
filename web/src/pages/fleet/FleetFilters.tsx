// The Fleet page's filter bar (step 7): status, a part reading below Healthy, and the sort (worst first for RUL and
// health). One row above the cards and the heat map, which both follow it. Built from SegmentedControl and Select.
// Part names come from GET /api/components; until they load the ids are shown.
import type { ComponentsInfo, EngineStatus } from '../../api/types'
import { GlassCard } from '../../components/GlassCard'
import { SegmentedControl, type SegmentedOption } from '../../components/SegmentedControl'
import { Select, type SelectOption } from '../../components/Select'
import type { ComponentFilter, FleetQuery, FleetSort, StatusFilter } from '../../lib/fleetMetrics'
import { STATUS } from '../../lib/status'

const STATUSES: EngineStatus[] = ['Healthy', 'Watch', 'Critical', 'Serviced']

const STATUS_OPTIONS: SegmentedOption<StatusFilter>[] = [
  { value: 'all', label: 'All' },
  ...STATUSES.map((s) => ({ value: s, label: STATUS[s].label, icon: STATUS[s].icon, description: STATUS[s].meaning })),
]

const SORT_OPTIONS: SegmentedOption<FleetSort>[] = [
  { value: 'engine', label: 'Engine', description: 'By engine number' },
  { value: 'rul', label: 'RUL', description: 'Lowest predicted RUL first' },
  { value: 'health', label: 'Health', description: 'Lowest health first' },
]

export interface FleetFiltersProps {
  query: FleetQuery
  onChange: (query: FleetQuery) => void
  shown: number
  total: number
  info: ComponentsInfo | null
}

export function FleetFilters({ query, onChange, shown, total, info }: FleetFiltersProps) {
  const componentOptions: SelectOption<ComponentFilter>[] = [
    { value: 'all', label: 'Any part' },
    ...(info?.components ?? []).map((c) => ({ value: c.id, label: c.role === 'Derived' ? `${c.name} (derived)` : c.name })),
  ]

  return (
    <GlassCard padding="sm" className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <SegmentedControl legend="Status" showLegend options={STATUS_OPTIONS} value={query.status} onChange={(status) => onChange({ ...query, status })} />
      <Select label="Below Healthy" options={componentOptions} value={query.component} onChange={(component) => onChange({ ...query, component })} />
      <SegmentedControl legend="Sort" showLegend options={SORT_OPTIONS} value={query.sort} onChange={(sort) => onChange({ ...query, sort })} />
      <p className="ml-auto text-label text-ink-3" role="status">
        Showing <span className="num text-ink-1">{shown}</span> of <span className="num">{total}</span> engines
      </p>
    </GlassCard>
  )
}
