// The pure-logic checks, run side by side.
//
//   npm run qa:units                          # every file below
//   npm run qa:units -- tilt-maze/levels_test.ts minigolf/cup_test.ts
//   npm run qa:units -- --jobs 1              # one at a time, as the && chain did
//
// Each file is its own process under tsx and reports through its exit code,
// so nothing changes for a test by running beside another. The output of
// each is held and printed whole when it finishes, and a summary at the end
// names every file that failed. Exits 1 if any did.
//
// They can share the machine because none of them reads the clock into a
// pass or a fail, and none writes a file: the timings some print are only
// reported. A test that does either must not be added here. CLAUDE.md says
// why: timed checks go flaky under load, and this is that load. Give
// such a test its own `&& tsx ...` after this runner in package.json.
//
// The order is only a schedule: slowest first, so the long simulations start
// at once and the quick checks fill the gaps around them. Measured alone on
// a 4-core laptop; README.md has the numbers.
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { availableParallelism } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const UNITS = [
  'minigolf/course_test.ts',
  'voxel-digger/solve_test.ts',
  'voxel-digger/generate_test.ts',
  'anomaly-room/anomaly_test.ts',
  'voxel-digger/walk_test.ts',
  'voxel-digger/surface_test.ts',
  'voxel-digger/cutaway_test.ts',
  'voxel-digger/yard_test.ts',
  'voxel-digger/faces_test.ts',
  'windup/factory_test.ts',
  'ding/rules_test.ts',
  'tilt-maze/levels_test.ts',
  'tilt-maze/tilt_test.ts',
  'minigolf/underfoot_test.ts',
  'voxel-digger/camera_test.ts',
  'minigolf/cup_test.ts',
  'voxel-digger/head_test.ts',
  'voxel-digger/hunt_test.ts',
  'voxel-digger/plan_test.ts',
  'potion-sort/puzzle_test.ts',
  'tube-runner/jump_test.ts',
  'minigolf/terrain_test.ts',
  'windup/hud_test.ts',
  'potion-sort/slosh_test.ts',
  'shared/stage3d_test.ts',
  'shared/stillness_test.ts',
  'anomaly-room/player_test.ts',
  'voxel-digger/models_test.ts',
  'voxel-digger/figure_test.ts',
  'voxel-digger/hands_test.ts',
  'minigolf/save_test.ts',
  'voxel-digger/save_test.ts',
  'voxel-digger/palette_test.ts',
  'voxel-digger/instances_test.ts',
  'potion-sort/daily_test.ts',
  'potion-sort/progress_test.ts',
  'potion-sort/framing_test.ts',
  'cart-crate/screens_test.ts',
  'tower-stacker/stack_test.ts',
  'lantern-keeper/forest_test.ts',
  'lantern-keeper/shell_test.ts',
  'static/maps_test.ts',
  'shared/music_test.ts',
  'cart-crate/tiles_test.ts',
  'minigolf/rest_test.ts',
  'tilt-maze/framing_test.ts',
  'windup/screens_test.ts',
  'tube-runner/coin_test.ts',
  'windup/sprites_test.ts',
  'lantern-keeper/sprites_test.ts',
  'pocket-dungeon/scrolls_test.ts',
  'potion-sort/palette_test.ts',
  'potion-sort/levelselect_test.ts',
  'pocket-dungeon/autoplay_test.ts',
  'static/tiles_test.ts',
  'pocket-dungeon/chests_test.ts',
  'tube-runner/course_test.ts',
  'cart-crate/sprites_test.ts',
  'tube-runner/save_test.ts',
  'shared/completion_test.ts',
  'static/sprites_test.ts',
  'cart-crate/decor_test.ts',
  'lantern-keeper/hud_test.ts',
  'tube-runner/roadgen_test.ts',
  'tube-runner/pace_test.ts',
  'pocket-dungeon/tiles_test.ts',
  'pocket-dungeon/enemies_test.ts',
  'pocket-dungeon/carryover_test.ts',
  'pocket-dungeon/modifiers_test.ts',
  'lantern-keeper/stages_test.ts',
  'lantern-keeper/progress_test.ts',
  'potion-sort/bench_test.ts',
  'potion-sort/flasks_test.ts',
  'pocket-dungeon/equipment_test.ts',
  'pocket-dungeon/bosses_test.ts',
  'pocket-dungeon/relics_test.ts',
  'cart-crate/hud_test.ts',
  'static/props_test.ts',
  'pocket-dungeon/sprites_test.ts',
  'src/thumbnails_test.ts',
  'lantern-keeper/screens_test.ts',
  'tube-runner/fork_test.ts',
  'tube-runner/stages_test.ts',
  'tube-runner/runner_test.ts',
  'pocket-dungeon/hud_test.ts',
  'tilt-maze/save_test.ts',
  'tube-runner/zones_test.ts',
  'static/hud_test.ts',
  'shared/juice_test.ts',
  'ding/save_test.ts',
  'ding/songs_test.ts',
  'ding/scene_test.ts',
  'ding/story_test.ts',
  'ding/options_test.ts',
  'tilt-maze/terrain_test.ts',
  'pocket-dungeon/screens_test.ts',
  'shared/storage_test.ts',
  'shared/playables_test.ts',
  'shared/pausable_test.ts',
  'scripts/playables_build_test.ts',
  'scripts/playables_zip_test.ts',
  'scripts/portal_zip_test.ts',
  'static/screens_test.ts',
  'shared/darkness_test.ts',
  'tube-runner/bend_test.ts',
  'shared/dpad_test.ts',
  'shared/phaserStart_test.ts',
]

// Files that take a part, `2/4`, and do that share of their work. A file is
// worth splitting when it outlasts all the others put together: the run can
// never be shorter than its longest process.
const PARTS = { 'minigolf/course_test.ts': 4, 'ding/rules_test.ts': 16 }

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const require = createRequire(import.meta.url)
const tsxPackage = require.resolve('tsx/package.json')
const TSX = join(dirname(tsxPackage), require(tsxPackage).bin)

const args = process.argv.slice(2)
let jobs = Math.max(1, availableParallelism() - 1)
const picked = []
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--jobs' || args[i] === '-j') jobs = Number(args[++i])
  else picked.push(args[i].replaceAll('\\', '/'))
}
if (!Number.isInteger(jobs) || jobs < 1) {
  console.error('--jobs takes a whole number of at least 1')
  process.exit(2)
}
const unknown = picked.filter((f) => !UNITS.includes(f))
if (unknown.length) {
  console.error(`not in the list in qa/units/run.mjs: ${unknown.join(', ')}`)
  process.exit(2)
}
const files = (picked.length ? UNITS.filter((f) => picked.includes(f)) : UNITS).flatMap((f) =>
  Array.from({ length: PARTS[f] ?? 1 }, (_, i) => (PARTS[f] ? `${f} ${i + 1}/${PARTS[f]}` : f)),
)

const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`

function run(file) {
  return new Promise((resolve) => {
    const started = Date.now()
    const out = []
    const child = spawn(process.execPath, [TSX, ...file.split(' ')], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] })
    child.stdout.on('data', (b) => out.push(b))
    child.stderr.on('data', (b) => out.push(b))
    child.on('error', (err) => out.push(Buffer.from(`could not start: ${err.message}\n`)))
    child.on('close', (code, signal) =>
      resolve({ file, code, signal, ms: Date.now() - started, output: Buffer.concat(out).toString('utf8') }),
    )
  })
}

const started = Date.now()
const results = []
const queue = [...files]
async function worker() {
  for (let file = queue.shift(); file; file = queue.shift()) {
    const r = await run(file)
    r.ok = r.code === 0 && r.signal === null
    results.push(r)
    const status = r.ok ? 'ok' : r.signal ? `FAILED (${r.signal})` : `FAILED (exit ${r.code})`
    console.log(`\n━━ ${file}  ${status}  ${seconds(r.ms)}  [${results.length}/${files.length}]`)
    process.stdout.write(r.output.endsWith('\n') || !r.output ? r.output : r.output + '\n')
  }
}
await Promise.all(Array.from({ length: Math.min(jobs, files.length) }, worker))

const wall = Date.now() - started
const busy = results.reduce((sum, r) => sum + r.ms, 0)
const failed = results.filter((r) => !r.ok)
console.log(`\n${'━'.repeat(72)}`)
console.log(
  `${results.length - failed.length} of ${results.length} runs passed in ${seconds(wall)}, ` +
    `${Math.min(jobs, files.length)} at a time (${seconds(busy)} of tests)`,
)
for (const r of failed) {
  console.log(`\nFAILED  ${r.file}  ${r.signal ? `killed by ${r.signal}` : `exit ${r.code}`}`)
  // A failed check prints FAIL; a crash prints an Error line over its stack.
  const lines = r.output.split(/\r?\n/).filter((l) => l.trim())
  const fails = lines.filter((l) => /\bFAIL\b/.test(l))
  const errors = lines.filter((l) => /^\w*Error\b/.test(l.trim()))
  const shown = fails.length ? fails : errors.length ? errors : lines.filter((l) => !/^\s+at /.test(l)).slice(-5)
  for (const l of shown.slice(0, 10)) console.log(`  ${l.trim()}`)
}
process.exit(failed.length ? 1 : 0)
