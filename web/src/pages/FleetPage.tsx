// The Fleet page (route "/fleet", step 7). Layout:
//   Filter bar: status · part below Healthy · sort · "Showing n of 20"
//   Engine cards: 5 columns at xl, 4 at lg, 3 at md, 2 at sm, 1 below
//   Component health map: parts x engines, same filter and sort
// Engines come live from fleetStore.snapshot; sparklines from fleetStore.histories; part names and roles from
// fleetStore.components. Filters are page state (they reset on leaving the page). Skeletons of the final shapes show
// until the first snapshot (ADR-0032).
import { FilterX } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '../components/Button'
import { EmptyState } from '../components/EmptyState'
import { FadeIn } from '../components/FadeIn'
import { GlassCard } from '../components/GlassCard'
import { ChartCardSkeleton, EngineCardSkeleton, Skeleton } from '../components/Skeleton'
import { filterEngines, recentRul, worstRootCause, type FleetQuery } from '../lib/fleetMetrics'
import { useFleetStore } from '../state/fleetStore'
import { usePageHeader } from '../state/uiStore'
import { ComponentHeatCard } from './fleet/ComponentHeatCard'
import { EngineCard } from './fleet/EngineCard'
import { FleetFilters } from './fleet/FleetFilters'

const ALL: FleetQuery = { status: 'all', component: 'all', sort: 'engine' }

const GRID = 'grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'

export function FleetPage() {
  const engines = useFleetStore((s) => s.snapshot?.engines)
  const counts = useFleetStore((s) => s.snapshot?.counts)
  const histories = useFleetStore((s) => s.histories)
  const info = useFleetStore((s) => s.components)
  const [query, setQuery] = useState<FleetQuery>(ALL)
  // Engines on screen at first render arrive with a stagger; engines that rotate in later (ADR-0021, about every
  // second tick) fade in at once, so a newcomer is never left half-transparent waiting for its place in a queue.
  const [openingIds, setOpeningIds] = useState<ReadonlySet<number> | null>(null)
  if (openingIds === null && engines) setOpeningIds(new Set(engines.map((e) => e.id)))
  const shown = useMemo(() => (engines ? filterEngines(engines, query) : []), [engines, query])

  usePageHeader({
    title: 'Fleet',
    subtitle:
      engines && counts
        ? `${engines.length} engines · ${counts.critical} Critical · ${counts.watch} Watch · ${counts.healthy} Healthy`
        : 'Waiting for the live fleet',
  })

  if (!engines) return <FleetSkeleton />

  return (
    <div className="flex flex-col gap-6">
      <FleetFilters query={query} onChange={setQuery} shown={shown.length} total={engines.length} info={info} />

      {shown.length === 0 ? (
        <GlassCard padding="lg">
          <EmptyState
            icon={FilterX}
            title="No engine matches these filters"
            description="The fleet changes every cycle, so a match may appear soon. Or widen the filters."
            action={
              <Button icon={FilterX} onClick={() => setQuery({ ...ALL, sort: query.sort })}>
                Clear filters
              </Button>
            }
          />
        </GlassCard>
      ) : (
        <>
          <ul className={GRID} aria-label="Engines">
            {shown.map((engine, i) => (
              <li key={engine.id}>
                <FadeIn index={openingIds?.has(engine.id) ? i : 0} className="h-full">
                  <EngineCard engine={engine} rul={recentRul(histories, engine.id)} worst={worstRootCause(engine.components, info)} />
                </FadeIn>
              </li>
            ))}
          </ul>
          <FadeIn index={6}>
            <ComponentHeatCard engines={shown} info={info} highlighted={query.component} />
          </FadeIn>
        </>
      )}
    </div>
  )
}

function FleetSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <Skeleton className="h-[3.75rem] w-full rounded-card" />
      <div className={GRID}>
        {Array.from({ length: 20 }, (_, i) => (
          <EngineCardSkeleton key={i} />
        ))}
      </div>
      <ChartCardSkeleton height={260} />
    </div>
  )
}
