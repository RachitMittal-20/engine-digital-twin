// The frame around every page (the root route's element in router.tsx): the glowing backdrop, the Sidebar, the
// TopBar fed by the current page's usePageHeader, and the page itself in <Outlet />. Also the skip link, so keyboard
// users can jump past the navigation, and <ScrollRestoration />: a link opens the new page at its top (the window would
// otherwise keep the old page's scroll position), while the browser's Back button returns to where you were.
// While the twin's opening shot plays (uiStore.immersive, set by pages/twin/useIntro.ts) the Sidebar and the TopBar are
// invisible and inert, then fade in. They keep their place, so the page does not move.
import { Outlet, ScrollRestoration } from 'react-router'
import { chromeFade } from '../lib/chromeFade'
import { cn } from '../lib/cn'
import { useUiStore } from '../state/uiStore'
import { Sidebar } from './Sidebar'
import { TopBar } from './TopBar'

export function AppShell() {
  const header = useUiStore((s) => s.header)
  const immersive = useUiStore((s) => s.immersive)
  return (
    <div className="page-glow flex min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-control focus:bg-violet focus:px-3 focus:py-2 focus:text-ink-on-accent"
      >
        Skip to content
      </a>
      <div inert={immersive} className={cn('shrink-0', chromeFade(immersive))}>
        <Sidebar />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <main id="main" tabIndex={-1} className="mx-auto flex w-full max-w-[90rem] flex-1 flex-col gap-6 px-4 py-6 outline-none sm:px-6 lg:px-8 lg:py-8">
          <div inert={immersive} className={chromeFade(immersive)}>
            <TopBar header={header} />
          </div>
          <Outlet />
        </main>
      </div>
      <ScrollRestoration />
    </div>
  )
}
