// "Degradation by component" on the Overview (step 7, ADR-0031). Two groups of bars, following ADR-0015:
//   Worst root cause : engines whose lowest-scoring root-cause candidate (Fan or HPC in FD003) is this part and reads
//                      below Healthy. Only these parts are ever called "worst".
//   Affected, derived: engines where a derived part reads below Healthy. These parts move because a root cause
//                      degraded upstream; they are shown, never blamed.
// Every bar is scaled to the engines running, so bars compare as shares of the fleet. Roles and names come from
// GET /api/components (fleetStore.components); the live scores from the snapshot.
import { Puzzle } from 'lucide-react'
import { useMemo } from 'react'
import { BarList } from '../../components/BarList'
import { EmptyState } from '../../components/EmptyState'
import { GlassCard } from '../../components/GlassCard'
import { SectionHeader } from '../../components/SectionHeader'
import { SkeletonText } from '../../components/Skeleton'
import { degradation } from '../../lib/fleetMetrics'
import { useFleetStore } from '../../state/fleetStore'

export function DegradationCard() {
  const engines = useFleetStore((s) => s.snapshot?.engines)
  const info = useFleetStore((s) => s.components)
  const infoError = useFleetStore((s) => s.componentsError)
  const d = useMemo(() => (engines ? degradation(engines, info) : null), [engines, info])

  const item = (running: number) => (c: { id: string; name: string; count: number }) => ({
    id: c.id,
    label: c.name,
    value: c.count,
    valueLabel: `${c.count} of ${running} engines`,
  })

  return (
    <GlassCard className="flex h-full flex-col gap-4">
      <SectionHeader level={2} title="Degradation by component" description={d ? `Engines out of ${d.running} running` : 'Engines per part'} />
      {d ? (
        <BarList
          max={d.running}
          groups={[
            { title: 'Worst root cause', note: 'Fan or HPC, reading below Healthy', tone: 1, items: d.rootCause.map(item(d.running)) },
            { title: 'Affected, derived', note: 'Moves when a root cause degrades upstream', tone: 2, items: d.derived.map(item(d.running)) },
          ]}
        />
      ) : infoError && !info ? (
        <EmptyState
          icon={Puzzle}
          tone="error"
          title="Component roles did not load"
          description={`${infoError}. Restart the API so it serves /api/components; the page retries every 5 s.`}
        />
      ) : (
        <SkeletonText lines={7} />
      )}
      {info && <p className="text-caption text-ink-3">{info.disclaimer}</p>}
    </GlassCard>
  )
}
