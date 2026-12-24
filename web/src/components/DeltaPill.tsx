// A signed change as a small pill: arrow + "+4.2" (+ optional unit). Colour = direction x whether up is good, so a
// falling RUL reads red and a falling anomaly count reads green. The arrow and the sign carry the meaning without
// colour; the aria-label says it in words, with role="img" because a plain <span> may not carry a label (some screen
// readers skip it). Used by KpiCard.
import { ArrowDownRight, ArrowRight, ArrowUpRight } from 'lucide-react'
import { cn } from '../lib/cn'
import { formatSigned } from '../lib/format'

export interface DeltaPillProps {
  value: number
  /** Which direction is good news: 'up' (health), 'down' (anomalies), 'none' (neither, e.g. a count of engines). */
  goodDirection: 'up' | 'down' | 'none'
  digits?: number
  /** Appended to the number: "%", " cyc". */
  unit?: string
  /** What the change is measured against, for the accessible label: "50 cycles ago". */
  comparedTo?: string
  className?: string
}

export function DeltaPill({ value, goodDirection, digits = 1, unit = '', comparedTo, className }: DeltaPillProps) {
  const rounded = Number(value.toFixed(digits))
  const direction = rounded > 0 ? 'up' : rounded < 0 ? 'down' : 'flat'
  const tone =
    direction === 'flat' || goodDirection === 'none' ? 'neutral' : direction === goodDirection ? 'good' : 'bad'
  const Icon = direction === 'up' ? ArrowUpRight : direction === 'down' ? ArrowDownRight : ArrowRight
  const words = direction === 'flat' ? 'no change' : `${direction} ${Math.abs(rounded)}${unit}`
  const verdict = tone === 'good' ? ', better' : tone === 'bad' ? ', worse' : ''

  return (
    <span
      role="img"
      aria-label={`${words}${verdict}${comparedTo ? ` versus ${comparedTo}` : ''}`}
      className={cn(
        'num inline-flex h-6 items-center gap-0.5 rounded-pill px-2 text-caption font-medium ring-1 ring-inset',
        tone === 'good' && 'bg-healthy/12 text-healthy-ink ring-healthy/25',
        tone === 'bad' && 'bg-critical/14 text-critical-ink ring-critical/30',
        tone === 'neutral' && 'bg-white/6 text-ink-2 ring-white/10',
        className,
      )}
    >
      <Icon aria-hidden className="size-3.5" strokeWidth={2} />
      <span aria-hidden>
        {formatSigned(value, digits)}
        {unit}
      </span>
    </span>
  )
}
