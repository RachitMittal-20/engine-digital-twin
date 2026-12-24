// The seven parts as real buttons: the keyboard and screen-reader way to everything the 3D view offers (step 9 item 6), and
// a legend for the glow. Each name carries its role as a small tag, in the style of the Fleet page's heat map (HeatGrid). Focusing or hovering a row outlines the part in 3D; pressing it opens the drawer. Status is a
// colour dot AND a word AND the number. Used by TwinPage; the drawer returns focus here through partButtonId.
import type { ComponentId, ComponentRole, ComponentsInfo } from '../../api/types'
import { GlassCard } from '../../components/GlassCard'
import { cn } from '../../lib/cn'
import { componentName, spokenPartName } from '../../lib/fleetMetrics'
import { formatNumber } from '../../lib/format'
import { STATUS } from '../../lib/status'
import { COMPONENT_IDS } from '../../twin/engineLayout'
import { componentStatus, roleText } from '../../twin/healthGlow'
import { partButtonId } from '../../twin/twinData'

export interface ComponentListProps {
  scores: Record<ComponentId, number>
  info: ComponentsInfo | null
  roles: Record<ComponentId, ComponentRole>
  selected: ComponentId | null
  onSelect: (id: ComponentId) => void
  /** The row under the pointer or the keyboard focus, or null: outlined in 3D. */
  onPoint: (id: ComponentId | null) => void
  className?: string
}

export function ComponentList({ scores, info, roles, selected, onSelect, onPoint, className }: ComponentListProps) {
  return (
    <GlassCard as="div" padding="none" className={cn('p-2', className)}>
      <h2 className="px-2 pb-1 pt-1.5 text-label font-semibold text-ink-1">Component health</h2>
      <ul>
        {COMPONENT_IDS.map((id) => {
          const score = scores[id]
          const status = STATUS[componentStatus(score)]
          const name = componentName(info, id)
          const label = info?.components.find((c) => c.id === id)?.label ?? name
          return (
            <li key={id}>
              <button
                id={partButtonId(id)}
                type="button"
                aria-pressed={selected === id}
                // Starts with the printed name, so voice control can use it, then spells the part out.
                aria-label={`${spokenPartName(name, label)}: health ${formatNumber(score, 0)} of 100, ${status.label}. ${roleText(roles[id], score)}`}
                onClick={() => onSelect(id)}
                onPointerEnter={() => onPoint(id)}
                onPointerLeave={() => onPoint(null)}
                onFocus={() => onPoint(id)}
                onBlur={() => onPoint(null)}
                className={cn(
                  'grid w-full grid-cols-[auto_1fr_auto_1.75rem] items-center gap-2 rounded-inner px-2 py-1.5 text-left text-label transition-colors duration-(--motion-fast)',
                  selected === id ? 'bg-glass-raised ring-1 ring-inset ring-glass-border-strong' : 'hover:bg-white/5',
                )}
              >
                <span aria-hidden className="size-2 rounded-pill" style={{ background: `var(${status.color})` }} />
                <span className="truncate text-ink-1">
                  {name}
                  <span className="ml-1.5 text-caption text-ink-3">{roles[id] === 'Derived' ? 'derived' : 'root cause'}</span>
                </span>
                <span className="text-caption text-ink-3">{status.label}</span>
                <span className="num text-right text-ink-1">{formatNumber(score, 0)}</span>
              </button>
            </li>
          )
        })}
      </ul>
      <p className="px-2 pb-1 pt-1.5 text-caption text-ink-3">Indicative: a heuristic from sensor positions.</p>
    </GlassCard>
  )
}
