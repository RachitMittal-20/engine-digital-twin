// Component health bars of the Engine page (step 8). Seven rows from the snapshot (live, one number per component), each a
// real button: choosing one switches the sensor charts and the troubleshooting walk to that component. The bar is a mark
// in a series colour; the number and the role are printed, so nothing depends on colour. Component health is an
// indicative heuristic (ADR-0011), and the caption says so with the server's own sentence.
import type { ComponentId, ComponentsInfo } from '../../api/types'
import { GlassCard } from '../../components/GlassCard'
import { SectionHeader } from '../../components/SectionHeader'
import { cn } from '../../lib/cn'
import { spokenPartName } from '../../lib/fleetMetrics'
import { formatNumber } from '../../lib/format'
import { FinalStateTag } from './DepartedBanner'

const FALLBACK_ORDER: ComponentId[] = ['Fan', 'Lpc', 'Hpc', 'Combustor', 'Hpt', 'Lpt', 'Nozzle']

export interface ComponentBarsProps {
  /** Score 0 to 100 by component id, from the snapshot. */
  scores: Record<ComponentId, number>
  info: ComponentsInfo | null
  selected: ComponentId
  onSelect: (id: ComponentId) => void
  /** The engine has left the fleet: these are its last scores (ADR-0039). Choosing a part still switches the charts. */
  final: boolean
}

export function ComponentBars({ scores, info, selected, onSelect, final }: ComponentBarsProps) {
  const rows = info?.components ?? FALLBACK_ORDER.map((id) => ({ id, name: id, label: id, role: 'Derived' as const }))
  return (
    <GlassCard className="flex h-full flex-col gap-4">
      <SectionHeader
        title={<>Component health{final && <FinalStateTag />}</>}
        description={final ? 'Choose a part to see its sensors' : 'Choose a part to see its sensors and to troubleshoot it'}
      />
      <ul className="flex flex-col gap-1.5">
        {rows.map((c) => {
          const score = scores[c.id] ?? 0
          const active = c.id === selected
          const role = c.role === 'RootCauseCandidate' ? 'Root-cause candidate' : 'Derived'
          return (
            <li key={c.id}>
              <button
                type="button"
                aria-pressed={active}
                // Starts with the printed name, so voice control can use it, then spells the part out.
                aria-label={`${spokenPartName(c.name, c.label)}, health ${formatNumber(score, 0)} of 100, ${role}`}
                onClick={() => onSelect(c.id)}
                className={cn(
                  'flex w-full flex-col gap-1.5 rounded-inner px-3 py-2 text-left ring-1 ring-inset transition-colors duration-(--motion-fast)',
                  active ? 'bg-glass-raised ring-glass-border-strong' : 'ring-transparent hover:bg-white/4',
                )}
              >
                <span className="flex items-baseline justify-between gap-3 text-label">
                  <span className="min-w-0 truncate text-ink-1">
                    {c.name} <span className="text-caption text-ink-3">{role}</span>
                  </span>
                  <span className="num shrink-0 text-ink-1">{formatNumber(score, 0)}</span>
                </span>
                <span aria-hidden className="h-1.5 overflow-hidden rounded-pill bg-white/6">
                  <span
                    className="block h-full rounded-pill bg-series-1 transition-[width] duration-(--motion-base) ease-glass"
                    style={{ width: `${Math.min(100, Math.max(0, score))}%` }}
                  />
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      <p className="mt-auto text-caption text-ink-3">{info?.disclaimer ?? 'Indicative only: component health is inferred from where each sensor sits in the gas path.'}</p>
    </GlassCard>
  )
}
