/// <reference types="vite/client" />
// The build-time settings of the web app. Vite replaces import.meta.env.VITE_* with their values when it builds.

interface ImportMetaEnv {
  /** Origin of the API, e.g. https://example.onrender.com. Empty or unset: the page's own origin. Read by api/base.ts. */
  readonly VITE_API_BASE?: string
}
