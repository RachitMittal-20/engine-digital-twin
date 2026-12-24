// Checks that the sidebar (components/Sidebar.tsx) and the router (router.tsx) agree, and that the unbuilt Reports and
// Settings sections are offered by neither (ADR-0052). The two files are read as text, as lib/tokens.test.ts reads the
// tokens: importing the router needs a browser, and these tests run in Node.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
const sidebar = read('./components/Sidebar.tsx')
const router = read('./router.tsx')

const links = [...sidebar.matchAll(/\bto: '([^']+)'/g)].map((m) => m[1])
// Route paths are written without the leading slash; the index route is "/".
const routes = ['/', ...[...router.matchAll(/\bpath: '([^'*]+)'/g)].map((m) => `/${m[1]!.replace(/^\//, '')}`)]

describe('navigation', () => {
  it('has a route for every sidebar link', () => {
    expect(links).toContain('/maintenance')
    expect(links.filter((to) => !routes.includes(to!))).toEqual([])
  })

  it('offers no Reports or Settings page', () => {
    for (const path of ['/reports', '/settings']) {
      expect(links).not.toContain(path)
      expect(routes).not.toContain(path)
    }
  })

  it('catches page errors inside the shell with a screen from the first download', () => {
    // ADR-0053: without errorElement, React Router replaces the whole app with its developer error screen.
    expect(router).toContain('errorElement: <RouteErrorPage />')
    expect(router).toMatch(/^import \{ RouteErrorPage \}/m)
  })

  it('waits for a sleeping server on the same level, so giving up lands on that error screen', () => {
    // ADR-0055: ServerGate throws after 120 s. It must sit on the route that has the errorElement.
    expect(router).toMatch(/element: <ServerGate \/>,\s+errorElement: <RouteErrorPage \/>/)
  })
})
