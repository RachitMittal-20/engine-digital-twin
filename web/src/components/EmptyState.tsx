// What a card or page shows when it has nothing to show yet: an icon, a plain statement of why, and the next step.
// Errors use it too (tone 'error'), saying what failed and how to fix it. Never an apology.
import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '../lib/cn'

export interface EmptyStateProps {
  icon: LucideIcon
  title: string
  description?: ReactNode
  /** A Button or link: the next step. */
  action?: ReactNode
  tone?: 'neutral' | 'error'
  className?: string
}

export function EmptyState({ icon: Icon, title, description, action, tone = 'neutral', className }: EmptyStateProps) {
  return (
    <div
      role={tone === 'error' ? 'alert' : undefined}
      className={cn('flex flex-col items-center justify-center gap-3 rounded-inner px-6 py-10 text-center', className)}
    >
      <span
        aria-hidden
        className={cn(
          'grid size-11 place-items-center rounded-pill ring-1 ring-inset',
          tone === 'error' ? 'bg-critical/14 text-critical-ink ring-critical/30' : 'bg-violet/14 text-violet-ink ring-violet/25',
        )}
      >
        <Icon className="size-5" strokeWidth={1.75} />
      </span>
      <div className="max-w-sm">
        <p className="text-h3 font-semibold text-ink-1">{title}</p>
        {description && <p className="mt-1 text-body text-ink-2">{description}</p>}
      </div>
      {action}
    </div>
  )
}
