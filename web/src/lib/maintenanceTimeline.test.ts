// buildTimeline (lib/maintenanceTimeline.ts): day boundaries, counts per priority, the horizon, past dates.
import { describe, expect, it } from 'vitest'
import type { ServicePriority, ServiceRecommendation } from '../api/types'
import { HORIZON_DAYS, buildTimeline } from './maintenanceTimeline'

// Local-time dates, so the tests hold in any time zone.
const now = new Date(2026, 11, 23, 22, 30) // Wed 23 Dec, 22:30 local
const at = (dayOffset: number, hour = 9) => new Date(2026, 11, 23 + dayOffset, hour).toISOString()

function item(engineId: number, serviceDate: string, priority: ServicePriority = 'Medium'): ServiceRecommendation {
  return {
    rank: engineId, engineId, currentCycle: 100, predictedRul: 80, serviceCycle: 150, cyclesUntilService: 50, daysUntilService: 8,
    serviceDate, priority, status: 'Watch', health: 55, reason: 'HPC drift + RUL 80', affectedDerived: [],
  }
}

describe('buildTimeline', () => {
  it('has one entry per day of the horizon, empty days included', () => {
    const t = buildTimeline([], now)
    expect(t.days).toHaveLength(HORIZON_DAYS)
    expect(t.days.map((d) => d.dayIndex)).toEqual(Array.from({ length: HORIZON_DAYS }, (_, i) => i))
    expect(t.within).toBe(0)
    expect(t.later).toBe(0)
  })

  it('labels the first two days and prints dates after that', () => {
    const t = buildTimeline([], now)
    expect(t.days[0]!.label).toBe('Today')
    expect(t.days[1]!.label).toBe('Tomorrow')
    expect(t.days[2]!.label).toBe('Fri, Dec 25')
    expect(t.days[2]!.axisLabel).toBe('Fri 25')
  })

  it('groups by local calendar day, not by 24-hour distance', () => {
    // 22:30 now; 01:00 the next morning is 2.5 hours away but already "Tomorrow".
    const t = buildTimeline([item(1, at(0, 23)), item(2, at(1, 1)), item(3, at(1, 23))], now)
    expect(t.days[0]!.items.map((i) => i.engineId)).toEqual([1])
    expect(t.days[1]!.items.map((i) => i.engineId)).toEqual([2, 3])
  })

  it('counts items per priority on each day and keeps plan order inside a day', () => {
    const t = buildTimeline([item(1, at(2), 'High'), item(2, at(2), 'Low'), item(3, at(2), 'High')], now)
    expect(t.days[2]!.counts).toEqual({ Immediate: 0, High: 2, Medium: 0, Low: 1 })
    expect(t.days[2]!.items.map((i) => i.engineId)).toEqual([1, 2, 3])
  })

  it('counts items beyond the horizon instead of drawing them', () => {
    const t = buildTimeline([item(1, at(13)), item(2, at(14)), item(3, at(40))], now)
    expect(t.days[13]!.items.map((i) => i.engineId)).toEqual([1])
    expect(t.later).toBe(2)
    expect(t.within).toBe(1)
  })

  it('treats a date in the past as due today', () => {
    const t = buildTimeline([item(1, at(-3))], now)
    expect(t.days[0]!.items).toHaveLength(1)
  })
})
