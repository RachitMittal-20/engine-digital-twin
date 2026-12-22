// Engine status as a pill: icon + word on a tinted fill (never colour alone). Vocabulary in lib/status.ts.
// Used in tables, the engine header and badges (step 7+); every status of the API's EngineStatus is covered.
import type { EngineStatus } from '../api/types'
import { cn } from '../lib/cn'
import { STATUS } from '../lib/status'

export interface StatusPillProps {
  status: EngineStatus
  size?: 'sm' | 'md'
  /** Shows the meaning as a native tooltip. */
  withMeaning?: boolean
  /** A number after the word ("Critical 8"), e.g. engines per status. */
  count?: number
  className?: string
}

export function StatusPill({ status, size = 'md', withMeaning = false, count, className }: StatusPillProps) {
  const style = STATUS[status]
  const Icon = style.icon
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-pill font-medium ring-1 ring-inset',
        size === 'sm' ? 'h-5 gap-1 px-2 text-caption' : 'h-6 gap-1.5 px-2.5 text-label',
        style.pill,
        className,
      )}
      title={withMeaning ? style.meaning : undefined}
    >
      <Icon aria-hidden className={size === 'sm' ? 'size-3' : 'size-3.5'} strokeWidth={2} />
      {style.label}
      {count !== undefined && <span className="num ml-0.5 font-semibold">{count}</span>}
    </span>
  )
}
