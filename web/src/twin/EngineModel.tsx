// The turbofan itself (ADR-0041): builds the geometry of engineLayout.ts once, places it as one named group per component
// (group name = ComponentId), glows each part by its health and turns the rotors. Rendered by TwinCanvas.
// Per-frame work writes to three.js objects directly, never to React state: React renders only when a tick, a hover or
// the casing mode changes. Blades are instanced, so a compressor of 320 blades is one draw call (ADR-0043).
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import { InstancedMesh, Mesh, type BufferGeometry, type Group, type Material, type Matrix4 } from 'three'
import type { ComponentId, ComponentRole } from '../api/types'
import {
  BYPASS_RING,
  COMBUSTOR_LINER,
  COMPONENT_IDS,
  CORE_CASING,
  CORE_NOZZLE,
  CUT,
  FUEL_NOZZLES,
  GUIDE_VANES,
  LAYOUT,
  NACELLE,
  PLUG,
  SHAFTS,
  screenSpeed,
  type ShaftSpeeds,
} from './engineLayout'
import { CORE_BLADE, FAN_BLADE, VANE, blade, bladeMatrices, rods, solid, wall } from './geometry'
import { healthGlow } from './healthGlow'
import { LensControl } from './LensControl'
import { FADED_OPACITY, FADE_EASE, approach, type Lens } from './lensShader'
import { createMaterials, type Emission } from './materials'

/** xray: whole casing with the lens. faded: whole casing at 15% opacity, no lens. cutaway: a section removed (ADR-0048). */
export type CasingMode = 'xray' | 'faded' | 'cutaway'

export interface EngineModelProps {
  /** Health 0 to 100 by part, or null for a model with no engine behind it (no glow). */
  scores: Record<ComponentId, number> | null
  roles: Record<ComponentId, ComponentRole>
  /** Simulated Nf and Nc in rpm; null keeps the rotors still (not loaded, or the engine is not running). */
  speeds: ShaftSpeeds | null
  casing: CasingMode
  /** prefers-reduced-motion: rotors stand still and the glow changes at once. */
  reduced: boolean
  /** The canvas's X-ray lens, and where it rests or sweeps while no pointer moves it (LensControl). */
  lens: Lens
  rest: ComponentId | null
  sweep: ComponentId | null
  /** How far the opening shot holds the lens open, 1 to 0; written by CameraRig every frame. */
  openingRef: RefObject<number>
  onHover: (id: ComponentId | null) => void
  onSelect: (id: ComponentId) => void
  /** Hands the outline effect what it needs: it works on meshes and not on groups. */
  onMeshes: (meshes: EngineMeshes) => void
}

export interface EngineMeshes {
  /** Each part's glowing meshes. */
  parts: Record<ComponentId, Mesh[]>
  /** The casing and its guide vanes: see-through in X-ray and Faded. */
  casing: Mesh[]
}

/** Seconds for the glow to cover about two thirds of a change, and for the rotors to reach a new speed. */
const GLOW_EASE = 0.35
const SPIN_EASE = 1.2

// Every geometry and instance matrix of the engine. Built once per canvas.
function createParts() {
  const small = blade(CORE_BLADE)
  const vane = blade(VANE)
  return {
    small,
    vane,
    fan: blade(FAN_BLADE),
    nacelle: { cutaway: wall(NACELLE, CUT.nacelle, 80, 64), closed: wall(NACELLE, undefined, 96, 64) },
    core: { cutaway: wall(CORE_CASING, CUT.core, 64, 48), closed: wall(CORE_CASING, undefined, 72, 48) },
    ring: { cutaway: wall(BYPASS_RING, CUT.nacelle, 80), closed: wall(BYPASS_RING, undefined, 96) },
    liner: wall(COMBUSTOR_LINER, CUT.liner, 72), // always cut: with the casing closed nobody sees it
    fuel: rods(FUEL_NOZZLES),
    cowl: wall(CORE_NOZZLE, undefined, 72, 40),
    plug: solid(PLUG, 48),
    shafts: { lp: solid(SHAFTS.lp, 24), hp: solid(SHAFTS.hp, 24) },
    guideVanes: bladeMatrices(GUIDE_VANES),
    drums: Object.fromEntries(COMPONENT_IDS.filter((id) => LAYOUT[id].drum.length > 0).map((id) => [id, solid(LAYOUT[id].drum)])) as Partial<Record<ComponentId, BufferGeometry>>,
    hits: Object.fromEntries(COMPONENT_IDS.map((id) => [id, solid(LAYOUT[id].hit, 24)])) as Record<ComponentId, BufferGeometry>,
    rotors: Object.fromEntries(COMPONENT_IDS.map((id) => [id, bladeMatrices(LAYOUT[id].rotors)])) as Record<ComponentId, Matrix4[]>,
    stators: Object.fromEntries(COMPONENT_IDS.map((id) => [id, bladeMatrices(LAYOUT[id].stators)])) as Record<ComponentId, Matrix4[]>,
  }
}
type Parts = ReturnType<typeof createParts>

function disposeParts(p: Parts) {
  const all = [p.small, p.vane, p.fan, p.nacelle, p.core, p.ring, p.liner, p.fuel, p.cowl, p.plug, p.shafts, p.drums, p.hits]
  for (const entry of all) for (const g of 'dispose' in entry ? [entry] : Object.values(entry)) (g as BufferGeometry).dispose()
}

const ignoreRaycast = () => null // blades and drums are never picked: the hit volumes are (ADR-0044)

export function EngineModel({ scores, roles, speeds, casing, reduced, lens, rest, sweep, openingRef, onHover, onSelect, onMeshes }: EngineModelProps) {
  const parts = useMemo(() => createParts(), [])
  const materials = useMemo(() => createMaterials(lens), [lens])
  const invalidate = useThree((s) => s.invalidate)
  // Freeing is safe to repeat: three.js uploads a disposed geometry again if it is drawn again (StrictMode remounts).
  useEffect(() => () => { disposeParts(parts); materials.dispose() }, [parts, materials])

  // Component groups by id; their meshes go to the outline effect once they exist.
  const groups = useRef<Partial<Record<ComponentId, Group>>>({})
  const casingGroup = useRef<Group>(null)
  useLayoutEffect(() => {
    const meshesOf = (group: Group | null | undefined) => {
      const found: Mesh[] = []
      group?.traverse((o) => { if (o instanceof Mesh) found.push(o) })
      return found
    }
    onMeshes({
      parts: Object.fromEntries(COMPONENT_IDS.map((id) => [id, meshesOf(groups.current[id])])) as Record<ComponentId, Mesh[]>,
      casing: meshesOf(casingGroup.current),
    })
  }, [onMeshes])

  // Glow: `target` follows the snapshot, `shown` eases towards it in useFrame.
  const target = useRef<Partial<Record<ComponentId, Emission>>>({})
  const shown = useRef<Partial<Record<ComponentId, Emission>>>({})
  useLayoutEffect(() => {
    for (const id of COMPONENT_IDS) {
      const next = materials.emission(scores ? healthGlow(scores[id], roles[id]) : null)
      target.current[id] = next
      // First value, or reduced motion: no easing.
      if (reduced || !shown.current[id]) {
        shown.current[id] = [...next]
        materials.apply(id, next)
      }
    }
    invalidate() // under reduced motion the canvas draws on demand
  }, [scores, roles, reduced, materials, invalidate])

  // Casing opacity, eased in useFrame. Null before the first look at the mode, so the page does not open with a fade.
  const solidity = useRef<number | null>(null)
  const wanted = casing === 'faded' ? FADED_OPACITY : 1
  useLayoutEffect(() => {
    if (reduced || solidity.current === null) {
      solidity.current = wanted
      materials.setCasingOpacity(wanted)
    }
    invalidate()
  }, [wanted, reduced, materials, invalidate])

  // Rotors: every turning group, by shaft. The angle is kept per shaft, so parts on one shaft stay locked together.
  const spinning = useRef<{ lp: Set<Group>; hp: Set<Group> }>({ lp: new Set(), hp: new Set() })
  const speed = useRef({ lp: 0, hp: 0 })
  const angle = useRef({ lp: 0, hp: 0 })
  const onShaft = useMemo(() => {
    const register = (shaft: 'lp' | 'hp') => (group: Group | null) => {
      if (!group) return
      const set = spinning.current[shaft]
      set.add(group)
      return () => void set.delete(group)
    }
    return { lp: register('lp'), hp: register('hp') }
  }, [])

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.1) // after a hidden tab the first delta is the whole pause
    if (reduced) return
    const ease = 1 - Math.exp(-delta / GLOW_EASE)
    for (const id of COMPONENT_IDS) {
      const [now, to] = [shown.current[id], target.current[id]]
      if (!now || !to) continue
      if (now.every((v, i) => Math.abs(v - to[i]!) < 1e-4)) continue
      for (let i = 0; i < 3; i++) now[i]! += (to[i]! - now[i]!) * ease
      materials.apply(id, now)
    }
    if (solidity.current !== null && solidity.current !== wanted) {
      solidity.current = approach(solidity.current, wanted, delta, FADE_EASE)
      materials.setCasingOpacity(solidity.current)
    }
    const spin = 1 - Math.exp(-delta / SPIN_EASE)
    for (const shaft of ['lp', 'hp'] as const) {
      speed.current[shaft] += (screenSpeed(speeds?.[shaft] ?? 0) - speed.current[shaft]) * spin
      angle.current[shaft] = (angle.current[shaft] + speed.current[shaft] * delta) % (Math.PI * 2)
      for (const group of spinning.current[shaft]) group.rotation.y = angle.current[shaft]
    }
  })

  // The cut casing is solid to the pointer: it stops the event, so nothing behind metal can be hovered or clicked. With the
  // lens the pointer is always inside the opening, and faded metal can be seen through: there it lets everything pass.
  const shape = casing === 'cutaway' ? 'cutaway' : 'closed'
  const block = casing === 'cutaway' && {
    onPointerMove: (e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover(null) },
    onClick: (e: ThreeEvent<MouseEvent>) => e.stopPropagation(),
  }

  return (
    // The model is built along Y; this lays it on its side with the intake to the left.
    <group rotation={[0, 0, Math.PI / 2]} onPointerOut={() => onHover(null)}>
      <group ref={casingGroup}>
        <mesh name="nacelle" geometry={parts.nacelle[shape]} material={materials.casing} {...block} />
        <mesh name="core-casing" geometry={parts.core[shape]} material={materials.casing} {...block} />
        <Blades name="guide-vanes" geometry={parts.vane} material={materials.guide} matrices={parts.guideVanes} />
      </group>
      <LensControl lens={lens} enabled={casing === 'xray'} reduced={reduced} openingRef={openingRef} rest={rest} sweep={sweep} />
      {(['lp', 'hp'] as const).map((shaft) => (
        <group key={shaft} ref={onShaft[shaft]}>
          <mesh name={`shaft-${shaft}`} geometry={parts.shafts[shaft]} material={materials.shaft} raycast={ignoreRaycast} />
        </group>
      ))}

      {COMPONENT_IDS.map((id) => {
        const { shaft } = LAYOUT[id]
        const { blade: bladeMaterial, body } = materials.parts[id]
        const drum = parts.drums[id]
        const pick = {
          onPointerMove: (e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover(id) },
          onClick: (e: ThreeEvent<MouseEvent>) => {
            e.stopPropagation()
            if (e.delta <= 4) onSelect(id) // more than 4 px between press and release is an orbit, not a click
          },
        }
        return (
          <group key={id}>
            {/* What the outline effect draws round: the glowing meshes only, not the fixed vanes or the hit volume. */}
            <group
              name={id}
              ref={(group) => {
                if (group) groups.current[id] = group
              }}
            >
              <group ref={shaft ? onShaft[shaft] : undefined}>
                {drum && <mesh geometry={drum} material={body} raycast={ignoreRaycast} />}
                {parts.rotors[id].length > 0 && (
                  <Blades geometry={id === 'Fan' ? parts.fan : parts.small} material={bladeMaterial} matrices={parts.rotors[id]} />
                )}
              </group>
              {id === 'Combustor' && (
                <>
                  <mesh geometry={parts.liner} material={body} raycast={ignoreRaycast} />
                  <mesh geometry={parts.fuel} material={body} raycast={ignoreRaycast} />
                </>
              )}
              {id === 'Nozzle' && (
                <>
                  <mesh geometry={parts.cowl} material={body} raycast={ignoreRaycast} />
                  <mesh geometry={parts.plug} material={body} raycast={ignoreRaycast} />
                  <mesh geometry={parts.ring[shape]} material={body} {...pick} />
                </>
              )}
            </group>
            {parts.stators[id].length > 0 && <Blades geometry={parts.vane} material={materials.vane} matrices={parts.stators[id]} />}
            {/* Never drawn (visible = false costs no draw call) but still found by the raycaster. */}
            <mesh name={`hit-${id}`} geometry={parts.hits[id]} visible={false} {...pick} />
          </group>
        )
      })}
    </group>
  )
}

// One InstancedMesh. The matrices never change after the first upload: a spinning row turns its parent group instead.
function Blades({ name, geometry, material, matrices }: { name?: string; geometry: BufferGeometry; material: Material; matrices: Matrix4[] }) {
  const mesh = useRef<InstancedMesh>(null)
  useLayoutEffect(() => {
    const instanced = mesh.current
    if (!instanced) return
    matrices.forEach((matrix, i) => instanced.setMatrixAt(i, matrix))
    instanced.instanceMatrix.needsUpdate = true
    instanced.computeBoundingSphere()
  }, [matrices])
  return <instancedMesh ref={mesh} name={name} args={[geometry, material, matrices.length]} raycast={ignoreRaycast} />
}
