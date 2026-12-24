// Component health -> glow (ADR-0042). Pure numbers; materials.ts takes the colour from the design tokens and lights the
// metal with it. Every part is bare brushed metal: a Healthy one adds no light at all, a Watch one glows amber, a Critical
// one glows in the critical colour, and stronger the worse it is. The bands are the server's own (70 / 40, ADR-0013) with
// nothing blended across them, so a part glows exactly when its pill is not Healthy, in the colour of that pill.
import type { ComponentRole, EngineStatus } from '../api/types'
import { HEALTHY_MIN, WATCH_MIN } from '../lib/fleetMetrics'

/** Emissive strength at the healthy and at the worst end of each band. Critical always starts above the strongest Watch. */
export const WATCH_GLOW = { from: 0.7, to: 1.1 }
export const CRITICAL_GLOW = { from: 1.6, to: 2.6 }

/** Derived parts glow half as strongly as a root-cause part of the same health: they follow a fault, they are not it (ADR-0015). */
export const DERIVED_SHARE = 0.5

export interface Glow {
  /** Whose status colour the light has. */
  status: EngineStatus
  /** Emissive strength; 0 for a Healthy part. */
  intensity: number
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const between = (range: { from: number; to: number }, t: number) => range.from + (range.to - range.from) * clamp01(t)

export function healthGlow(score: number, role: ComponentRole): Glow {
  const status = componentStatus(score)
  const strength =
    status === 'Healthy' ? 0 : status === 'Watch' ? between(WATCH_GLOW, (HEALTHY_MIN - score) / (HEALTHY_MIN - WATCH_MIN)) : between(CRITICAL_GLOW, (WATCH_MIN - score) / WATCH_MIN)
  return { status, intensity: role === 'Derived' ? strength * DERIVED_SHARE : strength }
}

/** The status word of a component score: the server's bands. Used by the tooltip, the list and the drawer. */
export function componentStatus(score: number): EngineStatus {
  return score >= HEALTHY_MIN ? 'Healthy' : score >= WATCH_MIN ? 'Watch' : 'Critical'
}

/** How a part's role reads next to its health (ADR-0015): a derived part is "affected", never "the cause". */
export function roleText(role: ComponentRole, score: number): string {
  if (role === 'RootCauseCandidate') return 'Root-cause candidate'
  return score < HEALTHY_MIN ? 'Affected (derived)' : 'Derived'
}
