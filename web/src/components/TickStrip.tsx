// A strip of small columns, one per recent tick, oldest on the left: a glance at how a share moved lately. The newest
// column is drawn at full strength, older ones dimmer. Empty slots stay as faint stubs while the strip fills, so the
// width never changes. Plain HTML, 2px surface gaps between columns. Used under the Overview's availability gauge (step 7).
import { cn } from '../lib/cn'

export interface TickStripProps {
  /** Values oldest first; the last is "now". */
  values: number[]
  /** The value of a full-height column. */
  max?: number
  /** Number of columns; values beyond it are dropped from the left. */
  slots?: number
  /** Accessible summary ("Availability over the last 24 cycles: 80% to 90%"). */
  label: string
  /** Series slot of the columns. */
  tone?: 1 | 2 | 3 | 4
  className?: string
}

const TONE = { 1: 'bg-series-1', 2: 'bg-series-2', 3: 'bg-series-3', 4: 'bg-series-4' } as const

export function TickStrip({ values, max = 1, slots = 24, label, tone = 2, className }: TickStripProps) {
  const shown = values.slice(-slots)
  const padding = slots - shown.length
  return (
    <div role="img" aria-label={label} className={cn('flex h-8 items-end gap-0.5', className)}>
      {Array.from({ length: padding }, (_, i) => (
        <span key={`empty-${i}`} aria-hidden className="h-0.5 flex-1 rounded-t-sm bg-white/8" />
      ))}
      {shown.map((v, i) => {
        const latest = i === shown.length - 1
        const height = max > 0 ? Math.max(0.06, Math.min(1, v / max)) : 0
        return (
          <span
            key={i}
            aria-hidden
            className={cn('flex-1 rounded-t-sm transition-[height] duration-(--motion-base) ease-glass', TONE[tone], latest ? 'opacity-100' : 'opacity-45')}
            style={{ height: `${height * 100}%` }}
          />
        )
      })}
    </div>
  )
}
