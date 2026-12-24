// The right-hand drawer of the twin (step 9 item 3): one part's health and role, its sensors with sparklines, the anomalies
// active on them, and guided troubleshooting. It holds the same TroubleshootPanel as the Engine page (embedded), which
// stays mounted while the person looks back at the sensors, so a walk is not lost. Not a modal: the engine beside it
// stays usable. TwinPage moves focus in when it opens and back to the part's list button when it closes.
import { ArrowLeft, ArrowUpRight, Stethoscope, X } from 'lucide-react'
import { useState, type Ref } from 'react'
import type { ComponentId, ComponentRole, ComponentsInfo, EngineBaseline, EngineDetail, EngineHistory, EngineSnapshot, SensorDrift } from '../../api/types'
import { Button } from '../../components/Button'
import { GlassCard } from '../../components/GlassCard'
import { SkeletonText } from '../../components/Skeleton'
import { Sparkline } from '../../components/Sparkline'
import { StatusPill } from '../../components/StatusPill'
import { cn } from '../../lib/cn'
import { componentName } from '../../lib/fleetMetrics'
import { formatNumber, formatSigned } from '../../lib/format'
import { formatSensor } from '../../lib/sensorTrend'
import { componentStatus, roleText } from '../../twin/healthGlow'
import { anomaliesOf } from '../../twin/twinData'
import { TroubleshootPanel } from '../engine/TroubleshootPanel'

export interface ComponentDrawerProps {
  ref: Ref<HTMLElement>
  id: ComponentId
  engine: EngineSnapshot
  role: ComponentRole
  info: ComponentsInfo | null
  detail: EngineDetail | null
  detailError: string | null
  history: EngineHistory | null
  baseline: EngineBaseline | null
  /** Cycles in the sparklines: the TopBar's range. */
  maxCycles: number
  /** The engine has left the fleet: last values, and no new walk (ADR-0039). */
  final: boolean
  onSelect: (id: ComponentId) => void
  onClose: () => void
  className?: string
}

export function ComponentDrawer({ ref, id, engine, role, info, detail, detailError, history, baseline, maxCycles, final, onSelect, onClose, className }: ComponentDrawerProps) {
  const [walk, setWalk] = useState<ComponentId | null>(null) // the part a walk was started for
  const [showWalk, setShowWalk] = useState(false)
  const walking = walk === id // choosing another part shows that part; its predecessor's walk is given up
  const score = engine.components[id]
  const component = detail?.components.find((c) => c.id === id)
  const anomalies = anomaliesOf(detail?.activeAnomalies ?? [], id)
  const name = componentName(info, id)
  const label = info?.components.find((c) => c.id === id)?.label ?? id

  const startWalk = () => {
    setWalk(id)
    setShowWalk(true)
  }

  return (
    <GlassCard as="aside" ref={ref} tabIndex={-1} aria-label={`${label}, engine ${engine.id}`} padding="none" className={cn('flex flex-col outline-none', className)}>
      <header className="flex items-start justify-between gap-3 px-5 pb-3 pt-4">
        <div className="min-w-0">
          <h2 className="text-h3 font-semibold text-ink-1">{name}</h2>
          <p className="text-label text-ink-3">
            {label === name ? '' : `${label} · `}engine <span className="num">{engine.id}</span>
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" title="Close (Esc)" className="grid size-8 shrink-0 place-items-center rounded-control text-ink-2 hover:bg-glass-raised hover:text-ink-1">
          <X aria-hidden className="size-4" strokeWidth={2} />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
        {walking && (
          <div hidden={!showWalk}>
            <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={() => setShowWalk(false)} className="-ml-3 mb-3">
              Back to sensors
            </Button>
            <TroubleshootPanel engineId={engine.id} component={id} onComponentChange={onSelect} info={info} final={final} embedded autoStart />
          </div>
        )}

        <div hidden={walking && showWalk}>
          <div className="flex flex-col gap-5">
            <div>
              <p className="flex flex-wrap items-center gap-3">
                <span className="num text-figure text-ink-1">{formatNumber(score, 0)}</span>
                <span className="text-label text-ink-3">/ 100</span>
                <StatusPill status={componentStatus(score)} />
                <span className="text-label text-ink-2">{roleText(role, score)}</span>
              </p>
              {role === 'Derived' && <p className="mt-1 text-caption text-ink-3">This part does not degrade in the source data. Its sensors move when the fan or the HPC wears.</p>}
              <p className="mt-1 text-caption text-ink-3">{info?.disclaimer ?? 'Indicative only: component health is inferred from where each sensor sits in the gas path.'}</p>
            </div>

            {/* Starting needs a running engine; a walk already started can be reopened after it left. */}
            {(!final || walking) && (
              <Button variant="primary" icon={Stethoscope} onClick={walking ? () => setShowWalk(true) : startWalk}>
                {walking ? 'Continue troubleshooting' : 'Start troubleshooting'}
              </Button>
            )}

            <section aria-labelledby="twin-sensors">
              <h3 id="twin-sensors" className="mb-2 text-label font-semibold text-ink-1">
                Sensors, last {maxCycles} cycles at most
              </h3>
              {component ? (
                <ul className="flex flex-col gap-2">
                  {component.sensors.map((s) => (
                    <SensorRow key={s.sensor} drift={s} engine={history} baseline={baseline} />
                  ))}
                </ul>
              ) : detailError ? (
                <p role="alert" className="text-label text-critical-ink">{detailError}. It is requested again within 2 s.</p>
              ) : (
                <SkeletonText lines={4} />
              )}
            </section>

            <section aria-labelledby="twin-anomalies">
              <h3 id="twin-anomalies" className="mb-2 text-label font-semibold text-ink-1">
                Active anomalies
              </h3>
              {anomalies.length > 0 ? (
                <ul className="flex flex-col gap-1.5">
                  {anomalies.map((a) => (
                    <li key={a.sensor} className="flex items-baseline justify-between gap-3 rounded-inner bg-critical/14 px-3 py-2 text-label text-critical-ink ring-1 ring-inset ring-critical/30">
                      <span>
                        <span className="num font-semibold">{a.symbol}</span> since cycle <span className="num">{a.firstCycle}</span>
                      </span>
                      <span>
                        z <span className="num">{formatSigned(a.z, 1)}</span> when raised
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-label text-ink-3">{detail ? 'None on the sensors linked to this part.' : 'Loading'}</p>
              )}
            </section>

            <Button to={`/engines/${engine.id}`} icon={ArrowUpRight}>
              Open the engine page
            </Button>
          </div>
        </div>
      </div>
    </GlassCard>
  )
}

// One sensor: symbol and meaning, sparkline, latest value and its distance from the healthy mean. On a phone the meaning
// gets a line of its own (`contents` lets the row place both texts), because beside the sparkline long words do not fit.
function SensorRow({ drift, engine, baseline }: { drift: SensorDrift; engine: EngineHistory | null; baseline: EngineBaseline | null }) {
  const values = engine?.sensors[drift.sensor] ?? []
  const about = baseline?.sensors.find((b) => b.sensor === drift.sensor)
  const last = values.at(-1)
  return (
    <li className="grid grid-cols-[1fr_auto_4.75rem] items-center gap-3 rounded-inner max-sm:grid-cols-[1fr_auto_3.5rem] max-sm:gap-2 bg-white/4 px-3 py-2 ring-1 ring-inset ring-white/6">
      <span className="min-w-0 max-sm:contents">
        <span className="num block text-label font-semibold text-ink-1">{drift.symbol}</span>
        <span className="block text-caption leading-tight text-ink-3 max-sm:order-last max-sm:col-span-3">{about?.description ?? drift.sensor}</span>
      </span>
      <Sparkline values={values} width={88} height={30} />
      <span className="text-right">
        <span className="num block text-label text-ink-1">{last === undefined ? '–' : formatSensor(last)}</span>
        <span className="num block text-caption text-ink-3">z {formatSigned(drift.z, 1)}</span>
      </span>
    </li>
  )
}
