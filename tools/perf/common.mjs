// Shared by the measuring scripts: statistics, the power and load stamp every result carries, and starting the API.
import { execFileSync, spawn } from 'node:child_process'
import { loadavg } from 'node:os'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

export function stats(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const at = (p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))] // nearest rank
  const median = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2
  const round = (v) => Math.round(v * 1000) / 1000
  return { n: sorted.length, min: round(sorted[0]), median: round(median), p95: round(at(0.95)), max: round(sorted.at(-1)) }
}

/** Power source, battery and load average. A figure without this stamp cannot be compared with another. */
export function machine() {
  let power = 'unknown'
  try {
    power = execFileSync('pmset', ['-g', 'batt'], { encoding: 'utf8' }).replace(/\s*\(id=\d+\)/, '').replace(/\s+/g, ' ').trim()
  } catch {
    // not macOS
  }
  return { at: new Date().toISOString(), power, load: loadavg().map((v) => Math.round(v * 100) / 100) }
}

/**
 * Starts one published API build (an executable or a .dll) on `port`, in Production, replaying data/raw.
 * Returns the process, its log so far and the milliseconds from spawn to the first 200 from /health.
 */
export async function startApi(path, port, { timeoutMs = 60_000, env = {} } = {}) {
  const full = resolve(path)
  const isDll = full.endsWith('.dll')
  const root = dirname(full)
  const url = `http://127.0.0.1:${port}`
  if (await healthy(url)) throw new Error(`something already answers on ${url}`)

  const started = performance.now()
  const child = spawn(isDll ? 'dotnet' : full, [...(isDll ? [full] : []), '--contentRoot', root, '--urls', url], {
    cwd: root,
    env: {
      ...process.env,
      ASPNETCORE_ENVIRONMENT: 'Production',
      Replay__DataDirectory: resolve(REPO, 'data/raw'),
      OpenBrowser: 'false',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let log = ''
  child.stdout.on('data', (chunk) => (log += chunk))
  child.stderr.on('data', (chunk) => (log += chunk))

  while (!(await healthy(url))) {
    if (child.exitCode !== null) throw new Error(`the API stopped with code ${child.exitCode}:\n${log}`)
    if (performance.now() - started > timeoutMs) {
      child.kill('SIGKILL')
      throw new Error(`no answer from ${url}/health in ${timeoutMs} ms:\n${log}`)
    }
    await sleep(2)
  }
  return { child, url, readyMs: performance.now() - started, log: () => log }
}

export async function stop(child) {
  if (child.exitCode !== null) return
  const gone = new Promise((done) => child.once('exit', done))
  child.kill('SIGTERM')
  await gone
}

async function healthy(url) {
  try {
    const response = await fetch(`${url}/health`)
    await response.arrayBuffer()
    return response.ok
  } catch {
    return false
  }
}
