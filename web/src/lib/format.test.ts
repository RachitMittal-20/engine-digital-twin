// lib/format.ts: the strings every component prints.
import { describe, expect, it } from 'vitest'
import { formatAgo, formatCycles, formatDate, formatMs, formatNumber, formatPercent, formatSigned } from './format'

describe('format', () => {
  it('formats numbers, compact past 10,000, and a dash for missing values', () => {
    expect(formatNumber(1284)).toBe('1,284')
    expect(formatNumber(87.44, 1)).toBe('87.4')
    expect(formatNumber(12_900, 0, true)).toBe('12.9K')
    expect(formatNumber(null)).toBe('–')
    expect(formatNumber(Number.NaN)).toBe('–')
  })

  it('prints cycles, with 125+ at the model cap', () => {
    expect(formatCycles(87.4)).toBe('87 cycles')
    expect(formatCycles(1)).toBe('1 cycle')
    expect(formatCycles(125, true)).toBe('125+ cycles')
  })

  it('prints percentages, milliseconds and signed changes', () => {
    expect(formatPercent(0.731)).toBe('73%')
    expect(formatMs(0.529)).toBe('0.53 ms')
    expect(formatMs(12.44)).toBe('12.4 ms')
    expect(formatSigned(4.21)).toBe('+4.2')
    expect(formatSigned(-1)).toBe('\u22121.0')
    expect(formatSigned(-0.04)).toBe('0.0')
  })

  it('says how long ago', () => {
    const now = 1_000_000
    expect(formatAgo(now - 2_000, now)).toBe('just now')
    expect(formatAgo(now - 12_000, now)).toBe('12 s ago')
    expect(formatAgo(now - 180_000, now)).toBe('3 min ago')
  })

  it('prints a short date, and a dash for a bad one', () => {
    expect(formatDate('2026-12-24T12:00:00Z')).toBe('Thu, Dec 24') // noon UTC is Dec 24 in every zone from UTC-11 to UTC+11
    expect(formatDate('not a date')).toBe('–')
    expect(formatDate(null)).toBe('–')
  })
})
