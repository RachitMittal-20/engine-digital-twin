// "Fleet availability" on the Overview (step 7): the share of engines running and not Critical (Healthy + Watch over all
// engines; Serviced engines are not running), drawn on the design system's signature RadialGauge, with a strip of the
// last 24 cycles underneath (TickStrip). Live counts from fleetStore.snapshot; the strip from fleetStore.trend.
import { useMemo } from 'react'
import { GlassCard } from '../../components/GlassCard'
import { RadialGauge } from '../../components/RadialGauge'
import { SectionHeader } from '../../components/SectionHeader'
import { TickStrip } from '../../components/TickStrip'
import { STRIP_TICKS, availability, availabilityStrip } from '../../lib/fleetMetrics'
import { formatPercent } from '../../lib/format'
import { useFleetStore } from '../../state/fleetStore'

export function AvailabilityCard() {
  const counts = useFleetStore((s) => s.snapshot?.counts)
  const trend = useFleetStore((s) => s.trend)
  const strip = useMemo(() => availabilityStrip(trend, STRIP_TICKS), [trend])
  if (!counts) return null // the page shows its skeleton until the first snapshot

  const a = availability(counts)
  const low = Math.min(...strip)
  const high = Math.max(...strip)
  const spread = strip.length === 0 ? '–' : low === high ? formatPercent(low) : `${formatPercent(low)} to ${formatPercent(high)}`

  return (
    <GlassCard className="flex h-full flex-col gap-4">
      <SectionHeader level={2} title="Fleet availability" description="Engines running and not Critical" />
      <div className="flex flex-1 items-center justify-center py-2">
        <RadialGauge
          value={a.fraction * 100}
          label="Available"
          valueText={formatPercent(a.fraction)}
          caption={`${a.available} of ${a.total} engines`}
          tone="--series-2"
          size={184}
        />
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between text-caption text-ink-3">
          <span>
            Last {STRIP_TICKS} cycles{strip.length < STRIP_TICKS ? `, ${strip.length} so far` : ''}
          </span>
          <span className="num">{spread}</span>
        </div>
        <TickStrip values={strip} slots={STRIP_TICKS} label={`Availability over the last ${strip.length} cycles: ${spread}`} />
      </div>
    </GlassCard>
  )
}
