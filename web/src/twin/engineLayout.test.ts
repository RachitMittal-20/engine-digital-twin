// Checks what the 3D twin promises about its own layout (engineLayout.ts, ADR-0041, ADR-0044).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { COMPONENT_IDS, CORE_CASING, LAYOUT, NACELLE, SLOWDOWN, screenSpeed, type Point } from './engineLayout'

// Radius of the inner surface of a closed wall at `s` (its points after the turn-around run back to front).
function innerRadius(section: readonly Point[], s: number): number {
  const back = section.reduce((best, p, i) => (p[0] > section[best]![0] ? i : best), 0)
  const inner = [...section.slice(back + 1), section[0]!] // the last piece closes back to the front lip
  for (let i = 0; i < inner.length - 1; i++) {
    const [a, b] = [inner[i]!, inner[i + 1]!]
    if (s <= a[0] && s >= b[0]) return a[1] + ((s - a[0]) / (b[0] - a[0])) * (b[1] - a[1])
  }
  throw new Error(`no inner surface at s = ${s}`)
}

describe('engine layout', () => {
  it('has exactly the components of the server map, in the same order', () => {
    const file = fileURLToPath(new URL('../../../server/src/EngineTwin.Api/Data/components.json', import.meta.url))
    const map = JSON.parse(readFileSync(file, 'utf8')) as { components: { id: string }[] }
    expect([...COMPONENT_IDS]).toEqual(map.components.map((c) => c.id))
    expect(Object.keys(LAYOUT)).toEqual([...COMPONENT_IDS])
  })

  it('keeps the parts in gas-path order without overlap', () => {
    for (let i = 1; i < COMPONENT_IDS.length; i++) {
      const before = Math.max(...LAYOUT[COMPONENT_IDS[i - 1]!].hit.map((p) => p[0]))
      const after = Math.min(...LAYOUT[COMPONENT_IDS[i]!].hit.map((p) => p[0]))
      expect(after, `${COMPONENT_IDS[i]} starts after ${COMPONENT_IDS[i - 1]}`).toBeGreaterThanOrEqual(before - 1e-9)
    }
  })

  it('leaves clearance between every blade tip and the casing around it', () => {
    for (const id of COMPONENT_IDS) {
      const casing = id === 'Fan' ? NACELLE : CORE_CASING
      for (const row of [...LAYOUT[id].rotors, ...LAYOUT[id].stators]) {
        expect(row.tip, `${id} row at ${row.s}`).toBeLessThan(innerRadius(casing, row.s))
        expect(row.hub).toBeLessThan(row.tip)
      }
    }
  })

  it('turns no row fast enough to strobe at 60 fps, even at the fastest speed in the data', () => {
    // Nf and Nc never pass 2,400 and 9,300 rpm in FD003. Past half a blade pitch per frame, blades seem to run backwards.
    const top = { lp: 2400, hp: 9300 }
    for (const id of COMPONENT_IDS) {
      const { shaft, rotors } = LAYOUT[id]
      if (!shaft) continue
      for (const row of rotors) {
        const pitchesPerFrame = ((screenSpeed(top[shaft]) / (2 * Math.PI)) * row.count) / 60
        expect(pitchesPerFrame, id).toBeLessThan(0.35)
      }
    }
  })

  it('keeps the true ratio between the shafts and stops for a missing speed', () => {
    expect(screenSpeed(9060) / screenSpeed(2388)).toBeCloseTo(9060 / 2388, 10)
    expect(screenSpeed(60 * SLOWDOWN)).toBeCloseTo(2 * Math.PI, 10)
    expect(screenSpeed(0)).toBe(0)
    expect(screenSpeed(Number.NaN)).toBe(0)
  })
})
