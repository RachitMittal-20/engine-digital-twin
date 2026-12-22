// The TopBar's time-range control: how many recent cycles charts show (uiStore.range, persisted).
// Built on native radio inputs, so arrow keys, Tab and screen readers work without extra code; the moving pill
// behind the selected option is a shared-layout animation (off under reduced motion via MotionConfig).
import { motion } from 'framer-motion'
import { useId } from 'react'
import { cn } from '../lib/cn'
import { TIME_RANGES, useUiStore, type TimeRange } from '../state/uiStore'

export interface TimeRangePillProps {
  /** Controlled use (styleguide); defaults to the store. */
  value?: TimeRange
  onChange?: (value: TimeRange) => void
  className?: string
}

export function TimeRangePill({ value: given, onChange, className }: TimeRangePillProps) {
  const storedRange = useUiStore((s) => s.range)
  const setRange = useUiStore((s) => s.setRange)
  const value = given ?? storedRange
  const change = onChange ?? setRange
  const name = useId()

  return (
    <fieldset className={cn('glass inline-flex h-9 items-center rounded-pill p-1', className)}>
      <legend className="sr-only">Time range</legend>
      {TIME_RANGES.map((option) => {
        const selected = option.value === value
        return (
          <label
            key={option.value}
            title={option.description}
            className={cn(
              'relative cursor-pointer rounded-pill px-3 py-1 text-label transition-colors duration-(--motion-fast)',
              'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-(--focus-ring)',
              selected ? 'text-ink-1' : 'text-ink-3 hover:text-ink-1',
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={selected}
              onChange={() => change(option.value)}
              className="sr-only"
            />
            {selected && (
              <motion.span
                layoutId={`${name}-pill`}
                aria-hidden
                className="absolute inset-0 rounded-pill bg-glass-raised ring-1 ring-inset ring-glass-border-strong"
                transition={{ type: 'spring', stiffness: 500, damping: 40 }}
              />
            )}
            <span className="relative">{option.label}</span>
          </label>
        )
      })}
    </fieldset>
  )
}
