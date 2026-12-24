// Shown inside AppShell when a page's code cannot be fetched or the page throws (errorElement in router.tsx, ADR-0053).
// The sidebar and the live indicator stay, so the user can see whether the server is back and can open another page.
// The button reloads the whole document: a browser may remember a failed import(), so asking for it again is not enough.
import { RotateCw, ServerOff } from 'lucide-react'
import { useRouteError } from 'react-router'
import { Button } from '../components/Button'
import { EmptyState } from '../components/EmptyState'
import { GlassCard } from '../components/GlassCard'
import { describeRouteError } from '../lib/routeError'
import { usePageHeader } from '../state/uiStore'

export function RouteErrorPage() {
  const { title, description, detail } = describeRouteError(useRouteError())
  usePageHeader({ title: 'Page not available' })
  return (
    <GlassCard padding="lg">
      <EmptyState
        icon={ServerOff}
        tone="error"
        title={title}
        description={
          <>
            {description}
            <span className="mt-2 block break-words text-caption text-ink-3">{detail}</span>
          </>
        }
        action={
          <Button variant="primary" icon={RotateCw} onClick={() => window.location.reload()}>
            Reload page
          </Button>
        }
      />
    </GlassCard>
  )
}
