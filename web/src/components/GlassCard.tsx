// The base surface of the dashboard: dark scrim, faint tint, translucent fill, gradient light edge, 20px radius (the
// `glass` utility in styles/index.css, tokens in tokens.css). No backdrop blur since ADR-0033: it was invisible over
// the smooth glows and cost most of the frame budget on live pages. Every card-like block (KpiCard, chart cards,
// tables) sits in one.
import type { ElementType, HTMLAttributes, ReactNode, Ref } from 'react'
import { cn } from '../lib/cn'

type Padding = 'none' | 'sm' | 'md' | 'lg'

const PADDING: Record<Padding, string> = {
  none: '',
  sm: 'p-4',
  md: 'p-5',
  lg: 'p-6',
}

export interface GlassCardProps extends HTMLAttributes<HTMLElement> {
  /** Element to render: 'section' (default, with a heading inside), 'article', 'div'. */
  as?: ElementType
  padding?: Padding
  /** Lifts the card one step (selected items): brighter fill and edge via `glass-raised`, scrim kept for contrast. */
  raised?: boolean
  /** The element itself, e.g. to move focus into it (the twin's drawer, step 9). Travels in `rest`. */
  ref?: Ref<HTMLElement>
  children?: ReactNode
}

export function GlassCard({ as: Tag = 'section', padding = 'md', raised = false, className, children, ...rest }: GlassCardProps) {
  return (
    <Tag className={cn('glass rounded-card', raised && 'glass-raised', PADDING[padding], className)} {...rest}>
      {children}
    </Tag>
  )
}
