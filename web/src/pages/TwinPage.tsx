// The 3D digital twin (route "/twin", step 9). One stylised turbofan whose seven parts glow by the live, indicative health of
// the engine named in ?engine=id (ADR-0011, ADR-0042). Layout at lg, everything over one stage; it stacks below lg:
//   Toolbar (engine, casing) top left | Component list left | Drawer of the chosen part right | Status strip bottom
// Data: the SignalR snapshot for health, cycle, RUL and status, tick by tick; the Engine page's REST poll (useEngineData)
// for sensors, anomalies and shaft speeds. The URL is the only record of which engine is shown, so links and Back work.
// The canvas stays mounted while the engine changes: a new WebGL context per engine would be slow and browsers cap them,
// and the camera stays where the person left it. When the shown engine is serviced the page moves on by itself (ADR-0045).
import { Boxes, MonitorX, SearchX } from 'lucide-react'
import { Component, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { useReducedMotion } from 'framer-motion'
import { useSearchParams } from 'react-router'
import type { ComponentId, ComponentRole, SensorId } from '../api/types'
import { Button } from '../components/Button'
import { EmptyState } from '../components/EmptyState'
import { GlassCard } from '../components/GlassCard'
import { cn } from '../lib/cn'
import { rangeCycles } from '../lib/fleetMetrics'
import { LG, useMediaQuery } from '../lib/useMediaQuery'
import { useFleetStore } from '../state/fleetStore'
import { usePageHeader, useUiStore } from '../state/uiStore'
import type { CasingMode } from '../twin/EngineModel'
import { TwinCanvas } from '../twin/TwinCanvas'
import { COMPONENT_IDS, DRAWER_WIDTH } from '../twin/engineLayout'
import { parseEngineParam, partButtonId, pickDefaultEngine } from '../twin/twinData'
import { DepartedBanner } from './engine/DepartedBanner'
import { useEngineData } from './engine/useEngineData'
import { ComponentDrawer } from './twin/ComponentDrawer'
import { ComponentList } from './twin/ComponentList'
import { StatusStrip } from './twin/StatusStrip'
import { TwinToolbar } from './twin/TwinToolbar'
import { TwinTooltip } from './twin/TwinTooltip'

const twinHref = (id: number) => `/twin?engine=${id}`
const NO_SENSORS: SensorId[] = []
const TOOLTIP_WIDTH = 256 // w-64 in TwinTooltip
/** How long a serviced engine keeps the stage, with its banner, before the page moves on (ADR-0045). */
const FOLLOW_ON_MS = 4_000

export function TwinPage() {
  const [params, setParams] = useSearchParams()
  const param = parseEngineParam(params.get('engine'))
  const id = param.kind === 'id' ? param.id : null

  const engines = useFleetStore((s) => s.snapshot?.engines)
  const plan = useFleetStore((s) => s.snapshot?.maintenance.items)
  const info = useFleetStore((s) => s.components)
  const departed = useFleetStore((s) => (id === null ? undefined : s.departures[id]))
  const live = engines?.find((e) => e.id === id)
  const departure = live ? undefined : departed // an engine that rotated back in is live again (ADR-0039)
  const engine = live ?? departure?.engine ?? null
  const final = departure !== undefined

  const show = useCallback((next: number, replace = false) => void setParams({ engine: String(next) }, { replace, preventScrollReset: true }), [setParams])

  // No engine in the URL: take an unhealthy one that stays a while (ADR-0045) and write it there, replacing the entry
  // so Back does not come back to "none".
  const fallback = param.kind === 'none' && plan && engines ? pickDefaultEngine(plan, engines) : null
  useEffect(() => {
    if (fallback !== null) show(fallback, true)
  }, [fallback, show])

  // The shown engine was serviced: leave its final state and the banner up for a moment, then move on to the engine the
  // same rule picks from the plan of THAT moment. Keyed by the engine, so ticks do not restart the clock and choosing
  // another engine stops it. Replaces the entry: Back must not land on an engine that has left.
  const servicedId = departure ? id : null
  useEffect(() => {
    if (servicedId === null) return
    const timer = setTimeout(() => {
      const now = useFleetStore.getState().snapshot
      const next = now ? pickDefaultEngine(now.maintenance.items, now.engines) : null
      if (next !== null) show(next, true)
    }, FOLLOW_ON_MS)
    return () => clearTimeout(timer)
  }, [servicedId, show])

  usePageHeader({ title: 'Digital twin', subtitle: engine ? `Engine ${engine.id} · stylised model of a simulated turbofan, not a real engine design` : 'Stylised model of a simulated turbofan, not a real engine design' })

  // ---- What the person is looking at ----
  const [casing, setCasing] = useState<CasingMode>('cutaway')
  const [hovered, setHovered] = useState<ComponentId | null>(null) // under the pointer in 3D: outline and tooltip
  const [listed, setListed] = useState<ComponentId | null>(null) // hovered or focused in the list: outline only
  const [selected, setSelected] = useState<ComponentId | null>(null) // open in the drawer
  const reduced = useReducedMotion() ?? false
  const wide = useMediaQuery(LG)

  // ---- REST data of this engine. An answer for the previous engine is ignored until the new one arrives. ----
  const maxCycles = rangeCycles(useUiStore((s) => s.range))
  const [sensors, setSensors] = useState<SensorId[]>(NO_SENSORS) // the chosen part's, once the detail answer names them
  const data = useEngineData(engine ? engine.id : null, sensors, maxCycles, final)
  const detail = data.detail.data?.id === engine?.id ? data.detail.data : null
  const history = data.history.data?.id === engine?.id ? data.history.data : null
  const baseline = data.baseline.data?.id === engine?.id ? data.baseline.data : null
  const wanted = (selected && detail?.components.find((c) => c.id === selected)?.sensors.map((s) => s.sensor)) || NO_SENSORS
  if (wanted.length > 0 && wanted.join() !== sensors.join()) setSensors(wanted)

  const roles = useMemo(
    () => Object.fromEntries(COMPONENT_IDS.map((c) => [c, info?.components.find((x) => x.id === c)?.role ?? 'Derived'])) as Record<ComponentId, ComponentRole>,
    [info],
  )
  // Rotors turn at the engine's own simulated Nf and Nc. An engine that is not running stands still.
  const running = engine !== null && !final && engine.status !== 'Serviced'
  const nf = running ? detail?.sensors.s8 : undefined
  const nc = running ? detail?.sensors.s9 : undefined
  const speeds = useMemo(() => (nf !== undefined && nc !== undefined ? { lp: nf, hp: nc } : null), [nf, nc])

  // ---- Focus: opening the drawer moves focus into it; closing returns it to the part's button in the list. ----
  const drawer = useRef<HTMLElement>(null)
  const open = selected !== null && engine !== null
  useEffect(() => {
    if (open) drawer.current?.focus({ preventScroll: window.matchMedia(LG).matches })
  }, [open])
  const close = () => {
    if (selected) document.getElementById(partButtonId(selected))?.focus()
    setListed(null) // the returned focus is not an interest in the part
    setSelected(null)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && open) close()
  }

  // The tooltip follows the pointer without a React render per move.
  const tooltip = useRef<HTMLDivElement>(null)
  const pointer = useRef<Record<string, string>>({}) // the last position: a tooltip that mounts between moves starts there
  useLayoutEffect(() => {
    for (const [name, value] of Object.entries(pointer.current)) tooltip.current?.style.setProperty(name, value)
  }, [hovered])
  const follow = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const [x, y] = [event.clientX - box.left, event.clientY - box.top]
    // To the right of the pointer, or to its left where it would leave the stage or cover the drawer.
    const limit = box.width - (open && wide ? DRAWER_WIDTH : 0)
    const left = x + 16 + TOOLTIP_WIDTH > limit ? Math.max(0, x - 16 - TOOLTIP_WIDTH) : x + 16
    pointer.current = { '--x': `${left}px`, '--y': `${Math.min(y + 16, box.height - 150)}px` }
    for (const [name, value] of Object.entries(pointer.current)) tooltip.current?.style.setProperty(name, value)
  }

  return (
    <div className="flex flex-col gap-4">
      <section
        aria-label="3D engine"
        onKeyDown={onKeyDown}
        className="glass-stage relative flex flex-col gap-3 overflow-hidden rounded-card p-3 ring-1 ring-inset ring-glass-border lg:block lg:h-[calc(100dvh-9.5rem)] lg:min-h-[38rem] lg:p-0"
      >
        {/* The canvas. On large screens it fills the stage and everything else floats above it. */}
        <div
          className="relative h-[52dvh] min-h-72 overflow-hidden rounded-inner lg:absolute lg:inset-0 lg:h-full lg:rounded-none"
          style={{ cursor: hovered ? 'pointer' : 'grab' }}
          onPointerMove={follow}
          onPointerLeave={() => setHovered(null)}
        >
          <StageBoundary>
            <TwinCanvas
              scores={engine?.components ?? null}
              roles={roles}
              speeds={speeds}
              casing={casing}
              reduced={reduced}
              outlined={engine ? (hovered ?? listed ?? selected) : null}
              drawerOpen={open}
              wide={wide}
              onHover={setHovered}
              onSelect={setSelected}
            />
          </StageBoundary>
          {engine && hovered && <TwinTooltip ref={tooltip} id={hovered} engine={engine} info={info} role={roles[hovered]} detail={detail} />}
        </div>

        {/* Floats over the stage instead of pushing it down: the page would jump twice within four seconds. At lg it sits
            above the status strip, between the list and the drawer; below lg it covers the top of the canvas. */}
        {departure && (
          <DepartedBanner
            departure={departure}
            hrefFor={twinHref}
            next="This is its final state. The view moves on to the next engine in a few seconds."
            className={cn('absolute inset-x-6 top-6 lg:bottom-[5.75rem] lg:left-[19.5rem] lg:top-auto', open ? 'lg:right-[27rem]' : 'lg:right-4')}
          />
        )}

        <TwinToolbar engines={engines} selected={id} departed={final} onEngine={show} casing={casing} onCasing={setCasing} className="lg:absolute lg:left-4 lg:top-4" />

        {engine ? (
          <>
            <ComponentList scores={engine.components} info={info} roles={roles} selected={selected} onSelect={setSelected} onPoint={setListed} className="lg:absolute lg:left-4 lg:top-[6.25rem] lg:w-68" />
            <StatusStrip engine={engine} final={final} speeds={speeds} className="lg:absolute lg:bottom-4 lg:left-4" />
          </>
        ) : (
          engines && param.kind !== 'none' && (
            <GlassCard as="div" className="lg:absolute lg:left-1/2 lg:top-1/2 lg:-translate-x-1/2 lg:-translate-y-1/2">
              <EmptyState
                icon={SearchX}
                title={param.kind === 'invalid' ? 'That is not an engine number' : `Engine ${id} is not in the fleet`}
                description="The model shows no health because no engine is behind it. Choose a running engine from the list above."
                action={
                  <Button to="/fleet" icon={Boxes}>
                    See the fleet
                  </Button>
                }
              />
            </GlassCard>
          )
        )}

        {open && (
          <ComponentDrawer
            key={engine.id} // another engine: its walk and view start over, the chosen part stays
            ref={drawer}
            id={selected}
            engine={engine}
            role={roles[selected]}
            info={info}
            detail={detail}
            detailError={data.detail.error}
            history={history}
            baseline={baseline}
            maxCycles={maxCycles}
            final={final}
            onSelect={setSelected}
            onClose={close}
            className="lg:absolute lg:bottom-4 lg:right-4 lg:top-4 lg:w-[25rem]"
          />
        )}
      </section>
    </div>
  )
}

// WebGL 2 can be missing (blocked driver, some remote desktops). Checked once, before three.js tries and throws.
let webgl: boolean | undefined
function hasWebGl(): boolean {
  if (webgl === undefined) {
    const context = document.createElement('canvas').getContext('webgl2')
    webgl = context !== null
    context?.getExtension('WEBGL_lose_context')?.loseContext() // give the slot back
  }
  return webgl
}

// Keeps the page usable when the 3D view cannot run: the list, the drawer and the strip are plain HTML and still work.
class StageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override render() {
    if (!this.state.failed && hasWebGl()) return this.props.children
    return (
      <div className="grid h-full place-items-center">
        <EmptyState icon={MonitorX} tone="error" title="The 3D view cannot start" description="This browser or graphics driver does not offer WebGL 2. The component list still shows every part, its health and its sensors." />
      </div>
    )
  }
}
