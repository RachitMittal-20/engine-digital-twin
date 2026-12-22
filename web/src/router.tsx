// Routes of the single-page app. AppShell frames every page; sections not built yet use PlaceholderPage with the
// sentence of what they will hold. Overview and Fleet (step 7) and /styleguide (step 6) load on demand (route `lazy`), so
// ECharts and the page code are not in the shell's first download. /engines/:id is a placeholder until step 8, so the
// Overview table rows and Fleet cards already have somewhere to go.
import { Activity, FileText, Settings, Wrench } from 'lucide-react'
import { createBrowserRouter } from 'react-router'
import { AppShell } from './components/AppShell'
import { NotFoundPage } from './pages/NotFoundPage'
import { PlaceholderPage } from './pages/PlaceholderPage'

export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppShell />,
    // Shown for the instant a lazy route (/styleguide) loads on a cold start: the empty backdrop, no flash of white.
    hydrateFallbackElement: <div className="page-glow min-h-dvh" />,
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
          const { EnginePlaceholderPage } = await import('./pages/EnginePlaceholderPage')
          return { Component: EnginePlaceholderPage }
        },
      },
      {
        path: 'twin',
        element: (
          <PlaceholderPage title="Digital twin" icon={Activity} coming="A 3D engine whose parts glow by their indicative health, with an x-ray view of the inner stages." />
        ),
      },
      {
        path: 'maintenance',
        element: <PlaceholderPage title="Maintenance" icon={Wrench} coming="The ranked service schedule and guided troubleshooting for each component." />,
      },
      {
        path: 'reports',
        element: <PlaceholderPage title="Reports" icon={FileText} coming="One-page PDF reports per engine, ready to download." />,
      },
      {
        path: 'settings',
        element: <PlaceholderPage title="Settings" icon={Settings} coming="Replay speed and display preferences." />,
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
])
