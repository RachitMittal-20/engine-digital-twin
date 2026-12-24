// The WebGL stage of the twin page: camera, light, orbit controls, post-processing and the frame policy, with
// EngineModel inside. Everything a person reads (tooltip, list, drawer) is ordinary HTML in pages/twin/, not in here.
// Budget and measurements: ADR-0043 and docs/performance.md. No asset is downloaded: the environment is drawn from
// Lightformers, because drei's presets fetch HDR files and the packaged demo must run offline (ADR-0001).
import { Environment, Lightformer, OrbitControls, PerformanceMonitor } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Bloom, EffectComposer, Outline, ToneMapping } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Color, type Mesh, type PerspectiveCamera } from 'three'
import type { ComponentId } from '../api/types'
import { cssVar } from '../lib/cssVar'
import { EngineModel, type EngineModelProps } from './EngineModel'
import { DRAWER_WIDTH, LIST_WIDTH } from './engineLayout'
import { onSlow, startResolution } from './resolution'

const PerfOverlay = import.meta.env.DEV ? lazy(() => import('./PerfOverlay')) : null

export interface TwinCanvasProps extends Omit<EngineModelProps, 'onMeshes'> {
  /** The part to outline: hovered, focused in the list, or open in the drawer. */
  outlined: ComponentId | null
  /** The drawer covers the right of the stage: the engine moves over to stay in view. */
  drawerOpen: boolean
  /** The panels float over the stage (lg) instead of stacking below it. */
  wide: boolean
}

const NOTHING: Mesh[] = []
const MAX_DISTANCE = 13

/** With the drawer open the engine is drawn smaller, so it fits between the list and the drawer. */
const DRAWER_ZOOM = 0.8
/** Width the engine needs in the picture, in model units: its length plus a margin. */
const ENGINE_SPAN = 6.4
/** Never closer than this at the start, so the nacelle clears the toolbar and the strip. */
const MIN_FIT = 7.3

// The backdrop has to come out of the tone mapper as the --stage token. The neutral curve only lowers dark colours: it takes
// (x - 6.25 x^2) off every channel, x being the smallest one. This is that step backwards.
function beforeNeutral(token: string): Color {
  const c = new Color(token)
  const low = Math.min(c.r, c.g, c.b)
  const x = Math.sqrt(low / 6.25)
  return c.setRGB(c.r - low + x, c.g - low + x, c.b - low + x)
}

const mean = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / values.length

// True while the browser tab is hidden. requestAnimationFrame already stops then; this also stops the loop explicitly.
function useHidden(): boolean {
  const [hidden, setHidden] = useState(() => document.hidden)
  useEffect(() => {
    const update = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  return hidden
}

export function TwinCanvas({ outlined, drawerOpen, wide, ...model }: TwinCanvasProps) {
  const { reduced, roles } = model
  const hidden = useHidden()
  // Pixel ratio within [1, 2]. PerformanceMonitor below reports a frame rate that stays low; resolution.ts decides.
  const [{ dpr }, setResolution] = useState(() => startResolution(window.devicePixelRatio))
  const [meshes, setMeshes] = useState<Record<ComponentId, Mesh[]> | null>(null)
  // Two outline colours, so the role shows without reading (ADR-0015): white for a root-cause candidate, violet for derived.
  const edge = outlined && roles[outlined] === 'RootCauseCandidate' ? cssVar('--ink-1', '#f5f3fb') : cssVar('--accent-violet', '#9d7cff')

  return (
    <Canvas
      dpr={dpr}
      frameloop={hidden ? 'never' : reduced ? 'demand' : 'always'}
      camera={{ position: [-3.1, 2.1, 5.4], fov: 34, near: 0.5, far: 40 }}
      gl={{ antialias: false, stencil: false, powerPreference: 'high-performance' }} // the composer does the antialiasing
      aria-hidden // the component list says the same in words
      onPointerMissed={() => model.onHover(null)}
    >
      <color attach="background" args={[beforeNeutral(cssVar('--stage', '#0c0a14'))]} />
      <directionalLight position={[-3, 6, 5]} intensity={1.1} />
      {/* Studio light for the metal: soft boxes above and in front, a strip at each end and a weak fill from below. All
          close to white, because bare metal shows the colour of its surroundings and only health may colour the engine
          (ADR-0042); the strip behind has a trace of teal. Drawn once. */}
      <Environment resolution={128} frames={1} environmentIntensity={0.9}>
        <Lightformer form="rect" intensity={3} position={[0, 5, 2]} rotation-x={Math.PI / 2} scale={[9, 3, 1]} />
        <Lightformer form="rect" intensity={1.7} position={[0, 1, 7]} scale={[8, 1.2, 1]} />
        <Lightformer form="rect" color="#e6e6f2" intensity={2} position={[-7, 1, 0]} rotation-y={Math.PI / 2} scale={[5, 3, 1]} />
        <Lightformer form="rect" color="#c4e2e6" intensity={1.5} position={[7, 0, -1]} rotation-y={-Math.PI / 2} scale={[5, 3, 1]} />
        <Lightformer form="rect" color="#d5d8e4" intensity={0.6} position={[0, -5, 0]} rotation-x={-Math.PI / 2} scale={[8, 3, 1]} />
      </Environment>

      <EngineModel {...model} onMeshes={setMeshes} />

      <Framing drawerOpen={drawerOpen} wide={wide} reduced={reduced} />
      <OrbitControls makeDefault enableDamping={!reduced} dampingFactor={0.08} enablePan={false} minDistance={3.6} maxDistance={MAX_DISTANCE} minPolarAngle={0.35} maxPolarAngle={Math.PI - 0.6} />

      <EffectComposer multisampling={4} autoClear={false} /* the outline needs it; the render pass clears by itself */>
        <Outline selection={outlined && meshes ? meshes[outlined] : NOTHING} visibleEdgeColor={edge} hiddenEdgeColor={edge} edgeStrength={4} resolutionScale={0.5} />
        <Bloom mipmapBlur luminanceThreshold={0.42} luminanceSmoothing={0.25} intensity={0.5} radius={0.65} />
        <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      </EffectComposer>

      {/* On-demand rendering has no frame rate to judge. */}
      {!reduced && <PerformanceMonitor onDecline={({ averages }) => { const fps = mean(averages); setResolution((r) => onSlow(r, fps)) }} />}
      {PerfOverlay && !reduced && (
        <Suspense fallback={null}>
          <PerfOverlay />
        </Suspense>
      )}
    </Canvas>
  )
}

// Keeps the engine in the free part of the stage. The distance is set when the stage changes size, so the engine fits its
// width; after that it belongs to the person's zoom. The sideways shift uses the camera's view offset, not its position,
// so the orbit still turns round the engine's centre.
function Framing({ drawerOpen, wide, reduced }: { drawerOpen: boolean; wide: boolean; reduced: boolean }) {
  const get = useThree((s) => s.get)
  const { width, height } = useThree((s) => s.size)
  const invalidate = useThree((s) => s.invalidate)
  const shift = wide ? ((drawerOpen ? DRAWER_WIDTH : 0) - LIST_WIDTH) / 2 : 0
  const zoom = wide && drawerOpen ? DRAWER_ZOOM : 1
  const shown = useRef<{ shift: number; zoom: number } | null>(null)

  useLayoutEffect(() => {
    const camera = get().camera as PerspectiveCamera
    const free = wide ? width - LIST_WIDTH : width
    const visible = 2 * Math.tan((camera.fov * Math.PI) / 360) // height of the picture at distance 1
    const distance = Math.min(MAX_DISTANCE, Math.max(MIN_FIT, (ENGINE_SPAN * height) / (free * visible)))
    camera.position.setLength(distance)
    invalidate()
  }, [get, width, height, wide, invalidate])

  const apply = useCallback(
    (next: { shift: number; zoom: number }) => {
      shown.current = next
      const camera = get().camera as PerspectiveCamera
      camera.zoom = next.zoom
      camera.setViewOffset(width, height, next.shift, 0, width, height) // also updates the projection
    },
    [get, width, height],
  )
  // At once on the first frame, after a resize and under reduced motion; otherwise it slides (useFrame).
  useLayoutEffect(() => {
    apply(reduced || shown.current === null ? { shift, zoom } : shown.current)
    invalidate()
  }, [apply, shift, zoom, reduced, invalidate])

  useFrame((_, delta) => {
    const now = shown.current
    if (!now || (now.shift === shift && now.zoom === zoom)) return
    const ease = 1 - Math.exp(-Math.min(delta, 0.1) / 0.12)
    const near = Math.abs(now.shift - shift) < 0.5 && Math.abs(now.zoom - zoom) < 0.002
    apply(near ? { shift, zoom } : { shift: now.shift + (shift - now.shift) * ease, zoom: now.zoom + (zoom - now.zoom) * ease })
  })
  return null
}
