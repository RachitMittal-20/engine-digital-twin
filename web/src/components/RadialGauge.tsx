// A gauge drawn as a compressor stage seen end-on: N swept blades on a 270° arc, lit up to the value. This is the
// design system's signature element (docs/design-system.md). Used for fleet availability (step 7) and engine health on
// the twin page. Exposed as role="meter" with the formatted value as text, so it is not a picture-only number.
import type { EngineStatus } from '../api/types'
import { cn } from '../lib/cn'
import { STATUS } from '../lib/status'

export interface RadialGaugeProps {
  value: number
  max?: number
  /** Accessible name and the line under the figure ("Availability"). */
  label: string
  /** The figure shown in the centre, already formatted ("85%"). */
  valueText: string
  /** Optional second line ("17 of 20 engines"). */
  caption?: string
  /** Colours the lit blades by status; otherwise `tone` is used. */
  status?: EngineStatus
  tone?: `--${string}`
  /** Pixel size of the square. */
  size?: number
  /** Number of blades. 40 reads as a stage without becoming a texture. */
  blades?: number
  className?: string
}

const SWEEP = 270 // degrees of arc; the gap sits at the bottom
const START = -135 // degrees from 12 o'clock, clockwise
const SKEW = 7 // degrees the blade tip leads its root: what makes a tick read as a blade

export function RadialGauge({
  value,
  max = 100,
  label,
  valueText,
  caption,
  status,
  tone = '--series-1',
  size = 176,
  blades = 40,
  className,
}: RadialGaugeProps) {
  const fraction = Math.min(1, Math.max(0, max > 0 ? value / max : 0))
  const lit = Math.round(fraction * blades)
  const color = `var(${status ? STATUS[status].color : tone})`

  const c = size / 2
  const outer = c - 6
  const inner = outer - size * 0.11
  // Polar to cartesian, angle in degrees from 12 o'clock, clockwise.
  const at = (r: number, deg: number) => {
    const rad = ((deg - 90) * Math.PI) / 180
    return [c + r * Math.cos(rad), c + r * Math.sin(rad)] as const
  }

  const step = SWEEP / (blades - 1)
  const paths = Array.from({ length: blades }, (_, i) => {
    const angle = START + i * step
    const [x1, y1] = at(inner, angle)
    const [x2, y2] = at(outer, angle + SKEW)
    return { d: `M${x1.toFixed(2)},${y1.toFixed(2)} L${x2.toFixed(2)},${y2.toFixed(2)}`, on: i < lit }
  })

  return (
    <figure className={cn('inline-flex flex-col items-center gap-2', className)}>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.round(value * 10) / 10}
        aria-valuetext={caption ? `${valueText}, ${caption}` : valueText}
        className="relative inline-grid place-items-center"
        style={{ width: size, height: size }}
      >
        <svg aria-hidden width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="absolute inset-0">
          {/* Hub ring: the casing the blades sit in. */}
          <circle cx={c} cy={c} r={inner - 6} fill="none" stroke="var(--glass-border)" strokeWidth={1} />
          {/* Unlit blades. */}
          <g stroke="rgb(255 255 255 / 0.09)" strokeWidth={3.2} strokeLinecap="round">
            {paths.filter((p) => !p.on).map((p) => <path key={p.d} d={p.d} />)}
          </g>
          {/* Lit blades with a soft glow; colour changes animate through the CSS transition (off under reduced motion). */}
          <g
            stroke={color}
            strokeWidth={3.2}
            strokeLinecap="round"
            style={{
              filter: `drop-shadow(0 0 5px color-mix(in oklab, ${color} 70%, transparent))`,
              transition: 'stroke var(--motion-base) var(--motion-ease)',
            }}
          >
            {paths.filter((p) => p.on).map((p) => <path key={p.d} d={p.d} />)}
          </g>
        </svg>
        <div className="relative flex flex-col items-center px-6 text-center">
          <span className="num text-figure font-medium text-ink-1">{valueText}</span>
          <span className="text-label text-ink-2">{label}</span>
        </div>
      </div>
      {/* The caption sits under the ring, not inside it, so it never runs into the hub. */}
      {caption && <figcaption className="text-caption text-ink-3">{caption}</figcaption>}
    </figure>
  )
}
