// Stand-in for the sections built in later steps (Overview and Fleet in step 7, the twin in step 8+, ...). It sets the
// real page header, so the shell, nav and TopBar can be judged now, and says plainly what will appear here.
import type { LucideIcon } from 'lucide-react'
import { EmptyState } from '../components/EmptyState'
import { GlassCard } from '../components/GlassCard'
import { usePageHeader } from '../state/uiStore'
import { useFleetStore } from '../state/fleetStore'

export interface PlaceholderPageProps {
  title: string
  subtitle?: string
  icon: LucideIcon
  /** What this page will hold, in one sentence. */
  coming: string
}

export function PlaceholderPage({ title, subtitle, icon, coming }: PlaceholderPageProps) {
  const engines = useFleetStore((s) => s.snapshot?.engines.length)
  usePageHeader({ title, subtitle: subtitle ?? (engines ? `${engines} engines replaying the FD003 test set` : 'Waiting for the live fleet') })
  return (
    <GlassCard padding="lg">
      <EmptyState icon={icon} title={`${title} is not built yet`} description={coming} />
    </GlassCard>
  )
}
