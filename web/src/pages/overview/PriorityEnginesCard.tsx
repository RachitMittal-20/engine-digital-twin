// "Priority engines" on the Overview (step 7): the first six running engines of the service plan (GET /api/maintenance,
// fetched once per tick by fleetStore, ADR-0030). Every value in a row comes from one plan line, so from one server
// tick: health, status, RUL, the reason's RUL and the service date never mix two ticks, and rank is the row's position
// (1..6) even after an engine rotates out (priorityRows in fleetMetrics.ts, tested). A row click opens /engines/:id
// (step 8 builds that page); the engine name is also a real link for keyboard and screen-reader users.
import { Boxes, ClipboardList } from 'lucide-react'
import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router'
import { Button } from '../../components/Button'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { EmptyState } from '../../components/EmptyState'
import { GlassCard } from '../../components/GlassCard'
import { HealthRing } from '../../components/HealthRing'
import { SectionHeader } from '../../components/SectionHeader'
import { TableSkeleton } from '../../components/Skeleton'
import { StatusPill } from '../../components/StatusPill'
import { priorityRows, type PriorityRow } from '../../lib/fleetMetrics'
import { useFleetStore } from '../../state/fleetStore'

/** Rows shown; the Maintenance page (step 8) lists the whole plan. */
const ROWS = 6

const COLUMNS: DataColumn<PriorityRow>[] = [
  {
    id: 'engine',
    header: 'Engine',
    cell: (row) => (
      <span className="flex flex-col whitespace-nowrap">
        <Link
          to={`/engines/${row.engineId}`}
          onClick={(e) => e.stopPropagation()} // the row's own click would navigate a second time
          className="w-fit rounded-control font-medium text-ink-1 hover:text-violet-ink"
        >
          Engine <span className="num">{row.engineId}</span>
        </Link>
        <span className="text-caption text-ink-3">
          Rank <span className="num">{row.rank}</span>
        </span>
      </span>
    ),
  },
  {
    id: 'health',
    header: 'Health',
    cell: (row) => <HealthRing value={row.health} status={row.status} />,
    className: 'w-16',
  },
  {
    id: 'rul',
    header: 'Predicted RUL',
    cell: (row) => <span className="num whitespace-nowrap">{row.rulText}</span>,
    className: 'w-32',
  },
  {
    id: 'status',
    header: 'Status',
    cell: (row) => <StatusPill status={row.status} size="sm" />,
    className: 'w-28',
  },
  {
    id: 'issue',
    header: 'Top issue',
    cell: (row) => (
      <span className="line-clamp-2 text-label text-ink-2" title={row.reason}>
        {row.reason}
      </span>
    ),
    className: 'hidden lg:table-cell',
  },
  {
    id: 'date',
    header: 'Service by',
    cell: (row) => (
      <span className="flex flex-col whitespace-nowrap">
        <span className="num">{row.serviceText}</span>
        <span className="text-caption text-ink-3">{row.priority} priority</span>
      </span>
    ),
    className: 'w-32',
  },
]

export function PriorityEnginesCard() {
  const plan = useFleetStore((s) => s.maintenance.plan)
  const error = useFleetStore((s) => s.maintenance.error)
  const engines = useFleetStore((s) => s.snapshot?.engines)
  const navigate = useNavigate()

  // The snapshot only decides which engines are still running; every printed value comes from the plan line.
  const rows = useMemo(() => priorityRows(plan, engines, ROWS), [plan, engines])

  if (!plan && !error) return <TableSkeleton rows={ROWS} className="h-full" />

  return (
    <GlassCard className="flex h-full flex-col gap-4">
      <SectionHeader
        title="Priority engines"
        description={plan ? `Ranked by the service plan, ${plan.safetyMarginCycles}-cycle safety margin` : 'Ranked by the service plan'}
        actions={
          <Button variant="ghost" size="sm" icon={Boxes} to="/fleet">
            View fleet
          </Button>
        }
      />
      {plan ? (
        <DataTable
          caption={`Engines first in the service plan, as of tick ${plan.tick}`}
          columns={COLUMNS}
          rows={rows}
          rowKey={(r) => r.engineId}
          onRowClick={(r) => navigate(`/engines/${r.engineId}`)}
        />
      ) : (
        <EmptyState icon={ClipboardList} tone="error" title="The service plan did not load" description={`${error}. It is requested again within 5 s.`} />
      )}
    </GlassCard>
  )
}
