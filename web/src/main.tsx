// Entry point. Order matters: fonts and global CSS first (the ECharts theme reads CSS variables), then the router.
// MotionConfig reducedMotion="user" makes every framer-motion animation honour prefers-reduced-motion.
// connectFleet() opens the one SignalR connection for the whole app (state/fleetStore.ts); watchServerStart() finds out
// whether the server first has to wake up (state/serverStore.ts, ADR-0055).
import '@fontsource-variable/ibm-plex-sans/wght.css'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import './styles/index.css'

import { MotionConfig } from 'framer-motion'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router/dom'
import { router } from './router'
import { connectFleet } from './state/fleetStore'
import { watchServerStart } from './state/serverStore'

connectFleet()
void watchServerStart()

const root = document.getElementById('root')
if (!root) throw new Error('index.html has no #root element')

createRoot(root).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <RouterProvider router={router} />
    </MotionConfig>
  </StrictMode>,
)
