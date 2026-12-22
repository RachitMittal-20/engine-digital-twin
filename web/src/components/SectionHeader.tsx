// Heading row of a card or a page section: title, optional one-line description, optional actions on the right
// (a segmented control, a "View all" link). Used inside GlassCard and on the styleguide page.
import type { ReactNode } from 'react'
import { cn } from '../lib/cn'

export interface SectionHeaderProps {
  title: ReactNode
  description?: ReactNode
  /** Controls aligned to the right; they wrap below the title on narrow cards. */
  actions?: ReactNode
  /** Heading level for the document outline: h2 for page sections, h3 (default) inside cards. */
  level?: 2 | 3
  /** id for aria-labelledby on the enclosing section. */
  id?: string
  className?: string
}

export function SectionHeader({ title, description, actions, level = 3, id, className }: SectionHeaderProps) {
  const Heading = level === 2 ? 'h2' : 'h3'
  return (
    <div className={cn('flex flex-wrap items-start justify-between gap-x-4 gap-y-2', className)}>
      <div className="min-w-0">
        <Heading id={id} className={cn('font-semibold text-ink-1', level === 2 ? 'text-h2' : 'text-h3')}>
          {title}
        </Heading>
        {/* A page section (h2) sits on the bare page under the glows, where only ink-1/ink-2 keep AA (tokens.test.ts);
            inside a card (h3) the glass dims the glow and the quieter ink-3 is safe. */}
        {description && <p className={cn('mt-0.5 text-label', level === 2 ? 'text-ink-2' : 'text-ink-3')}>{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  )
}
