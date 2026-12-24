// Checks the parts of the X-ray lens that can go wrong without a browser (lensShader.ts, ADR-0046).
import { Color, ShaderLib } from 'three'
import { describe, expect, it } from 'vitest'
import { approach, createLensUniforms, injectLens, lensRadius } from './lensShader'

const standard = () => ({ uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader })

describe('injectLens', () => {
  it('finds its places in the shader of the installed three.js', () => {
    const shader = standard()
    const uniforms = createLensUniforms(new Color('white'))
    injectLens(shader, uniforms)
    expect(shader.vertexShader).toContain('vLensWorld = ')
    expect(shader.fragmentShader).toContain('discard;')
    expect(shader.fragmentShader).toContain('uLensRim * lensRim')
    expect(shader.uniforms).toMatchObject(uniforms) // the same objects, so writing a value reaches the program
  })
  it('drops a fragment before the lighting is worked out', () => {
    const shader = standard()
    injectLens(shader, createLensUniforms(new Color('white')))
    expect(shader.fragmentShader.indexOf('discard;')).toBeLessThan(shader.fragmentShader.indexOf('#include <lights_fragment_begin>'))
  })
  it('fails loudly when three.js has moved a chunk', () => {
    expect(() => injectLens({ uniforms: {}, vertexShader: 'void main() {}', fragmentShader: '' }, createLensUniforms(new Color()))).toThrow(/no #include/)
  })
})

it('lensRadius follows the canvas height within its limits', () => {
  expect([200, 700, 2000].map(lensRadius)).toEqual([80, 119, 150])
})

describe('approach', () => {
  it('gives the same result for one long frame and for two short ones', () => {
    expect(approach(approach(0, 1, 0.05, 0.1), 1, 0.05, 0.1)).toBeCloseTo(approach(0, 1, 0.1, 0.1), 10)
  })
  it('lands exactly on its target', () => {
    let v = 0
    for (let i = 0; i < 120; i++) v = approach(v, 1, 1 / 60, 0.09)
    expect(v).toBe(1)
  })
})
