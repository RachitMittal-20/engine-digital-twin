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
    // Measured chunks (docs/performance.md): app ~550 kB and the ECharts chunk ~590 kB before gzip. The default 500 kB
    // warning would fire on every build; 700 kB keeps it meaningful for real regressions.
    chunkSizeWarningLimit: 700,
  },
  test: {
    environment: 'node',          // the tested modules are pure functions; no DOM needed
    include: ['src/**/*.test.ts'],
  },
})
