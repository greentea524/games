// Entry point for `npm run qa:touch`.
//
//   npm run qa:touch                       # every suite below (2 at a time, shared Chromium)
//   npm run qa:touch -- potion-sort zoom   # only named suites
//   npm run qa:touch -- --jobs 1           # strictly serial (or jobs=1 / QA_JOBS=1)
//   npm run qa:touch -- --list             # list available suite names (or `list`)
//
// Starts a dev server and one shared Chromium server, runs each touch suite
// against them, and shuts both down cleanly. Set QA_URL to the base games URL
// of an already-running server to skip spawning Vite.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { ROOT, browserLaunchOptions, startDevServer } from '../harness.mjs'

const PORT = process.env.QA_PORT ?? '5178'
// Slowest-first schedule so long suites start immediately and shorter suites
// fill the gaps when running side by side.
const SUITES = [
  './tube-runner.mjs',
  './voxel-digger.mjs',
  './potion-sort.mjs',
  './lantern-keeper.mjs',
  './platformers.mjs',
  './anomaly-room.mjs',
  './minigolf.mjs',
  './tilt-maze.mjs',
  './grid.mjs',
  './tower-stacker.mjs',
  './tube-crash.mjs',
  './voxel-yard.mjs',
  './voxel-eyes.mjs',
  './ding.mjs',
  './sound.mjs',
  './clicks.mjs',
  './hints.mjs',
  './fit.mjs',
  './static.mjs',
  './zoom.mjs',
]

const suiteName = (script) => script.replace(/^\.\//, '').replace(/\.mjs$/, '')
const BY_NAME = new Map(SUITES.map((s) => [suiteName(s), s]))

function normalizeArg(raw) {
  return raw
    .replaceAll('\\', '/')
    .replace(/^(?:\.\/)?(?:qa\/touch\/)?/, '')
    .replace(/\.mjs$/, '')
}

const args = process.argv.slice(2)
let jobs = process.env.QA_JOBS ? Number(process.env.QA_JOBS) : 2
const picked = []
for (let i = 0; i < args.length; i++) {
  const a = args[i]
  if (a === '--jobs' || a === '-j') {
    jobs = Number(args[++i])
  } else if (a.startsWith('--jobs=') || a.startsWith('jobs=')) {
    jobs = Number(a.slice(a.indexOf('=') + 1))
  } else if (a === '--list' || a === 'list') {
    for (const name of BY_NAME.keys()) console.log(name)
    process.exit(0)
  } else if (a.startsWith('-')) {
    console.error(`unknown option: ${a}`)
    process.exit(2)
  } else {
    picked.push(a)
  }
}

if (!Number.isInteger(jobs) || jobs < 1) {
  console.error('--jobs takes a whole number of at least 1')
  process.exit(2)
}

const unknown = []
const wanted = new Set()
for (const raw of picked) {
  const key = normalizeArg(raw)
  const match = BY_NAME.get(key)
  if (!match) unknown.push(raw)
  else wanted.add(match)
}
if (unknown.length) {
  console.error(`unknown touch suite(s): ${unknown.join(', ')}`)
  console.error(`available suites: ${[...BY_NAME.keys()].join(', ')}`)
  process.exit(2)
}

const suites = picked.length ? SUITES.filter((s) => wanted.has(s)) : SUITES
const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`

function run(script, env, buffered) {
  return new Promise((resolve) => {
    const started = Date.now()
    const out = []
    const child = spawn(process.execPath, [fileURLToPath(new URL(script, import.meta.url))], {
      cwd: ROOT,
      stdio: buffered ? ['ignore', 'pipe', 'pipe'] : 'inherit',
      env,
    })
    if (buffered) {
      child.stdout.on('data', (b) => out.push(b))
      child.stderr.on('data', (b) => out.push(b))
    }
    child.on('error', (err) => {
      const msg = `could not start ${script}: ${err.message}\n`
      if (buffered) out.push(Buffer.from(msg))
      else process.stderr.write(msg)
    })
    child.on('close', (code, signal) =>
      resolve({
        script,
        name: suiteName(script),
        code,
        signal,
        ok: code === 0 && signal === null,
        ms: Date.now() - started,
        output: buffered ? Buffer.concat(out).toString('utf8') : '',
      }),
    )
  })
}

const externalUrl = process.env.QA_URL
const externalBrowserWs = process.env.QA_BROWSER_WS
let server = null
let browserServer = null

const started = Date.now()
const results = []
const concurrency = Math.min(jobs, suites.length)
try {
  await Promise.all([
    externalUrl ? Promise.resolve() : startDevServer({ port: PORT }).then((s) => (server = s)),
    externalBrowserWs
      ? Promise.resolve()
      : chromium.launchServer(browserLaunchOptions()).then((b) => (browserServer = b)),
  ])
  const url = externalUrl ?? server.url
  const browserWs = externalBrowserWs ?? browserServer.wsEndpoint()
  const env = { ...process.env, QA_URL: url, QA_BROWSER_WS: browserWs }

  const buffered = concurrency > 1
  const queue = [...suites]
  async function worker() {
    for (let script = queue.shift(); script; script = queue.shift()) {
      const r = await run(script, env, buffered)
      results.push(r)
      const status = r.ok ? 'ok' : r.signal ? `FAILED (${r.signal})` : `FAILED (exit ${r.code})`
      if (buffered) {
        console.log(`\n━━ ${r.name}  ${status}  ${seconds(r.ms)}  [${results.length}/${suites.length}]`)
        if (r.output) process.stdout.write(r.output.endsWith('\n') ? r.output : r.output + '\n')
      } else {
        console.log(`━━ ${r.name}  ${status}  ${seconds(r.ms)}  [${results.length}/${suites.length}]`)
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker))
} finally {
  await browserServer?.close()
  server?.stop()
}

const wall = Date.now() - started
const failed = results.filter((r) => !r.ok)
console.log(`\n${'━'.repeat(72)}`)
console.log(
  `${results.length - failed.length} of ${results.length} touch suites passed in ${seconds(wall)}` +
    (concurrency > 1 ? `, ${concurrency} at a time` : ''),
)
for (const r of failed) {
  console.log(`  FAILED  ${r.name}  ${r.signal ? `killed by ${r.signal}` : `exit ${r.code}`}`)
}
process.exit(failed.length ? 1 : 0)
