// A compact health readout: a ring filled to the health value (0 to 100) in the status colour, the number in the
// centre. Never colour alone: the number is always printed and the accessible name says the status word
// ("Health 42, Watch"); tables and cards also show a StatusPill beside it. Used by the Overview's priority table and
// the Fleet engine cards (step 7). The fill eases with --motion-base (instant under reduced motion).
import type { EngineStatus } from '../api/types'
import { cn } from '../lib/cn'
import { formatNumber } from '../lib/format'
import { STATUS } from '../lib/status'

export interface HealthRingProps {
  /** Engine health, 0 to 100. */
  value: number
  status: EngineStatus
  /** Pixel size of the square. 36 in tables, 48 on cards. */
  size?: number
  className?: string
}

export function HealthRing({ value, status, size = 36, className }: HealthRingProps) {
  const stroke = size >= 44 ? 4 : 3
  const r = (size - stroke) / 2 - 1
  const length = 2 * Math.PI * r
  const fraction = Math.min(1, Math.max(0, value / 100))
  const color = `var(${STATUS[status].color})`

  return (
    <span
      role="img"
      aria-label={`Health ${formatNumber(value, 0)}, ${STATUS[status].label}`}
      className={cn('relative inline-grid shrink-0 place-items-center', className)}
      style={{ width: size, height: size }}
    >
      <svg aria-hidden width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="absolute inset-0 -rotate-90">
        {/* Track, then the value arc starting at 12 o'clock. */}
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(255 255 255 / 0.09)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={length}
          strokeDashoffset={length * (1 - fraction)}
          style={{ transition: 'stroke-dashoffset var(--motion-base) var(--motion-ease), stroke var(--motion-base) var(--motion-ease)' }}
        />
      </svg>
      <span aria-hidden className={cn('num relative font-medium text-ink-1', size >= 44 ? 'text-label' : 'text-caption')}>
        {formatNumber(value, 0)}
      </span>
    </span>
  )
}
