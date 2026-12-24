// Service priority as a pill: icon + word on a tinted fill (never colour alone). The colour says how urgent it is
// (red, amber, violet, grey; ADR-0040) and matches the stacked bar on the Maintenance page. Vocabulary in lib/priority.ts.
// Used by the Maintenance timeline and table, the Engine header and /styleguide.
import type { ServicePriority } from '../api/types'
import { cn } from '../lib/cn'
import { PRIORITY } from '../lib/priority'

export interface PriorityPillProps {
  priority: ServicePriority
  size?: 'sm' | 'md'
  /** Shows the meaning as a native tooltip. */
  withMeaning?: boolean
  className?: string
}

export function PriorityPill({ priority, size = 'md', withMeaning = true, className }: PriorityPillProps) {
  const style = PRIORITY[priority]
  const Icon = style.icon
  return (
    <span
      title={withMeaning ? style.meaning : undefined}
      className={cn(
        'inline-flex w-fit items-center rounded-pill font-medium ring-1 ring-inset',
        size === 'sm' ? 'h-5 gap-1 px-2 text-caption' : 'h-6 gap-1.5 px-2.5 text-label',
        style.pill,
        className,
      )}
    >
      <Icon aria-hidden className={size === 'sm' ? 'size-3' : 'size-3.5'} strokeWidth={2} />
      {style.label}
    </span>
  )
}
