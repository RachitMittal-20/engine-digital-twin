// Server measurements. Prints JSON.
//   node api.mjs coldstart [--runs 10] label=path [label=path ...]   spawn to first 200 on /health; builds take turns
//   node api.mjs live      [--frames 200] [--ticks 500] path          SignalR bytes per tick, then inference p50/p95
// `path` is a published EngineTwin.Api(.dll) or EngineDigitalTwin executable.
import { machine, sleep, startApi, stats, stop } from './common.mjs'

const PORT = 5091
const [command, ...rest] = process.argv.slice(2)
const flags = {}
const inputs = []
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith('--')) flags[rest[i].slice(2)] = Number(rest[++i])
  else inputs.push(rest[i])
}

if (command === 'coldstart') await coldStart(flags.runs ?? 10)
else if (command === 'live') await live(flags.frames ?? 200, flags.ticks ?? 500)
else throw new Error('usage: node api.mjs coldstart|live ...')

// Builds take turns run by run, so a change in load or power hits all of them alike. The first start of each build is
// reported on its own and left out: macOS checks a new executable once, and a single file unpacks its native libraries.
async function coldStart(runs) {
  const builds = inputs.map((input) => {
    const [label, path] = input.split('=')
    return { label, path, ready: [], backfill: [], first: 0 }
  })
  const before = machine()
  for (let run = 0; run <= runs; run++) {
    for (const build of builds) {
      const api = await startApi(build.path, PORT)
      await sleep(100) // the start-up log lines are written by then
      const backfill = /scored in ([\d.]+) ms/.exec(api.log())
      await stop(api.child)
      if (run === 0) build.first = Math.round(api.readyMs)
      else {
        build.ready.push(api.readyMs)
        if (backfill) build.backfill.push(Number(backfill[1]))
      }
      await sleep(300)
    }
  }
  const results = builds.map((b) => ({ label: b.label, firstStartMs: b.first, readyMs: stats(b.ready), openingBackfillMs: stats(b.backfill) }))
  console.log(JSON.stringify({ before, after: machine(), results }, null, 2))
}

// One API at the default 750 ms tick. The payload is read off a real WebSocket, as the browser receives it; the
// inference figures come from GET /api/model once its 500-tick window is full.
async function live(frames, ticks) {
  const before = machine()
  const api = await startApi(inputs[0], PORT)
  try {
    const payload = await measureFrames(api.url, frames)
    let model
    do {
      await sleep(5_000)
      model = await (await fetch(`${api.url}/api/model`)).json()
    } while (model.inference.samples < ticks)
    console.log(JSON.stringify({ before, after: machine(), payload, inference: model.inference }, null, 2))
  } finally {
    await stop(api.child)
  }
}

// SignalR's JSON protocol: negotiate, open the socket, send the handshake; messages end with the 0x1e separator.
async function measureFrames(url, count) {
  const negotiation = await (await fetch(`${url}/hubs/fleet/negotiate?negotiateVersion=1`, { method: 'POST' })).json()
  const socket = new WebSocket(`${url.replace('http', 'ws')}/hubs/fleet?id=${negotiation.connectionToken}`)
  const sizes = []
  let tickIntervalMs = 0
  await new Promise((done, fail) => {
    socket.onerror = () => fail(new Error('the WebSocket failed'))
    socket.onopen = () => socket.send('{"protocol":"json","version":1}\x1e')
    socket.onmessage = (event) => {
      for (const text of String(event.data).split('\x1e').filter(Boolean)) {
        const message = JSON.parse(text)
        if (message.type !== 1 || message.target !== 'snapshot') continue
        tickIntervalMs = message.arguments[0].tickIntervalMs
        sizes.push(Buffer.byteLength(text) + 1)
        if (sizes.length === count) done()
      }
    }
  })
  const extensions = socket.extensions // "permessage-deflate" if the frames were compressed on the wire
  socket.close()
  return { bytes: stats(sizes), tickIntervalMs, extensions }
}
