// Vocabulary of service priority (Core MaintenancePlanner.ServicePriority): word, icon and colour per level, shared by
// PriorityPill, the timeline and the stacked bar so one priority has one look everywhere.
// The colour encodes urgency (ADR-0040): Immediate is the critical red, High the watch amber, Medium violet, Low a muted
// grey. Red and amber are shared with health status on purpose, so the word and the icon always come with the colour, and
// the icons differ from the status icons (lib/status.ts). Values are the --priority-* tokens in styles/tokens.css.
import { ChevronDown, ChevronsUp, Equal, Siren, type LucideIcon } from 'lucide-react'
import type { ServicePriority } from '../api/types'

export interface PriorityStyle {
  label: string
  icon: LucideIcon
  /** CSS variable of the solid colour (chart marks). */
  color: `--${string}`
  /** Tailwind classes of the pill: tinted fill, ink text, hairline ring (the same recipe as STATUS.pill). */
  pill: string
  /** What the planner means by it, for tooltips (ADR-0014). */
  meaning: string
}

export const PRIORITY: Record<ServicePriority, PriorityStyle> = {
  Immediate: {
    label: 'Immediate',
    icon: Siren,
    color: '--priority-immediate',
    pill: 'bg-critical/16 text-critical-ink ring-critical/35',
    meaning: 'Predicted life is at or inside the safety margin: service now',
  },
  High: {
    label: 'High',
    icon: ChevronsUp,
    color: '--priority-high',
    pill: 'bg-watch/14 text-watch-ink ring-watch/30',
    meaning: 'Service due within about 2 days',
  },
  Medium: {
    label: 'Medium',
    icon: Equal,
    color: '--priority-medium',
    pill: 'bg-violet/14 text-violet-ink ring-violet/30',
    meaning: 'Service due within about a week',
  },
  Low: {
    label: 'Low',
    icon: ChevronDown,
    color: '--priority-low',
    pill: 'bg-priority-low/10 text-ink-2 ring-priority-low/25',
    meaning: 'Service due later than a week',
  },
}
