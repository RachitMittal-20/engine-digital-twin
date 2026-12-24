// One engine on the Fleet page (step 7): number and status, a health ring, predicted RUL (counts to each new value), a
// sparkline of its last 50 predicted RUL values (fleetStore.histories, ADR-0030), and its worst root-cause part
// (Fan or HPC, ADR-0015). The whole card is a link to /engines/:id (step 8 builds that page).
import { Link } from 'react-router'
import type { EngineSnapshot } from '../../api/types'
import { AnimatedNumber } from '../../components/AnimatedNumber'
import { GlassCard } from '../../components/GlassCard'
import { HealthRing } from '../../components/HealthRing'
import { Sparkline } from '../../components/Sparkline'
import { StatusPill } from '../../components/StatusPill'
import { RUL_CAP, type ComponentScore } from '../../lib/fleetMetrics'
import { formatNumber } from '../../lib/format'

export interface EngineCardProps {
  engine: EngineSnapshot
  /** Recent predicted RUL, oldest first. */
  rul: number[]
  /** Null until component roles have loaded. */
  worst: ComponentScore | null
}

const whole = (v: number | null) => formatNumber(v, 0)

// Every card's sparkline shares one scale, 0 to the model's cap: a healthy engine reads as a flat line near the top
// and a failing one as a slope down, comparable across the grid. Fitting each line to its own min and max made a
// 3-cycle wobble at the cap look like a cliff.
const RUL_DOMAIN: [number, number] = [0, RUL_CAP]

export function EngineCard({ engine, rul, worst }: EngineCardProps) {
  return (
    <Link to={`/engines/${engine.id}`} className="group block h-full rounded-card">
      <GlassCard as="article" padding="sm" className="flex h-full flex-col gap-3 transition-colors group-hover:glass-raised">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-h3 font-semibold text-ink-1">
            Engine <span className="num">{engine.id}</span>
          </h2>
          <StatusPill status={engine.status} size="sm" />
        </div>

        <div className="flex items-center gap-3">
          <HealthRing value={engine.health} status={engine.status} size={48} />
          <div className="min-w-0">
            <p className="text-caption text-ink-3">Predicted RUL</p>
            <p className="flex items-baseline gap-1 whitespace-nowrap">
              <AnimatedNumber value={engine.rul} format={whole} className="text-h2 font-medium text-ink-1" />
              {/* At the model's cap the true figure may be higher (ADR-0005). */}
              {engine.rulAtCap && <span className="num text-h2 font-medium text-ink-1">+</span>}
              <span className="text-caption text-ink-3">cycles</span>
            </p>
          </div>
        </div>

        <Sparkline values={rul} color="--series-1" width={176} height={32} domain={RUL_DOMAIN} className="max-w-full" />

        <p className="flex items-baseline justify-between gap-2 text-caption text-ink-3">
          <span>Worst root cause</span>
          {worst ? (
            <span className="text-label text-ink-1">
              {worst.name} <span className="num">{formatNumber(worst.score, 0)}</span>
            </span>
          ) : (
            <span className="num">–</span>
          )}
        </p>
      </GlassCard>
    </Link>
  )
}
