// All materials of the 3D engine, made once per canvas and shared by every mesh (ADR-0043).
//   structure : brushed metal for casings, vanes and shafts; it never glows, because it has no health. The casing and the
//               guide vanes that hold it also carry the X-ray lens (lensShader.ts, ADR-0046) and can fade (ADR-0048)
//   parts     : per component one `blade` and one `body` material. The same brushed metal, never tinted: health only adds
//               emissive light on top of it, and a Healthy part has none
// The status colours come from the design tokens (styles/tokens.css) so the engine and the pills always match (ADR-0042).
import { Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, RepeatWrapping, RGBAFormat } from 'three'
import type { ComponentId } from '../api/types'
import { cssVar } from '../lib/cssVar'
import { COMPONENT_IDS } from './engineLayout'
import type { Glow } from './healthGlow'
import { injectLens, type Lens } from './lensShader'

/**
 * How the light sits on the metal. An emissive colour is the same all over a surface, which looks like paint; these
 * patterns put it where light from inside the part would show, and leave the rest bare. Hue and strength stay those of
 * healthGlow.ts. `rim` is 1 where the surface turns away from the eye.
 * There is no constant term: on dark metal even a few percent of light everywhere reads as a tint.
 *   fan  : strongest at the root, where the blade leaves the hub, and gone by mid-span (uv.y runs from root to tip)
 *   core : the same on the small blades, fading later, because their neighbours hide the roots
 *   body : hubs, drums, liners and nozzles: surfaces that face the shaft are lit, outer ones only along their edges
 */
const RIM = /* glsl */ `#include <emissivemap_fragment>
  float rim = pow( 1.0 - abs( dot( normalize( normal ), normalize( vViewPosition ) ) ), 4.0 );`
const ROOT = /* glsl */ `${RIM}
  float root = 1.0 - clamp( vRoughnessMapUv.y, 0.0, 1.0 );`
const GLOW = {
  fan: /* glsl */ `${ROOT}
  totalEmissiveRadiance *= 1.1 * root * root * root + 0.3 * rim;`,
  core: /* glsl */ `${ROOT}
  totalEmissiveRadiance *= 1.3 * pow( root, 1.3 ) + 0.3 * rim;`,
  body: /* glsl */ `${RIM}
  totalEmissiveRadiance *= 0.8 * vInward + 0.5 * rim;`,
}

/** The emissive state of one part as linear RGB, already multiplied by its intensity. Animated by EngineModel. */
export type Emission = [r: number, g: number, b: number]

export interface PartMaterials {
  blade: MeshStandardMaterial
  body: MeshStandardMaterial
}

export interface EngineMaterials {
  casing: MeshStandardMaterial
  /** The outlet guide vanes: part of the casing's structure, so they open and fade with it. */
  guide: MeshStandardMaterial
  vane: MeshStandardMaterial
  shaft: MeshStandardMaterial
  parts: Record<ComponentId, PartMaterials>
  /** Turns a glow into the emission of one part. */
  emission: (glow: Glow | null) => Emission
  /** Applies an emission to both materials of a part. */
  apply: (id: ComponentId, emission: Emission) => void
  /** 1 is solid metal, less is see-through. Called by EngineModel. */
  setCasingOpacity: (opacity: number) => void
  dispose: () => void
}

// Fine turned grooves: roughness that varies along the profile (v) and hardly round the shaft (u). Made in code, with a
// small fixed-seed generator, so there is no image to download or license and every run looks the same.
function brushedTexture(): DataTexture {
  const width = 8
  const height = 512
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const data = new Uint8Array(width * height * 4)
  let slow = 0.5
  for (let y = 0; y < height; y++) {
    slow += (random() - 0.5) * 0.25 // broad bands under the fine grooves
    slow = Math.min(0.8, Math.max(0.2, slow))
    const groove = slow * 0.55 + random() * 0.45
    for (let x = 0; x < width; x++) {
      const value = Math.round(255 * (0.62 + 0.38 * (groove * 0.9 + random() * 0.1)))
      data.set([value, value, value, 255], (y * width + x) * 4) // three reads roughness from green
    }
  }
  const texture = new DataTexture(data, width, height, RGBAFormat)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 8
  texture.needsUpdate = true
  return texture
}

/** `lens` is the canvas's one X-ray lens: casing and guide vanes open inside it. */
export function createMaterials(lens: Lens): EngineMaterials {
  const brushed = brushedTexture()
  const metal = (color: string, roughness: number, metalness = 0.92) => new MeshStandardMaterial({ color, roughness, metalness, roughnessMap: brushed })

  // The casing: solid metal with the lens in it. The soft edge of the lens needs alpha-to-coverage, which uses the
  // composer's MSAA samples (TwinCanvas).
  const lensed = (color: string, roughness: number) => {
    const material = metal(color, roughness)
    material.alphaToCoverage = true
    material.onBeforeCompile = (shader) => injectLens(shader, lens.uniforms)
    material.customProgramCacheKey = () => 'lens'
    return material
  }
  const casing = lensed('#a9adbd', 0.46)
  const guide = lensed('#7d8194', 0.5)
  const vane = metal('#7d8194', 0.5)
  const shaft = metal('#c9ccd8', 0.34)
  const glowing = (kind: keyof typeof GLOW, color: string, roughness: number) => {
    const material = metal(color, roughness)
    material.onBeforeCompile = (shader) => {
      if (kind === 'body') {
        // Solids of revolution turn round their own Y axis: the normal says whether a point looks at the shaft.
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying float vInward;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInward = max( 0.0, -dot( normalize( position.xz + 1e-5 ), normal.xz ) );')
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vInward;')
      }
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', GLOW[kind])
    }
    material.customProgramCacheKey = () => `glow-${kind}` // all parts share three compiled programs
    return material
  }
  const parts = Object.fromEntries(
    COMPONENT_IDS.map((id) => [id, { blade: glowing(id === 'Fan' ? 'fan' : 'core', '#a2a6b6', 0.4), body: glowing('body', '#8a8ea0', 0.46) }]),
  ) as Record<ComponentId, PartMaterials>

  // Color converts the sRGB tokens to linear, which is what emissive light is added in.
  const light = { Watch: new Color(cssVar('--status-watch', '#f5b13d')), Critical: new Color(cssVar('--status-critical', '#f4527a')) }

  return {
    casing,
    guide,
    vane,
    shaft,
    parts,
    emission: (glow) => {
      const color = glow?.status === 'Watch' || glow?.status === 'Critical' ? light[glow.status] : null
      return color && glow ? [color.r * glow.intensity, color.g * glow.intensity, color.b * glow.intensity] : [0, 0, 0]
    },
    apply: (id, [r, g, b]) => {
      parts[id].blade.emissive.setRGB(r, g, b)
      parts[id].body.emissive.setRGB(r, g, b)
    },
    setCasingOpacity: (opacity) => {
      const faded = opacity < 1
      for (const m of [casing, guide]) {
        m.opacity = opacity
        if (m.transparent === faded) continue
        // Faded metal is blended over the finished stages. It writes no depth, so its layers never hide each other.
        m.transparent = faded
        m.depthWrite = !faded
        m.alphaToCoverage = !faded
        m.needsUpdate = true
      }
    },
    dispose: () => {
      brushed.dispose()
      for (const m of [casing, guide, vane, shaft, ...Object.values(parts).flatMap((p) => [p.blade, p.body])]) m.dispose()
    },
  }
}
