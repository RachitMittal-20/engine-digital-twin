// Stands between AppShell and the page (router.tsx, ADR-0055). Usually it is the page. While the API wakes up it is the
// waking screen, and after 120 s without an answer it throws, so the route's errorElement (RouteErrorPage, ADR-0053)
// takes over. The page itself is not mounted meanwhile: when the server answers it starts fresh and loads its data.
import { Outlet } from 'react-router'
import { HEALTH_URL } from '../api/base'
import { ServerAsleepError, elapsedSeconds, gateView } from '../lib/serverWake'
import { useNow } from '../lib/useNow'
import { useFleetStore } from '../state/fleetStore'
import { useServerStore } from '../state/serverStore'
import { usePageHeader } from '../state/uiStore'
import { WakingNotice } from './WakingNotice'

export function ServerGate() {
  const phase = useServerStore((s) => s.phase)
  const hasLiveData = useFleetStore((s) => s.snapshot !== null)
  const view = gateView(phase, hasLiveData)
  if (view === 'failed') throw new ServerAsleepError(new URL(HEALTH_URL, window.location.href).href)
  return view === 'waking' ? <Waking /> : <Outlet />
}

// Its own component, so the one-second clock runs only while this screen is up.
function Waking() {
  const startedAt = useServerStore((s) => s.startedAt)
  const now = useNow(1000)
  usePageHeader({ title: 'Starting up' })
  return <WakingNotice seconds={elapsedSeconds(startedAt, now)} />
}
