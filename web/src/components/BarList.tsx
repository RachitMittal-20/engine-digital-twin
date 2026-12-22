// Horizontal bars as HTML, one per row: the name on the left, the value at the right end of the row, a thin bar
// underneath (6px, rounded ends) on a faint track. Rows can be grouped under small headings. HTML rather than a chart
// because every value is already text (accessible as is) and the rows change only when counts do.
// Used by the Overview's "Degradation by component" (step 7). Bar widths ease with --motion-base (instant under reduced motion).
import type { ReactNode } from 'react'
import { cn } from '../lib/cn'

/** Series slot of the bar colour (marks only; the text stays in the ink tokens). */
export type BarTone = 1 | 2 | 3 | 4

const TONE: Record<BarTone, string> = {
  1: 'bg-series-1',
  2: 'bg-series-2',
  3: 'bg-series-3',
  4: 'bg-series-4',
}

export interface BarListItem {
  id: string
  label: ReactNode
  value: number
  /** Printed value; defaults to the number. */
  valueText?: string
  /** Read by screen readers instead of the printed value ("3 of 20 engines"). */
  valueLabel?: string
}

export interface BarListGroup {
  title: string
  /** A short line under the title. */
  note?: string
  tone?: BarTone
  items: BarListItem[]
}

export interface BarListProps {
  groups: BarListGroup[]
  /** The value of a full-width bar (e.g. the number of engines). */
  max: number
  className?: string
}

export function BarList({ groups, max, className }: BarListProps) {
  return (
    <div className={cn('flex flex-col gap-5', className)}>
      {groups.map((group) => (
        <section key={group.title} aria-label={group.title}>
          <h4 className="text-label font-medium text-ink-2">{group.title}</h4>
          {group.note && <p className="text-caption text-ink-3">{group.note}</p>}
          <ul className="mt-2.5 flex flex-col gap-2.5">
            {group.items.map((item) => {
              const fraction = max > 0 ? Math.min(1, Math.max(0, item.value / max)) : 0
              return (
                <li key={item.id} className="flex flex-col gap-1.5">
                  <div className="flex items-baseline justify-between gap-3 text-label">
                    <span className="min-w-0 truncate text-ink-1">{item.label}</span>
                    <span className="num shrink-0 text-ink-1" aria-label={item.valueLabel}>
                      {item.valueText ?? item.value}
                    </span>
                  </div>
                  {/* Track and bar. A zero value shows the track alone (no 1px stub that reads as "a little"). */}
                  <div aria-hidden className="h-1.5 overflow-hidden rounded-pill bg-white/6">
                    <div
                      className={cn('h-full rounded-pill transition-[width] duration-(--motion-base) ease-glass', TONE[group.tone ?? 1])}
                      style={{ width: `${fraction * 100}%` }}
                    />
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
