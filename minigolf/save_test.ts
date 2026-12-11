// Minigolf's save across the courses #197 added.
//
//   npx tsx minigolf/save_test.ts
//
// The save held one best and the key of the course it was set on. It holds a
// best per course now, and a player's Parkland best from before must be the
// Parkland best after — on the game's screen and on the hub's badge, which
// both read through `reviveGolfSave`.
//
// The shipped key is written out here, not rebuilt from `HOLES`: a check that
// computed it from today's holes would agree with itself whatever they became.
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

const { COURSES, COURSE_KEY, courseById } = await import('./holes')
const { KEY, bestOn, golfBadge, loadGolfSave, recordRound, reviveGolfSave } = await import('./save')
const { readStatuses } = await import('../shared/completion')

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

/** The Parkland's key as #141 shipped it. */
const SHIPPED_KEY = 'Opener/2 Gate/2 Elbow/3 Bank/3 Rise/3 Drop/3 Split/3 Shelf/3 Summit/4'
const parkland = courseById('parkland')!
const alpine = courseById('alpine')!
const desert = courseById('desert')!

const write = (payload: unknown) => store.set(KEY, JSON.stringify({ v: 1, d: payload }))
const hub = () => readStatuses().minigolf.progress

check('the Parkland keeps the key its bests were saved under', COURSE_KEY === SHIPPED_KEY && parkland.key === SHIPPED_KEY)
check('every course has a key of its own', new Set(COURSES.map((c) => c.key)).size === COURSES.length, COURSES.map((c) => c.id).join(', '))

// A save written before #197.
store.clear()
write({ best: 27, rounds: 4, course: SHIPPED_KEY })
check(
  "a Parkland best from before is the Parkland's best now",
  bestOn(loadGolfSave(), parkland) === 27 && loadGolfSave().rounds === 4,
  JSON.stringify(loadGolfSave()),
)
check('and the badge reads as it did', hub() === 'Best 27', hub())
check('and no other course has a best from it', bestOn(loadGolfSave(), alpine) === 0 && bestOn(loadGolfSave(), desert) === 0)

// The control: the same save read as if the Parkland's key had moved.
check(
  'read against a key that moved, that best would be lost — the key is what carries it',
  bestOn(reviveGolfSave({ best: 27, rounds: 4, course: SHIPPED_KEY }, [courseKey(['Opener/2'])])!, parkland) === 0,
)

// A best from the three-hole course #141 replaced is still not a best.
store.clear()
write({ best: 8, rounds: 2, course: 'Opener/2 Gate/2 Elbow/3' })
check(
  'a best from a course that has since changed is still dropped, and its rounds kept',
  bestOn(loadGolfSave(), parkland) === 0 && loadGolfSave().rounds === 2,
  JSON.stringify(loadGolfSave()),
)
check('and shows no badge', !readStatuses().minigolf.completed, String(hub()))

// Rounds on each course keep their own best.
store.clear()
write({ best: 27, rounds: 4, course: SHIPPED_KEY })
recordRound(alpine, 22)
recordRound(alpine, 25)
recordRound(parkland, 29)
const after = loadGolfSave()
check(
  'a round on one course does not touch another',
  bestOn(after, parkland) === 27 && bestOn(after, alpine) === 22 && after.rounds === 7,
  JSON.stringify(after.bests),
)
check('lower is better on each', recordRound(alpine, 19) && bestOn(loadGolfSave(), alpine) === 19)
check('the badge counts the courses with a best', hub() === 'Best 27 · 2/3 courses', hub())

store.clear()
recordRound(desert, 18)
check('a first best off the Parkland is named', hub() === 'Desert best 18', hub())

// What the storage cannot be trusted to hold.
check('junk is not a save', reviveGolfSave(null) === null && reviveGolfSave(7) === null && reviveGolfSave('x') === null)
const odd = reviveGolfSave({ bests: { [alpine.key]: -3, [desert.key]: 'nine', nonsense: 12 }, rounds: NaN })!
check('nonsense bests and counts read as none', Object.keys(odd.bests).length === 0 && odd.rounds === 0, JSON.stringify(odd))
check('an empty save has no badge', golfBadge({ bests: {}, rounds: 3 }) === null)

function courseKey(parts: string[]): string {
  return parts.join(' ')
}

console.log(ok ? '\nALL MINIGOLF SAVE CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
