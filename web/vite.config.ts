/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Where the ASP.NET Core API listens in development (server/src/EngineTwin.Api/Properties/launchSettings.json).
// Port 5080, not 5000: macOS uses 5000 for AirPlay Receiver. Override with API_TARGET=http://host:port npm run dev.
const apiTarget = process.env.API_TARGET ?? 'http://localhost:5080'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(), // Tailwind v4: reads @theme from src/styles/index.css, no tailwind.config.js
  ],
  server: {
    port: 5173,
    strictPort: true, // the API's dev CORS list names 5173 (ADR-0020); fail loudly instead of drifting to 5174
    proxy: {
      // REST endpoints (src/api/client.ts). Same-origin in the browser, so no CORS is involved in dev.
      '/api': { target: apiTarget, changeOrigin: true },
      // SignalR hub (src/state/fleetStore.ts). ws: true forwards the WebSocket upgrade.
      '/hubs': { target: apiTarget, changeOrigin: true, ws: true },
    },
  },
  build: {
    // Measured chunks (docs/performance.md): three.js 746 kB and ECharts ~583 kB before gzip, both loaded only by the pages
    // that need them. React Three Fiber registers all of three.js, so it cannot be cut down further. 800 kB is just above
    // it, which keeps the warning meaningful for real regressions.
    chunkSizeWarningLimit: 800,
    rolldownOptions: {
      output: {
        codeSplitting: {
          // Without this the twin page is one 1.16 MB chunk. With three.js on its own both parts are smaller, and
          // a change to our page does not make browsers fetch three.js again. Only /twin loads either (router.tsx).
          includeDependenciesRecursively: false,
          groups: [{ name: 'three', test: /node_modules\/three\// }],
        },
      },
    },
  },
  test: {
    environment: 'node',          // the tested modules are pure functions; no DOM needed
    include: ['src/**/*.test.ts'],
  },
})
