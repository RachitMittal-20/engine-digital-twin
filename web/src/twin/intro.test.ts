// Checks the pull-back reveal's rules and path (intro.ts, ADR-0047).
import { describe, expect, it } from 'vitest'
import type { ComponentId, ComponentRole } from '../api/types'
import { CENTRE_S, COMPONENT_IDS, LAYOUT, NACELLE } from './engineLayout'
import { NO_ROLES, SETTLE_AT, START, homePose, introLens, introPart, introPose, introProgress } from './intro'

const roles: Record<ComponentId, ComponentRole> = { ...NO_ROLES, Fan: 'RootCauseCandidate', Hpc: 'RootCauseCandidate' }
const scores = (some: Partial<Record<ComponentId, number>>) => ({ ...Object.fromEntries(COMPONENT_IDS.map((id) => [id, 95])), ...some }) as Record<ComponentId, number>

describe('introPart', () => {
  it.each([
    ['the Fan when it is worse', { Fan: 20, Hpc: 60 }, 'Fan'],
    ['the HPC when it is worse', { Fan: 60, Hpc: 20 }, 'Hpc'],
    ['the only one that is not Healthy', { Fan: 69, Hpc: 90 }, 'Fan'],
    ['the HPC when both are Healthy, even if the Fan is lower', { Fan: 71, Hpc: 90 }, 'Hpc'],
    ['the HPC on a tie', { Fan: 30, Hpc: 30 }, 'Hpc'],
    ['never a derived part, however bad', { Combustor: 1, Hpt: 1, Fan: 50, Hpc: 60 }, 'Fan'],
  ] as const)('takes %s', (_, some, part) => {
    expect(introPart(scores(some), roles)).toBe(part)
  })
  it('takes the HPC while no role is known', () => expect(introPart(scores({ Fan: 5 }), NO_ROLES)).toBe('Hpc'))
})

describe.each(['Hpc', 'Fan'] as const)('the opening shot at the %s', (part) => {
  const from = START[part]
  const home = homePose(8)
  const eye = from.focus.clone().addScaledVector(from.dir, from.distance)

  it('starts inside the engine, in front of its part, looking along the shaft', () => {
    const s = eye.x + CENTRE_S
    expect(s).toBeGreaterThan(-0.2)
    expect(s).toBeLessThan(LAYOUT[part].rotors[0]!.s)
    expect(Math.hypot(eye.y, eye.z)).toBeLessThan(Math.min(...NACELLE.map((p) => p[1])))
    expect(-from.dir.x).toBeGreaterThan(0.9)
  })
  it('cuts no blade of its own part with the near plane', () => {
    const row = LAYOUT[part].rotors[0]!
    // The nearest blade edge, measured along the view, at the shaft-side radius the picture is centred on.
    const edge = from.focus.clone().setX(row.s - row.chord / 2 - CENTRE_S)
    expect(from.near).toBeLessThan(eye.clone().sub(edge).dot(from.dir))
  })
  it('begins and ends exactly at the two poses', () => {
    const [a, b] = [introPose(from, home, 0), introPose(from, home, 1)]
    expect(a.distance).toBeCloseTo(from.distance, 10)
    expect(a.dir.distanceTo(from.dir)).toBeLessThan(1e-9)
    expect(b.distance).toBeCloseTo(8, 10)
    expect(b.dir.distanceTo(home.dir)).toBeLessThan(1e-9)
    expect(b.focus.length()).toBeLessThan(1e-9)
    expect([b.fov, b.near]).toEqual([home.fov, home.near])
  })
  it('only ever moves away', () => {
    let last = 0
    for (let t = 0; t <= 1; t += 0.02) {
      const { distance } = introPose(from, home, t)
      expect(distance).toBeGreaterThan(last)
      last = distance
    }
  })
})

it('has covered 98% of the way when the page fades in', () => {
  expect(introProgress(SETTLE_AT)).toBeGreaterThanOrEqual(0.98)
})

it('keeps the lens open at the start and closed before the end', () => {
  expect([introLens(0), introLens(0.12), introLens(0.8), introLens(1)]).toEqual([1, 1, 0, 0])
})

it('cuts away everything in front of the first HPC row, and leaves the face of its drum whole', () => {
  const { focus, distance, near } = START.Hpc
  const plane = focus.x + CENTRE_S - distance + near // the view is exactly along the shaft
  expect(plane).toBeGreaterThan(Math.max(...LAYOUT.Lpc.drum.map((p) => p[0])))
  expect(plane).toBeLessThan(LAYOUT.Hpc.drum[0]![0])
})
