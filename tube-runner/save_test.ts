// Tube Runner's save across the track split (#189, milestone 8).
//
//   npx tsx tube-runner/save_test.ts
//
// SAVE_VERSION 3 keys a record by the track it was set on, so a best from one
// layout never reads as the best on the other — the shape Minigolf's course
// change wrote down (#141). Version 2 held one distance record and a best
// coin haul, from before the alternate track was selectable; that record moves
// to the opening track. Version 1 counted rings and is still discarded. The
// test stubs localStorage before importing the save module, because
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
  'an empty store reads as never played on either track',
  empty.tracks.opening.best === 0 &&
    empty.tracks.opening.bestCoins === 0 &&
    empty.tracks.opening.runs === 0 &&
    empty.tracks.alt.best === 0 &&
    empty.tracks.alt.bestCoins === 0 &&
    empty.tracks.alt.runs === 0,
)

write(1, { best: 40, runs: 3 })
const old = loadTubeSave()
check(
  'a v1 ring best is treated as never played on either track',
  old.tracks.opening.best === 0 &&
    old.tracks.opening.bestCoins === 0 &&
    old.tracks.opening.runs === 0 &&
    old.tracks.alt.best === 0 &&
    old.tracks.alt.runs === 0,
  `v1 said 40 rings / 3 runs, read ${old.tracks.opening.best} m / ` +
    `${old.tracks.opening.bestCoins} coins / ${old.tracks.opening.runs} runs`,
)

write(2, { best: 123, runs: 2 })
const current = loadTubeSave()
check(
  'a v2 save migrates its one record to the opening track',
  current.tracks.opening.best === 123 &&
    current.tracks.opening.bestCoins === 0 &&
    current.tracks.opening.runs === 2,
  `${current.tracks.opening.best} m / ${current.tracks.opening.bestCoins} coins ` +
    `in ${current.tracks.opening.runs} runs`,
)
check(
  'and leaves the alternate empty',
  current.tracks.alt.best === 0 &&
    current.tracks.alt.bestCoins === 0 &&
    current.tracks.alt.runs === 0,
  `${current.tracks.alt.best} m / ${current.tracks.alt.bestCoins} coins ` +
    `in ${current.tracks.alt.runs} runs`,
)
check('the per-track record needs version 3', SAVE_VERSION === 3, `version ${SAVE_VERSION}`)

const behind = recordRun('opening', 87.9, 4.9)
check(
  'a shorter run records the run and its haul, not the best',
  behind.best === 123 && behind.bestCoins === 4 && behind.runs === 3 && !behind.isRecord,
  `${behind.best} m / ${behind.bestCoins} coins in ${behind.runs} runs, ` +
    `record ${behind.isRecord}`,
)

const ahead = recordRun('opening', 140.2, 6.9)
check(
  'a longer opening run sets the opening best, in whole metres and whole coins',
  ahead.best === 140 && ahead.bestCoins === 6 && ahead.runs === 4 && ahead.isRecord,
  `${ahead.best} m / ${ahead.bestCoins} coins in ${ahead.runs} runs, ` +
    `record ${ahead.isRecord}`,
)

const haulOnly = recordRun('opening', 50.4, 9.9)
check(
  'a shorter opening run can still set the opening coin haul',
  haulOnly.best === 140 && haulOnly.bestCoins === 9 && haulOnly.runs === 5 && !haulOnly.isRecord,
  `${haulOnly.best} m / ${haulOnly.bestCoins} coins in ${haulOnly.runs} runs, ` +
    `record ${haulOnly.isRecord}`,
)

const envelope = JSON.parse(store.get(SAVE_KEY) ?? '{}')
check(
  'and the save carries version 3',
  envelope.v === SAVE_VERSION && SAVE_VERSION === 3,
  `envelope v${envelope.v}`,
)
check(
  'with the floored opening best',
  envelope.d?.tracks?.opening?.best === 140,
  `${envelope.d?.tracks?.opening?.best} m`,
)
check(
  'and the floored opening haul',
  envelope.d?.tracks?.opening?.bestCoins === 9,
  `${envelope.d?.tracks?.opening?.bestCoins} coins`,
)

write(2, { best: 90, runs: 2, bestCoins: 7 })
const withHaul = loadTubeSave()
check(
  'a v2 save with a haul migrates the haul with the distance',
  withHaul.tracks.opening.best === 90 &&
    withHaul.tracks.opening.bestCoins === 7 &&
    withHaul.tracks.opening.runs === 2 &&
    withHaul.tracks.alt.best === 0,
  `${withHaul.tracks.opening.best} m / ${withHaul.tracks.opening.bestCoins} coins ` +
    `in ${withHaul.tracks.opening.runs} runs`,
)

write(2, { best: 90, runs: 2, bestCoins: -3 })
check('a negative haul reads as zero', loadTubeSave().tracks.opening.bestCoins === 0)

// ------------------------------------------------------- per-track records
//
// The point of the split: a record is compared with its own track's record,
// not with the larger number on the other layout.

store.clear()
const firstOpening = recordRun('opening', 300, 12)
const oneTrack = loadTubeSave()
check(
  'a run records only the track it was played on',
  firstOpening.isRecord &&
    oneTrack.tracks.opening.best === 300 &&
    oneTrack.tracks.opening.bestCoins === 12 &&
    oneTrack.tracks.opening.runs === 1 &&
    oneTrack.tracks.alt.best === 0 &&
    oneTrack.tracks.alt.bestCoins === 0 &&
    oneTrack.tracks.alt.runs === 0,
  `opening ${oneTrack.tracks.opening.best} m / ${oneTrack.tracks.opening.bestCoins} coins, ` +
    `alternate ${oneTrack.tracks.alt.best} m / ${oneTrack.tracks.alt.runs} runs`,
)

const altFirst = recordRun('alt', 420, 20)
const both = loadTubeSave()
check(
  'a run on the alternate leaves the opening record alone',
  altFirst.isRecord &&
    both.tracks.alt.best === 420 &&
    both.tracks.alt.bestCoins === 20 &&
    both.tracks.alt.runs === 1 &&
    both.tracks.opening.best === 300 &&
    both.tracks.opening.bestCoins === 12 &&
    both.tracks.opening.runs === 1,
  `alternate ${both.tracks.alt.best} m, opening ${both.tracks.opening.best} m`,
)

const openingAhead = recordRun('opening', 350, 2)
const crossed = loadTubeSave()
check(
  "a 350 m opening run is a record although the alternate's best is 420 m",
  openingAhead.isRecord &&
    openingAhead.best === 350 &&
    crossed.tracks.opening.best === 350 &&
    crossed.tracks.alt.best === 420,
  `opening ${crossed.tracks.opening.best} m is a record: ${openingAhead.isRecord}` +
    `, alternate still ${crossed.tracks.alt.best} m`,
)

const altBehind = recordRun('alt', 200, 30)
const afterAlt = loadTubeSave()
check(
  'a shorter alternate run can set the alternate haul, not its distance',
  !altBehind.isRecord &&
    afterAlt.tracks.alt.best === 420 &&
    afterAlt.tracks.alt.bestCoins === 30 &&
    afterAlt.tracks.alt.runs === 2 &&
    afterAlt.tracks.opening.best === 350 &&
    afterAlt.tracks.opening.bestCoins === 12 &&
    afterAlt.tracks.opening.runs === 2,
  `alternate ${afterAlt.tracks.alt.best} m / ${afterAlt.tracks.alt.bestCoins} coins in ` +
    `${afterAlt.tracks.alt.runs} runs, opening ${afterAlt.tracks.opening.best} m`,
)

write(3, { tracks: { opening: { best: 88, bestCoins: 3, runs: 2 } } })
const partial = loadTubeSave()
check(
  'a v3 save with only one track reads the other as empty',
  partial.tracks.opening.best === 88 &&
    partial.tracks.opening.runs === 2 &&
    partial.tracks.alt.best === 0 &&
    partial.tracks.alt.runs === 0,
  `opening ${partial.tracks.opening.best} m, alternate ${partial.tracks.alt.best} m`,
)

write(3, { tracks: { opening: { best: -4, bestCoins: 'x', runs: 2.9 }, alt: null } })
const badTracks = loadTubeSave()
check(
  'invalid per-track values read as zero, not as the other track',
  badTracks.tracks.opening.best === 0 &&
    badTracks.tracks.opening.bestCoins === 0 &&
    badTracks.tracks.opening.runs === 2 &&
    badTracks.tracks.alt.best === 0 &&
    badTracks.tracks.alt.runs === 0,
  `opening ${badTracks.tracks.opening.best} m / ${badTracks.tracks.opening.bestCoins} coins / ` +
    `${badTracks.tracks.opening.runs} runs, alternate ${badTracks.tracks.alt.runs} runs`,
)

// ------------------------------------------------------------- hub badge
//
// The hub reads the same save. It names the track its number came from, and
// prefers the opening record when both tracks have been played, because the
// card is the opening track's capture.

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
  'and names the opening track for a migrated v2 best',
  badge.progress === 'Best 140 m · Opening' && !badge.completed,
  `progress ${badge.progress}`,
)

write(3, {
  tracks: {
    opening: { best: 0, bestCoins: 0, runs: 0 },
    alt: { best: 410, bestCoins: 40, runs: 2 },
  },
})
const altBadge = readStatuses()['tube-runner']
check(
  'and reads the alternate when only the alternate has been played',
  altBadge.progress === 'Best 410 m · Alternate' && !altBadge.completed,
  `progress ${altBadge.progress}`,
)

write(3, {
  tracks: {
    opening: { best: 140, bestCoins: 9, runs: 1 },
    alt: { best: 410, bestCoins: 40, runs: 2 },
  },
})
const bothBadge = readStatuses()['tube-runner']
check(
  'and prefers the opening track when both have records, naming it',
  bothBadge.progress === 'Best 140 m · Opening',
  `progress ${bothBadge.progress}`,
)

write(1, { best: 99, runs: 5 })
const afterOld = recordRun('opening', 55.4, 5)
check(
  'a v1 save is not a starting point: the next opening run starts a new record, haul included',
  afterOld.best === 55 &&
    afterOld.bestCoins === 5 &&
    afterOld.runs === 1 &&
    afterOld.isRecord &&
    loadTubeSave().tracks.alt.runs === 0,
  `best ${afterOld.best} m, ${afterOld.bestCoins} coins, runs ${afterOld.runs}, ` +
    `record ${afterOld.isRecord}`,
)

store.set(SAVE_KEY, '{not json')
const corrupt = loadTubeSave()
check(
  'a corrupt value reads as never played on either track',
  corrupt.tracks.opening.best === 0 &&
    corrupt.tracks.opening.runs === 0 &&
    corrupt.tracks.alt.best === 0 &&
    corrupt.tracks.alt.runs === 0,
)

store.clear()
const negative = recordRun('opening', -4, -2)
check(
  'a negative distance and haul floor to zero and still count the run',
  negative.best === 0 &&
    negative.bestCoins === 0 &&
    negative.runs === 1 &&
    loadTubeSave().tracks.alt.runs === 0,
  `best ${negative.best} m, ${negative.bestCoins} coins, runs ${negative.runs}`,
)

console.log(ok ? '\nALL SAVE CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
