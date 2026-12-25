// Top left of the twin's stage: which engine is shown (every engine in the live fleet, with its status in words), its PDF
// report, and how the casing is drawn: with the X-ray lens, faded, or cut away (ADR-0048). Used by TwinPage, which keeps
// the engine in the URL and the casing in its state.
// The report is the Engine page's link (pages/engine/EngineHeader.tsx, ADR-0023), here so that people find it without
// going there (ADR-0057). TwinToolbar.test.ts checks that the two links stay the same.
import { Download } from 'lucide-react'
import { reportTarget, reportUrl } from '../../api/client'
import type { EngineSnapshot } from '../../api/types'
import { Button } from '../../components/Button'
import { GlassCard } from '../../components/GlassCard'
import { SegmentedControl } from '../../components/SegmentedControl'
import { Select } from '../../components/Select'
import { cn } from '../../lib/cn'
import { STATUS } from '../../lib/status'
import type { CasingMode } from '../../twin/EngineModel'

const CASING = [
  { value: 'xray', label: 'X-ray', description: 'A lens follows the pointer and shows the stages behind the casing. On a touch screen: one finger moves it, two turn the engine' },
  { value: 'faded', label: 'Faded', description: 'No lens: the whole casing is see-through' },
  { value: 'cutaway', label: 'Cutaway', description: 'A section of the casing removed, so the stages inside show' },
] as const satisfies readonly { value: CasingMode; label: string; description: string }[]

export interface TwinToolbarProps {
  /** Undefined until the first snapshot. */
  engines: readonly EngineSnapshot[] | undefined
  selected: number | null
  /** The selected engine has left the fleet but is still shown (ADR-0039). */
  departed: boolean
  onEngine: (id: number) => void
  /** The engine on the stage, whose report is offered. Null while there is none, even if the address names one. */
  reportFor: number | null
  /** The drawer leaves little room beside it: the report button shows its icon only and "Casing" loses its visible label. */
  compact: boolean
  casing: CasingMode
  onCasing: (mode: CasingMode) => void
  className?: string
}

export function TwinToolbar({ engines, selected, departed, onEngine, reportFor, compact, casing, onCasing, className }: TwinToolbarProps) {
  const options = (engines ?? []).map((e) => ({ value: String(e.id), label: `Engine ${e.id} · ${STATUS[e.status].label}` }))
  // An engine outside the fleet needs an entry of its own, or the control would show another engine's name.
  if (selected === null || !engines?.some((e) => e.id === selected)) {
    options.unshift({ value: selected === null ? '' : String(selected), label: !engines ? 'Loading the fleet' : selected === null ? 'Choose an engine' : `Engine ${selected} · ${departed ? 'Serviced' : 'not in the fleet'}` })
  }
  return (
    <GlassCard as="div" padding="none" className={cn('flex flex-wrap items-center gap-x-4 gap-y-2 p-3', className)}>
      <Select label="Engine" options={options} value={selected === null ? '' : String(selected)} onChange={(value) => value && onEngine(Number(value))} />
      <ReportButton engineId={reportFor} compact={compact} />
      <SegmentedControl legend="Casing" showLegend={!compact} options={CASING} value={casing} onChange={onCasing} />
    </GlassCard>
  )
}

// Without an engine there is no address to link to, so it is a real disabled button instead of a link.
function ReportButton({ engineId, compact }: { engineId: number | null; compact: boolean }) {
  // Compact keeps the words for screen readers and as a tooltip. The button's own gap goes with the visible text (`!`: cn does not merge classes).
  const look = { icon: Download, variant: 'glass', title: compact ? 'Download report' : undefined, className: compact ? 'gap-0!' : undefined } as const
  const label = <span className={compact ? 'sr-only' : undefined}>Download report</span>
  if (engineId === null) {
    return (
      <Button {...look} disabled>
        {label}
      </Button>
    )
  }
  return (
    <Button {...look} href={reportUrl(engineId)} target={reportTarget} rel="noopener" download>
      {label}
    </Button>
  )
}
