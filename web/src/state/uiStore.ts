// View preferences and the page header (Zustand, ADR-0026). Separate from fleetStore so a tick never re-renders
// components that only care about the UI, and so the time range can persist in localStorage without server data.
//   range  : the TopBar's time-range pill; charts read it (step 7+). Persisted.
//   immersive : hides the sidebar and the top bar while the twin's opening shot plays (ADR-0047). Not persisted.
//   header : title, subtitle, export action and whether the time range applies, for the current page; set by
//            usePageHeader, drawn by AppShell's TopBar.
import { useEffect } from 'react'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

/** How many recent cycles charts show. Cycles, not days: the replay advances one cycle per tick. */
export type TimeRange = '50' | '200' | 'all'

export const TIME_RANGES: { value: TimeRange; label: string; description: string }[] = [
  { value: '50', label: '50 cycles', description: 'Last 50 cycles' },
  { value: '200', label: '200 cycles', description: 'Last 200 cycles' },
  { value: 'all', label: 'All', description: 'Everything kept (up to 500 cycles)' },
]

/** The TopBar's export button. `href` downloads a file; `onClick` runs an action. Omit for pages with nothing to export. */
export interface ExportAction {
  label: string
  href?: string
  onClick?: () => void
  disabled?: boolean
}

export interface PageHeader {
  title: string
  subtitle?: string
  exportAction?: ExportAction
  /** True on pages whose charts follow the time range. Without it the TopBar leaves the pill out, so it is never a dead control. */
  range?: boolean
}

interface UiStore {
  range: TimeRange
  header: PageHeader
  immersive: boolean
  setRange: (range: TimeRange) => void
  setHeader: (header: PageHeader) => void
  setImmersive: (immersive: boolean) => void
}

export const useUiStore = create<UiStore>()(
  persist(
    (set) => ({
      range: '200',
      header: { title: '' },
      immersive: false,
      setRange: (range) => set({ range }),
      setHeader: (header) => set({ header }),
      setImmersive: (immersive) => set({ immersive }),
    }),
    {
      name: 'engine-twin.ui',
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ range: s.range }), // only the preference survives a reload; the header belongs to the page
    },
  ),
)

/**
 * Declares the current page's header. Call at the top of each page component; AppShell's TopBar shows it and the
 * document title follows it. Re-runs when any field changes (pass stable values or memoise the export action).
 */
export function usePageHeader(header: PageHeader): void {
  const setHeader = useUiStore((s) => s.setHeader)
  const { title, subtitle, exportAction, range } = header
  useEffect(() => {
    setHeader({ title, subtitle, exportAction, range })
    document.title = title ? `${title} | Engine Twin` : 'Engine Twin'
  }, [setHeader, title, subtitle, exportAction, range])
}
