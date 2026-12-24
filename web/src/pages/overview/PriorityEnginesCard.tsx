// "Priority engines" on the Overview (step 7): the first six running engines of the service plan, which arrives inside every
// snapshot (snapshot.maintenance, ADR-0034). Every value in a row comes from one plan line, so from one server
// tick: health, status, RUL, the reason's RUL and the service date never mix two ticks, and rank is the row's position
// (1..6) even after an engine rotates out (priorityRows in fleetMetrics.ts, tested). A row click opens /engines/:id
// (the Engine page, step 8); the engine name is also a real link for keyboard and screen-reader users.
import { Boxes } from 'lucide-react'
import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router'
import { Button } from '../../components/Button'
import { DataTable, type DataColumn } from '../../components/DataTable'
import { GlassCard } from '../../components/GlassCard'
import { HealthRing } from '../../components/HealthRing'
import { SectionHeader } from '../../components/SectionHeader'
import { TableSkeleton } from '../../components/Skeleton'
import { StatusPill } from '../../components/StatusPill'
import { priorityRows, type PriorityRow } from '../../lib/fleetMetrics'
import { selectPlan, useFleetStore } from '../../state/fleetStore'

/** Rows shown; the Maintenance page lists the whole plan. */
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
  const plan = useFleetStore(selectPlan)
  const engines = useFleetStore((s) => s.snapshot?.engines)
  const navigate = useNavigate()

  // The snapshot only decides which engines are still running; every printed value comes from the plan line.
  const rows = useMemo(() => priorityRows(plan, engines, ROWS), [plan, engines])

  if (!plan) return <TableSkeleton rows={ROWS} className="h-full" />

  return (
    <GlassCard className="flex h-full flex-col gap-4">
      <SectionHeader
        level={2}
        title="Priority engines"
        description={`Ranked by the service plan, ${plan.safetyMarginCycles}-cycle safety margin`}
        actions={
          <Button variant="ghost" size="sm" icon={Boxes} to="/fleet">
            View fleet
          </Button>
        }
      />
      <DataTable
        caption={`Engines first in the service plan, as of tick ${plan.tick}`}
        columns={COLUMNS}
        rows={rows}
        rowKey={(r) => r.engineId}
        onRowClick={(r) => navigate(`/engines/${r.engineId}`)}
      />
    </GlassCard>
  )
}
