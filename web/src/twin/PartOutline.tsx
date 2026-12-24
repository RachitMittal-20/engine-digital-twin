// React wrapper of outlineEffect.ts: the line round the hovered or chosen part. Rendered by TwinCanvas inside the
// EffectComposer, which finds the effect by itself.
import { useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import type { Mesh } from 'three'
import type { Lens } from './lensShader'
import { PartOutlineEffect } from './outlineEffect'

export interface PartOutlineProps {
  /** The part's glowing meshes; empty for no outline. */
  selection: readonly Mesh[]
  color: string
  seeThrough: readonly Mesh[]
  lens: Lens | null
}

export function PartOutline({ selection, color, seeThrough, lens }: PartOutlineProps) {
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera)
  const invalidate = useThree((s) => s.invalidate)
  const effect = useMemo(() => new PartOutlineEffect(scene, camera), [scene, camera])
  useEffect(() => () => effect.dispose(), [effect])
  useEffect(() => {
    effect.selection.set(selection)
    effect.visibleEdgeColor.set(color)
    Object.assign(effect, { seeThrough, lens })
    invalidate() // under reduced motion the canvas draws on demand
  }, [effect, selection, color, seeThrough, lens, invalidate])
  return <primitive object={effect} />
}
