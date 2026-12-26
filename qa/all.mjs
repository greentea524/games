// Every check there is, in one command.
//
//   npm run qa                       # all of it
//   npm run qa -- motion contrast    # some of it
//   npm run qa -- --jobs 1           # the browser suites one at a time
//
// The parts were always run one after another by hand, because two could not
// share the machine: Vite refuses a second dev server for one project, and a
// suite that lost its server read whatever was on the port. Each has a server
// and a port of its own now (`qa/vite.config.mjs`), so the browser suites run
// side by side. The unit checks fill every CPU and go before them, alone.
//
// Each suite's output is held and printed whole when it finishes. The end
// names what failed, and the exit code is 1 if anything did.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../', import.meta.url))

const node = (...args) => [process.execPath, args]
const QUICK = {
  lint: node('node_modules/oxlint/bin/oxlint'),
  csp: node('qa/csp/run.mjs'),
  build: node('node_modules/vite/bin/vite.js', 'build'),
  types: node('node_modules/typescript/bin/tsc', '-b'),
}
const UNITS = { units: node('qa/units/run.mjs') }
// Slowest first, so the last to finish is a short one.
const BROWSER = {
  touch: node('qa/touch/run.mjs'),
  static: node('static/qa/run.mjs'),
  motion: node('qa/motion/run.mjs'),
  'playables-self-test': node('qa/playables/run.mjs', '--self-test'),
  'playables-tube-runner': node('qa/playables/run.mjs', 'tube-runner'),
  'playables-potion-sort': node('qa/playables/run.mjs', 'potion-sort'),
  'playables-lantern-keeper': node('qa/playables/run.mjs', 'lantern-keeper'),
  dist: node('qa/dist/run.mjs'),
  contrast: node('qa/contrast/run.mjs'),
  a11y: node('qa/a11y/run.mjs'),
  painted: node('qa/painted/run.mjs'),
}
const ALL = { ...QUICK, ...UNITS, ...BROWSER }

let jobs = 3
const picked = []
const args = process.argv.slice(2)
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--jobs' || args[i] === '-j') jobs = Number(args[++i])
  else picked.push(args[i])
}
const unknown = picked.filter((n) => !(n in ALL))
if (unknown.length || !Number.isInteger(jobs) || jobs < 1) {
  console.error(unknown.length ? `no such check: ${unknown.join(', ')}` : '--jobs takes a whole number of at least 1')
  console.error(`there are: ${Object.keys(ALL).join(', ')}`)
  process.exit(2)
}
// `dist` checks the build above it. Asked for by itself, it makes its own.
const built = !picked.length || picked.includes('build')

const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`
const started = Date.now()
const results = []

function run(name, port) {
  return new Promise((resolve) => {
    const from = Date.now()
    const out = []
    const env = { ...process.env, QA_PORT: String(port) }
    if (name === 'dist' && built) env.QA_SKIP_BUILD = '1'
    const [command, argv] = ALL[name]
    const child = spawn(command, argv, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env })
    child.stdout.on('data', (b) => out.push(b))
    child.stderr.on('data', (b) => out.push(b))
    child.on('error', (err) => out.push(Buffer.from(`could not start: ${err.message}\n`)))
    child.on('close', (code) => {
      const r = { name, ok: code === 0, ms: Date.now() - from }
      results.push(r)
      console.log(`\n━━ ${name}  ${r.ok ? 'ok' : `FAILED (exit ${code})`}  ${seconds(r.ms)}`)
      process.stdout.write(Buffer.concat(out).toString('utf8'))
      resolve(r)
    })
  })
}

async function stage(group, atOnce) {
  const queue = Object.keys(group).filter((n) => !picked.length || picked.includes(n))
  await Promise.all(
    Array.from({ length: atOnce }, async (_, lane) => {
      // A port to a lane. A suite's server is gone before the next one starts.
      for (let name = queue.shift(); name; name = queue.shift()) await run(name, 5200 + lane)
    }),
  )
}

await stage(QUICK, 4)
await stage(UNITS, 1)
await stage(BROWSER, jobs)

const failed = results.filter((r) => !r.ok)
console.log(`\n${'━'.repeat(72)}`)
for (const r of results) console.log(`  ${r.ok ? 'ok    ' : 'FAILED'}  ${seconds(r.ms).padStart(9)}  ${r.name}`)
console.log(`${results.length - failed.length} of ${results.length} passed in ${seconds(Date.now() - started)}`)
process.exit(failed.length ? 1 : 0)
