// The full-page state while the API starts (ADR-0055): what is happening, why, and for how long so far. Drawn by
// pages/ServerGate.tsx in place of the page, inside AppShell. No store in here, so WakingNotice.test.ts can render it.
// Motion: one slow pulse behind the icon, and none under prefers-reduced-motion (`motion-safe:`). The seconds are
// outside the status region: a screen reader hears the message once, not a number every second.
import { Server } from 'lucide-react'
import { GlassCard } from '../components/GlassCard'

export function WakingNotice({ seconds }: { seconds: number }) {
  return (
    <GlassCard padding="lg" className="flex flex-1 flex-col items-center justify-center gap-5 py-16 text-center">
      <span aria-hidden className="relative grid size-14 place-items-center">
        <span className="absolute inset-0 rounded-pill bg-violet/14 ring-1 ring-inset ring-violet/25 motion-safe:animate-pulse" />
        <Server className="relative size-6 text-violet-ink" strokeWidth={1.75} />
      </span>
      <div role="status" className="max-w-md">
        <p className="text-h2 font-semibold text-ink-1">Starting the simulation server…</p>
        <p className="mt-2 text-body text-ink-2">Free hosting sleeps when idle; this takes up to a minute.</p>
      </div>
      <p className="text-label text-ink-3">
        <span className="num text-ink-2">{seconds}</span> s so far
      </p>
    </GlassCard>
  )
}
