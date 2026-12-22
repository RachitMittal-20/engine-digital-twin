// Entrance of a card: fades in and rises 4px once, when it first mounts, with a small stagger by `index` so a row of
// cards arrives in order. Live updates never replay it. Under prefers-reduced-motion it renders a plain div with no
// motion at all (ADR-0032). The wrapper takes the grid classes (col-span) so the card inside fills it.
// Used by the Overview sections and the Fleet engine cards (step 7).
import { motion, useReducedMotion } from 'framer-motion'
import type { ReactNode } from 'react'

export interface FadeInProps {
  /** Position in a group; each step delays the entrance by 40 ms (capped at 12 steps). */
  index?: number
  className?: string
  children: ReactNode
}

export function FadeIn({ index = 0, className, children }: FadeInProps) {
  const reduced = useReducedMotion() ?? false
  if (reduced) return <div className={className}>{children}</div>
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, delay: Math.min(index, 12) * 0.04, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  )
}
