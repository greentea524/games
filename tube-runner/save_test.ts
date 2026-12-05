// Tube Runner's save across the ring-to-distance change (#189, milestone 5).
//
//   npx tsx tube-runner/save_test.ts
//
// SAVE_VERSION 2 changes the best from a ring count to a distance in metres. A
// v1 best is not a distance and must read as never played, the way Minigolf's
// course change drops a best set on another course (#141). The best coin haul
// was added later under the same version: a v2 save without it reads as zero.
// The test stubs localStorage before importing the save module, because
// shared/storage reads it through the global.
import { SAVE_KEY, SAVE_VERSION } from './constants'

const store = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
  clear: () => store.clear(),
  key: () => null,
  length: 0,
} as Storage

const { loadTubeSave, recordRun } = await import('./save')

let ok = true
const check = (name: string, pass: boolean, note = '') => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ` — ${note}` : ''}`)
}

const write = (version: number, data: unknown) => {
  store.set(SAVE_KEY, JSON.stringify({ v: version, d: data }))
}

const empty = loadTubeSave()
check(
  'an empty store reads as never played',
  empty.best === 0 && empty.bestCoins === 0 && empty.runs === 0,
)

write(1, { best: 40, runs: 3 })
const old = loadTubeSave()
check(
  'a v1 ring best is treated as never played',
  old.best === 0 && old.bestCoins === 0 && old.runs === 0,
  `v1 said 40 rings / 3 runs, read ${old.best} m / ${old.bestCoins} coins / ${old.runs} runs`,
)

write(2, { best: 123, runs: 2 })
const current = loadTubeSave()
check(
  'a v2 save written before the haul reads it as zero',
  current.best === 123 && current.bestCoins === 0 && current.runs === 2,
  `${current.best} m / ${current.bestCoins} coins in ${current.runs} runs`,
)
check('and the haul did not need a version bump', SAVE_VERSION === 2)

const behind = recordRun(87.9, 4.9)
check(
  'a shorter run records the run and its haul, not the best',
  behind.best === 123 && behind.bestCoins === 4 && behind.runs === 3 && !behind.isRecord,
  `${behind.best} m / ${behind.bestCoins} coins in ${behind.runs} runs, ` +
    `record ${behind.isRecord}`,
)

const ahead = recordRun(140.2, 6.9)
check(
  'a longer run sets the best, in whole metres and whole coins',
  ahead.best === 140 && ahead.bestCoins === 6 && ahead.runs === 4 && ahead.isRecord,
  `${ahead.best} m / ${ahead.bestCoins} coins in ${ahead.runs} runs, ` +
    `record ${ahead.isRecord}`,
)

const haulOnly = recordRun(50.4, 9.9)
check(
  'a shorter run can still set the coin haul',
  haulOnly.best === 140 && haulOnly.bestCoins === 9 && haulOnly.runs === 5 && !haulOnly.isRecord,
  `${haulOnly.best} m / ${haulOnly.bestCoins} coins in ${haulOnly.runs} runs, ` +
    `record ${haulOnly.isRecord}`,
)

const envelope = JSON.parse(store.get(SAVE_KEY) ?? '{}')
check(
  'and the save carries version 2',
  envelope.v === SAVE_VERSION && SAVE_VERSION === 2,
  `envelope v${envelope.v}`,
)
check('with the floored best', envelope.d?.best === 140, `${envelope.d?.best} m`)
check('and the floored coin haul', envelope.d?.bestCoins === 9, `${envelope.d?.bestCoins} coins`)

write(2, { best: 90, runs: 2, bestCoins: 7 })
const withHaul = loadTubeSave()
check(
  'a v2 save with a haul loads it',
  withHaul.best === 90 && withHaul.bestCoins === 7 && withHaul.runs === 2,
  `${withHaul.best} m / ${withHaul.bestCoins} coins in ${withHaul.runs} runs`,
)

write(2, { best: 90, runs: 2, bestCoins: -3 })
check('a negative haul reads as zero', loadTubeSave().bestCoins === 0)

// The hub badge reads the same envelope, so a v1 best must not appear there
// either — the same defect Minigolf's badge has a guard for (#141).
const { readStatuses } = await import('../shared/completion')

write(1, { best: 40, runs: 3 })
const oldBadge = readStatuses()['tube-runner']
check(
  'the hub badge ignores a v1 ring best',
  oldBadge.progress === null && !oldBadge.completed,
  `progress ${oldBadge.progress}`,
)

write(2, { best: 140, runs: 4 })
const badge = readStatuses()['tube-runner']
check(
  'and shows a v2 distance best in metres',
  badge.progress === 'Best 140 m' && !badge.completed,
  `progress ${badge.progress}`,
)

write(1, { best: 99, runs: 5 })
const afterOld = recordRun(55.4, 5)
check(
  'a v1 save is not a starting point: the next run starts a new record, haul included',
  afterOld.best === 55 && afterOld.bestCoins === 5 && afterOld.runs === 1 && afterOld.isRecord,
  `best ${afterOld.best} m, ${afterOld.bestCoins} coins, runs ${afterOld.runs}, ` +
    `record ${afterOld.isRecord}`,
)

store.set(SAVE_KEY, '{not json')
const corrupt = loadTubeSave()
check(
  'a corrupt value reads as never played',
  corrupt.best === 0 && corrupt.bestCoins === 0 && corrupt.runs === 0,
)

store.clear()
const negative = recordRun(-4, -2)
check(
  'a negative distance and haul floor to zero and still count the run',
  negative.best === 0 && negative.bestCoins === 0 && negative.runs === 1,
  `best ${negative.best} m, ${negative.bestCoins} coins, runs ${negative.runs}`,
)

console.log(ok ? '\nALL SAVE CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
