// One headline figure: icon tile + label, delta pill, the number (mono, tabular), a caption and a sparkline.
// The Overview's four KPIs (step 7) are KpiCards; sample data on /styleguide. Value arrives formatted (lib/format.ts), as a
// string or as an AnimatedNumber that counts to each new value (ADR-0032).
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '../lib/cn'
import { DeltaPill, type DeltaPillProps } from './DeltaPill'
import { GlassCard } from './GlassCard'
import { Sparkline } from './Sparkline'

export interface KpiCardProps {
  icon: LucideIcon
  label: string
  /** The figure, already formatted ("72.4"), or an <AnimatedNumber>. */
  value: ReactNode
  /** Small unit after the figure ("cycles", "/ 100", "Watch + Critical"). */
  unit?: string
  /** Delta vs a named reference; omit to hide the pill. */
  delta?: Omit<DeltaPillProps, 'className'>
  /** One line under the figure: what it is measured against ("vs 50 cycles ago"). */
  caption?: string
  /** Recent values for the sparkline (oldest first). */
  trend?: number[]
  trendDomain?: [number, number]
  /** Series token of the icon tint and sparkline. */
  tone?: `--series-${1 | 2 | 3 | 4}`
  className?: string
}

export function KpiCard({ icon: Icon, label, value, unit, delta, caption, trend, trendDomain, tone = '--series-1', className }: KpiCardProps) {
  return (
    <GlassCard as="article" padding="md" className={cn('flex min-w-0 flex-col gap-3', className)} aria-label={label}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {/* Icon tile: the series colour at low strength, so four cards are told apart without loud blocks. */}
          <span
            aria-hidden
            className="grid size-8 shrink-0 place-items-center rounded-inner ring-1 ring-inset ring-white/10"
            style={{ backgroundColor: `color-mix(in oklab, var(${tone}) 18%, transparent)`, color: `var(${tone})` }}
          >
            <Icon className="size-4" strokeWidth={1.75} />
          </span>
          <h2 className="truncate text-label font-medium text-ink-2" title={label}>
            {label}
          </h2>
        </div>
        {delta && <DeltaPill {...delta} className="shrink-0" />}
      </div>

      {/* Figure and sparkline share a row, and cannot overlap at any width: the figure and its unit never shrink below
          their own width (shrink-0), and the sparkline lives in the space that is left (flex-1, min-w-0). It scales
          down with its aspect ratio kept (max-w-full, h-auto) and disappears entirely before it would touch the text. */}
      <div className="flex items-end gap-3">
        <p className="flex shrink-0 items-baseline gap-1.5 whitespace-nowrap">
          <span className="num text-figure font-medium text-ink-1">{value}</span>
          {unit && <span className="text-label text-ink-3">{unit}</span>}
        </p>
        {trend && trend.length > 1 && (
          <div className="flex min-w-0 flex-1 justify-end">
            <Sparkline values={trend} color={tone} domain={trendDomain} width={88} height={32} className="h-auto max-w-full" />
          </div>
        )}
      </div>
      {caption && <p className="text-caption text-ink-3">{caption}</p>}
    </GlassCard>
  )
}
