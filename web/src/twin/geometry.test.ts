// Checks the generated meshes (geometry.ts): faces point outwards, a cut leaves the opening it says, blades sit where the
// layout puts them, and the whole engine stays inside its triangle budget (ADR-0043).
import { Vector3, type BufferGeometry } from 'three'
import { describe, expect, it } from 'vitest'
import { COMPONENT_IDS, CORE_CASING, CUT, GUIDE_VANES, LAYOUT, NACELLE, type Point } from './engineLayout'
import { CORE_BLADE, FAN_BLADE, VANE, blade, bladeMatrices, solid, toY, wall } from './geometry'

const triangles = (g: BufferGeometry) => g.index!.count / 3

// Signed volume by the divergence theorem: positive when the faces of a closed mesh point outwards.
function volume(g: BufferGeometry): number {
  const p = g.getAttribute('position')
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()]
  let v = 0
  for (let i = 0; i < g.index!.count; i += 3) {
    a.fromBufferAttribute(p, g.index!.getX(i))
    b.fromBufferAttribute(p, g.index!.getX(i + 1))
    c.fromBufferAttribute(p, g.index!.getX(i + 2))
    v += a.dot(b.cross(c)) / 6
  }
  return v
}

describe('solids and walls', () => {
  const tube: Point[] = [[0, 1], [2, 1], [2, 0.5], [0, 0.5]]

  it('build outward-facing closed meshes of the right volume', () => {
    expect(volume(solid([[0, 0], [0, 1], [2, 1], [2, 0]], 256))).toBeCloseTo(2 * Math.PI, 2)
    expect(volume(wall(tube, undefined, 256))).toBeCloseTo(2 * Math.PI * 0.75, 2)
  })

  it('close a cut wall with two faces, so its volume is the share of the arc', () => {
    expect(volume(wall(tube, { start: 1, length: Math.PI }, 256))).toBeCloseTo(Math.PI * 0.75, 2)
  })

  it('leave the side facing the camera open in the cutaway', () => {
    const p = wall(NACELLE, CUT.nacelle, 72, 64).getAttribute('position')
    for (let i = 0; i < p.count; i++) {
      const angle = Math.atan2(p.getX(i), p.getZ(i)) // 0 faces the camera
      expect(angle > (-20 * Math.PI) / 180 && angle < (88 * Math.PI) / 180).toBe(false)
    }
  })
})

describe('blades', () => {
  it.each([['fan', FAN_BLADE], ['core', CORE_BLADE], ['vane', VANE]])('%s blade spans root to tip and faces outwards', (_, shape) => {
    const g = blade(shape)
    g.computeBoundingBox()
    expect(g.boundingBox!.min.z).toBeCloseTo(0, 6)
    expect(g.boundingBox!.max.z).toBeCloseTo(1, 6)
    expect(volume(g)).toBeGreaterThan(0)
  })

  it('are placed from hub to tip at the right station, one matrix per blade', () => {
    const row = { s: 1, hub: 0.5, tip: 0.8, count: 12, chord: 0.1 }
    const matrices = bladeMatrices([row])
    expect(matrices).toHaveLength(12)
    for (const m of matrices) {
      const root = new Vector3(0, 0, 0).applyMatrix4(m)
      const tip = new Vector3(0, 0, 1).applyMatrix4(m)
      expect(Math.hypot(root.x, root.z)).toBeCloseTo(0.5, 6)
      expect(Math.hypot(tip.x, tip.z)).toBeCloseTo(0.8, 6)
      expect(root.y).toBeCloseTo(toY(1), 6)
    }
  })

  it('fan has 22', () => expect(bladeMatrices(LAYOUT.Fan.rotors)).toHaveLength(22))
})

it('blades and casings stay well inside the 150k triangle budget', () => {
  const count = (rows: { count: number }[]) => rows.reduce((n, r) => n + r.count, 0)
  let total = triangles(blade(FAN_BLADE)) * count(LAYOUT.Fan.rotors) + triangles(blade(VANE)) * count(GUIDE_VANES)
  for (const id of COMPONENT_IDS) {
    if (id !== 'Fan') total += triangles(blade(CORE_BLADE)) * count(LAYOUT[id].rotors)
    total += triangles(blade(VANE)) * count(LAYOUT[id].stators)
  }
  total += triangles(wall(NACELLE, undefined, 96, 64)) + triangles(wall(CORE_CASING, undefined, 72, 48))
  expect(total).toBeLessThan(100_000)
})
