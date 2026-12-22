// Number and text formatting used by every component that prints a value (KpiCard, DeltaPill, RadialGauge, tables).
// One place so "RUL 87.4 cycles" reads the same everywhere. Locale fixed to en-US ("12.9K", "1,284") for a stable demo. Tested in format.test.ts.

const LOCALE = 'en-US'

const cache = new Map<string, Intl.NumberFormat>()
function nf(min: number, max: number, compact = false): Intl.NumberFormat {
  const key = `${min}:${max}:${compact}`
  let f = cache.get(key)
  if (!f) {
    f = new Intl.NumberFormat(LOCALE, {
      minimumFractionDigits: min,
      maximumFractionDigits: max,
      ...(compact ? { notation: 'compact', compactDisplay: 'short' } : {}),
    })
    cache.set(key, f)
  }
  return f
}

/** "1,284", "12.9K" past 10,000 when `compact`; `digits` decimals otherwise. Null/NaN prints an en dash. */
export function formatNumber(value: number | null | undefined, digits = 0, compact = false): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '–'
  if (compact && Math.abs(value) >= 10_000) return nf(0, 1, true).format(value)
  return nf(digits, digits).format(value)
}

/** "87 cycles" / "1 cycle". RUL at the model cap prints "125+ cycles": the model cannot see further (ADR-0005). */
export function formatCycles(value: number | null | undefined, atCap = false): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '–'
  const n = Math.round(value)
  return `${formatNumber(n)}${atCap ? '+' : ''} ${n === 1 && !atCap ? 'cycle' : 'cycles'}`
}

/** 0.731 -> "73%" (`digits` decimals). Input is a fraction. */
export function formatPercent(fraction: number | null | undefined, digits = 0): string {
  if (fraction === null || fraction === undefined || !Number.isFinite(fraction)) return '–'
  return `${nf(digits, digits).format(fraction * 100)}%`
}

/** Milliseconds with sensible precision: "0.53 ms", "12.4 ms", "1,204 ms". */
export function formatMs(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '–'
  const digits = value < 1 ? 2 : value < 100 ? 1 : 0
  return `${formatNumber(value, digits)} ms`
}

/** Signed change: "+4.2", "−1.0", "0.0". Uses a real minus sign so the column lines up in the mono face. */
export function formatSigned(value: number, digits = 1): string {
  const rounded = Number(value.toFixed(digits))
  if (rounded === 0) return nf(digits, digits).format(0)
  const body = nf(digits, digits).format(Math.abs(rounded))
  return rounded > 0 ? `+${body}` : `\u2212${body}`
}

/** "just now", "12 s ago", "3 min ago", "2 h ago" from an epoch-ms timestamp. `now` is passed in for tests. */
export function formatAgo(epochMs: number, now: number = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - epochMs) / 1000))
  if (seconds < 5) return 'just now'
  if (seconds < 60) return `${seconds} s ago`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  return `${Math.round(minutes / 60)} h ago`
}

const dateFormat = new Intl.DateTimeFormat(LOCALE, { weekday: 'short', month: 'short', day: 'numeric' })

/** "Thu, Dec 24" from an ISO 8601 string (the planner's service date, shown in local time). Invalid input prints an en dash. */
export function formatDate(iso: string | null | undefined): string {
  const ms = iso ? Date.parse(iso) : Number.NaN
  return Number.isFinite(ms) ? dateFormat.format(ms) : '–'
}
