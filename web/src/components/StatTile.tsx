// A small labelled figure inside a card: label, value (mono), one caption line. One step down from KpiCard (no icon,
// delta or sparkline), on the inner radius and a faint fill so tiles group inside their card. Renders a <div> holding
// a <dt>/<dd> pair, so put tiles inside a <dl>. Used by the Overview's model card (step 7); the twin's readouts can reuse it.
import type { ReactNode } from 'react'
import { cn } from '../lib/cn'

export interface StatTileProps {
  label: string
  /** The figure: a string or an <AnimatedNumber>. */
  value: ReactNode
  /** Small unit after the value ("cycles"). */
  unit?: string
  caption?: ReactNode
  className?: string
}

export function StatTile({ label, value, unit, caption, className }: StatTileProps) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1 rounded-inner bg-white/4 p-3 ring-1 ring-inset ring-white/6', className)}>
      <dt className="text-caption text-ink-3">{label}</dt>
      <dd className="flex min-w-0 flex-col gap-1">
        <span className="flex min-w-0 items-baseline gap-1 whitespace-nowrap">
          <span className="num truncate text-h3 font-medium text-ink-1">{value}</span>
          {unit && <span className="text-caption text-ink-3">{unit}</span>}
        </span>
        {caption && <span className="text-caption text-ink-3">{caption}</span>}
      </dd>
    </div>
  )
}
