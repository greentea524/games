// Deck Runner's save: the track split (#189, milestone 8) and the ten stages
// (#252).
//
//   npx tsx tube-runner/save_test.ts
//
// Version 4 keeps the best of each stage beside Endless's records. Version 3
// keyed a record by the track it was set on, so a best from one layout never
// reads as the best on the other — the shape Minigolf's course change wrote
// down (#141). Version 2 held one distance record and a best coin haul, from
// before the alternate track was selectable; that record moves to the opening
// track. Version 1 counted rings and is still discarded. The test stubs
// localStorage before importing the save module, because shared/storage reads
// it through the global.
//
// What the hub's card makes of a save is in `shared/completion_test.ts`.
import { SAVE_KEY } from './constants'

const store = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
  clear: () => store.clear(),
  key: () => null,
  length: 0,
} as Storage

const {
  buyOutfit,
  isStageOpen,
  lastCleared,
  loadTubeSave,
  ownsOutfit,
  recordRun,
  recordStage,
  recordTrack,
  stageRecord,
  wearOutfit,
} = await import('./save')
const { FIRST_OUTFIT, OUTFITS } = await import('./outfits')
const { STAGES, stageCoinTotal, stageCourse } = await import('./stages')
type TubeSave = ReturnType<typeof loadTubeSave>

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

// ------------------------------------------------------------------ stages
//
// Version 4 (#252). A player's Endless bests must come through it untouched,
// so the save it starts from is pinned by value: this is the string the
// shipped version 3 code wrote for three runs, and not one built from today's
// constants, which would agree with itself whatever they became.

const V3 =
  '{"v":3,"d":{"tracks":{"opening":{"best":612,"bestCoins":57,"runs":2},' +
  '"alt":{"best":274,"bestCoins":19,"runs":1}}}}'
const STAGE_COUNT = 10
const numbers = Array.from({ length: STAGE_COUNT }, (_, i) => i + 1)
/** Endless's records as one line, to compare whole. */
const endless = (save: TubeSave) =>
  (['opening', 'alt'] as const)
    .map((id) => save.tracks[id])
    .map((r) => `${r.best} m / ${r.bestCoins} coins / ${r.runs} runs`)
    .join(', ')
const stagesOf = (save: TubeSave) =>
  save.stages.map((s) => `${s.score}:${s.stars}:${s.cleared ? 'c' : '-'}`).join(' ')
const NO_STAGES = numbers.map(() => '0:0:-').join(' ')
const V3_ENDLESS = '612 m / 57 coins / 2 runs, 274 m / 19 coins / 1 runs'

store.clear()
store.set('tube_runner_save', V3)
const fromV3 = loadTubeSave()
check(
  'a v3 save keeps every Endless best on both tracks',
  endless(fromV3) === V3_ENDLESS,
  endless(fromV3),
)
check(
  'and has all ten stages, none of them cleared',
  stagesOf(fromV3) === NO_STAGES,
  stagesOf(fromV3),
)

const firstClear = recordStage(1, { score: 1420, stars: 2, cleared: true })
const raw = JSON.parse(store.get('tube_runner_save') ?? '{}') as { v?: number }
check(
  'clearing a stage writes version 4 and leaves Endless as it was',
  firstClear.isRecord && raw.v === 4 && endless(loadTubeSave()) === V3_ENDLESS,
  `v${raw.v}, ${endless(loadTubeSave())}`,
)
const afterRun = recordRun('alt', 300, 5)
check(
  'and an Endless run leaves the stages as they were',
  afterRun.isRecord &&
    afterRun.runs === 2 &&
    stagesOf(loadTubeSave()) === ['1420:2:c', ...numbers.slice(1).map(() => '0:0:-')].join(' '),
  stagesOf(loadTubeSave()),
)

for (const [name, version, best] of [
  ['v2', 2, 123],
  ['v1', 1, 0],
] as const) {
  write(version, { best: 123, runs: 2 })
  const old = loadTubeSave()
  check(
    `a ${name} save has all ten stages too, none cleared`,
    stagesOf(old) === NO_STAGES && old.tracks.opening.best === best,
    `opening ${old.tracks.opening.best} m, ${stagesOf(old)}`,
  )
}

// Every stage is given its own score, so one read from its neighbour shows.
store.clear()
for (const n of numbers) recordStage(n, { score: 1000 + 11 * n, stars: (n % 3) + 1, cleared: true })
const full = loadTubeSave()
check(
  'every stage reads back its own record',
  numbers.every((n) => {
    const r = stageRecord(full, n)
    return r.score === 1000 + 11 * n && r.stars === (n % 3) + 1 && r.cleared
  }),
  stagesOf(full),
)

store.clear()
recordStage(3, { score: 1500, stars: 1, cleared: true })
const moreStars = recordStage(3, { score: 1300, stars: 3, cleared: true })
check(
  'a lower score with more stars keeps the higher score and the more stars',
  moreStars.score === 1500 &&
    moreStars.stars === 3 &&
    !moreStars.isRecord &&
    stageRecord(loadTubeSave(), 3).score === 1500 &&
    stageRecord(loadTubeSave(), 3).stars === 3,
  `${moreStars.score} and ${moreStars.stars} stars, record ${moreStars.isRecord}`,
)
const moreScore = recordStage(3, { score: 1600, stars: 2, cleared: true })
check(
  'and a higher score with fewer stars keeps the stars',
  moreScore.score === 1600 && moreScore.stars === 3 && moreScore.isRecord,
  `${moreScore.score} and ${moreScore.stars} stars, record ${moreScore.isRecord}`,
)
check(
  'the same score again is not a new best',
  !recordStage(3, { score: 1600, stars: 3, cleared: true }).isRecord,
)

const kept = store.get(SAVE_KEY)
const lost = recordStage(3, { score: 0, stars: 0, cleared: false })
check(
  'losing a stage writes nothing, and it stays cleared',
  store.get(SAVE_KEY) === kept && lost.cleared && lost.score === 1600 && !lost.isRecord,
  `${lost.score} and ${lost.stars} stars, cleared ${lost.cleared}`,
)
store.clear()
const neverWon = recordStage(1, { score: 900, stars: 3, cleared: false })
check(
  'nor is a score believed for a stage that was not cleared',
  !store.has(SAVE_KEY) && neverWon.score === 0 && neverWon.stars === 0 && !neverWon.isRecord,
  `${neverWon.score} and ${neverWon.stars} stars`,
)

// Cleared in order, the open stages are the cleared ones and the one after.
store.clear()
const openAt = (save: TubeSave) => numbers.filter((n) => isStageOpen(save, n)).join(' ')
const opened = [openAt(loadTubeSave())]
const lasts = [lastCleared(loadTubeSave())]
for (const n of numbers) {
  recordStage(n, { score: 1000, stars: 1, cleared: true })
  opened.push(openAt(loadTubeSave()))
  lasts.push(lastCleared(loadTubeSave()))
}
check('only stage 1 is open at first', opened[0] === '1', opened[0])
check(
  'stage 5 is closed until stage 4 is cleared',
  opened[3] === '1 2 3 4' && opened[4] === '1 2 3 4 5',
  `after 3: ${opened[3]}; after 4: ${opened[4]}`,
)
check('stage 6, on the other track, opens once stage 5 is cleared', opened[5] === '1 2 3 4 5 6', opened[5])
check(
  'each clear opens one more, and all ten are open at the end',
  opened.every((open, n) => open === numbers.slice(0, Math.min(n + 1, STAGE_COUNT)).join(' ')),
)
check('the last stage cleared is counted from none to ten', lasts.join(' ') === '0 1 2 3 4 5 6 7 8 9 10', lasts.join(' '))

const throws = (fn: () => unknown) => {
  try {
    fn()
    return false
  } catch {
    return true
  }
}
const beforeBad = store.get(SAVE_KEY)
check(
  'a stage that does not exist is refused, and nothing is written',
  [0, 11, 1.5].every((n) => throws(() => recordStage(n, { score: 1, stars: 1, cleared: true }))) &&
    store.get(SAVE_KEY) === beforeBad,
)

// A damaged save: what can be read is kept, and nothing is invented.
write(4, {
  stages: [
    { score: 1200.9, stars: 7, cleared: true },
    { score: 800, stars: 2, cleared: false },
    { score: -5, stars: 'x', cleared: true },
    null,
  ],
})
const damaged = loadTubeSave()
check(
  'a v4 save with no tracks and short, bad stages keeps what is sound',
  stagesOf(damaged) === ['1200:3:c', '0:0:-', '0:0:c', ...numbers.slice(3).map(() => '0:0:-')].join(' ') &&
    endless(damaged) === '0 m / 0 coins / 0 runs, 0 m / 0 coins / 0 runs',
  stagesOf(damaged),
)
write(4, { tracks: { opening: { best: 88, bestCoins: 3, runs: 2 } }, stages: 'none' })
check(
  'and one whose stages cannot be read keeps its Endless bests',
  loadTubeSave().tracks.opening.best === 88 && stagesOf(loadTubeSave()) === NO_STAGES,
  endless(loadTubeSave()),
)

// ------------------------------------------------ the Playables track (#243)

store.clear()
check('a save without a track says none, which opens the opening one', loadTubeSave().track === undefined)
recordStage(1, { score: 1420, stars: 2, cleared: true })
recordRun('alt', 300, 5)
// Pinned by value: the string #252's code wrote for the same two plays.
const NONE = Array.from({ length: 9 }, () => '{"score":0,"stars":0,"cleared":false}').join(',')
/** From before the outfits (#258), which must go on loading as it is. */
const BEFORE_OUTFITS =
  '{"v":4,"d":{"tracks":{"opening":{"best":0,"bestCoins":0,"runs":0},' +
  '"alt":{"best":300,"bestCoins":5,"runs":1}},' +
  `"stages":[{"score":1420,"stars":2,"cleared":true},${NONE}]}}`
/** The same two plays today: the run's five coins are in the purse. */
const WEBSITE = `${BEFORE_OUTFITS.slice(0, -2)},"purse":5,"owned":[],"outfit":"courier"}}`
check(
  'the website, which never records one, saves no track',
  store.get(SAVE_KEY) === WEBSITE,
  String(store.get(SAVE_KEY)).slice(-60),
)
const bestsOf = (s: TubeSave) => `${endless(s)} | ${stagesOf(s)}`
const beforeTrack = bestsOf(loadTubeSave())
recordTrack('alt')
check(
  'recording the track costs no best',
  loadTubeSave().track === 'alt' && bestsOf(loadTubeSave()) === beforeTrack,
  bestsOf(loadTubeSave()),
)
recordRun('opening', 120, 2)
recordStage(2, { score: 900, stars: 1, cleared: true })
check('and a run and a stage after it keep the track', loadTubeSave().track === 'alt')
write(4, { tracks: {}, stages: [], track: 'sideways' })
check('a track there is none of reads as absent', loadTubeSave().track === undefined)

// ------------------------------------------------------ the outfits (#258)

const wardrobe = (s: TubeSave) => `${s.purse} coins, owns [${s.owned.join(' ')}], wears ${s.outfit}`
const now = () => wardrobe(loadTubeSave())

store.set(SAVE_KEY, BEFORE_OUTFITS)
check(
  'a save from before the outfits keeps every best, with an empty purse and the first outfit',
  bestsOf(loadTubeSave()) === beforeTrack && now() === '0 coins, owns [], wears courier',
  `${bestsOf(loadTubeSave()).slice(0, 60)}…; ${now()}`,
)

recordStage(2, { score: 1300, stars: 2, cleared: true }, 60)
recordStage(3, { score: 0, stars: 0, cleared: false }, 40)
recordRun('opening', 80, 30)
check(
  'coins from a stage cleared, a stage lost and an Endless run all go in the purse',
  loadTubeSave().purse === 130,
  now(),
)
const lostStage = stageRecord(loadTubeSave(), 3)
check('and the lost stage is still not cleared', !lostStage.cleared && lostStage.score === 0)

const [, cheap, dearer] = OUTFITS
const bestsBefore = bestsOf(loadTubeSave())
const tooDear = [buyOutfit(dearer.id), now()] as const
check(
  'an outfit that costs more than the purse takes nothing',
  !tooDear[0] && dearer.price > 130 && tooDear[1] === '130 coins, owns [], wears courier',
  `${dearer.price} coins: ${tooDear[1]}`,
)
check('nor can it be put on', !wearOutfit(dearer.id) && now() === tooDear[1])
const bought = buyOutfit(cheap.id)
const afterBuying = now()
check(
  'buying takes the price once and puts it on',
  bought && afterBuying === `${130 - cheap.price} coins, owns [${cheap.id}], wears ${cheap.id}`,
  afterBuying,
)
recordRun('opening', 10, 500)
const rich = now()
check(
  'buying it again takes nothing, with the coins for it',
  !buyOutfit(cheap.id) && now() === rich && loadTubeSave().purse >= cheap.price,
  rich,
)
check('nor does buying the free one', !buyOutfit(FIRST_OUTFIT.id) && now() === rich)
check(
  'an owned outfit is put on and taken off for nothing',
  wearOutfit(FIRST_OUTFIT.id) && loadTubeSave().outfit === FIRST_OUTFIT.id &&
    wearOutfit(cheap.id) && now() === rich,
  now(),
)
check(
  'none of that costs a best, and a run after it keeps the outfit',
  bestsOf(loadTubeSave()).split(' | ')[1] === bestsBefore.split(' | ')[1] &&
    recordRun('alt', 1, 1).best === 300 &&
    loadTubeSave().outfit === cheap.id && ownsOutfit(loadTubeSave(), cheap.id),
)

for (const [name, d, read] of [
  ['an id there is none of is passed over', { purse: 9, owned: ['cape', cheap.id, 4], outfit: 'cape' }, `9 coins, owns [${cheap.id}], wears courier`],
  ['one worn that is not owned comes off', { purse: 9, owned: [], outfit: dearer.id }, '9 coins, owns [], wears courier'],
  ['a purse below nothing is empty', { purse: -40, owned: 'all', outfit: null }, '0 coins, owns [], wears courier'],
] as const) {
  write(4, { tracks: {}, stages: [], ...d })
  check(name, now() === read, now())
}

const totals = STAGES.map((stage) => stageCoinTotal(stageCourse(stage)))
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0)
const prices = OUTFITS.map((outfit) => outfit.price)
check(
  'the first is within two stages’ coins and the last is most of a campaign’s',
  prices[0] === 0 && prices[1] <= sum(totals.slice(0, 2)) && prices[1] > totals[0] &&
    prices[5] > sum(totals) / 2 && prices[5] <= sum(totals) &&
    prices.every((price, i) => i === 0 || price > prices[i - 1]),
  `${prices.join(', ')}, where two stages hold ${sum(totals.slice(0, 2))} and all ten ${sum(totals)}`,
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

console.log(ok ? '\nALL SAVE CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
