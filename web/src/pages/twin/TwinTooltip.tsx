// The tooltip beside the pointer over a part of the 3D engine: name, health, status, role and the sensor that explains
// the score. TwinPage moves it by writing --x and --y, so following the pointer costs no React render. Hidden from
// assistive tech: the component list and the drawer say the same.
import type { Ref } from 'react'
import type { ComponentId, ComponentRole, ComponentsInfo, EngineDetail, EngineSnapshot } from '../../api/types'
import { GlassCard } from '../../components/GlassCard'
import { StatusPill } from '../../components/StatusPill'
import { componentName } from '../../lib/fleetMetrics'
import { formatNumber, formatSigned } from '../../lib/format'
import { componentStatus, roleText } from '../../twin/healthGlow'
import { topSensor } from '../../twin/twinData'

export interface TwinTooltipProps {
  ref: Ref<HTMLDivElement>
  id: ComponentId
  engine: EngineSnapshot
  info: ComponentsInfo | null
  role: ComponentRole
  /** Null until this engine's detail has loaded; the sensor line then says so. */
  detail: EngineDetail | null
}

export function TwinTooltip({ ref, id, engine, info, role, detail }: TwinTooltipProps) {
  const score = engine.components[id]
  const top = topSensor(detail?.components.find((c) => c.id === id)?.sensors ?? [])
  return (
    <div ref={ref} aria-hidden className="pointer-events-none absolute left-0 top-0 z-10 w-64" style={{ transform: 'translate(var(--x, -100vw), var(--y, 0))' }}>
      <GlassCard as="div" padding="none" className="flex flex-col gap-1.5 p-3">
        <div className="flex items-center justify-between gap-3">
          <span className="text-body font-semibold text-ink-1">{componentName(info, id)}</span>
          <StatusPill status={componentStatus(score)} size="sm" />
        </div>
        <p className="text-label text-ink-2">
          Health <span className="num text-ink-1">{formatNumber(score, 0)}</span> / 100 · {roleText(role, score)}
        </p>
        <p className="text-caption text-ink-3">
          {top ? (
            <>
              Top sensor <span className="num text-ink-1">{top.symbol}</span>, <span className="num">{formatSigned(top.z, 1)}</span> std from its healthy mean
            </>
          ) : (
            'Reading its sensors'
          )}
        </p>
      </GlassCard>
    </div>
  )
}
