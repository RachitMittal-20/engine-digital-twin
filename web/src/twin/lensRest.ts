// Where the X-ray lens is when no pointer moves it (ADR-0048). Pure, checked by lensRest.test.ts; LensControl plays it.
// Positions are distances `s` along the shaft (engineLayout.ts); LensControl projects them onto the screen.
import type { ComponentId } from '../api/types'
import { LAYOUT } from './engineLayout'

/** Seconds of the idle sweep: from the intake to the exhaust, then back to the part it settles on. */
export const SWEEP = { along: 4.5, back: 1.8 }
const FROM = 0.7
const TO = 4.1

const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x))
  return t * t * (3 - 2 * t)
}

/** The middle of a part along the shaft. */
export function partCentre(id: ComponentId): number {
  const s = LAYOUT[id].hit.map((p) => p[0])
  return (Math.min(...s) + Math.max(...s)) / 2
}

/** The idle sweep at `time` seconds: slowly once along the engine, then it settles on `target` and stays. */
export function sweepAt(time: number, target: number): number {
  if (time <= SWEEP.along) return FROM + (TO - FROM) * smooth(time / SWEEP.along)
  return TO + (target - TO) * smooth((time - SWEEP.along) / SWEEP.back)
}
