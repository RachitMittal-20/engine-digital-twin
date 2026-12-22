// Our own mark: a fan disc of seven swept blades in a ring (same drawing as public/favicon.svg). Not based on any
// real manufacturer's logo (project rules, "No real branding"). Shown at the top of the Sidebar.
import { useId } from 'react'

export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  const id = useId()
  const gradient = `${id}-g`
  const blade = `${id}-b`
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 32 32" className={className}>
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#b49bff" />
          <stop offset="1" stopColor="var(--accent-teal)" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill="#140f24" stroke="var(--glass-border)" />
      <circle cx="16" cy="16" r="11" fill="none" stroke={`url(#${gradient})`} strokeWidth="1.6" />
      <g fill={`url(#${gradient})`}>
        <path id={blade} d="M16 16 C 17.5 12.5, 19.5 9.5, 22.2 7.6 C 21 11, 19 14, 16 16 Z" />
        {[1, 2, 3, 4, 5, 6].map((k) => (
          <use key={k} href={`#${blade}`} transform={`rotate(${((360 / 7) * k).toFixed(2)} 16 16)`} />
        ))}
      </g>
      <circle cx="16" cy="16" r="2.6" fill="#140f24" stroke={`url(#${gradient})`} strokeWidth="1.2" />
    </svg>
  )
}
