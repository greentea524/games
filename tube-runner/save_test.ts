// Tube Runner's save across the ring-to-distance change (#189, milestone 5).
//
//   npx tsx tube-runner/save_test.ts
//
// SAVE_VERSION 2 changes the best from a ring count to a distance in metres. A
// v1 best is not a distance and must read as never played, the way Minigolf's
// course change drops a best set on another course (#141). The test stubs
// localStorage before importing the save module, because shared/storage reads
// it through the global.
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

check(
  'an empty store reads as never played',
  loadTubeSave().best === 0 && loadTubeSave().runs === 0,
)

write(1, { best: 40, runs: 3 })
const old = loadTubeSave()
check(
  'a v1 ring best is treated as never played',
  old.best === 0 && old.runs === 0,
  `v1 said 40 rings / 3 runs, read ${old.best} m / ${old.runs} runs`,
)

write(2, { best: 123, runs: 2 })
const current = loadTubeSave()
check(
  'a v2 distance best loads',
  current.best === 123 && current.runs === 2,
  `${current.best} m in ${current.runs} runs`,
)

const behind = recordRun(87.9)
check(
  'a shorter run records the run but not the best',
  behind.best === 123 && behind.runs === 3 && !behind.isRecord,
  `${behind.best} m in ${behind.runs} runs, record ${behind.isRecord}`,
)

const ahead = recordRun(140.2)
check(
  'a longer run sets the best, in whole metres',
  ahead.best === 140 && ahead.runs === 4 && ahead.isRecord,
  `${ahead.best} m in ${ahead.runs} runs, record ${ahead.isRecord}`,
)

const envelope = JSON.parse(store.get(SAVE_KEY) ?? '{}')
check(
  'and the save carries version 2',
  envelope.v === SAVE_VERSION && SAVE_VERSION === 2,
  `envelope v${envelope.v}`,
)
check('with the floored best', envelope.d?.best === 140, `${envelope.d?.best} m`)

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
const afterOld = recordRun(55.4)
check(
  'a v1 save is not a starting point: the next run starts a new record',
  afterOld.best === 55 && afterOld.runs === 1 && afterOld.isRecord,
  `best ${afterOld.best} m, runs ${afterOld.runs}, record ${afterOld.isRecord}`,
)

store.set(SAVE_KEY, '{not json')
check(
  'a corrupt value reads as never played',
  loadTubeSave().best === 0 && loadTubeSave().runs === 0,
)

store.clear()
const negative = recordRun(-4)
check(
  'a negative distance floors to zero and still counts the run',
  negative.best === 0 && negative.runs === 1,
  `best ${negative.best} m, runs ${negative.runs}`,
)

console.log(ok ? '\nALL SAVE CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
