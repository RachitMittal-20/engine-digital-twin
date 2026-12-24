// Whether the twin's opening shot plays, and what the page shows meanwhile (ADR-0047). TwinPage uses it; CameraRig moves
// the camera and reports the phases through `onPhase`.
//   waiting  -> a cover hides the stage until the engine's data is there and a few frames are drawn, 5 s at most
//   playing  -> only the engine and the Skip button
//   settling -> the camera is almost still: title, engine and panels fade in
//   done     -> the person has the camera
// It starts as `done`, so nothing plays, under reduced motion, without WebGL, and once it was seen in this browser session.
import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import { useUiStore } from '../../state/uiStore'
import type { IntroPhase } from '../../twin/intro'
import { hasWebGl } from '../../twin/webgl'

const KEY = 'engine-twin.intro-seen'
/** Longer than this without data or a drawn frame, and the page shows itself as it is. */
const MAX_WAIT_MS = 5_000

// Storage can be blocked and then throws; the variable still keeps it to once per page load.
let seenHere = false
function wasSeen(): boolean {
  try {
    return seenHere || sessionStorage.getItem(KEY) !== null
  } catch {
    return seenHere
  }
}
function markSeen(): void {
  seenHere = true
  try {
    sessionStorage.setItem(KEY, '1')
  } catch {
    // only remembered until the page is reloaded
  }
}

export interface Intro {
  phase: IntroPhase
  onPhase: (phase: IntroPhase) => void
  skip: () => void
  /** The page around the engine is hidden and must not take focus or clicks. */
  hidden: boolean
}

/** `reduced`: prefers-reduced-motion. `impossible`: there is no engine to show (an unknown id in the URL). */
export function useIntro(reduced: boolean, impossible: boolean): Intro {
  const [reached, setReached] = useState<IntroPhase>(() => (reduced || wasSeen() || !hasWebGl() ? 'done' : 'waiting'))
  // Reduced motion switched on while it plays ends it too.
  const phase = reduced || (impossible && reached === 'waiting') ? 'done' : reached
  if (phase === 'done' && reached !== 'done') setReached('done') // stays done when the reason goes away
  const hidden = phase === 'waiting' || phase === 'playing'

  const onPhase = useCallback((next: IntroPhase) => {
    if (next === 'playing') markSeen()
    setReached((now) => (now === 'done' ? now : next)) // a frame already under way cannot undo Skip
  }, [])
  const skip = useCallback(() => {
    markSeen()
    setReached('done')
  }, [])

  useEffect(() => {
    if (phase !== 'waiting') return
    const timer = setTimeout(() => setReached('done'), MAX_WAIT_MS) // not marked as seen: nothing was shown
    return () => clearTimeout(timer)
  }, [phase])

  useEffect(() => {
    if (!hidden) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') skip()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [hidden, skip])

  // The sidebar and the top bar belong to AppShell. Layout effect: they must be gone before the first paint.
  const setImmersive = useUiStore((s) => s.setImmersive)
  useLayoutEffect(() => {
    setImmersive(hidden)
    return () => setImmersive(false) // leaving the page mid-shot
  }, [hidden, setImmersive])

  return { phase, onPhase, skip, hidden }
}
