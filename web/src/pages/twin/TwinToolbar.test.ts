// Tests for the report download on the twin page (pages/twin/TwinToolbar.tsx, ADR-0057), rendered to HTML: these tests
// run in Node. VITE_API_BASE is read when the modules load, so each case loads them afresh, React included.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EngineSnapshot } from '../../api/types'

const RENDER = 'https://example.onrender.com'
// Only what the toolbar and the Engine page's header read.
const engine = (id: number) => ({ id, status: 'Watch', health: 55, cycle: 80, totalCycles: 200, rul: 60, rulAtCap: false }) as EngineSnapshot
const ignore = () => {}

async function load(base: string | undefined) {
  vi.resetModules()
  vi.stubEnv('VITE_API_BASE', base)
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { TwinToolbar } = await import('./TwinToolbar')
  const { EngineHeader } = await import('../engine/EngineHeader')
  return {
    toolbar: (reportFor: number | null, compact = false) =>
      renderToStaticMarkup(
        createElement(TwinToolbar, { engines: [engine(7), engine(12)], selected: reportFor, departed: false, onEngine: ignore, reportFor, compact, casing: 'xray', onCasing: ignore }),
      ),
    // `final` leaves out the link to the twin, which would need a router.
    header: (id: number) => renderToStaticMarkup(createElement(EngineHeader, { engine: engine(id), plan: null, final: true })),
  }
}

/** The report link's opening tag, without its looks. */
function reportLink(html: string) {
  const tag = html.match(/<a [^>]*report\.pdf[^>]*>/)?.[0] ?? ''
  return Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]).filter(([name]) => name !== 'class'))
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('report download on the twin page', () => {
  it.each([
    ['on the same origin', undefined, ''],
    ['on another origin', RENDER, RENDER],
  ])('points to the selected engine and follows it, API %s', async (_name, base, origin) => {
    const { toolbar } = await load(base)
    expect(reportLink(toolbar(7)).href).toBe(`${origin}/api/engines/7/report.pdf`)
    expect(reportLink(toolbar(12)).href).toBe(`${origin}/api/engines/12/report.pdf`)
  })

  it.each([['same origin', undefined], ['another origin', RENDER]])('is the same link as on the Engine page, %s', async (_name, base) => {
    const { toolbar, header } = await load(base)
    const link = reportLink(toolbar(7))
    expect(link).toEqual(reportLink(header(7)))
    expect(link).toMatchObject({ rel: 'noopener', download: '' }) // the bare attribute
    expect(link.target).toBe(base ? '_blank' : undefined)
  })

  it('is a disabled button without an engine, not a link', async () => {
    const html = (await load(undefined)).toolbar(null)
    expect(html).not.toContain('report.pdf')
    expect(html).toMatch(/<button[^>]* disabled=""[^>]*>.*Download report/s)
  })

  it('keeps its name when only the icon is shown', async () => {
    const html = (await load(undefined)).toolbar(7, true)
    expect(reportLink(html)).toMatchObject({ href: '/api/engines/7/report.pdf', title: 'Download report' })
    expect(html).toContain('<span class="sr-only">Download report</span>')
    expect(html).toContain('<legend class="sr-only">Casing</legend>')
  })
})
