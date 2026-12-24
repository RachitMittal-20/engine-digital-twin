// Tests for the address of the API (api/base.ts, ADR-0055): same origin by default, one other origin when VITE_API_BASE
// is set, for REST, the hub, the PDF links and /health alike. The setting is read when the module loads, so each test
// loads the modules afresh.
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

const RENDER = 'https://example.onrender.com'

async function load(base: string | undefined) {
  vi.resetModules()
  vi.stubEnv('VITE_API_BASE', base)
  return { ...(await import('./base')), ...(await import('./client')) }
}

// Records the addresses that are fetched and answers each with `body`.
function stubFetch(body: unknown) {
  const urls: string[] = []
  vi.stubGlobal('fetch', (url: string) => {
    urls.push(url)
    return Promise.resolve(new Response(typeof body === 'string' ? body : JSON.stringify(body)))
  })
  return urls
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('VITE_API_BASE', () => {
  it.each([
    ['unset', undefined, ''],
    ['empty', '', ''],
    ['an origin', RENDER, RENDER],
    ['an origin with a trailing slash', `${RENDER}/`, RENDER],
  ])('%s: every address of the API follows it', async (_name, base, origin) => {
    const urls = stubFetch({ status: 'ok' })
    const api = await load(base)

    await api.getFleet()
    await api.getHistory(7, { last: 50 })
    await api.setReplaySpeed(2)
    await api.answerTroubleshooting('a b', 'yes')
    await api.checkHealth()

    expect(urls).toEqual([
      `${origin}/api/fleet`,
      `${origin}/api/engines/7/history?last=50`,
      `${origin}/api/replay/speed`,
      `${origin}/api/troubleshoot/a%20b/answer`,
      `${origin}/health`,
    ])
    expect(api.reportUrl(7)).toBe(`${origin}/api/engines/7/report.pdf`)
    expect(api.HUB_URL).toBe(`${origin}/hubs/fleet`)
  })

  it('opens a report from another origin in a new tab, where `download` would leave the app', async () => {
    expect((await load('')).reportTarget).toBeUndefined()
    expect((await load(RENDER)).reportTarget).toBe('_blank')
  })
})

describe('checkHealth', () => {
  it('needs the health answer itself, not a web page with status 200', async () => {
    const api = await load('')
    stubFetch({ status: 'ok' })
    expect(await api.checkHealth()).toBe(true)
    stubFetch('<!doctype html><div id="root"></div>') // what an SPA rewrite answers for an address it does not know
    expect(await api.checkHealth()).toBe(false)
  })
})

describe('source', () => {
  it('calls the API only through api/', () => {
    const src = fileURLToPath(new URL('..', import.meta.url))
    const around = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.ts$/.test(file) && !/^api[\\/]/.test(file))
      .filter((file) => /\bfetch\(|['"`]\/(api|hubs|health)\b/.test(readFileSync(`${src}/${file}`, 'utf8')))
    expect(around).toEqual([])
  })
})
