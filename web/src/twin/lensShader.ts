// The X-ray lens as a shader (ADR-0046): what is added to the casing's metal so that a round window follows the pointer.
// Pure: strings, uniforms and small sums, no scene and no DOM, so lensShader.test.ts runs it in Node.
//   materials.ts     injects it into the casing materials
//   LensControl.tsx  writes the uniforms every frame, from the pointer or from the opening shot
import { Color, Vector2 } from 'three'

/** Opacity of the casing in the "Faded" view: the lens switched off, and the fallback (ADR-0048). */
export const FADED_OPACITY = 0.15

/** Seconds for the radius to cover about two thirds of its way in or out. The centre follows the pointer at once. */
export const LENS_EASE = 0.09
/** Seconds for the casing to cover two thirds of the way between solid and faded. */
export const FADE_EASE = 0.16

/** Lens radius in CSS pixels: a share of the canvas height, so it covers about the same part of the engine everywhere. */
export const lensRadius = (canvasHeight: number): number => Math.round(Math.min(150, Math.max(80, canvasHeight * 0.17)))

/** Width of the soft edge, inside the radius, and of the glowing rim on it. CSS pixels. */
export const FEATHER = 16
export const RIM = 1.6

/** One step of an exponential approach that does not depend on the frame rate; lands exactly once it is close. */
export function approach(now: number, target: number, delta: number, ease: number): number {
  const next = now + (target - now) * (1 - Math.exp(-delta / ease))
  return Math.abs(target - next) < 0.002 ? target : next
}

export interface LensUniforms {
  /** Centre in pixels of the drawing buffer, origin bottom left like gl_FragCoord. */
  uLensCentre: { value: Vector2 }
  /** Radius in the same pixels. 0 switches the lens off. */
  uLensRadius: { value: number }
  /** Drawing-buffer pixels per CSS pixel, so the edge has the same width at every pixel ratio. */
  uLensScale: { value: number }
  uLensRim: { value: Color }
}

export const createLensUniforms = (rim: Color): LensUniforms => ({
  uLensCentre: { value: new Vector2() },
  uLensRadius: { value: 0 },
  uLensScale: { value: 1 },
  uLensRim: { value: rim },
})

/** The one lens of a canvas. Made by TwinCanvas; read by the casing materials and by PartOutline, moved by LensControl. */
export interface Lens {
  uniforms: LensUniforms
  /** Centre and radius in CSS pixels from the bottom left of the canvas (radius 0: closed), and pixels per CSS pixel. */
  move: (x: number, y: number, radius: number, scale: number) => void
}

export function createLens(rim: Color): Lens {
  const uniforms = createLensUniforms(rim)
  return {
    uniforms,
    move: (x, y, radius, scale) => {
      uniforms.uLensCentre.value.set(x * scale, y * scale)
      uniforms.uLensRadius.value = radius * scale
      uniforms.uLensScale.value = scale
    },
  }
}

/** The part of three.js's shader object that is changed here. */
export interface PatchedShader {
  uniforms: Record<string, { value: unknown }>
  vertexShader: string
  fragmentShader: string
}

// Replaces one #include and fails loudly if a new three.js version no longer has it.
function after(source: string, chunk: string, code: string): string {
  const include = `#include <${chunk}>`
  if (!source.includes(include)) throw new Error(`three.js shader has no ${include}`)
  return source.replace(include, `${include}\n${code}`)
}

const VERTEX = /* glsl */ `
  vec4 lensPosition = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    lensPosition = instanceMatrix * lensPosition;
  #endif
  vLensWorld = ( modelMatrix * lensPosition ).xyz;`

// Runs first in main(), so a fragment inside the lens is dropped before any lighting is worked out.
// Only the NEAR side opens: the shaft is the world's X axis, and a fragment is on the near side while the ray from the eye
// has not yet reached its closest point to that axis. The far wall stays and is the backdrop of the stages.
// The soft edge is coverage, not blending: alpha-to-coverage turns alpha into a number of MSAA samples, and the noise (a
// quarter of a step, interleaved gradient noise) hides the steps. The casing stays opaque, so nothing has to be sorted.
const FRAGMENT = /* glsl */ `
  float lensRim = 0.0;
  if ( uLensRadius > 0.0 && dot( vLensWorld.yz, vLensWorld.yz - cameraPosition.yz ) < 0.0 ) {
    float lensEdge = ( distance( gl_FragCoord.xy, uLensCentre ) - uLensRadius ) / uLensScale;
    float lensKeep = smoothstep( -${FEATHER.toFixed(1)}, 0.0, lensEdge );
    float lensNoise = fract( 52.9829189 * fract( dot( floor( gl_FragCoord.xy ), vec2( 0.06711056, 0.00583715 ) ) ) );
    if ( lensKeep <= 0.0 ) discard;
    if ( lensKeep < 1.0 ) lensKeep += ( lensNoise - 0.5 ) * 0.25;
    if ( lensKeep < 0.1 ) discard;
    diffuseColor.a *= min( lensKeep, 1.0 );
    lensRim = exp( - lensEdge * lensEdge / ${(RIM * RIM).toFixed(2)} );
  }`

/** Adds the lens to a standard material's shader. Called from onBeforeCompile in materials.ts. */
export function injectLens(shader: PatchedShader, uniforms: LensUniforms): void {
  Object.assign(shader.uniforms, uniforms)
  shader.vertexShader = after(after(shader.vertexShader, 'common', 'varying vec3 vLensWorld;'), 'begin_vertex', VERTEX)
  const declared = 'varying vec3 vLensWorld;\nuniform vec2 uLensCentre;\nuniform float uLensRadius;\nuniform float uLensScale;\nuniform vec3 uLensRim;'
  shader.fragmentShader = after(after(after(shader.fragmentShader, 'common', declared), 'clipping_planes_fragment', FRAGMENT), 'emissivemap_fragment', '  totalEmissiveRadiance += uLensRim * lensRim;')
}
