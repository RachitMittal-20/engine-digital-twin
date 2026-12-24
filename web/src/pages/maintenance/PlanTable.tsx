// The full service plan as a table (ADR-0038): every running engine, in the planner's rank order. Values come from one
// plan line each, so one server tick. A row click opens /engines/:id; the engine name is also a real link for keyboard
// and screen-reader users. Export to CSV is the TopBar button (MaintenancePage).
import { useNavigate, Link } from 'react-router'
import { useMemo } from 'react'
import type { ServiceRecommendation } from '../../api/types'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { GlassCard } from '../../components/GlassCard'
import { HealthRing } from '../../components/HealthRing'
import { PriorityPill } from '../../components/PriorityPill'
import { SectionHeader } from '../../components/SectionHeader'
import { StatusPill } from '../../components/StatusPill'
import { RUL_CAP, reasonWithRul } from '../../lib/fleetMetrics'
import { formatCycles, formatDate } from '../../lib/format'

const COLUMNS: DataColumn<ServiceRecommendation>[] = [
  { id: 'rank', header: 'Rank', cell: (r) => <span className="num text-ink-2">{r.rank}</span>, className: 'w-14' },
  {
    id: 'engine',
    header: 'Engine',
    cell: (r) => (
      <Link
        to={`/engines/${r.engineId}`}
        onClick={(e) => e.stopPropagation()} // the row's own click would navigate a second time
        className="rounded-control font-medium text-ink-1 hover:text-violet-ink"
      >
        Engine <span className="num">{r.engineId}</span>
      </Link>
    ),
  },
  { id: 'priority', header: 'Priority', cell: (r) => <PriorityPill priority={r.priority} size="sm" />, className: 'w-32' },
  { id: 'status', header: 'Status', cell: (r) => <StatusPill status={r.status} size="sm" />, className: 'w-28' },
  { id: 'health', header: 'Health', cell: (r) => <HealthRing value={r.health} status={r.status} />, className: 'w-16' },
  {
    id: 'rul',
    header: 'Predicted RUL',
    cell: (r) => <span className="num whitespace-nowrap">{formatCycles(r.predictedRul, r.predictedRul >= RUL_CAP)}</span>,
    className: 'w-32',
  },
  {
    id: 'date',
    header: 'Service by',
    cell: (r) => (
      <span className="flex flex-col whitespace-nowrap">
        <span className="num">{r.cyclesUntilService === 0 ? 'Now' : formatDate(r.serviceDate)}</span>
        <span className="text-caption text-ink-3">
          cycle <span className="num">{r.serviceCycle}</span>
        </span>
      </span>
    ),
    className: 'w-36',
  },
  {
    id: 'reason',
    header: 'Reason',
    cell: (r) => <span className="text-label text-ink-2">{reasonWithRul(r.reason, r.predictedRul, r.predictedRul >= RUL_CAP)}</span>,
    className: 'hidden lg:table-cell',
  },
]

export function PlanTable({ items, tick, margin, exportError }: { items: ServiceRecommendation[]; tick: number; margin: number; exportError: string | null }) {
  const navigate = useNavigate()
  const columns = useMemo(() => COLUMNS, [])
  return (
    <GlassCard className="flex flex-col gap-4">
      <SectionHeader
        level={2}
        title="Service plan"
        description={`All ${items.length} running engines, ${margin}-cycle safety margin, as of tick ${tick}. Planned dates are an estimate from a point prediction with no interval.`}
      />
      {exportError && (
        <p role="alert" className="rounded-inner bg-critical/14 px-3 py-2 text-label text-critical-ink ring-1 ring-inset ring-critical/30">
          The export did not work: {exportError}
        </p>
      )}
      <DataTable
        caption={`Service plan of ${items.length} engines in rank order, as of tick ${tick}`}
        columns={columns}
        rows={items}
        rowKey={(r) => r.engineId}
        onRowClick={(r) => navigate(`/engines/${r.engineId}`)}
      />
    </GlassCard>
  )
}
