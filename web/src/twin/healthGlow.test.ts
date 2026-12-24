// Checks the health-to-glow rule (healthGlow.ts, ADR-0042).
import { describe, expect, it } from 'vitest'
import { CRITICAL_GLOW, WATCH_GLOW, componentStatus, healthGlow, roleText } from './healthGlow'

describe('healthGlow', () => {
  it('leaves a Healthy part as bare metal, whatever its role', () => {
    for (const score of [100, 85, 70]) {
      expect(healthGlow(score, 'RootCauseCandidate')).toEqual({ status: 'Healthy', intensity: 0 })
      expect(healthGlow(score, 'Derived').intensity).toBe(0)
    }
  })

  it('glows in the colour of the status pill, limits included', () => {
    expect([69.9, 40, 39.9, 0].map((s) => healthGlow(s, 'RootCauseCandidate').status)).toEqual(['Watch', 'Watch', 'Critical', 'Critical'])
    expect(healthGlow(69.9, 'RootCauseCandidate').intensity).toBeGreaterThanOrEqual(WATCH_GLOW.from)
  })

  it('never dims as health falls, and every Critical part is brighter than any Watch part of its role', () => {
    for (const role of ['RootCauseCandidate', 'Derived'] as const) {
      let last = 0
      for (let score = 100; score >= 0; score -= 0.5) {
        const { intensity } = healthGlow(score, role)
        expect(intensity).toBeGreaterThanOrEqual(last)
        last = intensity
      }
    }
    expect(healthGlow(39.9, 'RootCauseCandidate').intensity).toBeGreaterThan(healthGlow(40, 'RootCauseCandidate').intensity * 1.3)
    expect(healthGlow(0, 'RootCauseCandidate').intensity).toBe(CRITICAL_GLOW.to)
  })

  it('gives a derived part exactly half the light of a root cause at the same health (ADR-0015)', () => {
    for (const score of [65, 41, 39, 12, 0]) expect(healthGlow(score, 'Derived').intensity).toBeCloseTo(healthGlow(score, 'RootCauseCandidate').intensity / 2)
  })
})

it('uses the server bands, limits included in the upper band', () => {
  expect([70, 69.99, 40, 39.99].map(componentStatus)).toEqual(['Healthy', 'Watch', 'Watch', 'Critical'])
})

it('never calls a derived part a cause', () => {
  expect(roleText('Derived', 10)).toBe('Affected (derived)')
  expect(roleText('Derived', 90)).toBe('Derived')
  expect(roleText('RootCauseCandidate', 10)).toBe('Root-cause candidate')
})
