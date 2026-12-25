// Deep Signal's save across the change to the detector hunt (#204), and
// from the drill to the backyard's scoops (#215).
//
//   npx tsx voxel-digger/save_test.ts
//
// The best was the fewest digs a buried shape was named in; it is the most
// treasure a round brings up now. A best kept from before must show as no
// best at all, in the game and on the hub's badge, which both read through
// `reviveDiggerSave`.
//
// The old units are written out here by value, not imported: `dig.ts`, which
// made the first, is gone, and a check that rebuilt either would agree with
// whatever it became.
const store = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() {
    return store.size
  },
} as Storage

const { CACHE_SPECS, CHARGES, CLEAR_BONUS, PAR, SCOOP_BONUS } = await import('./hunt')
const { KEY, SCORE_UNIT, diggerBadge, loadDiggerSave, recordRound, reviveDiggerSave, scoreUnit } = await import('./save')
const { readStatuses } = await import('../shared/completion')

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

/** The unit the guessing round stored its fewest digs in, from #152 until #204. */
const SHIPPED_UNIT = 'drills of 3x3'
/** The unit the drill hunt stored its best in, from #204 until #215. */
const DRILL_UNIT = 'treasure: coin 10, chest 30, gem 50; 10 a charge left of 12'
/** The unit the backyard has stored its best in since #215, when forty digs were all a round had. */
const FORTY_UNIT = 'treasure: coin 10, chest 30, gem 50; 3 a charge left of 40'

const write = (payload: unknown) => store.set(KEY, JSON.stringify({ v: 1, d: payload }))
const hub = () => readStatuses()['voxel-digger']

console.log('a save from before the hunt')

// As the shipped game wrote it: four drills to name the shape, three finds.
const shipped = { best: 4, finds: 3, unit: SHIPPED_UNIT }
store.clear()
write(shipped)
check('the game shows no best from it', loadDiggerSave().best === 0, `best ${loadDiggerSave().best}`)
check('nor does the hub', hub().progress === null && !hub().completed, JSON.stringify(hub()))
check(
  'its finds are not carried over as rounds',
  loadDiggerSave().rounds === 0 && loadDiggerSave().cleared === 0,
  JSON.stringify(loadDiggerSave()),
)
// The control: the same save, read by a reviver that took the old unit as
// today's, shows its best. So it is the unit that sets it aside, and not that
// the save is unreadable.
const lenient = reviveDiggerSave(shipped, SHIPPED_UNIT)
check('control: read in its own unit, the same save has a best', lenient?.best === 4, JSON.stringify(lenient))

// Older still: a save from when a dig was one cube had no unit at all.
store.clear()
write({ best: 3, finds: 7 })
check('a save with no unit shows no best', loadDiggerSave().best === 0 && hub().progress === null)

console.log('\na save from the drill hunt')

// A best of 140 from twelve charges: two caches and nothing left over.
const drilled = { best: 140, rounds: 9, cleared: 3, unit: DRILL_UNIT }
store.clear()
write(drilled)
check('the game shows no best from it', loadDiggerSave().best === 0, `best ${loadDiggerSave().best}`)
check('nor does the hub', hub().progress === null && !hub().completed, JSON.stringify(hub()))
const drillRead = reviveDiggerSave(drilled, DRILL_UNIT)
check('control: read in its own unit, the same save has a best', drillRead?.best === 140, JSON.stringify(drillRead))
check(
  "the drill's terms, rebuilt, are the unit written here",
  scoreUnit(CACHE_SPECS, CLEAR_BONUS, CHARGES) === DRILL_UNIT,
  scoreUnit(CACHE_SPECS, CLEAR_BONUS, CHARGES),
)

console.log('\na save from when forty digs were the limit')

// Cleared in 28 digs, 12 under forty: worth the same now that a round goes on
// past them, so it is still a best.
store.clear()
write({ best: 126, rounds: 6, cleared: 2, unit: FORTY_UNIT })
check('its best is still a best', loadDiggerSave().best === 126 && loadDiggerSave().rounds === 6, JSON.stringify(loadDiggerSave()))
check('and on the hub', hub().progress === 'Best 126' && hub().completed, JSON.stringify(hub()))
store.clear()

console.log('\nthe unit')

check("today's unit is not either old one", SCORE_UNIT !== SHIPPED_UNIT && SCORE_UNIT !== DRILL_UNIT, SCORE_UNIT)
check("today's unit is the one the forty digs were stored in", SCORE_UNIT === FORTY_UNIT, SCORE_UNIT)
// Every term the score is counted in is in the unit, so retuning any of them
// sets old bests aside without anyone remembering to.
const retuned = [
  scoreUnit(
    CACHE_SPECS.map((s) => (s.kind === 'gem' ? { ...s, value: s.value + 10 } : s)),
    SCOOP_BONUS,
    PAR,
  ),
  scoreUnit(CACHE_SPECS, SCOOP_BONUS + 5, PAR),
  scoreUnit(CACHE_SPECS, SCOOP_BONUS, PAR + 1),
]
check(
  "a cache's value, the bonus and the digs each change the unit",
  retuned.every((u) => u !== SCORE_UNIT) && new Set(retuned).size === retuned.length,
)

console.log('\nrounds recorded')

store.clear()
check('a fresh save has no best and no badge', loadDiggerSave().best === 0 && hub().progress === null)

let r = recordRound(0, false)
check('a round that found nothing sets no best', r.save.best === 0 && !r.newBest && r.save.rounds === 1)
check('and puts nothing on the hub', hub().progress === null)

r = recordRound(60, false)
check('a scoring round is a new best', r.newBest && r.save.best === 60, JSON.stringify(r))
check('the hub shows it, without a tick', hub().progress === 'Best 60' && !hub().completed, JSON.stringify(hub()))

r = recordRound(40, false)
check('a lower score keeps the best', !r.newBest && r.save.best === 60)
r = recordRound(60, false)
check('an equal score is not a new best', !r.newBest && r.save.best === 60)

r = recordRound(120, true)
check('clearing a round under par is a new best', r.newBest && r.save.best === 120)
check(
  'and the hub ticks it',
  hub().progress === 'Best 120' && hub().completed,
  JSON.stringify(hub()),
)
const now = loadDiggerSave()
check(
  'the save counts every round, and the cleared ones',
  now.rounds === 5 && now.cleared === 1 && now.unit === SCORE_UNIT,
  JSON.stringify(now),
)
check('the game and the hub read the same best', diggerBadge(now) === hub().progress)

console.log('\nwhat is not a save')

for (const bad of [null, 42, 'best', []]) {
  store.clear()
  store.set(KEY, JSON.stringify({ v: 1, d: bad }))
  const loaded = loadDiggerSave()
  check(`${JSON.stringify(bad)} loads as a fresh save`, loaded.best === 0 && loaded.rounds === 0 && hub().progress === null)
}
store.clear()
write({ best: -5, rounds: 2.7, cleared: 'lots', unit: SCORE_UNIT })
const odd = loadDiggerSave()
check('nonsense numbers are read as none', odd.best === 0 && odd.rounds === 2 && odd.cleared === 0, JSON.stringify(odd))

console.log(ok ? '\nPASS' : '\nFAIL')
process.exit(ok ? 0 : 1)
