/**
 * The Level Select dialog's model (#200): five chapter tabs over the hundred
 * levels, and a tile per level that is locked, open or cleared as the save
 * says.
 *
 *   npx tsx potion-sort/levelselect_test.ts
 */
import { LEVELS } from './levels'
import { campaignSummary, gridStep, levelSelect, type ChapterTab } from './levelselect'
import { NO_PROGRESS, type CampaignProgress } from './progress'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

/** Progress as a player who has cleared the first `n` levels has it. */
function clearedThrough(n: number, completed = false): CampaignProgress {
  const bestMoves: Record<string, number> = {}
  for (let i = 0; i < n; i++) bestMoves[String(i)] = 10 + i
  return {
    reached: Math.min(LEVELS.length - 1, n),
    completed,
    bestMoves,
  }
}

/**
 * Everything wrong with a set of tabs, judged from the save directly rather
 * than through `isUnlocked`, so a mistake there cannot agree with itself.
 */
function problems(
  tabs: readonly ChapterTab[],
  progress: CampaignProgress,
  current: number,
): string[] {
  const out: string[] = []
  const seen: number[] = []
  let currents = 0
  for (const tab of tabs) {
    if (tab.tiles.length !== tab.total) out.push(`${tab.range}: ${tab.tiles.length} tiles of ${tab.total}`)
    const cleared = tab.tiles.filter((t) => t.cleared).length
    if (cleared !== tab.cleared) out.push(`${tab.range}: counts ${tab.cleared} cleared, shows ${cleared}`)
    for (const t of tab.tiles) {
      seen.push(t.index)
      if (t.number !== t.index + 1) out.push(`L${t.number} is level index ${t.index}`)
      const level = LEVELS[t.index]
      if (!level || level.name !== t.name || level.difficulty !== t.difficulty) {
        out.push(`L${t.number} does not show its own level`)
      }
      const best = progress.bestMoves[String(t.index)]
      if (t.cleared !== (best !== undefined) || t.best !== (best ?? null)) {
        out.push(`L${t.number} cleared=${t.cleared} best=${t.best}, save has ${best}`)
      }
      const playable = progress.completed || t.index <= progress.reached || best !== undefined
      if (t.locked === playable) out.push(`L${t.number} locked=${t.locked}`)
      if (t.current) currents++
      if (t.current !== (t.index === current)) out.push(`L${t.number} current=${t.current}`)
    }
  }
  const inOrder = seen.every((index, i) => index === i)
  if (seen.length !== LEVELS.length || !inOrder) out.push(`tiles cover ${seen.length} levels, in order: ${inOrder}`)
  if (currents !== 1) out.push(`${currents} tiles marked current`)
  return out
}

console.log('\n### potion sort level select ###\n')

const cases: [string, CampaignProgress, number][] = [
  ['a new player', NO_PROGRESS, 0],
  ['partway through chapter 2', clearedThrough(20), 20],
  ['replaying level 3 from chapter 2', clearedThrough(20), 2],
  ['on the last level', clearedThrough(99), 99],
  ['finished the campaign', clearedThrough(100, true), 0],
  // A finisher of the 15-level campaign: reached 15, bests on 0–14 (#199).
  ['carried over from the 15-level campaign', clearedThrough(15), 15],
]
for (const [label, progress, current] of cases) {
  const found = problems(levelSelect(progress, current), progress, current)
  check(`${label}: every tile says what the save says`, found.length === 0, found.slice(0, 3).join('; '))
}

{
  const tabs = levelSelect(clearedThrough(20), 20)
  const [first, second] = tabs
  const open = tabs.flatMap((t) => t.tiles).filter((t) => !t.locked).map((t) => t.number)
  check(
    'partway through: chapter 1 is 15/15 and chapter 2 is 5/20',
    first.cleared === 15 && second.cleared === 5,
    `${first.cleared}/${first.total}, ${second.cleared}/${second.total}`,
  )
  check(
    'and levels 1 to 21 are open, the 21st not yet cleared',
    open.length === 21 && open[20] === 21 && !second.tiles[5].cleared,
    `open ${open[0]}–${open[open.length - 1]}`,
  )
}

{
  const fresh = levelSelect(NO_PROGRESS, 0)
  const open = fresh.flatMap((t) => t.tiles).filter((t) => !t.locked)
  check('a new player can open level 1 and nothing else', open.length === 1 && open[0].number === 1)

  const done = levelSelect(clearedThrough(100, true), 0)
  check(
    'a finished campaign opens all 100 and counts every chapter full',
    done.every((t) => t.cleared === t.total && t.tiles.every((x) => !x.locked)),
  )

  check(
    'campaignSummary marks progress and flags a completed campaign (#255)',
    campaignSummary(NO_PROGRESS) === '0 of 100 cleared' &&
      campaignSummary(clearedThrough(20)) === '20 of 100 cleared' &&
      campaignSummary(clearedThrough(100, true)) === '100 of 100 cleared · Campaign complete',
    campaignSummary(clearedThrough(100, true)),
  )
}

{
  // Arrow keys on a grid of 4 columns and 18 tiles: left and right run on
  // through the rows; up and down keep the column; edges hold.
  check(
    'arrow keys step through the grid and stop at its edges',
    gridStep(3, 18, 4, 1, 0) === 4 &&
      gridStep(4, 18, 4, -1, 0) === 3 &&
      gridStep(5, 18, 4, 0, 1) === 9 &&
      gridStep(9, 18, 4, 0, -1) === 5 &&
      gridStep(0, 18, 4, -1, 0) === 0 &&
      gridStep(15, 18, 4, 0, 1) === 15 &&
      gridStep(17, 18, 4, 1, 0) === 17,
  )
}

// ---------------------------------------------------------------- controls

{
  // The off-by-one a lock rule invites: locking the level the player is on.
  const progress = clearedThrough(20)
  const tabs = levelSelect(progress, 20).map((tab) => ({
    ...tab,
    tiles: tab.tiles.map((t) => ({ ...t, locked: t.index >= progress.reached })),
  }))
  check(
    'control: locking the reached level is caught',
    problems(tabs, progress, 20).some((p) => p.startsWith('L21 locked')),
  )
}

{
  // A tab that counts its cleared levels from the wrong place.
  const progress = clearedThrough(20)
  const tabs = levelSelect(progress, 20).map((tab) => ({ ...tab, cleared: tab.index === 1 ? 20 : tab.cleared }))
  check('control: a wrong cleared count is caught', problems(tabs, progress, 20).length > 0)
}

{
  // A chapter boundary off by one drops a level from the dialog.
  const progress = clearedThrough(20)
  const tabs = levelSelect(progress, 20).map((tab) =>
    tab.index === 1 ? { ...tab, tiles: tab.tiles.slice(1), total: tab.total - 1 } : tab,
  )
  check('control: a level missing from every tab is caught', problems(tabs, progress, 20).length > 0)
}

console.log(ok ? '\nALL POTION SORT LEVEL SELECT CHECKS PASS\n' : '\nPOTION SORT LEVEL SELECT CHECKS FAILED\n')
process.exit(ok ? 0 : 1)
