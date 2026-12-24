// The line that says why another engine is on the stage than the link asked for (ADR-0045). TwinPage has already moved on by
// the default rule; this shows for a few seconds, starting when the page is visible (after the opening shot).
// The server knows engines that left since it started (ADR-0039). Only for those does the text claim a service: any other
// number may never have run.
import { Wrench } from 'lucide-react'
import { useEffect, useState } from 'react'
import { getEngine } from '../../api/client'
import { cn } from '../../lib/cn'
import type { EngineParam } from '../../twin/twinData'

export interface Lost {
  /** What the address asked for. */
  param: Exclude<EngineParam, { kind: 'none' }>
  /** The engine shown instead. */
  next: number
}

export interface LostNoticeProps {
  lost: Lost
  /** False while the page around the engine is hidden: the time does not run yet. */
  visible: boolean
  durationMs: number
  onDone: () => void
  className?: string
}

export function LostNotice({ lost, visible, durationMs, onDone, className }: LostNoticeProps) {
  const { param, next } = lost
  const id = param.kind === 'id' ? param.id : null
  const [known, setKnown] = useState<boolean | null>(id === null ? false : null) // null: not answered yet
  useEffect(() => {
    if (id === null) return
    const abort = new AbortController()
    getEngine(id, abort.signal).then(
      () => setKnown(true),
      () => { if (!abort.signal.aborted) setKnown(false) },
    )
    return () => abort.abort()
  }, [id])

  const shown = visible && known !== null
  useEffect(() => {
    if (!shown) return
    const timer = setTimeout(onDone, durationMs)
    return () => clearTimeout(timer)
  }, [shown, durationMs, onDone])

  if (!shown) return null
  const reason = param.kind === 'invalid' ? `“${param.raw}” is not an engine number` : known ? `Engine ${param.id} has been serviced and left the fleet` : `Engine ${param.id} is not in the fleet`
  return (
    <p role="status" className={cn('z-20 flex items-center gap-3 rounded-card bg-bg-1 px-5 py-3 text-body text-ink-1 shadow-lg ring-1 ring-inset ring-violet/45', className)}>
      <Wrench aria-hidden className="size-5 shrink-0 text-violet-ink" strokeWidth={1.75} />
      <span className="min-w-0 [overflow-wrap:anywhere]">{`${reason}; showing engine ${next}`}</span>
    </p>
  )
}
