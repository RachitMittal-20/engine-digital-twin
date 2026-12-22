// A live number that counts to its new value (about 450 ms, ease-out) instead of jumping: on first appearance it
// counts up from 0, after that it runs from wherever it is to the next value, so ticks at 20x just retarget it.
// Under prefers-reduced-motion it is a plain number (ADR-0032). Set in the mono face with tabular figures (`num`), so
// the width only changes when the digit count does. Screen readers get the final value once, not every frame.
// The in-between frames are written straight into the DOM node (framer-motion's onUpdate), not into React state:
// React renders once per new value, not 60 times a second per number. With 25 numbers on screen at 20x speed that
// per-frame re-render was a measurable cost (docs/performance.md, step 7).
// Used by KPI figures, the model card and engine cards (step 7).
import { animate, useReducedMotion } from 'framer-motion'
import { useLayoutEffect, useRef } from 'react'
import { cn } from '../lib/cn'

export interface AnimatedNumberProps {
  /** Null shows the format's dash ("–"). */
  value: number | null
  /** Turns the in-between value into text: (v) => formatNumber(v, 1). */
  format: (value: number | null) => string
  /** Seconds. */
  duration?: number
  className?: string
}

export function AnimatedNumber({ value, format, duration = 0.45, className }: AnimatedNumberProps) {
  const reduced = useReducedMotion() ?? false
  const node = useRef<HTMLSpanElement>(null) // the visible (aria-hidden) text; React never renders children into it
  const current = useRef(0) // where the count is now; starts at 0 so the first value counts up
  const formatRef = useRef(format) // latest formatter, so a new function identity does not restart the count

  // Keep the formatter current without making it an animation dependency.
  useLayoutEffect(() => {
    formatRef.current = format
  })

  // Layout effect, so the start value is painted in the same frame as the commit: no flash of an empty span.
  useLayoutEffect(() => {
    const el = node.current
    if (!el) return
    const write = (v: number | null) => {
      el.textContent = formatRef.current(v)
    }
    // Reduced motion or no value: show the value as is, and remember it as the next starting point.
    if (value === null || reduced) {
      current.current = value ?? 0
      write(value)
      return
    }
    write(current.current)
    const controls = animate(current.current, value, {
      duration,
      ease: [0.22, 1, 0.36, 1], // --motion-ease
      onUpdate: (v) => {
        current.current = v
        write(v)
      },
    })
    return () => controls.stop() // a new value stops this count; the next one starts from current.current
  }, [value, reduced, duration])

  return (
    <span className={cn('num', className)}>
      <span ref={node} aria-hidden />
      <span className="sr-only">{format(value)}</span>
    </span>
  )
}
