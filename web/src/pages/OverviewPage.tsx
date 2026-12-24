// The Overview (route "/", step 7). Layout (12 columns at xl; stacks below):
//   KPI x4 (3 cols each)
//   Hero chart, top-3 RUL / status mix (8)   | Fleet availability gauge (4)
//   Priority engines table (8)               | Degradation by component (4)
//   Model card, four tiles in a row (12)
// The header greets by local hour and counts engines that need attention (Watch + Critical), live. Each section
// subscribes to only the store slice it draws, so a tick re-renders what changed (ADR-0026). Until the first snapshot
// the page shows skeletons shaped like the final layout, so nothing jumps when data arrives (ADR-0032).
import { FadeIn } from '../components/FadeIn'
import { ChartCardSkeleton, GaugeCardSkeleton, KpiCardSkeleton, TableSkeleton } from '../components/Skeleton'
import { greeting, needsAttention } from '../lib/fleetMetrics'
import { useNow } from '../lib/useNow'
import { useFleetStore } from '../state/fleetStore'
import { usePageHeader } from '../state/uiStore'
import { AvailabilityCard } from './overview/AvailabilityCard'
import { DegradationCard } from './overview/DegradationCard'
import { HeroChartCard } from './overview/HeroChartCard'
import { KpiRow } from './overview/KpiRow'
import { ModelCardPanel } from './overview/ModelCardPanel'
import { PriorityEnginesCard } from './overview/PriorityEnginesCard'

export function OverviewPage() {
  const ready = useFleetStore((s) => s.snapshot !== null)
  const attention = useFleetStore((s) => (s.snapshot ? needsAttention(s.snapshot.counts) : null))
  const fleetSize = useFleetStore((s) => s.snapshot?.engines.length ?? 0)
  const now = new Date(useNow(60_000)) // re-read every minute, so the greeting changes while the page is open

  usePageHeader({
    title: greeting(now),
    subtitle:
      attention === null
        ? 'Waiting for the live fleet'
        : `${attention} ${attention === 1 ? 'engine needs' : 'engines need'} attention · ${fleetSize} engines replaying the FD003 test set`,
    range: true, // the hero chart follows it
  })

  if (!ready) return <OverviewSkeleton />

  return (
    <div className="grid grid-cols-12 gap-4 lg:gap-6">
      <KpiRow />
      <FadeIn index={4} className="col-span-12 xl:col-span-8">
        <HeroChartCard />
      </FadeIn>
      <FadeIn index={5} className="col-span-12 md:col-span-6 xl:col-span-4">
        <AvailabilityCard />
      </FadeIn>
      <FadeIn index={6} className="col-span-12 xl:col-span-8">
        <PriorityEnginesCard />
      </FadeIn>
      <FadeIn index={7} className="col-span-12 md:col-span-6 xl:col-span-4">
        <DegradationCard />
      </FadeIn>
      <FadeIn index={8} className="col-span-12">
        <ModelCardPanel />
      </FadeIn>
    </div>
  )
}

// The same grid, filled with placeholders of the final shapes.
function OverviewSkeleton() {
  return (
    <div className="grid grid-cols-12 gap-4 lg:gap-6">
      {[0, 1, 2, 3].map((i) => (
        <KpiCardSkeleton key={i} className="col-span-12 md:col-span-6 xl:col-span-3" />
      ))}
      <ChartCardSkeleton height={288} className="col-span-12 xl:col-span-8" />
      <GaugeCardSkeleton className="col-span-12 md:col-span-6 xl:col-span-4" />
      <TableSkeleton className="col-span-12 xl:col-span-8" />
      <ChartCardSkeleton height={220} className="col-span-12 md:col-span-6 xl:col-span-4" />
    </div>
  )
}
