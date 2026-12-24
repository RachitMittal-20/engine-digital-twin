// The Maintenance page's timeline (ADR-0038): services due in the next 14 days, grouped by calendar day. Only days with
// a service are listed (the stacked bar beside it shows all 14); items due later are counted in the footer. Each item is
// an engine (a real link), its priority, the planner's reason and when. Everything comes from the plan in the snapshot,
// so it is one tick. The list scrolls inside the card, as a labelled region so keyboard users can scroll it.
import { CalendarCheck } from 'lucide-react'
import { Link } from 'react-router'
import { EmptyState } from '../../components/EmptyState'
import { GlassCard } from '../../components/GlassCard'
import { PriorityPill } from '../../components/PriorityPill'
import { SectionHeader } from '../../components/SectionHeader'
import { RUL_CAP, reasonWithRul } from '../../lib/fleetMetrics'
import { formatCycles } from '../../lib/format'
import { HORIZON_DAYS, type Timeline } from '../../lib/maintenanceTimeline'

export function ServiceTimeline({ timeline }: { timeline: Timeline }) {
  const busy = timeline.days.filter((d) => d.items.length > 0)
  const emptyDays = timeline.days.length - busy.length

  return (
    <GlassCard className="flex h-full flex-col gap-4">
      <SectionHeader
        level={2}
        title="Upcoming services"
        description={`Next ${HORIZON_DAYS} days, by the planner's service date`}
      />
      {busy.length === 0 ? (
        <EmptyState
          icon={CalendarCheck}
          title={`No service is due in the next ${HORIZON_DAYS} days`}
          description={timeline.later > 0 ? `${timeline.later} later in the plan, see the table below.` : 'The fleet plan is empty right now.'}
        />
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-label="Services by day"
          className="-mr-2 flex max-h-[26rem] flex-col gap-5 overflow-y-auto pr-2 focus-visible:rounded-inner"
        >
          {busy.map((day) => (
            <section key={day.dayIndex} aria-label={day.label}>
              <h3 className="flex items-baseline justify-between text-label font-medium text-ink-2">
                <span>{day.label}</span>
                <span className="num text-caption text-ink-3">
                  {day.items.length} {day.items.length === 1 ? 'service' : 'services'}
                </span>
              </h3>
              <ul className="mt-2 flex flex-col gap-2">
                {day.items.map((item) => {
                  const atCap = item.predictedRul >= RUL_CAP
                  return (
                    <li key={item.engineId} className="flex flex-col gap-1.5 rounded-inner bg-white/4 p-3 ring-1 ring-inset ring-white/6">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Link to={`/engines/${item.engineId}`} className="rounded-control font-medium text-ink-1 hover:text-violet-ink">
                          Engine <span className="num">{item.engineId}</span>
                        </Link>
                        <PriorityPill priority={item.priority} size="sm" />
                      </div>
                      <p className="text-label text-ink-2">{reasonWithRul(item.reason, item.predictedRul, atCap)}</p>
                      <p className="text-caption text-ink-3">
                        RUL <span className="num">{formatCycles(item.predictedRul, atCap)}</span>
                        {' · '}
                        {item.cyclesUntilService === 0 ? 'service due now' : (
                          <>
                            in <span className="num">{item.cyclesUntilService}</span> cycles
                          </>
                        )}
                      </p>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
      <p className="mt-auto text-caption text-ink-3">
        {timeline.later > 0 && (
          <>
            <span className="num">{timeline.later}</span> more later than {HORIZON_DAYS} days.{' '}
          </>
        )}
        {busy.length > 0 && emptyDays > 0 && (
          <>
            <span className="num">{emptyDays}</span> of the {HORIZON_DAYS} days have no service.
          </>
        )}
      </p>
    </GlassCard>
  )
}
