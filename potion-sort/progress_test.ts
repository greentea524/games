/**
 * Saved progress from the 15-level campaign carries into the 100-level one
 * (#199).
 *
 *   npx tsx potion-sort/progress_test.ts
 */
import { LEVELS, LEVELS_KEY, savedCampaignLength } from './levels'
import { NO_PROGRESS, reviveProgress } from './progress'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

function fnv1a(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/**
 * The `levelsKey` every save made before #199 carries, as it shipped in
 * d41a60b: 654 characters, 15 entries. Pinned by hash rather than rebuilt
 * from today's levels, which would agree with itself whatever they became.
 */
const SHIPPED_15_HASH = 0x67111ae4
const SHIPPED_15_LENGTH = 654

const entries = LEVELS_KEY.split('|')
const oldKey = entries.slice(0, 15).join('|')

console.log('\n### potion sort saved progress ###\n')

check(
  "levels 1–15 are exactly the ones the 15-level campaign shipped",
  fnv1a(oldKey) === SHIPPED_15_HASH && oldKey.length === SHIPPED_15_LENGTH,
  `hash ${fnv1a(oldKey).toString(16)}, ${oldKey.length} chars`,
)

check(
  "today's key vouches for all its levels, the old key for its first 15",
  savedCampaignLength(LEVELS_KEY) === LEVELS.length &&
    savedCampaignLength(oldKey) === 15,
  `${savedCampaignLength(LEVELS_KEY)} and ${savedCampaignLength(oldKey)}`,
)

check(
  'a key that is not a whole prefix vouches for nothing',
  savedCampaignLength(oldKey.slice(0, -1)) === 0 &&
    savedCampaignLength('') === 0 &&
    savedCampaignLength(undefined) === 0 &&
    savedCampaignLength(`${oldKey}|Bogus:easy:RRRR`) === 0,
)

{
  const mid = reviveProgress({
    levelsKey: oldKey,
    reached: 7,
    completed: false,
    bestMoves: { '0': 9, '6': 21 },
  })
  check(
    'a player part-way through the old campaign keeps their level and bests',
    mid.reached === 7 &&
      !mid.completed &&
      mid.bestMoves['0'] === 9 &&
      mid.bestMoves['6'] === 21,
    JSON.stringify(mid),
  )
}

{
  // The old game wrote the last level as reached and set completed.
  const done = reviveProgress({
    levelsKey: oldKey,
    reached: 14,
    completed: true,
    bestMoves: { '14': 30 },
  })
  check(
    'a player who finished the old campaign goes on to Level 16, not Level 1',
    done.reached === 15 && !done.completed && done.bestMoves['14'] === 30,
    `reached index ${done.reached}, completed ${done.completed}`,
  )
}

{
  const forged = reviveProgress({
    levelsKey: oldKey,
    reached: 60,
    completed: false,
    bestMoves: { '14': 30, '40': 12, x: 4, '3': -2 },
  })
  check(
    "an old save cannot claim a level or a best the old campaign did not have",
    forged.reached === 14 &&
      Object.keys(forged.bestMoves).join(',') === '14',
    JSON.stringify(forged),
  )
}

{
  const full = reviveProgress({
    levelsKey: LEVELS_KEY,
    reached: 99,
    completed: true,
    bestMoves: { '99': 40 },
  })
  check(
    "a save on today's campaign is read as it is",
    full.reached === 99 && full.completed && full.bestMoves['99'] === 40,
  )
}

{
  // Level 1 as it might have been: same name and board, another tier.
  const foreign = reviveProgress({
    levelsKey: 'Primer:hard:RRBY/BBYR/YYRB//',
    reached: 9,
    completed: true,
  })
  check(
    'a save from some other campaign starts over',
    JSON.stringify(foreign) === JSON.stringify(NO_PROGRESS),
  )
}

{
  // Control: the rule before #199, an exact key match, resets the finisher.
  const exactOnly = (key: unknown) => (key === LEVELS_KEY ? LEVELS.length : 0)
  check(
    'control: matching the key exactly would send an old finisher back to Level 1',
    exactOnly(oldKey) === 0,
  )
}

console.log(ok ? '\nALL POTION SORT PROGRESS CHECKS PASS\n' : '\nPOTION SORT PROGRESS CHECKS FAILED\n')
process.exit(ok ? 0 : 1)
