// Tilt Maze's save across the campaign's growth (#198).
//
//   npx tsx tilt-maze/save_test.ts
//
// The campaign went from eight boards to sixteen. A save from before says
// `completed: true` for a player who cleared the eighth board, and read the
// old way that player starts on board 1 with nothing to unlock and a hub badge
// that says Finished. The saves below are written in the shape the game
// shipped with, literally, rather than through today's `recordProgress`: a
// fixture rebuilt from today's code would agree with itself whatever it did.
//
// localStorage is stubbed before the modules load, because shared/storage
// reads it through the global.

const store = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
  clear: () => store.clear(),
  key: () => null,
  length: 0,
} as Storage

const { KEY, SHIPPED_BOARDS, loadTiltSave, recordProgress, reviveTiltSave } = await import('./save')
const { LEVELS, CHAPTERS } = await import('./levels')
const { readStatuses } = await import('../shared/completion')

let ok = true
const check = (name: string, pass: boolean, note = '') => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ` — ${note}` : ''}`)
}

/** Exactly what the game stored before #198: version 1, no board count. */
const writeShipped = (reached: number, completed: boolean) =>
  store.set(KEY, JSON.stringify({ v: 1, d: { reached, completed } }))
const badge = () => readStatuses()['tilt-maze']

check(
  'the shipped campaign was the eight boards that are still first',
  SHIPPED_BOARDS === 8 && CHAPTERS[0].start === 0 && CHAPTERS[0].count === SHIPPED_BOARDS,
)

// --- a player who finished the old campaign --------------------------------

writeShipped(7, true)
const finished = loadTiltSave()
check(
  'a save that cleared the eighth board starts on the ninth',
  finished.reached === 8 && !finished.completed && LEVELS[finished.reached].name === 'Black Ice',
  `reached ${finished.reached}, ${LEVELS[finished.reached]?.name}, completed ${finished.completed}`,
)
check('and the hub says so', badge().progress === `Level 9/${LEVELS.length}` && !badge().completed, JSON.stringify(badge()))

// The control: the reader as it was, which only looked at the flag.
const oldReader = (d: { reached: number; completed: boolean }) => ({ reached: d.reached, completed: d.completed === true })
const old = oldReader({ reached: 7, completed: true })
check(
  'control: read the old way, that player has finished and is shown nothing new',
  old.completed && old.reached === 7,
)

// --- a player part of the way through -------------------------------------

writeShipped(5, false)
const midway = loadTiltSave()
check('a save part-way through the old campaign is where it was', midway.reached === 5 && !midway.completed)
check('and the hub reads the same board', badge().progress === `Level 6/${LEVELS.length}`, JSON.stringify(badge()))

// --- saves written today ---------------------------------------------------

store.clear()
recordProgress(9, false)
const stored = JSON.parse(store.get(KEY)!)
check(
  'a save written now says how many boards there were',
  stored.v === 1 && stored.d.boards === LEVELS.length && stored.d.reached === 9,
  store.get(KEY)!,
)
recordProgress(LEVELS.length - 1, true)
const done = loadTiltSave()
check(
  'and finishing all of them is finished',
  done.completed && done.reached === LEVELS.length - 1 && badge().progress === 'Finished' && badge().completed,
  JSON.stringify(badge()),
)
recordProgress(3, false)
check('progress never moves backwards', loadTiltSave().reached === LEVELS.length - 1 && loadTiltSave().completed)

// --- and the next time the campaign grows ----------------------------------

const grown = reviveTiltSave({ reached: LEVELS.length - 1, completed: true, boards: LEVELS.length }, LEVELS.length + 4)
check(
  'a save that finished this campaign would start on the first board of a longer one',
  grown !== null && grown.reached === LEVELS.length && !grown.completed,
  JSON.stringify(grown),
)

// --- what is not a save ----------------------------------------------------

check('a payload that is not an object is not a save', reviveTiltSave('7') === null && reviveTiltSave(null) === null)
const junk = reviveTiltSave({ reached: -3, completed: 'yes', boards: 'many' })
check('nonsense fields fall back rather than throw', junk !== null && junk.reached === 0 && !junk.completed)

console.log(ok ? '\nALL TILT MAZE SAVE CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
