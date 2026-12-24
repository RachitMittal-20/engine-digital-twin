// What the Engine page and the 3D twin (step 9) add when their engine leaves the fleet while the page is open (ADR-0039): the banner that says so
// and links to the replacement, and the "Final state" tag on every frozen card.
// On the Engine page the banner sticks to the top of the window, because the person may be far down the page in a
// troubleshooting walk. The twin floats it over its stage and moves on by itself after a few seconds (ADR-0045).
// It has an opaque fill: glass has no blur (ADR-0033), so text scrolling under it would show through.
import { ArrowRight, Boxes, Snowflake, Wrench } from 'lucide-react'
import { Button } from '../../components/Button'
import { cn } from '../../lib/cn'
import type { Departure } from '../../state/departures'

export interface DepartedBannerProps {
  departure: Departure
  /** Where the replacement opens: its Engine page by default, the twin passes its own address. */
  hrefFor?: (engineId: number) => string
  /** What happens next, in place of the Engine page's sentence about its frozen state (twin only). */
  next?: string
  /** Replaces the sticky position (twin only). */
  className?: string
}

export function DepartedBanner({ departure, hrefFor = (id) => `/engines/${id}`, next, className = 'sticky top-4' }: DepartedBannerProps) {
  const { engine, event } = departure
  return (
    <div
      role="status"
      className={cn('z-20 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-card bg-bg-1 px-5 py-4 shadow-lg ring-1 ring-inset ring-violet/45', className)}
    >
      <div className="flex min-w-0 items-start gap-3">
        <Wrench aria-hidden className="mt-0.5 size-5 shrink-0 text-violet-ink" strokeWidth={1.75} />
        <div className="min-w-0">
          <p className="text-body font-semibold text-ink-1">
            {event
              ? `Engine ${engine.id} was serviced at cycle ${event.cycle} and replaced by engine ${event.replacedBy}`
              : `Engine ${engine.id} has left the fleet`}
          </p>
          <p className="text-label text-ink-2">
            {next ??
              (event
                ? 'This page now shows its final state. A troubleshooting walk you have started can still be finished.'
                : 'The connection was down when it left, so its replacement is not known here. This page shows the last state received.')}
          </p>
        </div>
      </div>
      {event ? (
        <Button to={hrefFor(event.replacedBy)} icon={ArrowRight} variant="primary">
          {`Open engine ${event.replacedBy}`}
        </Button>
      ) : (
        <Button to="/fleet" icon={Boxes} variant="primary">
          Back to the fleet
        </Button>
      )}
    </div>
  )
}

/** Marks a card whose data has stopped moving. Goes inside a heading, after its text: on its own line it would push the chart down. */
export function FinalStateTag() {
  return (
    <span className="ml-2.5 inline-flex h-5 shrink-0 items-center gap-1 rounded-pill bg-serviced/16 px-2 align-text-bottom whitespace-nowrap text-caption font-medium text-serviced-ink ring-1 ring-inset ring-serviced/30">
      <Snowflake aria-hidden className="size-3" strokeWidth={2} />
      Final state
    </span>
  )
}
