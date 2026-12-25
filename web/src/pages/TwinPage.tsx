// The 3D digital twin (route "/twin", step 9). One stylised turbofan whose seven parts glow by the live, indicative health of
// the engine named in ?engine=id (ADR-0011, ADR-0042). Layout at lg, everything over one stage; it stacks below lg:
//   Toolbar (engine, its PDF report, casing) top left | Component list left | Drawer of the chosen part right | Status strip bottom
// Data: the SignalR snapshot for health, cycle, RUL and status, tick by tick; the Engine page's REST poll (useEngineData)
// for sensors, anomalies and shaft speeds. The URL is the only record of which engine is shown, so links and Back work.
// The canvas stays mounted while the engine changes: a new WebGL context per engine would be slow and browsers cap them,
// and the camera stays where the person left it. On the first visit of a session an opening shot plays (useIntro, step 10). When the shown engine is serviced the page moves on by itself (ADR-0045).
import { Boxes, MonitorX, SearchX } from 'lucide-react'
import { Component, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { useReducedMotion } from 'framer-motion'
import { useSearchParams } from 'react-router'
import type { ComponentId, ComponentRole, SensorId } from '../api/types'
import { Button } from '../components/Button'
import { EmptyState } from '../components/EmptyState'
import { GlassCard } from '../components/GlassCard'
import { chromeFade } from '../lib/chromeFade'
import { cn } from '../lib/cn'
import { rangeCycles } from '../lib/fleetMetrics'
import { LG, useMediaQuery } from '../lib/useMediaQuery'
import { useFleetStore } from '../state/fleetStore'
import { usePageHeader, useUiStore } from '../state/uiStore'
import type { CasingMode } from '../twin/EngineModel'
import { TwinCanvas } from '../twin/TwinCanvas'
import { COMPONENT_IDS, DRAWER_WIDTH } from '../twin/engineLayout'
import { introPart } from '../twin/intro'
import { lensRadius } from '../twin/lensShader'
import { tooltipPlace } from '../twin/tooltip'
import { parseEngineParam, partButtonId, pickDefaultEngine } from '../twin/twinData'
import { hasWebGl } from '../twin/webgl'
import { DepartedBanner } from './engine/DepartedBanner'
import { useEngineData } from './engine/useEngineData'
import { ComponentDrawer } from './twin/ComponentDrawer'
import { ComponentList } from './twin/ComponentList'
import { LostNotice, type Lost } from './twin/LostNotice'
import { SkipIntro } from './twin/SkipIntro'
import { StatusStrip } from './twin/StatusStrip'
import { TwinToolbar } from './twin/TwinToolbar'
import { TwinTooltip } from './twin/TwinTooltip'
import { useIntro } from './twin/useIntro'

const twinHref = (id: number) => `/twin?engine=${id}`
const NO_SENSORS: SensorId[] = []
const ignore = () => {} // the parts do not answer to the pointer while the opening shot plays
/** From this width the whole toolbar fits beside the open drawer (measured, ADR-0057). */
const ROOMY = '(min-width: 90rem)'
/** How long a serviced engine keeps the stage, with its banner, before the page moves on (ADR-0045). */
const FOLLOW_ON_MS = 4_000
/** How long the page says why it shows another engine than the address asked for (ADR-0045). */
const NOTICE_MS = 4_000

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

  // No engine in the URL, or one that is not in the fleet (an old link): take one with a glowing root-cause part that stays
  // a while (ADR-0045) and write it there, replacing the entry so Back does not come back to the dead address. An engine
  // that left while we watched is not lost: it keeps its final state for a moment (below).
  const isLost = param.kind !== 'none' && engines !== undefined && engine === null
  const fallback = (param.kind === 'none' || isLost) && plan && engines ? pickDefaultEngine(plan, engines) : null
  const [lost, setLost] = useState<Lost | null>(null)
  if (isLost && fallback !== null && lost?.next !== fallback) setLost({ param, next: fallback })
  useEffect(() => {
    if (fallback !== null) show(fallback, true)
  }, [fallback, show])
  const forgetLost = useCallback(() => setLost(null), [])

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

  // range: the sensor charts in the drawer follow it.
  usePageHeader({ title: 'Engine Digital Twin', range: true, subtitle: engine ? `Engine ${engine.id} · stylised model of a simulated turbofan, not a real engine design` : 'Stylised model of a simulated turbofan, not a real engine design' })

  // ---- What the person is looking at ----
  const [hovered, setHovered] = useState<ComponentId | null>(null) // under the pointer in 3D: outline and tooltip
  const [listed, setListed] = useState<ComponentId | null>(null) // hovered or focused in the list: outline, and the lens goes there
  const [selected, setSelected] = useState<ComponentId | null>(null) // open in the drawer
  const reduced = useReducedMotion() ?? false
  const wide = useMediaQuery(LG)
  const roomy = useMediaQuery(ROOMY)

  // The casing opens with the lens, or faded where a moving lens is unwanted or too slow; a choice always wins (ADR-0048).
  const [chosen, setChosen] = useState<CasingMode | null>(null)
  const [slow, setSlow] = useState(false)
  const onSlowMachine = useCallback(() => setSlow(true), [])
  const casing = chosen ?? (reduced || slow ? 'faded' : 'xray')

  // The opening shot (ADR-0047). It needs an engine, and an empty fleet has none.
  const intro = useIntro(reduced, engines?.length === 0)
  const settled = intro.phase === 'done'

  // Until the person first moves the pointer, the lens shows by itself what it is for (ADR-0048).
  const [moved, setMoved] = useState(false)
  useEffect(() => {
    if (!settled || moved) return
    const onMove = (event: globalThis.PointerEvent) => {
      // Browsers also send a move without movement, when the page changes under a resting pointer.
      if (event.type === 'pointerdown' || event.movementX !== 0 || event.movementY !== 0) setMoved(true)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerdown', onMove)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerdown', onMove)
    }
  }, [settled, moved])
  const idle = settled && !moved && engine !== null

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
  // The shot starts at the worse root-cause part, so it waits for the health AND for the roles.
  const start = engine && info ? introPart(engine.components, roles) : null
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
  // A click in 3D: the drawer now says what the tooltip said, and the engine slides away from under the pointer.
  const pickPart = useCallback((part: ComponentId) => {
    setSelected(part)
    setHovered(null)
  }, [])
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
    const { left, top } = tooltipPlace(x, y, box.width - (open && wide ? DRAWER_WIDTH : 0), box.height, casing === 'xray' ? lensRadius(box.height) : 0)
    pointer.current = { '--x': `${left}px`, '--y': `${top}px` }
    for (const [name, value] of Object.entries(pointer.current)) tooltip.current?.style.setProperty(name, value)
  }

  const fade = chromeFade(intro.hidden)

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
          style={{ cursor: !settled ? 'default' : hovered ? 'pointer' : 'grab' }}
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
              rest={listed ?? selected}
              sweep={idle && !reduced ? start : null}
              phase={intro.phase}
              start={start}
              onPhase={intro.onPhase}
              onSlowMachine={onSlowMachine}
              onHover={settled ? setHovered : ignore}
              onSelect={settled ? pickPart : ignore}
            />
          </StageBoundary>
          {engine && hovered && <TwinTooltip ref={tooltip} id={hovered} engine={engine} info={info} role={roles[hovered]} detail={detail} />}
          {/* Until the first good frame. It keeps no pointer events, so the canvas knows where the pointer is. */}
          <div aria-hidden className={cn('pointer-events-none absolute inset-0 bg-(--stage)', intro.phase === 'waiting' ? 'opacity-100' : 'opacity-0 transition-opacity duration-500')} />
          {/* Above the engine, in the middle of the part of the stage that the list leaves free. Below lg at the
              bottom, where the touch hint takes over: the notices need the top. */}
          <p aria-hidden className={cn('pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-pill bg-(--stage-scrim) px-3.5 py-1.5 text-label text-ink-1 ring-1 ring-inset ring-glass-border lg:bottom-auto lg:left-[calc(50%+9rem)] lg:top-24', idle && !open ? 'opacity-100 transition-opacity duration-700' : 'opacity-0 transition-opacity duration-300')}>
            Move over the engine to look inside
          </p>
          {/* At lg below the toolbar's row, which reaches far to the right on a tablet. */}
          {casing === 'xray' && !idle && (
            <p className={cn('pointer-events-none absolute bottom-3 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded-pill bg-(--stage-scrim) px-3 py-1 text-caption text-ink-2 pointer-coarse:block lg:bottom-auto lg:left-auto lg:right-4 lg:top-[6.25rem] lg:translate-x-0', fade)}>
              One finger moves the lens, two turn the engine
            </p>
          )}
        </div>
        {intro.hidden && <SkipIntro onSkip={intro.skip} />}

        {/* Everything a person can use, hidden and inert during the shot. `contents`: the wrapper has no box of its own. */}
        <div className="contents" inert={intro.hidden}>
          {/* Floats over the stage instead of pushing it down: the page would jump twice within four seconds. At lg it sits
              above the status strip, between the list and the drawer; below lg it covers the top of the canvas. */}
          {departure && (
            <DepartedBanner
              departure={departure}
              hrefFor={twinHref}
              next="This is its final state. The view moves on to the next engine in a few seconds."
              className={cn(fade, 'absolute inset-x-6 top-6 lg:bottom-[5.75rem] lg:left-[19.5rem] lg:top-auto', open ? 'lg:right-[27rem]' : 'lg:right-4')}
            />
          )}

          {lost && !departure && (
            <LostNotice
              key={lost.param.kind === 'id' ? lost.param.id : lost.param.raw}
              lost={lost}
              visible={!intro.hidden}
              durationMs={NOTICE_MS}
              onDone={forgetLost}
              className="absolute inset-x-6 top-6 lg:bottom-[5.75rem] lg:left-[19.5rem] lg:right-auto lg:top-auto"
            />
          )}

          <TwinToolbar engines={engines} selected={id} departed={final} onEngine={show} reportFor={engine?.id ?? null} compact={open && wide && !roomy} casing={casing} onCasing={setChosen} className={cn(fade, 'lg:absolute lg:left-4 lg:top-4')} />

          {engine ? (
            <>
              <ComponentList scores={engine.components} info={info} roles={roles} selected={selected} onSelect={setSelected} onPoint={setListed} className={cn(fade, 'lg:absolute lg:left-4 lg:top-[6.25rem] lg:w-68')} />
              <StatusStrip engine={engine} final={final} speeds={speeds} className={cn(fade, 'lg:absolute lg:bottom-4 lg:left-4')} />
            </>
          ) : (
            engines?.length === 0 && (
              <GlassCard as="div" className="lg:absolute lg:left-1/2 lg:top-1/2 lg:-translate-x-1/2 lg:-translate-y-1/2">
                <EmptyState
                  icon={SearchX}
                  title={param.kind === 'id' ? `Engine ${param.id} is not in the fleet` : 'The fleet is empty'}
                  description="The model shows no health because no engine is running. It fills in as soon as one joins."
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
        </div>
      </section>
    </div>
  )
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
