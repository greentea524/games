// Ding!'s story: which pages can be read, and that they are true of the fights.
//
//   npx tsx ding/story_test.ts
import { canLetter, measure } from './lettering'
import { isOpen, type DingSave, type StageSave } from './save'
import { BACK_BEATS, STAGES } from './stages'
import { openAt, storyPages } from './story'

let ok = true
const check = (name: string, pass: boolean, note = '') => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ` — ${note}` : ''}`)
}
/** A player who has reached round 3 of the first `n` stages, and beaten them or not. */
const reached = (n: number, won: number): DingSave =>
  Object.fromEntries(STAGES.map(({ id }, i): [string, StageSave] => [id, { round: i < n ? 3 : 0, won: i < n ? won : 0, best: { easy: null, hard: null } }])) as DingSave

const saves = [0, 1, 2, 3, 4].flatMap((n) => [reached(n, 0), reached(n, 1)])
const pages = storyPages(reached(4, 1))
check('there is a page to begin, one for each stage in order, and one to end', pages.map((p) => p.stage).join() === ['', ...STAGES.map((s) => s.id), ''].join(), pages.map((p) => p.tab).join(' '))
check('whoever has beaten them all can read all of it', pages.every((p) => p.locked === null))

const wrong = saves.flatMap((save, n) => storyPages(save).filter((p) => p.stage && (p.locked === null) !== isOpen(save, p.stage)).map((p) => `${p.title} for player ${n}`))
check("a stage's page can be read exactly when the stage is open", wrong.length === 0, wrong.join(', '))
const told = saves.map((save) => storyPages(save).at(-1)?.locked === null)
check('the end is kept until the bill is beaten, and not only met', told.join() === saves.map((save) => save.bill.won > 0).join() && told.filter(Boolean).length === 1, told.join())
const locks = storyPages(reached(0, 0)).filter((p) => p.locked).map((p) => p.locked)
check('and each that is locked says what opens it', locks.length === 4 && locks[0] === 'Reach round 3 in the lobby to read this page.' && new Set(locks).size === 4, locks.join(' '))

check('it opens at the start for a new player', openAt(reached(0, 0), 0) === 0)
check('and after that on the stage the bell is on', STAGES.every((stage, i) => storyPages(reached(4, 0))[openAt(reached(4, 0), i)].stage === stage.id))

for (const { title } of pages) check(`"${title}" can be lettered on its picture`, canLetter(title) && measure(title, 38, 3.2) < 560, `${measure(title, 38, 3.2).toFixed(0)} of 560`)
// The page is laid out for this much, on a phone.
const most = Math.max(...pages.map((p) => p.text.length))
const tips = Math.max(...pages.map((p) => p.tip?.length ?? 0))
check('no page is longer than there is room for', most <= 260 && tips <= 110, `${most} and ${tips} letters`)

// What the pages say a boss does is what its table has it do.
const [trunk, lift, chandelier, bill] = STAGES.map(({ phases }) => phases.map((p) => [p.opening, ...p.patterns]))
const kinds = (round: readonly (readonly (readonly [number, string, ...unknown[]])[])[], kind: string) => round.flat().filter((step) => step[1] === kind).length
const together = trunk.map((round) => round.some((pattern) => pattern.some((a, i) => pattern.some((b, k) => k > i && a[1] === 'big' && b[1] === 'big' && a[0] === b[0]))))
const single = trunk[0].every((pattern) => new Set(pattern.map(([beat]) => beat)).size === pattern.length)
check('the trunk: one at a time, then two cases at once, then it jumps', single && together.join() === 'false,true,true' && trunk.map((round) => kinds(round, 'slam') > 0).join() === 'false,false,true')
check('the lift: the cage comes down at the end', lift.map((round) => kinds(round, 'slam') > 0).join() === 'false,false,true')
const dips = chandelier.flat().map((pattern) => pattern.filter((step) => step[1] === 'sweep').map(([beat]) => beat)).filter((beats) => beats.length > 1)
check('the chandelier: one spot to a beat', dips.length > 0 && dips.every((beats) => beats.every((beat, i) => !i || beat - beats[i - 1] === 1)), `${dips.length} sweeps`)
const back = bill.flat(2).filter((step) => step[3] === 'back')
check('the bill: back two beats later, small or grown', BACK_BEATS === 2 && new Set(back.map((step) => step[1])).size === 2, `${back.length} come back`)

console.log(ok ? '\nall passed' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
