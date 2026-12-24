// What the app says when a page cannot be shown (pages/RouteErrorPage.tsx, ADR-0053). Three cases need different advice:
// the server did not wake up (pages/ServerGate.tsx, ADR-0055), the page's code could not be fetched (every page is a
// separate file, router.tsx), or the page itself threw an error.
// Browsers word a failed import() differently, so the three known messages are matched. Pure, tested in routeError.test.ts.
import { ServerAsleepError } from './serverWake'

export interface RouteErrorText {
  title: string
  description: string
  /** The browser's or the code's own message, shown small so it can be reported. */
  detail: string
}

// Chromium: "Failed to fetch dynamically imported module"; Firefox: "error loading dynamically imported module";
// Safari: "Importing a module script failed".
const LOAD_FAILURE = /dynamically imported module|importing a module script failed/i

export function describeRouteError(error: unknown): RouteErrorText {
  const detail = error instanceof Error ? error.message : String(error)
  if (error instanceof ServerAsleepError) {
    return {
      title: 'This page did not load',
      description: 'The simulation server did not start in two minutes. Wait until the indicator at the top says Live, then reload, or reload now to try again.',
      detail,
    }
  }
  if (LOAD_FAILURE.test(detail)) {
    return {
      title: 'This page did not load',
      description: 'Its code could not be fetched from the server. Check that the server is running, wait until the indicator at the top says Live, then reload.',
      detail,
    }
  }
  return {
    title: 'This page stopped with an error',
    description: 'Reload to start it again. The other pages in the sidebar still work.',
    detail,
  }
}
