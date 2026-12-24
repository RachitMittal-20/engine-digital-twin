// Page load measurements of built web apps in Chrome. Prints JSON.
//   node web.mjs [--runs 10] --api path label=distDir [label=distDir ...]
// Each dist is served by `vite preview` (which proxies /api and /hubs to the API started here); builds take turns run by
// run. Every run uses a fresh browser, so nothing is cached. Times are from the start of navigation:
//   fcpMs     first contentful paint (the empty shell)
//   valuesMs  the Overview shows live fleet values: KPI cards and the priority table ("first meaningful paint")
//   chartMs   the Overview's chart is drawn
// Each is measured as is and with the CPU slowed 4 times, standing in for a weaker laptop.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { chromium } from 'playwright-core'
import { REPO, machine, sleep, startApi, stats, stop } from './common.mjs'

const API_PORT = 5091
const args = process.argv.slice(2)
const flags = { runs: 10 }
const builds = []
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--runs') flags.runs = Number(args[++i])
  else if (args[i] === '--api') flags.api = args[++i]
  else {
    const [label, dist] = args[i].split('=')
    builds.push({ label, dist: resolve(dist), url: `http://127.0.0.1:${4173 + builds.length}` })
  }
}
if (!flags.api || builds.length === 0) throw new Error('usage: node web.mjs [--runs N] --api path label=distDir ...')

const api = await startApi(flags.api, API_PORT)
const servers = []
try {
  for (const build of builds) servers.push(await serve(build))
  const before = machine()

  const results = builds.map((b) => ({ label: b.label, timings: {}, downloaded: {} }))
  for (const [i, build] of builds.entries()) {
    for (const route of ['/', '/twin']) results[i].downloaded[route] = await downloaded(build, route)
  }
  for (const throttle of [1, 4]) {
    const samples = builds.map(() => ({ fcpMs: [], valuesMs: [], chartMs: [] }))
    for (let run = 0; run < flags.runs; run++) {
      for (const [i, build] of builds.entries()) {
        const timing = await load(build.url, throttle)
        for (const [name, value] of Object.entries(timing)) samples[i][name].push(value)
      }
    }
    for (const [i, sample] of samples.entries()) {
      results[i].timings[`cpu${throttle}x`] = Object.fromEntries(Object.entries(sample).map(([name, values]) => [name, stats(values)]))
    }
  }
  console.log(JSON.stringify({ before, after: machine(), results }, null, 2))
} finally {
  for (const server of servers) server.kill()
  await stop(api.child)
}

async function serve(build) {
  const port = new URL(build.url).port
  const server = spawn(
    process.execPath,
    [join(REPO, 'web/node_modules/vite/bin/vite.js'), 'preview', '--outDir', build.dist, '--host', '127.0.0.1', '--port', port, '--strictPort', '--bypass-lock'],
    { cwd: join(REPO, 'web'), env: { ...process.env, API_TARGET: `http://127.0.0.1:${API_PORT}` }, stdio: ['ignore', 'pipe', 'pipe'] },
  )
  let log = ''
  server.stdout.on('data', (chunk) => (log += chunk))
  server.stderr.on('data', (chunk) => (log += chunk))
  for (let i = 0; i < 600 && server.exitCode === null; i++) {
    try {
      if ((await fetch(build.url)).ok) return server
    } catch {
      // not listening yet
    }
    await sleep(50)
  }
  server.kill()
  throw new Error(`vite preview did not start for ${build.dist} (exit ${server.exitCode}):\n${log}`)
}

// Runs in the page before any of its code: notes when the values, and the chart, have been painted.
function watch() {
  const found = {}
  window.__found = found
  const checks = {
    valuesMs: () => document.querySelector('main table tbody tr') !== null && document.querySelector('main').textContent.includes('Fleet health'),
    chartMs: () => document.querySelector('main canvas') !== null,
  }
  const look = () => {
    for (const [name, ready] of Object.entries(checks)) {
      if (found[name] === undefined && ready()) {
        found[name] = null
        // A frame callback runs before its frame is painted, so take the one after it.
        requestAnimationFrame(() => requestAnimationFrame(() => (found[name] = performance.now())))
      }
    }
  }
  new MutationObserver(look).observe(document, { childList: true, subtree: true })
}

async function load(url, throttle) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal'] })
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
    const session = await page.context().newCDPSession(page)
    await session.send('Emulation.setCPUThrottlingRate', { rate: throttle })
    await page.addInitScript(watch)
    await page.goto(url)
    await page.waitForFunction(
      () => window.__found.valuesMs > 0 && window.__found.chartMs > 0 && performance.getEntriesByName('first-contentful-paint').length > 0,
      null,
      { timeout: 60_000 },
    )
    return await page.evaluate(() => ({ // awaited here: the browser closes right after
      fcpMs: performance.getEntriesByName('first-contentful-paint')[0].startTime,
      valuesMs: window.__found.valuesMs,
      chartMs: window.__found.chartMs,
    }))
  } finally {
    await browser.close()
  }
}

// The scripts and styles a route fetches on a first visit, compressed here with gzip so that the server does not matter.
async function downloaded(build, route) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal'] })
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    const files = new Set()
    page.on('request', (request) => {
      const { pathname } = new URL(request.url())
      if (/\.(js|css)$/.test(pathname)) files.add(pathname)
    })
    await page.goto(build.url + route)
    await page.waitForTimeout(4_000)
    let jsGzip = 0
    let cssGzip = 0
    for (const file of files) {
      const size = gzipSync(readFileSync(join(build.dist, file))).length
      if (file.endsWith('.js')) jsGzip += size
      else cssGzip += size
    }
    return { files: files.size, jsGzipBytes: jsGzip, cssGzipBytes: cssGzip }
  } finally {
    await browser.close()
  }
}
