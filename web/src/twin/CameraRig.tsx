// The camera of the twin (inside TwinCanvas). Two jobs, never at the same time:
//   the opening shot  : phases waiting, playing and settling; puts the camera on the path of intro.ts (ADR-0047)
//   framing           : phase done; keeps the engine in the free part of the stage, and OrbitControls has the camera
// Both end at the same pose, so nothing jumps when the shot is over.
import { useFrame, useThree } from '@react-three/fiber'
import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react'
import { Vector3, type PerspectiveCamera } from 'three'
import { DRAWER_WIDTH, LIST_WIDTH } from './engineLayout'
import { HOME_FOV, INTRO_HOLD, INTRO_SECONDS, SETTLE_AT, START, homePose, introLens, introPose, introProgress, type IntroPart, type IntroPhase, type Pose } from './intro'

export const MAX_DISTANCE = 13
/** With the drawer open the engine is drawn smaller, so it fits between the list and the drawer. */
const DRAWER_ZOOM = 0.8
/** Width the engine needs in the picture, in model units: its length plus a margin. */
const ENGINE_SPAN = 6.4
/** Never closer than this at the start, so the nacelle clears the toolbar and the strip. */
const MIN_FIT = 7.3
/** Frames drawn behind the cover before the shot starts: the first ones compile shaders and are slow. */
const WARM_UP = 5

export interface CameraRigProps {
  drawerOpen: boolean
  wide: boolean
  reduced: boolean
  phase: IntroPhase
  /** Where the shot starts; null while the engine's health is not known. */
  start: IntroPart | null
  /** Written here every frame, read by LensControl: how far the shot holds the lens open. */
  openingRef: RefObject<number>
  onPhase: (phase: IntroPhase) => void
}

export function CameraRig({ drawerOpen, wide, reduced, phase, start, openingRef, onPhase }: CameraRigProps) {
  const get = useThree((s) => s.get)
  const { width, height } = useThree((s) => s.size)
  const invalidate = useThree((s) => s.invalidate)
  const done = phase === 'done'

  // Distance at which the engine fits the free width of the stage.
  const free = wide ? width - LIST_WIDTH : width
  const visible = 2 * Math.tan((HOME_FOV * Math.PI) / 360) // height of the picture at distance 1
  const distance = Math.min(MAX_DISTANCE, Math.max(MIN_FIT, (ENGINE_SPAN * height) / (free * visible)))

  // The sideways shift uses the camera's view offset, not its position, so the orbit still turns round the engine's centre.
  const shift = wide ? ((drawerOpen ? DRAWER_WIDTH : 0) - LIST_WIDTH) / 2 : 0
  const zoom = wide && drawerOpen ? DRAWER_ZOOM : 1
  const shown = useRef<{ shift: number; zoom: number } | null>(null)
  const frame = useCallback(
    (next: { shift: number; zoom: number }) => {
      shown.current = next
      const camera = get().camera as PerspectiveCamera
      camera.zoom = next.zoom
      camera.setViewOffset(width, height, next.shift, 0, width, height) // also updates the projection
    },
    [get, width, height],
  )

  const place = useCallback(
    (pose: Pose) => {
      const camera = get().camera as PerspectiveCamera
      camera.position.copy(pose.focus).addScaledVector(pose.dir, pose.distance)
      camera.fov = pose.fov
      camera.near = pose.near
      camera.lookAt(pose.focus)
    },
    [get],
  )

  // ---- The opening shot ----
  const clock = useRef(0)
  const drawn = useRef(0)
  const from = useRef<Pose | null>(null) // fixed when the shot starts: health may change while it plays
  const told = useRef<IntroPhase>(phase)
  useFrame((_, rawDelta) => {
    if (done) return
    if (phase === 'waiting') {
      if (!start) return
      from.current = START[start]
    }
    if (!from.current) return
    // A compile hitch or a hidden tab must not swallow part of the shot.
    if (phase !== 'waiting') clock.current += Math.min(rawDelta, 0.05)
    const t = Math.max(0, clock.current - INTRO_HOLD) / INTRO_SECONDS
    place(introPose(from.current, homePose(distance), t))
    frame({ shift: shift * introProgress(t), zoom: 1 })
    openingRef.current = introLens(t)
    const tell = (next: IntroPhase) => {
      if (told.current === next) return
      told.current = next
      onPhase(next)
    }
    if (phase === 'waiting') {
      if (++drawn.current >= WARM_UP) tell('playing')
    } else if (t >= 1) tell('done')
    else if (t >= SETTLE_AT) tell('settling')
  })

  // ---- Framing ----
  // The home pose once, when the shot is over, skipped or never played; after that the direction is the person's.
  const home = useRef(false)
  useLayoutEffect(() => {
    if (!done) return
    const camera = get().camera as PerspectiveCamera
    if (!home.current) {
      home.current = true
      openingRef.current = 0
      place(homePose(distance))
      shown.current = null
    }
    camera.position.setLength(distance) // a new stage size: the engine fits again
    camera.lookAt(ORIGIN)
    invalidate()
  }, [done, distance, get, place, openingRef, invalidate])

  // At once on the first frame, after a resize and under reduced motion; otherwise it slides (useFrame).
  useLayoutEffect(() => {
    if (!done) return
    frame(reduced || shown.current === null ? { shift, zoom } : shown.current)
    invalidate()
  }, [done, frame, shift, zoom, reduced, invalidate])

  useFrame((_, delta) => {
    const now = shown.current
    if (!done || !now || (now.shift === shift && now.zoom === zoom)) return
    const ease = 1 - Math.exp(-Math.min(delta, 0.1) / 0.12)
    const near = Math.abs(now.shift - shift) < 0.5 && Math.abs(now.zoom - zoom) < 0.002
    frame(near ? { shift, zoom } : { shift: now.shift + (shift - now.shift) * ease, zoom: now.zoom + (zoom - now.zoom) * ease })
  })
  return null
}

const ORIGIN = new Vector3()
