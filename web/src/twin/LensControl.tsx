// Moves the X-ray lens (ADR-0046, ADR-0048). Rendered by EngineModel, which owns the casing material. Nothing here is React
// state: a pointer move costs no render. In this order, the lens follows
//   1. the opening shot, which holds it wide open
//   2. the pointer. Mouse and pen: while over the canvas. Touch: while ONE finger is down; a second one turns the engine
//   3. the part pointed at in the component list or open in the drawer, so the list opens the casing too
//   4. the idle sweep, until the person first moves the pointer (TwinPage decides that)
// and is closed otherwise.
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef, type RefObject } from 'react'
import { Vector3, type Camera } from 'three'
import type { ComponentId } from '../api/types'
import { CENTRE_S } from './engineLayout'
import { partCentre, sweepAt } from './lensRest'
import { LENS_EASE, approach, lensRadius, type Lens } from './lensShader'

/** Seconds for a resting lens to cover two thirds of the way to another part. The pointer is followed at once. */
const GLIDE_EASE = 0.12

export interface LensControlProps {
  lens: Lens
  /** False in the Faded and Cutaway views: the lens closes. */
  enabled: boolean
  /** prefers-reduced-motion: the lens opens, closes and changes place without easing. */
  reduced: boolean
  /** How far the opening shot holds the lens open, 1 to 0 (CameraRig). */
  openingRef: RefObject<number>
  /** The part to rest on while the pointer is elsewhere. */
  rest: ComponentId | null
  /** The part the idle sweep settles on; null when there is no sweep. */
  sweep: ComponentId | null
}

export function LensControl({ lens, enabled, reduced, openingRef, rest, sweep }: LensControlProps) {
  const gl = useThree((s) => s.gl)
  const invalidate = useThree((s) => s.invalidate)
  // OrbitControls captures the pointer on this element, so later moves arrive here and not on the canvas inside it.
  const element = useThree((s) => (s.events.connected as HTMLElement | undefined) ?? s.gl.domElement)
  const pointer = useRef({ x: 0, y: 0, inside: false }) // CSS pixels from the bottom left of the canvas
  const at = useRef({ x: 0, y: 0 }) // where the lens is, in the same pixels
  const share = useRef(0) // 0 closed, 1 fully open
  const sweeping = useRef(0) // seconds

  useEffect(() => {
    const p = pointer.current
    const follow = (e: PointerEvent, inside: boolean) => {
      const box = element.getBoundingClientRect()
      Object.assign(p, { x: e.clientX - box.left, y: box.bottom - e.clientY, inside })
      invalidate() // only matters under reduced motion, where the canvas draws on demand
    }
    const touch = (e: PointerEvent) => e.pointerType === 'touch'
    const on = {
      pointerdown: (e: PointerEvent) => follow(e, !touch(e) || e.isPrimary),
      pointermove: (e: PointerEvent) => { if (!touch(e)) follow(e, true); else if (e.isPrimary) follow(e, p.inside) },
      pointerup: (e: PointerEvent) => { if (touch(e)) follow(e, false) },
      pointercancel: (e: PointerEvent) => follow(e, false),
      pointerleave: (e: PointerEvent) => follow(e, false),
    }
    const entries = Object.entries(on) as [keyof typeof on, (e: PointerEvent) => void][]
    for (const [name, handler] of entries) element.addEventListener(name, handler)
    return () => {
      for (const [name, handler] of entries) element.removeEventListener(name, handler)
      p.inside = false
    }
  }, [element, invalidate])

  useEffect(() => invalidate(), [enabled, rest, invalidate])

  const point = useRef(new Vector3())
  useFrame(({ camera, size }, rawDelta) => {
    const delta = Math.min(rawDelta, 0.1)
    const scale = gl.getPixelRatio()
    // A point on the shaft, in CSS pixels from the bottom left.
    const onScreen = (s: number, eye: Camera) => {
      const c = point.current.set(s - CENTRE_S, 0, 0).project(eye)
      return { x: ((c.x + 1) / 2) * size.width, y: ((c.y + 1) / 2) * size.height }
    }

    if (openingRef.current > 0) {
      share.current = 0
      sweeping.current = 0
      const { x, y } = onScreen(CENTRE_S, camera)
      lens.move(x, y, openingRef.current * Math.hypot(size.width, size.height), scale)
      return
    }

    let goal: { x: number; y: number } | null = null
    if (enabled && pointer.current.inside) {
      goal = pointer.current
      at.current = { x: goal.x, y: goal.y }
    } else if (enabled && (rest || sweep)) {
      goal = onScreen(rest ? partCentre(rest) : sweepAt((sweeping.current += delta), partCentre(sweep!)), camera)
      // A closed lens opens in place; an open one glides.
      const k = reduced || share.current < 0.05 ? 1 : 1 - Math.exp(-delta / GLIDE_EASE)
      at.current = { x: at.current.x + (goal.x - at.current.x) * k, y: at.current.y + (goal.y - at.current.y) * k }
    }
    share.current = reduced ? (goal ? 1 : 0) : approach(share.current, goal ? 1 : 0, delta, LENS_EASE)
    lens.move(at.current.x, at.current.y, share.current * lensRadius(size.height), scale)
  })
  return null
}
