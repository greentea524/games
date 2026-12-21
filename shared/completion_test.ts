// What the hub's cards say, for Deck Runner (#252).
//
//   npx tsx shared/completion_test.ts
//
// Only Deck Runner's card is checked here. Minigolf's, Tilt Maze's, Potion
// Sort's and Deep Signal's go through a reviver of the game's own, checked
// beside that game, and the rest have no check. Add a game here before
// trusting this file's name for it.
//
// Every save below is written as the raw string a browser holds, key and all,
// so a renamed key or a changed version fails here. localStorage is stubbed
// before the module is imported, because shared/storage reads the global.
const store = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
  clear: () => store.clear(),
  key: () => null,
  length: 0,
} as Storage

const { readStatuses } = await import('./completion')

let ok = true
const check = (name: string, pass: boolean, note = '') => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ` — ${note}` : ''}`)
}

const write = (version: number, data: unknown) => {
  store.set('tube_runner_save', JSON.stringify({ v: version, d: data }))
}

// ------------------------------------------------- before any stage is cleared
//
// It names the track its number came from, and prefers the opening record when
// both tracks have been played, because the card is the opening track's
// capture.

const neverPlayed = readStatuses()['tube-runner']
check(
  'a game never opened has no badge',
  neverPlayed.progress === null && !neverPlayed.completed,
  `progress ${neverPlayed.progress}`,
)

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

// ------------------------------------------------------- once a stage is cleared

const TRACKS = {
  opening: { best: 612, bestCoins: 57, runs: 2 },
  alt: { best: 274, bestCoins: 19, runs: 1 },
}
/** A v4 save with the first `cleared` stages cleared. */
const campaign = (cleared: number, tracks: unknown = TRACKS) => {
  write(4, {
    tracks,
    stages: Array.from({ length: 10 }, (_, i) =>
      i < cleared ? { score: 1200, stars: 2, cleared: true } : { score: 0, stars: 0, cleared: false },
    ),
  })
  return readStatuses()['tube-runner']
}

const none = campaign(0)
check(
  'with no stage cleared the badge is still the Endless best',
  none.progress === 'Best 612 m · Opening' && !none.completed,
  `progress ${none.progress}`,
)
const four = campaign(4)
check(
  'with stage 4 cleared it is the stage, and not finished',
  four.progress === 'Stage 4 of 10' && !four.completed,
  `progress ${four.progress}, completed ${four.completed}`,
)
const nine = campaign(9)
check(
  'stage 9 is not the end',
  nine.progress === 'Stage 9 of 10' && !nine.completed,
  `progress ${nine.progress}, completed ${nine.completed}`,
)
const ten = campaign(10)
check(
  'and stage 10 is',
  ten.progress === 'Stage 10 of 10' && ten.completed,
  `progress ${ten.progress}, completed ${ten.completed}`,
)
const noEndless = campaign(1, {})
check(
  'a player who has never run Endless still has a badge from stage 1',
  noEndless.progress === 'Stage 1 of 10' && !noEndless.completed,
  `progress ${noEndless.progress}`,
)

console.log(ok ? '\nALL BADGE CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
