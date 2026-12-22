// Unknown URL inside the app: says so and offers the way back.
import { Compass } from 'lucide-react'
import { Link } from 'react-router'
import { EmptyState } from '../components/EmptyState'
import { GlassCard } from '../components/GlassCard'
import { usePageHeader } from '../state/uiStore'

export function NotFoundPage() {
  usePageHeader({ title: 'Page not found' })
  return (
    <GlassCard padding="lg">
      <EmptyState
        icon={Compass}
        title="There is no page at this address"
        description="Check the link, or go back to the fleet overview."
        action={
          <Link to="/" className="rounded-control bg-violet px-3.5 py-2 text-body font-semibold text-ink-on-accent hover:bg-violet-ink">
            Go to overview
          </Link>
        }
      />
    </GlassCard>
  )
}
