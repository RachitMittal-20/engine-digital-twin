// The live strip at the bottom of the twin's stage: cycle, predicted RUL, health and status from the SignalR snapshot, and
// the simulated shaft speeds that drive the rotors (s8, s9 from the detail poll). Says how much slower the rotors are
// drawn, so nobody reads the animation as real speed (ADR-0044). Used by TwinPage.
import type { ReactNode } from 'react'
import type { EngineSnapshot } from '../../api/types'
import { GlassCard } from '../../components/GlassCard'
import { StatusPill } from '../../components/StatusPill'
import { cn } from '../../lib/cn'
import { formatCycles, formatNumber } from '../../lib/format'
import { SLOWDOWN, type ShaftSpeeds } from '../../twin/engineLayout'
import { FinalStateTag } from '../engine/DepartedBanner'

export interface StatusStripProps {
  engine: EngineSnapshot
  final: boolean
  speeds: ShaftSpeeds | null
  className?: string
}

export function StatusStrip({ engine, final, speeds, className }: StatusStripProps) {
  return (
    <GlassCard as="div" padding="none" className={cn('px-4 py-2.5', className)}>
      <dl className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <Item label="Status">
          <StatusPill status={engine.status} size="sm" withMeaning />
          {final && <FinalStateTag />}
        </Item>
        <Item label="Cycle">
          <span className="num">{engine.cycle}</span>
        </Item>
        <Item label="Predicted RUL">
          <span className="num">{formatCycles(engine.rul, engine.rulAtCap)}</span>
        </Item>
        <Item label="Health">
          <span className="num">{formatNumber(engine.health, 0)}</span>
        </Item>
        <Item label="Fan / core speed" title={`Simulated Nf and Nc. The rotors are drawn ${SLOWDOWN} times slower.`}>
          <span className="num">{speeds ? `${formatNumber(speeds.lp)} / ${formatNumber(speeds.hp)} rpm` : '–'}</span>
          <span className="ml-1.5 text-caption text-ink-3">drawn {SLOWDOWN}× slower</span>
        </Item>
      </dl>
    </GlassCard>
  )
}

function Item({ label, title, children }: { label: string; title?: string; children: ReactNode }) {
  return (
    <div title={title}>
      <dt className="text-caption text-ink-3">{label}</dt>
      <dd className="flex min-h-5 items-center text-label text-ink-1">{children}</dd>
    </div>
  )
}
