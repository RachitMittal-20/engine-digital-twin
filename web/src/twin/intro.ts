// The pull-back reveal as numbers (ADR-0047): where the opening shot starts, and the camera at every moment of it. Pure,
// so intro.test.ts can check it; CameraRig.tsx plays it and pages/twin/useIntro.ts decides whether it plays at all.
// World axes: the shaft is X with the intake at -X, Y is up, Z points to the default camera. x = s - CENTRE_S.
import { Vector3 } from 'three'
import type { ComponentId, ComponentRole } from '../api/types'
import { HEALTHY_MIN } from '../lib/fleetMetrics'
import { CENTRE_S, COMPONENT_IDS } from './engineLayout'

/** The two parts with an opening shot: the root-cause candidates of FD003 (ADR-0015). */
export type IntroPart = 'Fan' | 'Hpc'

/** waiting: data or shaders not ready, a cover hides the stage. settling: still moving, the page fades in. */
export type IntroPhase = 'waiting' | 'playing' | 'settling' | 'done'

/** Seconds the first picture stands still while the cover fades, and seconds of the pull-back itself. */
export const INTRO_HOLD = 0.6
export const INTRO_SECONDS = 3.5
/** Share of the pull-back after which the page fades in: the camera has covered 98% of its way (test). */
export const SETTLE_AT = 0.73

/**
 * The part the camera starts at: the root-cause candidate with the lower health, so the first picture is of glowing
 * blades. The HPC when both are Healthy (nothing glows), on a tie, and when no role is known.
 */
export function introPart(scores: Record<ComponentId, number>, roles: Record<ComponentId, ComponentRole>): IntroPart {
  const fan = roles.Fan === 'RootCauseCandidate' ? scores.Fan : Infinity
  const hpc = roles.Hpc === 'RootCauseCandidate' ? scores.Hpc : Infinity
  return fan < HEALTHY_MIN && fan < hpc ? 'Fan' : 'Hpc'
}

/** A camera that looks at `focus` from `distance` away, in the direction `dir` (unit length) as seen from the focus. */
export interface Pose {
  focus: Vector3
  dir: Vector3
  distance: number
  fov: number
  near: number
}

/** The default view: from the front left, a little above. Also the first camera when no intro plays. */
export const HOME_DIR = new Vector3(-3.1, 2.1, 5.4).normalize()
export const HOME_FOV = 34
export const HOME_NEAR = 0.5
export const homePose = (distance: number): Pose => ({ focus: new Vector3(), dir: HOME_DIR.clone(), distance, fov: HOME_FOV, near: HOME_NEAR })

const point = (s: number, y: number, z: number) => new Vector3(s - CENTRE_S, y, z)

/**
 * Where the shot starts. Both look along the shaft towards the exhaust, off its centre, at blade roots, where the light is.
 *   Hpc : from inside the compressor at its first row. The near plane lies on the front face of its drum and cuts away the LPC
 *         stages and the shaft between it and the eye, which would otherwise fill the picture. The view is exactly along the
 *         shaft: at the slightest angle the plane would slice the shaft open.
 *   Fan : from inside the intake duct, in front of the blades. Nothing is in the way, so the near plane is close.
 */
export const START: Record<IntroPart, Pose> = {
  Hpc: { focus: point(1.7, 0.24, 0.32), dir: new Vector3(-1, 0, 0), distance: 0.8, fov: 52, near: 0.777 },
  Fan: { focus: point(0.8, 0.3, 0.42), dir: new Vector3(-1, 0.16, 0.34).normalize(), distance: 0.95, fov: 52, near: 0.05 },
}

const easeOut = (t: number) => 1 - (1 - t) ** 3
const clamp01 = (t: number) => Math.min(1, Math.max(0, t))
const mix = (a: number, b: number, k: number) => a + (b - a) * k

/** How much of the way is covered at time share t: a cubic ease-out, fast at first and then settling. */
export const introProgress = (t: number): number => easeOut(clamp01(t))

/**
 * The camera at time share t (0 to 1). The distance grows by equal FACTORS and not by equal steps: from 0.8 to 8 units, equal
 * steps would throw the close-up away in the first frames. The direction swings along an arc round the moving focus.
 */
export function introPose(from: Pose, to: Pose, t: number): Pose {
  const k = introProgress(t)
  const angle = from.dir.angleTo(to.dir)
  const axis = new Vector3().crossVectors(from.dir, to.dir).normalize()
  return {
    focus: from.focus.clone().lerp(to.focus, k),
    dir: from.dir.clone().applyAxisAngle(axis, angle * k),
    distance: Math.exp(mix(Math.log(from.distance), Math.log(to.distance), k)),
    fov: mix(from.fov, to.fov, k),
    near: mix(from.near, to.near, k),
  }
}

/**
 * The X-ray lens during the shot: 1 covers the whole stage, 0 is closed. Wide open while the camera passes through the
 * casing, or the picture would be bare metal; then it closes and the casing forms round the engine.
 */
export function introLens(t: number): number {
  const x = clamp01((t - 0.12) / (0.8 - 0.12))
  return 1 - x * x * (3 - 2 * x)
}

/** Every part has a role; the page builds this map from components.json and falls back to Derived. */
export const NO_ROLES = Object.fromEntries(COMPONENT_IDS.map((id) => [id, 'Derived'])) as Record<ComponentId, ComponentRole>
