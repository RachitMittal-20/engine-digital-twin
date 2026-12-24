// Frame rate of the /twin page in Chrome with GPU rendering. Prints JSON.
//   node twin.mjs [--on-screen] [--no-limit] [--rounds 4] --api path distDir
// --on-screen opens a real window (what a viewer sees); without it Chrome is headless, still drawing on the GPU.
// --no-limit switches off the frame limit and vsync: how fast the machine could draw, not what a screen shows.
// Draw calls and triangles are counted by wrapping the WebGL 2 draw functions, so every effect pass is included.
// States: intro (first visible picture until 4.1 s later), idle (sweep, pointer never moved), lensMoving (pointer
// crossing the casing), outlined (pointer on a part's row in the list, lens resting on the part). "late" is a frame
// of more than 20 ms. An empty page is measured first as the control.
import { spawn } from 'node:child_process'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { REPO, machine, sleep, startApi, stop } from './common.mjs'

const API_PORT = 5091
const WEB = 'http://127.0.0.1:4180'
const args = process.argv.slice(2)
const flags = { rounds: 4, onScreen: false, noLimit: false }
let dist
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--on-screen') flags.onScreen = true
  else if (args[i] === '--no-limit') flags.noLimit = true
  else if (args[i] === '--rounds') flags.rounds = Number(args[++i])
  else if (args[i] === '--api') flags.api = args[++i]
  else dist = resolve(args[i])
}
if (!flags.api || !dist) throw new Error('usage: node twin.mjs [--on-screen] [--no-limit] [--rounds N] --api path distDir')

const api = await startApi(flags.api, API_PORT)
const server = spawn(
  process.execPath,
  [join(REPO, 'web/node_modules/vite/bin/vite.js'), 'preview', '--outDir', dist, '--host', '127.0.0.1', '--port', '4180', '--strictPort', '--bypass-lock'],
  { cwd: join(REPO, 'web'), env: { ...process.env, API_TARGET: `http://127.0.0.1:${API_PORT}` }, stdio: 'ignore' },
)
let browser
try {
  await sleep(1_500)
  const before = machine()
  browser = await chromium.launch({
    channel: 'chrome',
    headless: !flags.onScreen,
    args: [
      '--use-angle=metal',
      '--ignore-gpu-blocklist',
      '--window-position=0,0',
      '--disable-backgrounding-occluded-windows', // a window behind another one must not be slowed down
      ...(flags.noLimit ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : []),
    ],
  })

  const empty = await newPage()
  await empty.goto('about:blank')
  const control = await sample(empty, 3_000)
  await empty.context().close()

  const states = { intro: [] }
  // The opening shot plays once per session: a fresh context per run.
  let page
  for (let round = 0; round < flags.rounds; round++) {
    await page?.context().close()
    page = await newPage()
    await page.goto(`${WEB}/twin`)
    await page.waitForFunction(
      () => document.querySelector('#twin-skip-intro') && document.querySelector('div[aria-hidden].opacity-0.transition-opacity'),
      null,
      { polling: 'raf', timeout: 30_000 },
    )
    states.intro.push(await sample(page, 4_100))
  }

  await page.waitForTimeout(3_000) // the panels have faded in and the idle sweep runs
  const engine = new URL(page.url()).searchParams.get('engine')
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2')
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
  })
  const canvas = await page.locator('canvas').first().boundingBox()
  const pixels = await page.evaluate(() => [document.querySelector('canvas').width, document.querySelector('canvas').height])

  states.idle = []
  for (let round = 0; round < flags.rounds; round++) states.idle.push(await sample(page, 3_000))

  // The pointer crosses the engine and comes back, one step per 16 ms.
  const moveDuring = async (measure) => {
    let running = true
    const moving = (async () => {
      for (let step = 0; running; step++) {
        const x = canvas.x + canvas.width / 2 + 0.25 * canvas.width * Math.sin(step / 40)
        const y = canvas.y + canvas.height / 2 + 30 * Math.sin(step / 17)
        await page.mouse.move(x, y)
        await sleep(16)
      }
    })()
    await sleep(500)
    const result = await measure()
    running = false
    await moving
    return result
  }

  states.lensMoving = []
  states.outlined = []
  for (let round = 0; round < flags.rounds; round++) {
    states.lensMoving.push(await moveDuring(() => sample(page, 3_000)))
    await page.locator('#twin-part-Hpc').hover()
    await page.waitForTimeout(800) // the lens travels to the part
    states.outlined.push(await sample(page, 3_000))
  }

  const summary = Object.fromEntries(
    Object.entries(states).map(([name, runs]) => [
      name,
      {
        fps: runs.map((r) => r.fps),
        p95FrameMs: runs.map((r) => r.p95FrameMs),
        late: `${runs.reduce((n, r) => n + r.late, 0)} of ${runs.reduce((n, r) => n + r.frames, 0)}`,
        worstFrameMs: Math.max(...runs.map((r) => r.worstFrameMs)),
        drawCalls: Math.round(runs.reduce((n, r) => n + r.drawCalls, 0) / runs.length),
        triangles: Math.round(runs.reduce((n, r) => n + r.triangles, 0) / runs.length),
      },
    ]),
  )
  console.log(
    JSON.stringify(
      { mode: { onScreen: flags.onScreen, frameLimit: !flags.noLimit }, before, after: machine(), renderer, engine, canvasPixels: pixels, control, states: summary },
      null,
      2,
    ),
  )
} finally {
  await browser?.close()
  server.kill()
  await stop(api.child)
}

async function newPage() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  const page = await context.newPage()
  await page.addInitScript(countDraws)
  return page
}

// Wraps the draw calls before the page creates its WebGL context.
function countDraws() {
  const counts = { calls: 0, triangles: 0 }
  window.__draws = counts
  const proto = window.WebGL2RenderingContext.prototype
  const wrap = (name, countAt, instancesAt) => {
    const original = proto[name]
    proto[name] = function (...values) {
      counts.calls++
      if (values[0] === this.TRIANGLES) counts.triangles += (values[countAt] / 3) * (instancesAt === null ? 1 : values[instancesAt])
      return original.apply(this, values)
    }
  }
  wrap('drawElements', 1, null)
  wrap('drawArrays', 2, null)
  wrap('drawElementsInstanced', 1, 4)
  wrap('drawArraysInstanced', 2, 3)
}

function sample(page, ms) {
  return page.evaluate(
    (duration) =>
      new Promise((done) => {
        const deltas = []
        const draws = window.__draws ?? { calls: 0, triangles: 0 }
        let start
        let last
        let calls
        let triangles
        const frame = (now) => {
          if (start === undefined) {
            start = now
            calls = draws.calls
            triangles = draws.triangles
          } else deltas.push(now - last)
          last = now
          if (now - start < duration) return requestAnimationFrame(frame)
          const sorted = [...deltas].sort((a, b) => a - b)
          done({
            fps: Math.round((deltas.length / (now - start)) * 10_000) / 10,
            frames: deltas.length,
            late: deltas.filter((d) => d > 20).length,
            p95FrameMs: Math.round(sorted[Math.ceil(0.95 * sorted.length) - 1] * 10) / 10,
            worstFrameMs: Math.round(sorted.at(-1) * 10) / 10,
            drawCalls: Math.round((draws.calls - calls) / deltas.length),
            triangles: Math.round((draws.triangles - triangles) / deltas.length),
          })
        }
        requestAnimationFrame(frame)
      }),
    ms,
  )
}
