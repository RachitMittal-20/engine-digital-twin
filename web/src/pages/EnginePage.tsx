// The Engine page (route "/engines/:id", step 8). Layout (12 columns at xl; stacks below):
//   Header: id, status, health ring, RUL, service date, report and 3D twin actions (12)
//   RUL over cycles (8)            | Component health bars (4)
//   Sensor trends of the selected component, small multiples (12)
//   Guided troubleshooting (12)
// Live numbers come from the SignalR snapshot and its plan (ADR-0034). Charts use one polled REST history (ADR-0035).
// Choosing a component in the bars switches the sensor charts and preselects the troubleshooting component.
// An engine can be serviced out of the fleet while its page is open (ADR-0021). The page then stays (ADR-0039): a banner
// names the replacement, the cards freeze and are tagged "Final state", and a walk in progress can be finished. An engine
// that left before the page was loaded is asked for over REST and shown the same way (ADR-0050). Skeletons until the
// first snapshot (ADR-0032) or that answer; "not in the fleet" only for an id the API does not know (lib/engineLookup).
import { Boxes, SearchX, ServerOff } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { useParams } from 'react-router'
import { ApiError, getEngine } from '../api/client'
import type { ComponentId, EngineSnapshot, SensorId } from '../api/types'
import { Button } from '../components/Button'
import { EmptyState } from '../components/EmptyState'
import { FadeIn } from '../components/FadeIn'
import { GlassCard } from '../components/GlassCard'
import { ChartCardSkeleton, Skeleton } from '../components/Skeleton'
import { lookUpEngine, type EngineAnswer } from '../lib/engineLookup'
import { componentName, rangeCycles, worstRootCause } from '../lib/fleetMetrics'
import { formatCycles } from '../lib/format'
import { usePolled } from '../lib/usePolled'
import type { Departure } from '../state/departures'
import { selectPlan, useFleetStore } from '../state/fleetStore'
import { useUiStore, usePageHeader } from '../state/uiStore'
import { ComponentBars } from './engine/ComponentBars'
import { DepartedBanner } from './engine/DepartedBanner'
import { EngineHeader } from './engine/EngineHeader'
import { RulChart } from './engine/RulChart'
import { SensorTrends } from './engine/SensorTrends'
import { TroubleshootPanel } from './engine/TroubleshootPanel'
import { DATA_REFRESH_MS, useEngineData } from './engine/useEngineData'

export function EnginePage() {
  const { id: raw } = useParams()
  // Keyed by the address: what was asked about one id is never shown for the next.
  return <EngineRoute key={raw} raw={raw} />
}

function EngineRoute({ raw }: { raw: string | undefined }) {
  const id = Number(raw)
  const valid = Number.isInteger(id) && id > 0
  const ready = useFleetStore((s) => s.snapshot !== null)
  const live = useFleetStore((s) => s.snapshot?.engines.find((e) => e.id === id))
  const departed = useFleetStore((s) => s.departures[id])

  // Ask the API only about an id this page knows nothing about, and stop once it has given a final state.
  const unknown = valid && ready && !live && !departed
  const [answeredFinal, setAnsweredFinal] = useState(false)
  const ask = useCallback(
    (signal: AbortSignal): Promise<EngineAnswer> =>
      getEngine(id, signal).then(
        (detail) => ({ id, detail }),
        (error: unknown) => {
          if (error instanceof ApiError && error.status === 404) return { id, detail: null }
          throw error
        },
      ),
    [id],
  )
  const asked = usePolled(unknown ? ask : null, DATA_REFRESH_MS, answeredFinal)
  if (!answeredFinal && asked.data && asked.data.detail?.inFleet !== true) setAnsweredFinal(true)

  const found = lookUpEngine({ id, ready, live, departed, answer: asked.data })
  const engine = found.kind === 'found' ? found.engine : undefined
  const departure = found.kind === 'found' ? found.departure : undefined

  usePageHeader({
    title: `Engine ${raw ?? ''}`.trim(),
    subtitle: engine
      ? `${departure ? 'Final state · cycle' : 'Cycle'} ${engine.cycle} of ${engine.totalCycles} · predicted RUL ${formatCycles(engine.rul, engine.rulAtCap)}`
      : undefined,
    range: valid && found.kind !== 'absent', // the RUL and sensor charts follow it; an unknown engine has none
  })

  if (!valid) return <NotInFleet title="That is not an engine number" description={`"${raw}" is not an engine id. Engines are numbered from 1.`} />
  if (found.kind === 'absent') {
    return <NotInFleet title={`Engine ${id} is not in the fleet`} description="No engine with this id has been in the fleet since the server started. Engines rotate in and out as they are serviced; the Fleet page lists the ones running now." />
  }
  if (!engine) {
    if (!asked.error) return <EngineSkeleton />
    return (
      <GlassCard padding="lg">
        <EmptyState icon={ServerOff} tone="error" title={`Engine ${id} could not be looked up`} description={`${asked.error}. It is asked for again every 2 s.`} />
      </GlassCard>
    )
  }
  // `key` resets the page state (selected component, polled data, walk) when the id in the URL changes. It is the same
  // element before and after a departure, so an open walk survives it.
  return <EngineView key={id} engine={engine} departure={departure} />
}

function NotInFleet({ title, description }: { title: string; description: string }) {
  return (
    <GlassCard padding="lg">
      <EmptyState
        icon={SearchX}
        title={title}
        description={description}
        action={
          <Button to="/fleet" icon={Boxes} variant="primary">
            Back to the fleet
          </Button>
        }
      />
    </GlassCard>
  )
}

// `engine` is the live engine, or the last-known one when `departure` is set.
function EngineView({ engine, departure }: { engine: EngineSnapshot; departure: Departure | undefined }) {
  const { id } = engine
  const final = departure !== undefined
  const info = useFleetStore((s) => s.components)
  const plan = useFleetStore(selectPlan)
  const range = useUiStore((s) => s.range)
  const maxCycles = rangeCycles(range)

  // The first selection is the worst root cause at load time, then it stays where the user put it, not where the data moves.
  const [selected, setSelected] = useState<ComponentId | null>(null)
  const worst = worstRootCause(engine.components, info)
  if (selected === null && worst) setSelected(worst.id)
  const component: ComponentId = selected ?? worst?.id ?? 'Hpc'

  // The troubleshooting component follows the selection while the engine is live. Once it has left, a new walk cannot
  // start, so the panel keeps its component: browsing the other parts' charts must not throw away the open walk.
  const [walkComponent, setWalkComponent] = useState<ComponentId>(component)
  if (!final && walkComponent !== component) setWalkComponent(component)

  // Which sensors the charts need: the component's, from the detail poll (empty until it first answers).
  const [sensors, setSensors] = useState<SensorId[]>([])
  const { detail, history, baseline } = useEngineData(id, sensors, maxCycles, final)
  const members = useMemo(() => detail.data?.components.find((c) => c.id === component)?.sensors ?? [], [detail.data, component])
  const memberKey = members.map((m) => m.sensor).join(',')
  if (memberKey !== sensors.join(',')) setSensors(members.map((m) => m.sensor))

  const planLine = departure ? departure.plan : (plan?.items.find((i) => i.engineId === id) ?? null)
  // The history answer is for the sensors it was asked for; show charts only for sensors it contains (sensorTrend checks).
  return (
    <div className="flex flex-col gap-4 lg:gap-6">
      {departure && <DepartedBanner departure={departure} />}
      <div className="grid grid-cols-12 gap-4 lg:gap-6">
        <FadeIn index={0} className="col-span-12">
          <EngineHeader engine={engine} plan={planLine} final={final} />
        </FadeIn>
        <FadeIn index={1} className="col-span-12 xl:col-span-8">
          <RulChart history={history.data} error={history.error} margin={plan?.safetyMarginCycles ?? null} final={final} />
        </FadeIn>
        <FadeIn index={2} className="col-span-12 xl:col-span-4">
          <ComponentBars scores={engine.components} info={info} selected={component} onSelect={setSelected} final={final} />
        </FadeIn>
        <FadeIn index={3} className="col-span-12">
          <SensorTrends
            componentName={componentName(info, component)}
            sensors={members}
            history={history.data}
            baseline={baseline.data}
            baselineError={baseline.error}
            maxCycles={maxCycles}
            final={final}
          />
        </FadeIn>
        <FadeIn index={4} className="col-span-12">
          <TroubleshootPanel engineId={id} component={walkComponent} onComponentChange={setSelected} info={info} final={final} />
        </FadeIn>
      </div>
    </div>
  )
}

function EngineSkeleton() {
  return (
    <div className="grid grid-cols-12 gap-4 lg:gap-6">
      <Skeleton className="col-span-12 h-32 rounded-card" />
      <ChartCardSkeleton height={300} className="col-span-12 xl:col-span-8" />
      <ChartCardSkeleton height={300} className="col-span-12 xl:col-span-4" />
      <ChartCardSkeleton height={176} className="col-span-12" />
    </div>
  )
}
