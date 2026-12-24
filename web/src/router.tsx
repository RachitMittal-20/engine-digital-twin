// Routes of the single-page app. AppShell frames every page; only pages that exist have a route (ADR-0052), and any
// other address shows NotFoundPage. Overview and Fleet (step 7), Engine and Maintenance (step 8), the 3D twin (step 9) and
// /styleguide (step 6) load on demand (route `lazy`), so ECharts, three.js and the page code are not in the shell's first
// download. A page whose code cannot be fetched, or that throws, shows RouteErrorPage inside the shell (ADR-0053).
// ServerGate holds the pages back while a sleeping server starts (ADR-0055).
// The sidebar links to these paths (components/Sidebar.tsx; routes.test.ts checks the two agree).
import { createBrowserRouter } from 'react-router'
import { AppShell } from './components/AppShell'
import { NotFoundPage } from './pages/NotFoundPage'
import { RouteErrorPage } from './pages/RouteErrorPage'
import { ServerGate } from './pages/ServerGate'

export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppShell />,
    // Shown for the instant a lazy route (/styleguide) loads on a cold start: the empty backdrop, no flash of white.
    hydrateFallbackElement: <div className="page-glow min-h-dvh" />,
    children: [
      {
        // No path: this level only waits for the server and catches errors, one step below AppShell, so the sidebar and
        // TopBar stay on screen. After 120 s ServerGate throws, and the same errorElement shows it.
        // RouteErrorPage is in the first download on purpose: it must work when nothing more can be fetched.
        element: <ServerGate />,
        errorElement: <RouteErrorPage />,
        children: [
          {
            index: true,
            lazy: async () => {
              const { OverviewPage } = await import('./pages/OverviewPage')
              return { Component: OverviewPage }
            },
          },
          {
            path: 'fleet',
            lazy: async () => {
              const { FleetPage } = await import('./pages/FleetPage')
              return { Component: FleetPage }
            },
          },
          {
            path: 'engines/:id',
            lazy: async () => {
              const { EnginePage } = await import('./pages/EnginePage')
              return { Component: EnginePage }
            },
          },
          {
            path: 'twin',
            lazy: async () => {
              const { TwinPage } = await import('./pages/TwinPage')
              return { Component: TwinPage }
            },
          },
          {
            path: 'maintenance',
            lazy: async () => {
              const { MaintenancePage } = await import('./pages/MaintenancePage')
              return { Component: MaintenancePage }
            },
          },
          {
            path: 'styleguide',
            lazy: async () => {
              const { StyleguidePage } = await import('./pages/StyleguidePage')
              return { Component: StyleguidePage }
            },
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
])
