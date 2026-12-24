// Header card of the Engine page (step 8): who the engine is and what to do about it. Id, status pill, health ring, cycle,
// predicted RUL, the recommended service date and priority, and two actions: download the PDF report (GET
// /api/engines/{id}/report.pdf, ADR-0023) and open the engine in the 3D twin (/twin?engine=id, built in step 9).
// Live values come from the snapshot and its plan line, so they are one tick (ADR-0034). `final` = the engine left the
// fleet (ADR-0039): the same values as last seen, tagged; the report still downloads (the server keeps the final state),
// the twin link goes away because the twin shows the live fleet.
import { Box, Download } from 'lucide-react'
import type { EngineSnapshot, ServiceRecommendation } from '../../api/types'
import { reportTarget, reportUrl } from '../../api/client'
import { Button } from '../../components/Button'
import { GlassCard } from '../../components/GlassCard'
import { HealthRing } from '../../components/HealthRing'
import { PriorityPill } from '../../components/PriorityPill'
import { StatTile } from '../../components/StatTile'
import { StatusPill } from '../../components/StatusPill'
import { formatCycles, formatDate, formatNumber } from '../../lib/format'
import { FinalStateTag } from './DepartedBanner'

export interface EngineHeaderProps {
  engine: EngineSnapshot
  plan: ServiceRecommendation | null
  final: boolean
}

export function EngineHeader({ engine, plan, final }: EngineHeaderProps) {
  return (
    <GlassCard className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex items-center gap-4">
        <HealthRing value={engine.health} status={engine.status} size={56} />
        <div>
          <h2 className="flex flex-wrap items-center gap-3 text-h2 font-semibold text-ink-1">
            <span>
              Engine <span className="num">{engine.id}</span>
            </span>
            <span className="inline-flex flex-wrap items-center gap-y-1">
              <StatusPill status={engine.status} withMeaning />
              {final && <FinalStateTag />}
            </span>
          </h2>
          <p className="mt-0.5 text-label text-ink-3">
            Cycle <span className="num">{engine.cycle}</span> of <span className="num">{engine.totalCycles}</span> in this test trajectory
          </p>
        </div>
      </div>

      <dl className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-3 lg:max-w-2xl">
        <StatTile
          label="Health"
          value={formatNumber(engine.health, 1)}
          unit="/ 100"
          caption="Model RUL plus active anomalies"
        />
        <StatTile
          label="Predicted RUL"
          value={formatCycles(engine.rul, engine.rulAtCap)}
          caption={engine.rulAtCap ? 'At the model cap: no degradation visible yet' : 'Cycles left, model estimate'}
        />
        <StatTile
          label={final ? 'Last service recommendation' : 'Recommended service'}
          value={plan ? (plan.cyclesUntilService === 0 ? 'Now' : formatDate(plan.serviceDate)) : '–'}
          caption={plan ? <PriorityPill priority={plan.priority} size="sm" /> : 'No service planned while serviced'}
        />
      </dl>

      <div className="flex flex-wrap gap-2 lg:flex-col">
        <Button href={reportUrl(engine.id)} target={reportTarget} rel="noopener" download icon={Download} variant={final ? 'glass' : 'primary'}>
          Download report
        </Button>
        {!final && (
          <Button to={`/twin?engine=${engine.id}`} icon={Box}>
            Open in 3D twin
          </Button>
        )}
      </div>
    </GlassCard>
  )
}
