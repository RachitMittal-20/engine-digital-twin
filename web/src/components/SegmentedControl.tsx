// One choice out of a few, as a glass pill with a sliding highlight. Built on native radio inputs inside a fieldset,
// so arrow keys, Tab and screen readers work with no extra code; the moving pill is a shared-layout animation (instant
// under reduced motion via MotionConfig in main.tsx). Used by TimeRangePill, the Overview chart toggle and the Fleet
// filters and sort (step 7). On a narrow screen the options wrap onto a second row inside the pill. The legend is the accessible group name; show it with `showLegend` where a label helps.
import { motion } from 'framer-motion'
import type { LucideIcon } from 'lucide-react'
import { useId } from 'react'
import { cn } from '../lib/cn'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
  /** Native tooltip with more detail ("Last 50 cycles"). */
  description?: string
  icon?: LucideIcon
}

export interface SegmentedControlProps<T extends string> {
  /** Group name read by screen readers ("Time range"); visible only with showLegend. */
  legend: string
  options: readonly SegmentedOption<T>[]
  value: T
  onChange: (value: T) => void
  /** Prints the legend as a small label before the pill (filter bars). */
  showLegend?: boolean
  className?: string
}

export function SegmentedControl<T extends string>({ legend, options, value, onChange, showLegend = false, className }: SegmentedControlProps<T>) {
  const name = useId()
  return (
    <fieldset className={cn('inline-flex min-w-0 max-w-full flex-wrap items-center gap-2', className)}>
      {/* The legend names the group for assistive tech; a rendered <legend> lays out unreliably in a flex fieldset,
          so the visible label is a separate, aria-hidden span. */}
      <legend className="sr-only">{legend}</legend>
      {showLegend && (
        <span aria-hidden className="text-label text-ink-3">
          {legend}
        </span>
      )}
      {/* The radius is half the one-row height (h-9): a pill on one row, a rounded box when the options wrap. */}
      <div className="glass inline-flex min-h-9 max-w-full flex-wrap items-center rounded-[1.125rem] p-1">
        {options.map((option) => {
          const selected = option.value === value
          const Icon = option.icon
          return (
            <label
              key={option.value}
              title={option.description}
              className={cn(
                'relative flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-pill px-3 py-1 text-label transition-colors duration-(--motion-fast)',
                'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-(--focus-ring)',
                selected ? 'text-ink-1' : 'text-ink-3 hover:text-ink-1',
              )}
            >
              <input type="radio" name={name} value={option.value} checked={selected} onChange={() => onChange(option.value)} className="sr-only" />
              {selected && (
                <motion.span
                  layoutId={`${name}-pill`}
                  aria-hidden
                  className="absolute inset-0 rounded-pill bg-glass-raised ring-1 ring-inset ring-glass-border-strong"
                  transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                />
              )}
              {Icon && <Icon aria-hidden className="relative size-3.5" strokeWidth={2} />}
              <span className="relative">{option.label}</span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
