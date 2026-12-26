// CLI entry point for `npm run qa:playables -- <game>` (#235).
//
//   npm run qa:playables -- potion-sort
//   npm run qa:playables -- --dir path/to/staged-bundle
//   npm run qa:playables -- --self-test
//
// Builds `dist-playables/<game>/` via #222 (unless `--no-build` or `--dir` is
// given), runs all generic Playables checks under YouTube's CSP and mocked
// `ytgame` SDK, and invokes any game-specific `qa/playables/<game>.mjs` checks
// if present. Exits non-zero on any failure and always prints total check count.
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { ROOT, buildPlayables, listBuildableGames } from '../../scripts/build-playables.mjs'
import { runGenericPlayablesSuite } from './harness.mjs'

const args = process.argv.slice(2).filter((a) => a !== '--')

if (args.includes('--self-test') || args.includes('self-test')) {
  const { runSelfTest } = await import('./selftest.mjs')
  const ok = await runSelfTest()
  process.exit(ok ? 0 : 1)
}

let dir = null
let game = null
let noBuild = false
let gameQuery = ''

for (let i = 0; i < args.length; i++) {
  const a = args[i]
  if (a === '--no-build') noBuild = true
  else if (a === '--dir') dir = resolve(args[++i] ?? '')
  else if (a === '--query') gameQuery = args[++i] ?? ''
  else if (!a.startsWith('-')) game = a
}

if (!dir && !game) {
  console.error('Usage: npm run qa:playables -- <game> [--no-build]')
  console.error('       npm run qa:playables -- --dir <folder>')
  console.error('       npm run qa:playables -- --self-test')
  console.error(`Available games: ${listBuildableGames().join(', ')}`)
  process.exit(1)
}

let targetDir = dir
if (!targetDir && game) {
  targetDir = join(ROOT, 'dist-playables', game)
  if (!noBuild) {
    await buildPlayables(game, { outDir: targetDir, logLevel: 'warn' })
  }
}

if (!existsSync(targetDir)) {
  console.error(`Playables bundle directory does not exist: ${targetDir}`)
  process.exit(1)
}

// A game's own suite, and what it says about the generic one.
const gameSuitePath = game ? join(fileURLToPath(new URL('./', import.meta.url)), `${game}.mjs`) : ''
const gameSuite = gameSuitePath && existsSync(gameSuitePath) ? await import(pathToFileURL(gameSuitePath).href) : null

let generic
try {
  generic = await runGenericPlayablesSuite({
    dir: targetDir,
    name: game ?? targetDir,
    gameQuery,
    ...gameSuite?.genericOptions,
  })
} catch (err) {
  console.error(`\nqa:playables aborted: ${err instanceof Error ? err.message : String(err)}`)
  console.error('0 of 0 Playables checks passed')
  process.exit(1)
}

let extraPassed = 0
let extraTotal = 0
let extraOk = true

if (typeof gameSuite?.runGamePlayablesChecks === 'function') {
  const extra = await gameSuite.runGamePlayablesChecks({ dir: targetDir })
  extraPassed = extra.passed ?? 0
  extraTotal = extra.total ?? 0
  extraOk = Boolean(extra.ok)
}

const totalPassed = generic.passed + extraPassed
const totalChecks = generic.total + extraTotal
const allOk = generic.ok && extraOk

if (extraTotal > 0) {
  console.log(`\nTotal: ${totalPassed} of ${totalChecks} Playables checks passed`)
}
process.exit(allOk ? 0 : 1)
