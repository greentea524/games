// Ding!'s save, and what the hub's card says of it.
//
//   npx tsx ding/save_test.ts
//
// Saves are written here as the raw strings a browser holds, so a renamed key
// or field fails. localStorage is stubbed before the modules are imported,
// because shared/storage reads the global.
const store = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
  clear: () => store.clear(),
  key: () => null,
  length: 0,
} as Storage

const { recordFight, loadDingSave, clockTime, isOpen, furthest } = await import('./save')
const { A_FLOOR, LEVELS, STAGES, fightKey, stageOf } = await import('./stages')
const { readStatuses } = await import('../shared/completion')

let ok = true
const check = (name: string, pass: boolean, note = '') => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ` — ${note}` : ''}`)
}
const put = (stages: Record<string, unknown>) => store.set('ding_save', JSON.stringify({ v: 1, d: stages }))
const card = () => readStatuses().ding
const open = () => STAGES.filter(({ id }) => isOpen(loadDingSave(), id)).map(({ id }) => id).join()
const lost = (round: number) => ({ level: 'hard' as const, round, won: false, stars: 0, time: 30 })
const win = (stars: number, time: number) => ({ level: 'hard' as const, round: 3, won: true, stars, time })
/** The same fight, on Easy. */
const eased = <T extends object>(end: T) => ({ ...end, level: 'easy' as const })

// Pinned by value. A best is kept with this string, so a change to it sets
// every best aside: right when the fight is retuned, and an accident otherwise.
const KEY = '11 hits at 108, 4 apart; 20 hits at 120, 4 apart; 28 hits at 132, 3 apart'
const hardKey = (id: (typeof STAGES)[number]['id']) => fightKey(stageOf(id, 'hard').phases)
check("the key of the trunk's best is the one that shipped", hardKey('trunk') === KEY, hardKey('trunk'))
const keys = STAGES.flatMap(({ id }) => LEVELS.map((level) => fightKey(stageOf(id, level).phases)))
check('and no two fights share one, on either level', keys.length === STAGES.length * 2 && new Set(keys).size === keys.length, `${new Set(keys).size} of ${keys.length}`)

check('a game never opened has no badge', card().progress === null && !card().completed)
// Downstairs needed the checkout reached, until a player asked to just go down.
check('and the first stage of each floor is open, and it starts upstairs', open() === 'trunk,laundry' && furthest(loadDingSave()) === 'trunk', `${open()}, on ${furthest(loadDingSave())}`)

recordFight('trunk', lost(2))
check('a lost fight says how far it got', card().progress === 'Stage 1, round 2' && !card().completed, `${card().progress}`)
check('and round 2 opens nothing', open() === 'trunk,laundry', open())
const third = recordFight('trunk', lost(3))
check('reaching round 3 opens the next, without a win', third.opened === 'lift' && open() === 'trunk,lift,laundry' && furthest(loadDingSave()) === 'lift', open())
check('and says so once', recordFight('trunk', lost(3)).opened === null)
recordFight('trunk', lost(1))
check('the furthest is kept, not the last', card().progress === 'Stage 1, round 3', `${card().progress}`)

const first = recordFight('trunk', win(1, 71.6))
check('the first win is the best', first.isBest && first.best?.time === 72 && card().progress === '1 of 24 stars', `${card().progress}`)
check('one boss is not the game finished', !card().completed)
check('more stars beat a faster time', recordFight('trunk', win(3, 95)).isBest)
check('a faster time does not beat more stars', !recordFight('trunk', win(2, 60)).isBest)
check('with the same stars the faster wins', recordFight('trunk', win(3, 90)).isBest)
check('and an equal one is not a new best', !recordFight('trunk', win(3, 90)).isBest)
check('losing afterwards costs nothing', !recordFight('trunk', lost(1)).isBest && card().progress === '3 of 24 stars', `${card().progress}`)
check('every win was counted', loadDingSave().trunk.won === 5, `${loadDingSave().trunk.won}`)

// Each stage writes the whole save, so the thing to get wrong is the others.
const trunk = JSON.stringify(loadDingSave().trunk)
const lift = recordFight('lift', win(2, 88))
check('a win in the lift hall leaves the lobby as it was', JSON.stringify(loadDingSave().trunk) === trunk && lift.best?.stars === 2, JSON.stringify(loadDingSave()))
check('it opens the ballroom', lift.opened === 'chandelier' && open() === 'trunk,lift,chandelier,laundry', open())
check('and the card adds the stars up', card().progress === '5 of 24 stars' && !card().completed, `${card().progress}`)
const three = recordFight('chandelier', win(3, 70))
check('the ballroom opens the checkout', three.opened === 'bill' && open() === 'trunk,lift,chandelier,bill,laundry' && furthest(loadDingSave()) === 'bill', open())
// It was, until there was a fourth: whoever had finished has one more to beat.
check('three beaten is not the game finished', !card().completed && card().progress === '8 of 24 stars', `${card().progress}`)
const all = recordFight('bill', win(2, 80))
check('all four upstairs beaten is', card().completed && card().progress === '10 of 24 stars', `${card().progress}`)
check('and the title goes on to the laundry, which was open all along', all.opened === null && furthest(loadDingSave()) === 'laundry', `${all.opened}, on ${furthest(loadDingSave())}`)
// Downstairs is more to do, and nobody who had finished should find they have not.
const upstairs = JSON.stringify(STAGES.slice(0, A_FLOOR).map(({ id }) => loadDingSave()[id]))
const below = recordFight('laundry', lost(1))
check('a fight lost downstairs leaves it finished, and everything upstairs as it was', card().completed && below.opened === null && JSON.stringify(STAGES.slice(0, A_FLOOR).map(({ id }) => loadDingSave()[id])) === upstairs, `${card().progress}`)
for (const [i, { id }] of STAGES.entries()) {
  if (i < A_FLOOR) continue
  const next = STAGES[i + 1]?.id ?? null
  const { opened } = recordFight(id, lost(3))
  check(`${id} opens ${next ?? 'nothing, being the last'}`, opened === next && open() === STAGES.slice(0, i + 2).map((s) => s.id).join(), open())
}
recordFight('firebell', win(3, 77))
check('the stars from down there are on the card too', card().progress === '13 of 24 stars', `${card().progress}`)
store.clear()
for (const { id } of STAGES.slice(A_FLOOR)) recordFight(id, win(3, 60))
check('downstairs alone is not the game finished', !card().completed && card().progress === '12 of 24 stars', `${card().progress}`)

// A save from when the trunk was the only stage, as that game wrote it.
put({ trunk: { round: 3, won: 2, stars: 3, time: 61, key: KEY } })
const old = loadDingSave()
check('a best from the one-stage game carries over', old.trunk.best.hard?.stars === 3 && old.trunk.best.hard.time === 61 && card().progress === '3 of 24 stars', JSON.stringify(old.trunk))
check('and it has the lift open and nothing more', open() === 'trunk,lift,laundry' && !card().completed, open())

// That save is from before there was a choice, so it was won on Hard.
check('it is a best on Hard, and there is none on Easy yet', old.trunk.best.easy === null)
const gentle = recordFight('trunk', eased(win(2, 50)))
const both = loadDingSave().trunk.best
check('a win on Easy is a best of its own', gentle.isBest && gentle.best?.stars === 2 && both.easy?.time === 50, JSON.stringify(both))
check('and leaves the one on Hard as it was', both.hard?.stars === 3 && both.hard.time === 61, JSON.stringify(both))
check('a stage counts once on the card, by its better level', card().progress === '3 of 24 stars', `${card().progress}`)
const harder = recordFight('trunk', win(3, 58))
check('and a win on Hard leaves the one on Easy', harder.isBest && loadDingSave().trunk.best.easy?.stars === 2, JSON.stringify(loadDingSave().trunk.best))
check('a loss on either costs neither', !recordFight('trunk', eased(lost(1))).isBest && JSON.stringify(loadDingSave().trunk.best) === JSON.stringify(harder.save.trunk.best))
const lifted = recordFight('lift', eased(lost(3)))
check('round 3 on Easy opens the next stage, on both', lifted.opened === 'chandelier' && open() === 'trunk,lift,chandelier,laundry', open())
// Easy retuned since: only Easy's best is set aside.
const raw = JSON.parse(store.get('ding_save') ?? '')
raw.d.trunk.easy.key = '1 hits at 60, 4 apart'
store.set('ding_save', JSON.stringify(raw))
check('a best against another Easy is set aside, and Hard keeps its own', loadDingSave().trunk.best.easy === null && loadDingSave().trunk.best.hard?.time === 58, JSON.stringify(loadDingSave().trunk.best))
store.clear()
for (const { id } of STAGES) recordFight(id, eased(win(3, 60)))
check('the whole game can be finished on Easy', card().completed && card().progress === '24 of 24 stars', `${card().progress}`)

// And one from the three-stage game, which had the ballroom as its last.
const THREE = { round: 3, won: 1, stars: 2, time: 80 }
put(Object.fromEntries((['trunk', 'lift', 'chandelier'] as const).map((id) => [id, { ...THREE, key: hardKey(id) }])))
const was = loadDingSave()
check('a save from the three-stage game keeps its bests and has the checkout open', card().progress === '6 of 24 stars' && was.chandelier.best.hard?.time === 80 && was.bill.round === 0 && furthest(was) === 'bill', `${card().progress}, ${open()}`)

// And from the four-stage game, finished: the tick stays, and the laundry is open.
put(Object.fromEntries(STAGES.slice(0, A_FLOOR).map(({ id }) => [id, { ...THREE, key: hardKey(id) }])))
check('a save from the four-stage game is still finished, with the laundry open', card().completed && card().progress === '8 of 24 stars' && furthest(loadDingSave()) === 'laundry', `${card().progress}, ${open()}`)

// A trunk retuned since: the time is set aside and the win is not.
const [one, ...rest] = stageOf('trunk', 'hard').phases
put({ trunk: { round: 3, won: 2, stars: 3, time: 61, key: fightKey([{ ...one, hits: 5 }, ...rest]) } })
check('a best against another trunk is set aside', loadDingSave().trunk.best.hard === null && card().progress === '1 of 8 beaten', `${card().progress}`)
check('what it opened is not', open() === 'trunk,lift,laundry', open())
check('and the next win is a best again', recordFight('trunk', win(1, 99)).isBest)

for (const [name, raw] of Object.entries({
  'half a string': '{"v":1,"d":{"tru',
  'no trunk in it': JSON.stringify({ v: 1, d: {} }),
  'a list': JSON.stringify({ v: 1, d: { trunk: [] } }),
  'words for a level': JSON.stringify({ v: 1, d: { trunk: { round: 0, won: 0, easy: 'three' } } }),
  'words for numbers': JSON.stringify({ v: 1, d: { trunk: { round: 'three', won: null, stars: '3', time: {}, key: KEY } } }),
})) {
  store.set('ding_save', raw)
  const s = loadDingSave()
  check(`a save that is ${name} is no save`, STAGES.every(({ id }) => s[id].round === 0 && s[id].won === 0 && LEVELS.every((level) => s[id].best[level] === null)) && card().progress === null, JSON.stringify(s))
}
put({ trunk: { round: 99, won: 1, stars: 9, time: 50, key: KEY } })
check('a count past what there is to win is held to it', card().progress === '3 of 24 stars' && loadDingSave().trunk.round === 3, `${card().progress}`)
check('a time is said as a clock says it', clockTime(59.6) === '1:00' && clockTime(125) === '2:05', `${clockTime(59.6)}, ${clockTime(125)}`)

console.log(ok ? '\nall passed' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
