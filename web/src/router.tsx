// Routes of the single-page app. AppShell frames every page; sections not built yet use PlaceholderPage with the
// sentence of what they will hold (step 7 builds Overview and Fleet, later steps the rest). /styleguide is step 6's page,
// loaded on demand (route `lazy`) so its chart code is not in the first download of the dashboard.
import { Activity, Boxes, FileText, LayoutDashboard, Settings, Wrench } from 'lucide-react'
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
        element: (
          <PlaceholderPage title="Overview" icon={LayoutDashboard} coming="Fleet KPIs, the health trend, availability and the engines that need attention first." />
        ),
      },
      {
        path: 'fleet',
        element: <PlaceholderPage title="Fleet" icon={Boxes} coming="Every engine with its health, predicted remaining life and status, sortable and filterable." />,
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
