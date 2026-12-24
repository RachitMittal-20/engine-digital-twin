// Whether a CSS media query matches, kept up to date. For the few places where script must agree with a Tailwind
// breakpoint: the twin page frames its camera by whether the panels float over the stage (lg) or stack below it (step 9).
import { useCallback, useSyncExternalStore } from 'react'

/** Tailwind's lg breakpoint. */
export const LG = '(min-width: 64rem)'

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (changed: () => void) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', changed)
      return () => list.removeEventListener('change', changed)
    },
    [query],
  )
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches)
}
