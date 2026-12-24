// Guided troubleshooting on the Engine page (step 8, ADR-0037) and in the 3D twin's drawer (step 9, `embedded`). The server walks a decision tree for one component
// (GET /api/troubleshoot/{engine}/{component}), answers every step the engine's live sensors can answer and stops at the
// first one only a technician can answer; POST .../answer continues until a recommended action. This panel shows that:
// answered steps with their evidence, the one open step with Yes / No, and the outcome. State is lib/troubleshoot.ts.
// The walk is frozen as of the cycle it started at (the caption says which), and the content is illustrative, not an OEM
// procedure: the server's disclaimer is shown with every session.
// `final` = the engine left the fleet (ADR-0039). An open walk goes on, because the server froze its facts at the start; a
// new one cannot start, so Start and the component choice go away and the panel says why.
// `embedded` = inside a drawer that already is a glass surface and already names the part: no card, no component choice.
// `autoStart` begins the walk at once, for a button elsewhere that says "Start troubleshooting".
import { Activity, Check, Eye, Play, RotateCcw, Search, User, Wrench, X, type LucideIcon } from 'lucide-react'
import { useEffect, useReducer, useRef } from 'react'
import { answerTroubleshooting, startTroubleshooting } from '../../api/client'
import type { ComponentId, ComponentsInfo, TroubleshootOutcome, TroubleshootStep } from '../../api/types'
import { Button } from '../../components/Button'
import { GlassCard } from '../../components/GlassCard'
import { Select, type SelectOption } from '../../components/Select'
import { SectionHeader } from '../../components/SectionHeader'
import { cn } from '../../lib/cn'
import { canAnswer, initialTroubleshoot, troubleshootReducer } from '../../lib/troubleshoot'

const URGENCY: Record<TroubleshootOutcome['urgency'], { icon: LucideIcon; label: string; meaning: string }> = {
  Monitor: { icon: Eye, label: 'Monitor', meaning: 'Keep watching; no action yet' },
  Inspect: { icon: Search, label: 'Inspect', meaning: 'Inspect the part at the next opportunity' },
  Service: { icon: Wrench, label: 'Service', meaning: 'Schedule service for this part' },
}

const FALLBACK_IDS: ComponentId[] = ['Fan', 'Lpc', 'Hpc', 'Combustor', 'Hpt', 'Lpt', 'Nozzle']

export interface TroubleshootPanelProps {
  engineId: number
  component: ComponentId
  onComponentChange: (id: ComponentId) => void
  info: ComponentsInfo | null
  final: boolean
  embedded?: boolean
  autoStart?: boolean
}

export function TroubleshootPanel({ engineId, component, onComponentChange, info, final, embedded = false, autoStart = false }: TroubleshootPanelProps) {
  const [state, dispatch] = useReducer(troubleshootReducer, initialTroubleshoot)
  const runs = useRef(0) // makes every start a new walk, so an answer for an older one is dropped by the reducer

  // A walk belongs to one engine and one component: changing either abandons it. In development StrictMode runs this
  // twice, so an autoStart asks the server twice; the first answer is dropped by its key.
  useEffect(() => {
    dispatch({ type: 'reset' })
    if (autoStart && !final) void start()
    // Only a new engine or part restarts the walk: a new `start` on every render, or the engine leaving, must not.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [engineId, component])

  const options: SelectOption<ComponentId>[] = (info?.components ?? FALLBACK_IDS.map((id) => ({ id, name: id }))).map((c) => ({ value: c.id, label: c.name }))
  const { session } = state

  async function start() {
    const key = `${engineId}:${component}:${++runs.current}`
    dispatch({ type: 'start', key })
    try {
      dispatch({ type: 'started', key, session: await startTroubleshooting(engineId, component) })
    } catch (error) {
      dispatch({ type: 'failed', key, message: error instanceof Error ? error.message : String(error) })
    }
  }

  async function answer(value: 'yes' | 'no') {
    if (!session?.pending) return
    const key = state.key
    dispatch({ type: 'answer', key })
    try {
      dispatch({ type: 'answered', key, session: await answerTroubleshooting(session.sessionId, value, session.pending.nodeId) })
    } catch (error) {
      dispatch({ type: 'failed', key, message: error instanceof Error ? error.message : String(error) })
    }
  }

  const busy = state.phase === 'starting' || state.phase === 'answering'

  const Surface = embedded ? 'div' : GlassCard
  return (
    <Surface className="flex flex-col gap-4">
      <SectionHeader
        title="Guided troubleshooting"
        description={
          final
            ? 'This engine has left the fleet. A walk that was already started can be finished; a new one needs a running engine.'
            : embedded
              ? 'Steps the live sensor data can answer are answered for you; the rest are yours.'
              : 'Pick a component. Steps the live sensor data can answer are answered for you; the rest are yours.'
        }
        actions={
          !final && (
            <>
              {!embedded && <Select label="Component" options={options} value={component} onChange={onComponentChange} />}
              <Button variant="primary" icon={session ? RotateCcw : Play} onClick={() => void start()} disabled={busy}>
                {session ? 'Start again' : 'Start'}
              </Button>
            </>
          )
        }
      />

      {state.phase === 'idle' && (
        <p className="rounded-inner bg-white/4 px-4 py-6 text-center text-label text-ink-2 ring-1 ring-inset ring-white/6">
          {final
            ? 'No walk was in progress when this engine was serviced.'
            : "Nothing started. Choose a component and press Start: the walk is frozen at this engine's current cycle, and its content is illustrative, not an OEM procedure."}
        </p>
      )}
      {state.phase === 'starting' && <p className="text-label text-ink-3" role="status">Reading the sensors and walking the tree…</p>}

      {state.error && (
        <p role="alert" className="rounded-inner bg-critical/14 px-3 py-2 text-label text-critical-ink ring-1 ring-inset ring-critical/30">
          {state.error}
          {session && !final ? ' Start again to get a fresh walk.' : ''}
        </p>
      )}

      {session && (
        <div className="flex flex-col gap-4">
          <p className="text-caption text-ink-3">
            {session.title} · frozen as of cycle <span className="num">{session.asOfCycle}</span> ·{' '}
            <span className="num">{session.autoAnswered}</span> {session.autoAnswered === 1 ? 'step' : 'steps'} answered from sensor data
          </p>

          <ol className="flex flex-col gap-2" aria-label="Answered steps">
            {session.steps.map((step, i) => (
              <StepRow key={step.nodeId} step={step} index={i + 1} />
            ))}
          </ol>

          {session.pending && (
            <div role="group" aria-label="Open step" className="flex flex-col gap-3 rounded-inner bg-glass-raised p-4 ring-1 ring-inset ring-glass-border-strong">
              <p className="text-caption font-medium text-violet-ink">Your answer is needed</p>
              <p className="text-body font-medium text-ink-1" aria-live="polite">{session.pending.check}</p>
              <p className="text-label text-ink-2">Why it matters: {session.pending.why}</p>
              <p className="text-label text-ink-2">If this is the problem: {session.pending.expected}</p>
              <div className="flex gap-2">
                <Button variant="primary" icon={Check} onClick={() => void answer('yes')} disabled={!canAnswer(state)}>
                  Yes
                </Button>
                <Button icon={X} onClick={() => void answer('no')} disabled={!canAnswer(state)}>
                  No
                </Button>
              </div>
            </div>
          )}

          {session.outcome && <Outcome outcome={session.outcome} />}

          <p className="text-caption text-ink-3">{session.disclaimer}</p>
        </div>
      )}
    </Surface>
  )
}

// One answered step: the question, Yes or No, who answered it, the sensor evidence, and the why/expected on demand.
function StepRow({ step, index }: { step: TroubleshootStep; index: number }) {
  const fromData = step.source === 'Data'
  const SourceIcon = fromData ? Activity : User
  return (
    <li className="flex gap-3 rounded-inner bg-white/4 p-3 ring-1 ring-inset ring-white/6">
      <span aria-hidden className="num grid size-6 shrink-0 place-items-center rounded-pill bg-white/8 text-caption text-ink-2">
        {index}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <p className="text-body text-ink-1">{step.check}</p>
          <span className="inline-flex h-6 items-center gap-1 rounded-pill bg-white/6 px-2.5 text-label font-medium text-ink-1 ring-1 ring-inset ring-white/12">
            {step.answer === 'yes' ? <Check aria-hidden className="size-3.5" strokeWidth={2} /> : <X aria-hidden className="size-3.5" strokeWidth={2} />}
            {step.answer === 'yes' ? 'Yes' : 'No'}
          </span>
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-caption text-ink-3">
          <span className="inline-flex items-center gap-1">
            <SourceIcon aria-hidden className="size-3" strokeWidth={2} />
            {fromData ? 'Answered from sensor data' : 'Answered by the technician'}
          </span>
          {step.evidence && <span className="num text-ink-2">{step.evidence}</span>}
        </p>
        <details className="mt-1 text-caption text-ink-3">
          <summary className="w-fit cursor-pointer rounded-control hover:text-ink-1">Why this step</summary>
          <p className="mt-1">Why it matters: {step.why}</p>
          <p>If this is the problem: {step.expected}</p>
        </details>
      </div>
    </li>
  )
}

// The end of the walk: the recommended action and how urgent it is (word + icon).
function Outcome({ outcome }: { outcome: TroubleshootOutcome }) {
  const u = URGENCY[outcome.urgency]
  const Icon = u.icon
  return (
    <div role="status" className={cn('flex flex-col gap-2 rounded-inner p-4 ring-1 ring-inset', 'bg-violet/12 ring-violet/30')}>
      <p className="text-caption font-medium text-violet-ink">Recommended action</p>
      <p className="flex items-center gap-2 text-h3 font-semibold text-ink-1" title={u.meaning}>
        <Icon aria-hidden className="size-5" strokeWidth={1.75} />
        {u.label}
      </p>
      <p className="text-body text-ink-1">{outcome.action}</p>
    </div>
  )
}
