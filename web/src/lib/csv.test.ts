// toCsv / planToCsv (lib/csv.ts): quoting, line ends, column order.
import { describe, expect, it } from 'vitest'
import type { MaintenancePlan } from '../api/types'
import { PLAN_COLUMNS, planFileName, planToCsv, toCsv } from './csv'

describe('toCsv', () => {
  it('writes a header, CRLF line ends and a final line end', () => {
    expect(toCsv(['a', 'b'], [[1, 'x'], [2, 'y']])).toBe('a,b\r\n1,x\r\n2,y\r\n')
  })

  it('quotes cells with commas, quotes or line breaks, and doubles inner quotes', () => {
    expect(toCsv(['t'], [['HPC drift, Fan drift'], ['say "hi"'], ['two\nlines']])).toBe('t\r\n"HPC drift, Fan drift"\r\n"say ""hi"""\r\n"two\nlines"\r\n')
  })

  it('leaves plain text and numbers unquoted', () => {
    expect(toCsv(['n'], [[1.5], ['RUL 22']])).toBe('n\r\n1.5\r\nRUL 22\r\n')
  })
})

describe('planToCsv', () => {
  const plan: MaintenancePlan = {
    tick: 42, time: '2026-12-23T09:00:00Z', safetyMarginCycles: 30, cyclesPerDay: 6,
    items: [{
      rank: 1, engineId: 26, currentCycle: 150, predictedRul: 22.4, serviceCycle: 150, cyclesUntilService: 0, daysUntilService: 0,
      serviceDate: '2026-12-23T09:00:00+00:00', priority: 'Immediate', status: 'Critical', health: 18.2,
      reason: 'HPC drift + Fan drift + RUL 22', affectedDerived: [],
    }],
  }

  it('has one header row with the documented columns, then one row per plan line', () => {
    const lines = planToCsv(plan).trimEnd().split('\r\n')
    expect(lines[0]).toBe(PLAN_COLUMNS.join(','))
    expect(lines).toHaveLength(2)
    expect(lines[1]).toBe('1,26,Immediate,Critical,18.2,22.4,150,150,0,0,2026-12-23T09:00:00+00:00,HPC drift + Fan drift + RUL 22')
  })

  it('names the file after the tick', () => {
    expect(planFileName(plan)).toBe('maintenance-plan-tick-42.csv')
  })
})
