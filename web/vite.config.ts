/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'

// Where the ASP.NET Core API listens in development (server/src/EngineTwin.Api/Properties/launchSettings.json).
// Port 5080, not 5000: macOS uses 5000 for AirPlay Receiver. Override with API_TARGET=http://host:port npm run dev.
const apiTarget = process.env.API_TARGET ?? 'http://localhost:5080'

// React Three Fiber creates a THREE.Clock, which three.js has deprecated. This swaps that one constructor for FrameClock
// (src/twin/frameClock.ts), which is built on THREE.Timer (ADR-0054). It runs in the production build and, through
// optimizeDeps, when the dev server prepares its packages. If a fiber update no longer has the line, the build stops
// and says so: then this plugin and frameClock.ts can probably go.
function fiberFrameClock(): Plugin {
  // Forward slashes, so the import also works when the release is built on Windows.
  const frameClock = fileURLToPath(new URL('./src/twin/frameClock.ts', import.meta.url)).replaceAll('\\', '/')
  const call = 'new THREE.Clock()'
  let sawFiber = false
  let replaced = false
  return {
    name: 'fiber-frame-clock',
    transform(code, id) {
      if (!/node_modules[\\/]@react-three[\\/]fiber[\\/]/.test(id)) return null
      sawFiber = true
      if (!code.includes(call)) return null
      replaced = true
      // Added at the end of the file, on its last line, so the lines of the package keep their numbers.
      return { code: `${code.replaceAll(call, 'new FrameClock()')}\nimport { FrameClock } from ${JSON.stringify(frameClock)};\n`, map: null }
    },
    buildEnd(error) {
      if (!error && sawFiber && !replaced) this.error(`@react-three/fiber no longer contains "${call}": see ADR-0054.`)
    },
  }
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(), // Tailwind v4: reads @theme from src/styles/index.css, no tailwind.config.js
    fiberFrameClock(),
  ],
  // The dev server bundles packages once, outside the plugins above, so the swap is named here too.
  optimizeDeps: { rolldownOptions: { plugins: [fiberFrameClock()] } },
  server: {
    port: 5173,
    strictPort: true, // the API's dev CORS list names 5173 (ADR-0020); fail loudly instead of drifting to 5174
    proxy: {
      // REST endpoints (src/api/client.ts). Same-origin in the browser, so no CORS is involved in dev.
      '/api': { target: apiTarget, changeOrigin: true },
      // Asked on the first load to see whether the server is up (src/state/serverStore.ts). Without this line Vite would
      // answer it with index.html.
      '/health': { target: apiTarget, changeOrigin: true },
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
