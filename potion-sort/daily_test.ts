/**
 * Determinism, calendar/streak, 365-day solvability sweep, and control tests
 * for Potion Sort Daily Puzzle (#194).
 *
 *   npx tsx potion-sort/daily_test.ts
 */
import {
  EMPTY_DAILY,
  computeDailyProgress,
  formatDailyLabel,
  generateDailyPuzzle,
  isValidDailyCandidate,
  previousDateKey,
} from './daily'
import {
  FLASK_CAPACITY,
  applyPour,
  canPour,
  createPuzzle,
  isFlaskComplete,
  isSolved,
  solvePuzzle,
  validateLayout,
  type Flask,
  type PotionColor,
} from './puzzle'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

// --- 1. Calendar & streak helpers -------------------------------------------

check(
  'formatDailyLabel formats calendar dates cleanly',
  formatDailyLabel('2026-12-03') === 'Dec 3' &&
    formatDailyLabel('2026-01-15') === 'Jan 15',
)

check(
  'previousDateKey handles month, leap-year, and year boundaries',
  previousDateKey('2026-12-03') === '2026-12-02' &&
    previousDateKey('2026-03-01') === '2026-02-28' &&
    previousDateKey('2024-03-01') === '2024-02-29' &&
    previousDateKey('2026-01-01') === '2025-12-31',
)

{
  const d1 = computeDailyProgress(EMPTY_DAILY, '2026-12-01', 24)
  const d1Replay = computeDailyProgress(d1, '2026-12-01', 19)
  const d2 = computeDailyProgress(d1Replay, '2026-12-02', 22)
  const d4 = computeDailyProgress(d2, '2026-12-04', 25)

  check(
    'streak increments on consecutive days, replays keep best moves, and skips reset streak',
    d1.streak === 1 &&
      d1Replay.streak === 1 &&
      d1Replay.bestMovesForDate === 19 &&
      d2.streak === 2 &&
      d2.bestStreak === 2 &&
      d4.streak === 1 &&
      d4.bestStreak === 2,
  )
}

// --- 2. Determinism ---------------------------------------------------------

{
  const a = generateDailyPuzzle('2026-12-03')
  const b = generateDailyPuzzle('2026-12-03')
  const c = generateDailyPuzzle('2026-12-04')
  check(
    'same date yields identical board and adjacent dates differ',
    JSON.stringify(a.flasks) === JSON.stringify(b.flasks) &&
      JSON.stringify(a.flasks) !== JSON.stringify(c.flasks),
  )
}

// --- 3. 365-day solvability & legal replay sweep ----------------------------

{
  const uniqueLayouts = new Set<string>()
  let failures = 0
  let totalMoves = 0

  for (let dayOffset = 0; dayOffset < 365; dayOffset++) {
    const dt = new Date(Date.UTC(2026, 0, 1 + dayOffset))
    const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`
    const puzzle = generateDailyPuzzle(key)
    uniqueLayouts.add(JSON.stringify(puzzle.flasks))

    const err = validateLayout(puzzle.flasks, FLASK_CAPACITY)
    const empty = puzzle.flasks.filter((f) => f.length === 0).length
    const preSolved = puzzle.flasks.filter((f) => isFlaskComplete(f)).length
    const counts = new Map<PotionColor, number>()
    for (const f of puzzle.flasks) {
      for (const c of f) counts.set(c, (counts.get(c) ?? 0) + 1)
    }
    const balanced =
      counts.size === puzzle.colors &&
      [...counts.values()].every((n) => n === FLASK_CAPACITY)

    const res = solvePuzzle(puzzle.flasks, { maxStates: 6000, weight: 2 })
    let sim = createPuzzle(puzzle.flasks)
    let replayOk = res.solvable && res.moves.length >= puzzle.colors + 2
    for (const move of res.moves) {
      if (!canPour(sim, move.from, move.to)) {
        replayOk = false
        break
      }
      const next = applyPour(sim, move.from, move.to)
      if (!next) {
        replayOk = false
        break
      }
      sim = next.state
    }
    totalMoves += res.moves.length

    if (
      err !== null ||
      empty !== 2 ||
      preSolved !== 0 ||
      !balanced ||
      !replayOk ||
      !isSolved(sim)
    ) {
      failures++
    }
  }

  check(
    '365-day sweep: every daily puzzle in 2026 is balanced, solvable, and replays cleanly',
    failures === 0 && uniqueLayouts.size >= 360,
    `${365 - failures}/365 valid, ${uniqueLayouts.size} unique, avg ${(totalMoves / 365).toFixed(1)} moves`,
  )
}

// --- 4. Control tests (proving candidate filter rejects bad boards) ---------

{
  const preSolvedBoard: Flask[] = [
    ['crimson', 'crimson', 'crimson', 'crimson'],
    ['azure', 'amber', 'emerald', 'violet'],
    ['emerald', 'violet', 'azure', 'amber'],
    ['amber', 'emerald', 'violet', 'azure'],
    ['violet', 'azure', 'amber', 'emerald'],
    [],
    [],
  ]
  const deadlock: Flask[] = [
    ['crimson', 'azure', 'emerald', 'crimson'],
    ['azure', 'emerald', 'crimson', 'azure'],
    ['emerald', 'crimson', 'azure', 'emerald'],
  ]
  const trap: Flask[] = [
    ['crimson', 'azure', 'emerald', 'crimson'],
    ['azure', 'emerald', 'amber', 'violet'],
    ['emerald', 'amber', 'violet', 'crimson'],
    ['amber', 'violet', 'amber', 'azure'],
    ['violet', 'crimson', 'azure'],
    ['emerald'],
  ]
  const trivialOneMove: Flask[] = [
    ['crimson', 'crimson', 'crimson'],
    ['crimson'],
    ['azure', 'azure', 'azure', 'azure'],
  ]

  check(
    'control: candidate filter rejects pre-solved, deadlocked, trap, and trivial boards',
    !isValidDailyCandidate(preSolvedBoard).valid &&
      !isValidDailyCandidate(deadlock).valid &&
      !isValidDailyCandidate(trap).valid &&
      !isValidDailyCandidate(trivialOneMove).valid,
  )
}

console.log(ok ? '\nALL DAILY PUZZLE CHECKS PASS' : '\nDAILY PUZZLE CHECKS FAILED')
process.exit(ok ? 0 : 1)
