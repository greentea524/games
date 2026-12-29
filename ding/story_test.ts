// Ding!'s story: which pages can be read, and that they are true of the fights.
//
//   npx tsx ding/story_test.ts
import { canLetter, measure } from './lettering'
import { isOpen, type DingSave, type StageSave } from './save'
import { A_FLOOR, BACK_BEATS, STAGES, floorOf } from './stages'
import { openAt, pageOf, storyPages } from './story'

let ok = true
const check = (name: string, pass: boolean, note = '') => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ` — ${note}` : ''}`)
}
/** A player who has reached round 3 of the first `n` stages, and beaten them or not. */
const reached = (n: number, won: number): DingSave =>
  Object.fromEntries(STAGES.map(({ id }, i): [string, StageSave] => [id, { round: i < n ? 3 : 0, won: i < n ? won : 0, best: { easy: null, hard: null } }])) as DingSave

const saves = Array.from({ length: STAGES.length + 1 }, (_, n) => n).flatMap((n) => [reached(n, 0), reached(n, 1)])
const pages = storyPages(reached(STAGES.length, 1))
const ids = STAGES.map((s) => s.id)
check('there is a page to begin, one for each stage in order, and one to end each floor', pages.map((p) => p.stage).join() === ['', ...ids.slice(0, A_FLOOR), '', ...ids.slice(A_FLOOR), ''].join(), pages.map((p) => p.tab).join(' '))
check('each is on the floor its stage is on', pages.every((p, i) => (p.stage ? p.floor === floorOf(ids.indexOf(p.stage)) : p.floor === (i === pages.length - 1 ? 1 : 0))), pages.map((p) => p.floor).join(' '))
check('whoever has beaten them all can see every picture', pages.every((p) => p.covered === null))
// The words were kept from a player until the stage was open, and are not now.
const told = (save: DingSave) => storyPages(save).map((p) => `${p.title}: ${p.text} ${p.tip}`).join()
check('every word of it can be read from the start, whatever is open', saves.every((save) => told(save) === told(reached(STAGES.length, 1))))

const wrong = saves.flatMap((save, n) => storyPages(save).filter((p) => p.stage && (p.covered === null) !== isOpen(save, p.stage)).map((p) => `${p.title} for player ${n}`))
check("a stage's picture is covered exactly until the stage is open", wrong.length === 0, wrong.join(', '))
for (const [who, page] of [['bill', pageOf(A_FLOOR) - 1], ['firebell', pages.length - 1]] as const) {
  const seen = saves.map((save) => storyPages(save)[page].covered === null)
  check(`the picture of "${pages[page].title}" is covered until the ${who} is beaten, and not only met`, seen.join() === saves.map((save) => save[who].won > 0).join() && seen.includes(true), seen.map(Number).join(''))
}
const covers = storyPages(reached(0, 0)).filter((p) => p.covered).map((p) => p.covered)
check('and each that is covered says what uncovers it', covers.length === STAGES.length && covers[0] === 'Reach round 3 in the lobby to see the picture.' && new Set(covers).size === covers.length, covers.join(' '))

check('it opens at the start for a new player', openAt(reached(0, 0), 0) === 0)
check('and after that on the stage the bell is on', STAGES.every((stage, i) => storyPages(reached(8, 0))[openAt(reached(8, 0), i)].stage === stage.id))

for (const { title } of pages) check(`"${title}" can be lettered on its picture`, canLetter(title) && measure(title, 38, 3.2) < 560, `${measure(title, 38, 3.2).toFixed(0)} of 560`)
// The page is laid out for this much, on a phone.
const most = Math.max(...pages.map((p) => p.text.length))
const tips = Math.max(...pages.map((p) => p.tip?.length ?? 0))
check('no page is longer than there is room for', most <= 260 && tips <= 110, `${most} and ${tips} letters`)

// What the pages say a boss does is what its table has it do.
const [trunk, lift, chandelier, bill, laundry, switchboard, boiler, firebell] = STAGES.map(({ phases }) => phases.map((p) => [p.opening, ...p.patterns]))
const kinds = (round: readonly (readonly (readonly [number, string, ...unknown[]])[])[], kind: string) => round.flat().filter((step) => step[1] === kind).length
const together = trunk.map((round) => round.some((pattern) => pattern.some((a, i) => pattern.some((b, k) => k > i && a[1] === 'big' && b[1] === 'big' && a[0] === b[0]))))
const single = trunk[0].every((pattern) => new Set(pattern.map(([beat]) => beat)).size === pattern.length)
check('the trunk: one at a time, then two cases at once, then it jumps', single && together.join() === 'false,true,true' && trunk.map((round) => kinds(round, 'slam') > 0).join() === 'false,false,true')
check('the lift: the cage comes down at the end', lift.map((round) => kinds(round, 'slam') > 0).join() === 'false,false,true')
const dips = chandelier.flat().map((pattern) => pattern.filter((step) => step[1] === 'sweep').map(([beat]) => beat)).filter((beats) => beats.length > 1)
check('the chandelier: one spot to a beat', dips.length > 0 && dips.every((beats) => beats.every((beat, i) => !i || beat - beats[i - 1] === 1)), `${dips.length} sweeps`)
const back = bill.flat(2).filter((step) => step[3] === 'back')
check('the bill: back two beats later, small or grown', BACK_BEATS === 2 && new Set(back.map((step) => step[1])).size === 2, `${back.length} come back`)
const last = (round: readonly (readonly (readonly [number, string, ...unknown[]])[])[][], kind: string) => round.map((phase) => kinds(phase, kind) > 0).join() === 'false,false,true'
const table = (id: string) => STAGES[ids.indexOf(id as (typeof ids)[number])].phases
check('the laundry: all of it on the line, and then the machine', table('laundry').every((p) => p.line) && last(laundry, 'slam'))
const swaps = switchboard.map((round) => round.flat().filter((step) => (step[3] as { first?: string } | undefined)?.first).length)
check('the phone room: plugged in first, and changed now and then', table('switchboard').every((p) => p.cords) && swaps.every((n, i) => n > 0 && n < switchboard[i].flat().length), `${swaps.join(', ')} swaps`)
const shut = boiler.flat(2).filter((step) => step[1] === 'steam').map((step) => step[3] as number)
check('the boiler room: a few beats of steam, and the lid at the end', shut.length > 0 && shut.every((n) => n >= 3 && n <= 6) && last(boiler, 'sweep'), `${Math.min(...shut)} to ${Math.max(...shut)} beats`)
check('the fire door: a rhythm for all of it, and the bell itself at the end', table('firebell').every((p) => p.call) && last(firebell, 'slam'))

console.log(ok ? '\nall passed' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
