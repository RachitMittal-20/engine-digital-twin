// Where the API is (ADR-0055). One build-time setting, VITE_API_BASE, holds its origin when the web app is hosted apart
// from it (Vercel and Render). It is empty by default: then every address stays relative, so the Vite dev proxy, the
// Windows package and the Docker image, which serve page and API from one origin, need no setting.
// Every address of the API is built here or in client.ts with apiUrl (base.test.ts checks that nothing goes around it).

/** The setting without spaces or trailing slashes, so apiUrl never produces "//api". */
export const cleanBase = (value: string | undefined): string => (value ?? '').trim().replace(/\/+$/, '')

/** '' when the API is on the page's own origin. */
export const API_BASE = cleanBase(import.meta.env.VITE_API_BASE)

/** `path` starts with a slash: apiUrl('/api/fleet'). */
export const apiUrl = (path: string): string => API_BASE + path

/** The SignalR hub. Used by state/fleetStore.ts. */
export const HUB_URL = apiUrl('/hubs/fleet')

/** Answers when the server is up. Used by checkPing (client.ts) for the waking screen. Not /health: blockers stop it. */
export const PING_URL = apiUrl('/api/ping')
