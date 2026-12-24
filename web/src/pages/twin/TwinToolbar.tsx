// Top left of the twin's stage: which engine is shown (every engine in the live fleet, with its status in words) and
// how the casing is drawn: with the X-ray lens, faded, or cut away (ADR-0048). Used by TwinPage, which keeps the engine in
// the URL and the casing in its state.
import type { EngineSnapshot } from '../../api/types'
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
  casing: CasingMode
  onCasing: (mode: CasingMode) => void
  className?: string
}

export function TwinToolbar({ engines, selected, departed, onEngine, casing, onCasing, className }: TwinToolbarProps) {
  const options = (engines ?? []).map((e) => ({ value: String(e.id), label: `Engine ${e.id} · ${STATUS[e.status].label}` }))
  // An engine outside the fleet needs an entry of its own, or the control would show another engine's name.
  if (selected === null || !engines?.some((e) => e.id === selected)) {
    options.unshift({ value: selected === null ? '' : String(selected), label: !engines ? 'Loading the fleet' : selected === null ? 'Choose an engine' : `Engine ${selected} · ${departed ? 'Serviced' : 'not in the fleet'}` })
  }
  return (
    <GlassCard as="div" padding="none" className={cn('flex flex-wrap items-center gap-x-4 gap-y-2 p-3', className)}>
      <Select label="Engine" options={options} value={selected === null ? '' : String(selected)} onChange={(value) => value && onEngine(Number(value))} />
      <SegmentedControl legend="Casing" showLegend options={CASING} value={casing} onChange={onCasing} />
    </GlassCard>
  )
}
