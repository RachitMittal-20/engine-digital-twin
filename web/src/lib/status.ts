// Status vocabulary shared by StatusPill, RadialGauge, badges and (later) the twin: icon, word and token per status.
// A status is never shown by colour alone (docs/design-system.md): every use pairs the colour with the icon and word.
// Band limits quoted in `meaning` are the server defaults (HealthOptions: HealthyMin 70, WatchMin 40; ADR-0013).
import { AlertOctagon, CircleCheck, Eye, Wrench, type LucideIcon } from 'lucide-react'
import type { EngineStatus } from '../api/types'

export interface StatusStyle {
  icon: LucideIcon
  /** Word shown to people. */
  label: string
  /** One-line meaning, for tooltips and the styleguide. */
  meaning: string
  /** Tailwind classes: tinted fill, ink text, hairline ring. */
  pill: string
  /** CSS variable of the solid status colour (marks, dots, gauge ticks). */
  color: `--${string}`
}

export const STATUS: Record<EngineStatus, StatusStyle> = {
  Healthy: {
    icon: CircleCheck,
    label: 'Healthy',
    meaning: 'Health 70 or more: no action needed',
    pill: 'bg-healthy/14 text-healthy-ink ring-healthy/30',
    color: '--status-healthy',
  },
  Watch: {
    icon: Eye,
    label: 'Watch',
    meaning: 'Health 40 to 70: degradation visible, plan a service',
    pill: 'bg-watch/14 text-watch-ink ring-watch/30',
    color: '--status-watch',
  },
  Critical: {
    icon: AlertOctagon,
    label: 'Critical',
    meaning: 'Health below 40: service now',
    pill: 'bg-critical/16 text-critical-ink ring-critical/35',
    color: '--status-critical',
  },
  Serviced: {
    icon: Wrench,
    label: 'Serviced',
    meaning: 'In service, waiting to restart',
    pill: 'bg-serviced/16 text-serviced-ink ring-serviced/30',
    color: '--status-serviced',
  },
}
