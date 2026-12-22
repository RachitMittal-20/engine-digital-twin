// A tiny trend line for KpiCard: 2px line, a 10% wash under it, a dot on the latest value. Plain SVG (no chart
// library): it has no axes or hover, and 4 of them render on every tick. Decorative; the card states the value.
import { useId } from 'react'
import { cn } from '../lib/cn'

export interface SparklineProps {
  values: number[]
  /** CSS variable of the series colour, e.g. '--series-1'. */
  color?: `--${string}`
  width?: number
  height?: number
  /** Fixes the vertical scale (e.g. [0, 100] for health) instead of fitting the data. */
  domain?: [number, number]
  className?: string
}

export function Sparkline({ values, color = '--series-1', width = 112, height = 36, domain, className }: SparklineProps) {
  const gradientId = useId()
  if (values.length < 2) return <svg aria-hidden width={width} height={height} className={className} />

  const pad = 4 // room for the end dot
  const [lo, hi] = domain ?? [Math.min(...values), Math.max(...values)]
  const span = hi - lo || 1
  const x = (i: number) => pad + (i / (values.length - 1)) * (width - 2 * pad)
  const y = (v: number) => pad + (1 - (v - lo) / span) * (height - 2 * pad)

  const line = values.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const area = `${line} L${x(values.length - 1).toFixed(1)},${height} L${x(0).toFixed(1)},${height} Z`
  const last = values[values.length - 1] ?? lo
  const stroke = `var(${color})`

  return (
    <svg aria-hidden width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={cn('overflow-visible', className)}>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={stroke} stopOpacity="0.28" />
          <stop offset="1" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradientId})`} />
      <path d={line} fill="none" stroke={stroke} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {/* End dot with a ring in the surface colour, so it stays legible where it crosses the line. */}
      <circle cx={x(values.length - 1)} cy={y(last)} r={3.5} fill={stroke} stroke="var(--bg-2)" strokeWidth={2} />
    </svg>
  )
}
