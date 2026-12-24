// The WebGL stage of the twin page: camera, light, orbit controls, post-processing and the frame policy, with
// EngineModel inside. Everything a person reads (tooltip, list, drawer) is ordinary HTML in pages/twin/, not in here.
// Budget and measurements: ADR-0043 and docs/performance.md. No asset is downloaded: the environment is drawn from
// Lightformers, because drei's presets fetch HDR files and the packaged demo must run offline (ADR-0001).
import { Environment, Lightformer, OrbitControls, PerformanceMonitor } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { Bloom, EffectComposer, ToneMapping } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { Color, TOUCH, type Mesh } from 'three'
import type { ComponentId } from '../api/types'
import { cssVar } from '../lib/cssVar'
import { CameraRig, MAX_DISTANCE } from './CameraRig'
import { EngineModel, type EngineMeshes, type EngineModelProps } from './EngineModel'
import { PartOutline } from './PartOutline'
import { HOME_DIR, HOME_FOV, HOME_NEAR, type IntroPart, type IntroPhase } from './intro'
import { createLens } from './lensShader'
import { onSlow, startResolution } from './resolution'

const PerfOverlay = import.meta.env.DEV ? lazy(() => import('./PerfOverlay')) : null

export interface TwinCanvasProps extends Omit<EngineModelProps, 'onMeshes' | 'openingRef' | 'lens'> {
  /** The part to outline: hovered, focused in the list, or open in the drawer. */
  outlined: ComponentId | null
  /** The drawer covers the right of the stage: the engine moves over to stay in view. */
  drawerOpen: boolean
  /** The panels float over the stage (lg) instead of stacking below it. */
  wide: boolean
  /** The opening shot: its phase, the part it starts at, and how the camera reports progress (ADR-0047). */
  phase: IntroPhase
  start: IntroPart | null
  onPhase: (phase: IntroPhase) => void
  /** The machine is too slow even at the lowest sharpness (resolution.ts). */
  onSlowMachine: () => void
}

const NOTHING: Mesh[] = []
/** With the lens one finger moves it and two turn and zoom the engine; otherwise one finger turns it (ADR-0048). */
const LENS_TOUCHES = { ONE: undefined, TWO: TOUCH.DOLLY_ROTATE }
const ORBIT_TOUCHES = { ONE: TOUCH.ROTATE, TWO: TOUCH.DOLLY_ROTATE }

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

export function TwinCanvas({ outlined, drawerOpen, wide, phase, start, onPhase, onSlowMachine, ...model }: TwinCanvasProps) {
  const { reduced, roles, casing } = model
  const done = phase === 'done'
  const openingRef = useRef(done ? 0 : 1) // CameraRig writes it, LensControl reads it
  const hidden = useHidden()
  // Pixel ratio within [1, 2]. PerformanceMonitor below reports a frame rate that stays low; resolution.ts decides.
  const [{ dpr, slow }, setResolution] = useState(() => startResolution(window.devicePixelRatio))
  useEffect(() => {
    if (slow) onSlowMachine()
  }, [slow, onSlowMachine])
  const [meshes, setMeshes] = useState<EngineMeshes | null>(null)
  // The rim of the lens is a pale violet ink: status colours are kept for health (ADR-0042).
  const [lens] = useState(() => createLens(new Color(cssVar('--accent-violet-ink', '#c4b1ff')).multiplyScalar(1.4)))
  // Two outline colours, so the role shows without reading (ADR-0015): white for a root-cause candidate, violet for derived.
  const edge = outlined && roles[outlined] === 'RootCauseCandidate' ? cssVar('--ink-1', '#f5f3fb') : cssVar('--accent-violet', '#9d7cff')

  return (
    <Canvas
      dpr={dpr}
      frameloop={hidden ? 'never' : reduced ? 'demand' : 'always'}
      camera={{ position: HOME_DIR.toArray(), fov: HOME_FOV, near: HOME_NEAR, far: 40 }} // CameraRig sets the distance
      // The composer does the antialiasing. No alpha: the soft edge of the lens writes alpha below 1 (lensShader.ts).
      gl={{ antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance' }}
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

      {/* Before the model: it moves the camera first, then the lens in EngineModel uses the new position. */}
      <CameraRig drawerOpen={drawerOpen} wide={wide} reduced={reduced} phase={phase} start={start} openingRef={openingRef} onPhase={onPhase} />
      <EngineModel {...model} lens={lens} openingRef={openingRef} onMeshes={setMeshes} />

      <OrbitControls makeDefault enabled={done} touches={casing === 'xray' ? LENS_TOUCHES : ORBIT_TOUCHES} enableDamping={!reduced} dampingFactor={0.08} enablePan={false} minDistance={3.6} maxDistance={MAX_DISTANCE} minPolarAngle={0.35} maxPolarAngle={Math.PI - 0.6} />

      <EffectComposer multisampling={4} autoClear={false} /* the outline needs it; the render pass clears by itself */>
        {/* Never over metal that hides the part: inside the lens in X-ray, else only where the part can be seen. */}
        <PartOutline selection={outlined && meshes ? meshes.parts[outlined] : NOTHING} color={edge} seeThrough={meshes && casing !== 'cutaway' ? meshes.casing : NOTHING} lens={casing === 'xray' ? lens : null} />
        <Bloom mipmapBlur luminanceThreshold={0.42} luminanceSmoothing={0.25} intensity={0.5} radius={0.65} />
        <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      </EffectComposer>

      {/* On-demand rendering has no frame rate to judge, and the opening shot is no fair sample of it. */}
      {!reduced && done && <PerformanceMonitor onDecline={({ averages }) => { const fps = mean(averages); setResolution((r) => onSlow(r, fps)) }} />}
      {PerfOverlay && !reduced && done && (
        <Suspense fallback={null}>
          <PerfOverlay />
        </Suspense>
      )}
    </Canvas>
  )
}
