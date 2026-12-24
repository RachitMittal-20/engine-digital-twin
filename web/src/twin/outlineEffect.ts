// The line round the hovered or chosen part (ADR-0044, ADR-0046). postprocessing's outline, with two rules added so that it
// never runs over metal that hides the part:
//   - only edges that can be seen are drawn. The see-through casing (X-ray, Faded) does not count as hiding anything
//   - in X-ray the line exists only inside the lens; with the lens closed there is none
// Wrapped for React by PartOutline.tsx.
import { OutlineEffect } from 'postprocessing'
import { Uniform, Vector3, type Camera, type Mesh, type Scene, type WebGLRenderer, type WebGLRenderTarget } from 'three'
import { FEATHER, type Lens } from './lensShader'

const MARK = 'edge*=('
// Fades out over the inner part of the lens's soft edge, where the casing begins to cover the stages.
const CLIP = /* glsl */ `
uniform vec3 lensClip;
float insideLens() {
  if ( lensClip.z < 0.0 ) return 1.0;
  return 1.0 - smoothstep( -1.0, 0.0, ( distance( gl_FragCoord.xy, lensClip.xy ) - lensClip.z ) / max( lensClip.z * 0.12, 1.0 ) );
}
`

export class PartOutlineEffect extends OutlineEffect {
  /** Meshes that are see-through at the moment. */
  seeThrough: readonly Mesh[] = []
  /** The lens to stay inside, or null to draw wherever the part can be seen. */
  lens: Lens | null = null
  private readonly clip = new Uniform(new Vector3(0, 0, -1)) // centre and radius in buffer pixels; radius < 0: no clipping

  constructor(scene: Scene, camera: Camera) {
    super(scene, camera, { resolutionScale: 0.5, edgeStrength: 4, xRay: false })
    const source = this.getFragmentShader()
    if (!source.includes(MARK)) throw new Error('the outline shader of postprocessing has changed')
    this.uniforms.set('lensClip', this.clip)
    this.setFragmentShader(CLIP + source.replace(MARK, 'edge*=insideLens()*('))
  }

  // Runs before the picture is put together, after LensControl has placed the lens for this frame.
  override update(renderer: WebGLRenderer, inputBuffer: WebGLRenderTarget, deltaTime?: number) {
    const u = this.lens?.uniforms
    if (u) this.clip.value.set(u.uLensCentre.value.x, u.uLensCentre.value.y, Math.max(0, u.uLensRadius.value - (FEATHER / 2) * u.uLensScale.value))
    else this.clip.value.z = -1
    // The effect draws the scene's depth to find out what hides the part: without the see-through casing.
    for (const mesh of this.seeThrough) mesh.visible = false
    super.update(renderer, inputBuffer, deltaTime)
    for (const mesh of this.seeThrough) mesh.visible = true
  }
}
