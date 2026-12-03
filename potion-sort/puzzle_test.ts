/**
 * Pure-logic unit tests, campaign solvability proof, and control tests
 * for Potion Sort (#189).
 *
 *   npx tsx potion-sort/puzzle_test.ts
 */
import { LEVELS, LEVELS_KEY } from './levels'
import {
  FLASK_CAPACITY,
  MAX_EXTRA_FLASKS,
  POTION_COLORS,
  addExtraFlask,
  applyPour,
  canAddExtraFlask,
  canPour,
  createPuzzle,
  evaluateDifficulty,
  getHint,
  isFlaskComplete,
  isFlaskMonochrome,
  isSolved,
  isStuck,
  legalMoves,
  pourCount,
  restart,
  solvePuzzle,
  topColor,
  topRunLength,
  undo,
  validateLayout,
  type Flask,
  type PotionColor,
} from './puzzle'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

// --- 1. Pour rules & immutability -------------------------------------------

{
  const initial: Flask[] = [
    ['crimson', 'azure', 'azure'],
    ['amber', 'azure'],
    ['crimson', 'crimson', 'crimson', 'crimson'],
    [],
  ]
  const s0 = createPuzzle(initial)

  check(
    'topColor and topRunLength read from the top of the flask',
    topColor(s0.flasks[0]) === 'azure' && topRunLength(s0.flasks[0]) === 2,
    `${topColor(s0.flasks[0])} x${topRunLength(s0.flasks[0])}`,
  )

  check(
    'contiguous multi-layer pour into an empty flask moves the whole top run',
    canPour(s0, 0, 3) && pourCount(s0, 0, 3) === 2,
  )

  const r1 = applyPour(s0, 0, 3)
  check(
    'applyPour moves the layers, increments moves, and leaves prior state untouched',
    r1 !== null &&
      r1.move.count === 2 &&
      r1.move.color === 'azure' &&
      r1.state.moves === 1 &&
      r1.state.flasks[0].length === 1 &&
      r1.state.flasks[3].length === 2 &&
      s0.flasks[0].length === 3 &&
      s0.moves === 0,
  )

  // Partial pour capped by destination remaining capacity (1 slot left in flask 1? No, flask 1 has 2 slots left; let's stage 3 layers in dst)
  const capState = createPuzzle([
    ['crimson', 'azure', 'azure', 'azure'],
    ['amber', 'emerald', 'azure'],
    [],
  ])
  check(
    'partial pour caps at destination remaining space',
    pourCount(capState, 0, 1) === 1,
  )
  const partial = applyPour(capState, 0, 1)
  check(
    'and leaves the excess matching layers in the source flask',
    partial !== null &&
      partial.move.count === 1 &&
      partial.state.flasks[0].length === 3 &&
      partial.state.flasks[1].length === 4,
  )

  // Rejections
  check(
    'rejects self-pour, empty source, full destination, mismatch, and bad indices',
    !canPour(s0, 0, 0) &&
      !canPour(s0, 3, 0) &&
      !canPour(s0, 0, 2) &&
      !canPour(s0, 2, 1) &&
      !canPour(s0, -1, 3) &&
      !canPour(s0, 0, 99) &&
      applyPour(s0, 2, 1) === null,
  )
}

// --- 2. Undo & Restart ------------------------------------------------------

{
  const s0 = createPuzzle([
    ['crimson', 'azure', 'azure'],
    ['amber', 'emerald', 'azure'],
    ['crimson', 'crimson', 'crimson'],
    [],
  ])

  check('undo at move 0 is a no-op', undo(s0) === s0)

  const p1 = applyPour(s0, 0, 3)! // moves 2 azure -> flask 3
  const p2 = applyPour(p1.state, 1, 3)! // moves 1 azure -> flask 3
  const p3 = applyPour(p2.state, 0, 2)! // moves 1 crimson -> flask 2 (completes it)

  check(
    'three pours reach move 3 and complete flask 2',
    p3.state.moves === 3 && isFlaskComplete(p3.state.flasks[2], FLASK_CAPACITY),
  )

  const u1 = undo(p3.state)
  const u2 = undo(u1)
  const u3 = undo(u2)
  check(
    'undo restores partial and multi-layer pours cleanly back to start',
    u3.moves === 0 &&
      u3.history.length === 0 &&
      JSON.stringify(u3.flasks) === JSON.stringify(s0.flasks),
  )

  const restarted = restart(p3.state)
  check(
    'restart resets flasks, moves, and history from any state',
    restarted.moves === 0 &&
      restarted.history.length === 0 &&
      JSON.stringify(restarted.flasks) === JSON.stringify(s0.flasks),
  )
}

// --- 3. Solved & Stuck detection --------------------------------------------

{
  const splitMono = createPuzzle([
    ['crimson', 'crimson'],
    ['crimson', 'crimson'],
    ['azure', 'azure', 'azure', 'azure'],
    [],
  ])
  check(
    'monochrome-but-split flasks are not marked solved',
    isFlaskMonochrome(splitMono.flasks[0]) &&
      !isFlaskComplete(splitMono.flasks[0]) &&
      !isSolved(splitMono),
  )

  const solvedBoard = createPuzzle([
    ['crimson', 'crimson', 'crimson', 'crimson'],
    ['azure', 'azure', 'azure', 'azure'],
    [],
  ])
  check(
    'completed flasks plus empty flasks count as solved and not stuck',
    isSolved(solvedBoard) && !isStuck(solvedBoard),
  )
}

// --- 4. Campaign integrity & solvability proof ------------------------------

check('campaign contains 15 levels', LEVELS.length === 15, `${LEVELS.length} levels`)
check('LEVELS_KEY is non-empty', LEVELS_KEY.length > 0)
check(
  'all 15 level names are unique',
  new Set(LEVELS.map((l) => l.name)).size === LEVELS.length,
)

{
  let prevColors = 0
  let totalExplored = 0

  for (let i = 0; i < LEVELS.length; i++) {
    const level = LEVELS[i]
    const label = `L${i + 1} (${level.name})`
    const err = validateLayout(level.flasks, FLASK_CAPACITY)
    check(`${label}: passes validateLayout`, err === null, err ?? undefined)

    const counts = new Map<PotionColor, number>()
    for (const f of level.flasks) {
      for (const c of f) counts.set(c, (counts.get(c) ?? 0) + 1)
    }
    const emptyCount = level.flasks.filter((f) => f.length === 0).length
    const preSolved = level.flasks.filter((f) => isFlaskComplete(f)).length
    const expectedColors = POTION_COLORS.slice(0, level.colors)
    const exactCounts =
      counts.size === level.colors &&
      expectedColors.every((c) => counts.get(c) === FLASK_CAPACITY)

    check(
      `${label}: ${level.colors} colors x4 + ${emptyCount} empty [${level.difficulty}], 0 pre-solved, monotonic color ramp`,
      exactCounts &&
        (emptyCount === 2 || (level.difficulty === 'hard' && emptyCount === 1)) &&
        preSolved === 0 &&
        level.colors >= prevColors &&
        (i === 0 ? level.colors === 3 : true) &&
        (i === LEVELS.length - 1 ? level.colors === 8 : true),
      `${level.colors} colors, ${level.flasks.length} flasks`,
    )
    prevColors = level.colors

    const res = solvePuzzle(level.flasks)
    totalExplored += res.explored

    // Replay every move returned by the solver through the public rule engine.
    let sim = createPuzzle(level.flasks)
    let legalReplay = res.solvable && res.moves.length >= level.colors
    for (const move of res.moves) {
      if (!canPour(sim, move.from, move.to)) {
        legalReplay = false
        break
      }
      const next = applyPour(sim, move.from, move.to)
      if (
        !next ||
        next.move.color !== move.color ||
        next.move.count !== move.count
      ) {
        legalReplay = false
        break
      }
      sim = next.state
    }

    check(
      `${label}: solvable and replays cleanly to solved`,
      res.solvable && legalReplay && isSolved(sim),
      `${res.moves.length} moves, ${res.explored} states`,
    )
  }
  console.log(`  info total states explored across 15 levels: ${totalExplored}`)
}

// --- 5. Control tests (proving checks can fail) -----------------------------

{
  // Control A: immediate deadlock (balanced 3-color, 3-flask full board).
  const deadlock: Flask[] = [
    ['crimson', 'azure', 'emerald', 'crimson'],
    ['azure', 'emerald', 'crimson', 'azure'],
    ['emerald', 'crimson', 'azure', 'emerald'],
  ]
  const deadlockState = createPuzzle(deadlock)
  const deadlockSolved = solvePuzzle(deadlock)
  check(
    'control: balanced deadlocked layout is valid, stuck, and rejected by solver',
    validateLayout(deadlock) === null &&
      isStuck(deadlockState) &&
      !deadlockSolved.solvable,
    `${deadlockSolved.explored} state(s) explored`,
  )

  // Control B: legal move exists initially, but every branch deadlocks.
  const trap: Flask[] = [
    ['crimson', 'azure', 'emerald', 'crimson'],
    ['azure', 'emerald', 'amber', 'violet'],
    ['emerald', 'amber', 'violet', 'crimson'],
    ['amber', 'violet', 'amber', 'azure'],
    ['violet', 'crimson', 'azure'],
    ['emerald'],
  ]
  const trapState = createPuzzle(trap)
  const initialMoves = legalMoves(trapState)
  const afterOnlyMove = applyPour(trapState, 3, 4)!
  const trapSolved = solvePuzzle(trap)
  check(
    'control: layout with legal moves that deadlocks after 1 pour is caught',
    validateLayout(trap) === null &&
      !isStuck(trapState) &&
      initialMoves.length === 1 &&
      isStuck(afterOnlyMove.state) &&
      !trapSolved.solvable &&
      trapSolved.explored === 2,
    `${trapSolved.explored} state(s) explored`,
  )
}

// --- 6. Hint solver & +1 Extra Flask (#195) ----------------------------------

console.log('\n6. Hint solver & +1 Extra Flask')
{
  // 6a. getHint returns 'solved' on an already-solved state.
  const solvedState = createPuzzle([
    ['crimson', 'crimson', 'crimson', 'crimson'],
    ['azure', 'azure', 'azure', 'azure'],
    [],
  ])
  const solvedHint = getHint(solvedState)
  check(
    'getHint: reports solved on solved board',
    solvedHint.kind === 'solved',
  )

  // 6b. Stepping getHint repeatedly solves Level 1 completely.
  let sim = createPuzzle(LEVELS[0].flasks)
  let steps = 0
  let hintFailed = false
  while (!isSolved(sim) && steps < 30) {
    const hint = getHint(sim)
    if (hint.kind !== 'move' || !canPour(sim, hint.move.from, hint.move.to)) {
      hintFailed = true
      break
    }
    sim = applyPour(sim, hint.move.from, hint.move.to)!.state
    steps++
  }
  check(
    'getHint: solves Level 1 step-by-step with legal moves',
    !hintFailed && isSolved(sim) && steps > 0,
    `${steps} hinted moves`,
  )

  // 6c. Blunder board: initially solvable, unsolvable after 1 blunder pour.
  const blunderBoard: Flask[] = [
    ['azure', 'azure', 'azure', 'emerald'],
    ['crimson', 'crimson', 'crimson', 'azure'],
    ['amber', 'amber', 'amber', 'crimson'],
    ['violet', 'violet', 'violet', 'emerald'],
    ['violet', 'emerald', 'emerald'],
    ['amber'],
  ]
  const preBlunder = createPuzzle(blunderBoard)
  const postBlunder = applyPour(preBlunder, 3, 4)!.state
  const postHint = getHint(postBlunder)
  check(
    'getHint: detects unsolvable blunder and reports undoSteps === 1',
    validateLayout(blunderBoard) === null &&
      solvePuzzle(blunderBoard).solvable &&
      postHint.kind === 'unsolvable' &&
      postHint.undoSteps === 1,
    `kind=${postHint.kind}${postHint.kind === 'unsolvable' ? ` undoSteps=${postHint.undoSteps}` : ''}`,
  )

  // 6d. addExtraFlask rescues Control A deadlock, enforces MAX_EXTRA_FLASKS cap,
  // preserves undo history across earlier pours, and resets on restart().
  const deadlock: Flask[] = [
    ['crimson', 'azure', 'emerald', 'crimson'],
    ['azure', 'emerald', 'crimson', 'azure'],
    ['emerald', 'crimson', 'azure', 'emerald'],
  ]
  const d0 = createPuzzle(deadlock)
  const d1 = addExtraFlask(d0)
  const d1Solved = d1 ? solvePuzzle(d1.flasks) : null
  const d2 = d1 ? addExtraFlask(d1) : null
  const pouredAfterExtra = d1 && d1Solved?.moves[0]
    ? applyPour(d1, d1Solved.moves[0].from, d1Solved.moves[0].to)!.state
    : null
  const undoneAfterExtra = pouredAfterExtra ? undo(pouredAfterExtra) : null
  const restartedAfterExtra = d1 ? restart(d1) : null

  check(
    `addExtraFlask: rescues deadlock, caps at MAX_EXTRA_FLASKS=${MAX_EXTRA_FLASKS}, and resets on restart`,
    canAddExtraFlask(d0) &&
      d1 !== null &&
      d1.flasks.length === deadlock.length + 1 &&
      d1.extraFlasksUsed === 1 &&
      !canAddExtraFlask(d1) &&
      d2 === null &&
      d1Solved !== null &&
      d1Solved.solvable &&
      undoneAfterExtra !== null &&
      undoneAfterExtra.flasks.length === deadlock.length + 1 &&
      undoneAfterExtra.extraFlasksUsed === 1 &&
      restartedAfterExtra !== null &&
      restartedAfterExtra.flasks.length === deadlock.length &&
      restartedAfterExtra.extraFlasksUsed === 0,
  )
}

// --- 7. Wave-paced difficulty curve (#196) ----------------------------------

console.log('\n7. Wave-paced difficulty curve')
{
  const metrics = LEVELS.map((level) => ({
    level,
    m: evaluateDifficulty(level.flasks),
  }))

  const easyScores = metrics
    .filter((x) => x.level.difficulty === 'easy')
    .map((x) => x.m)
  const medScores = metrics
    .filter((x) => x.level.difficulty === 'medium')
    .map((x) => x.m)
  const hardScores = metrics
    .filter((x) => x.level.difficulty === 'hard')
    .map((x) => x.m)
  const oneEmptyHard = metrics.filter(
    (x) => x.level.difficulty === 'hard' && x.m.emptyFlasks === 1,
  ).length

  check(
    'campaign includes balanced easy/medium/hard mix with 1-empty-flask hard milestones',
    easyScores.length >= 4 &&
      medScores.length >= 4 &&
      hardScores.length >= 3 &&
      oneEmptyHard >= 1,
    `easy=${easyScores.length}, medium=${medScores.length}, hard=${hardScores.length} (${oneEmptyHard} single-empty)`,
  )

  let backToBackHard = false
  let badRecovery = false
  for (let i = 0; i < LEVELS.length - 1; i++) {
    if (LEVELS[i].difficulty === 'hard') {
      if (LEVELS[i + 1].difficulty === 'hard') backToBackHard = true
      if (LEVELS[i + 1].difficulty !== 'easy' && LEVELS[i + 1].difficulty !== 'medium') {
        badRecovery = true
      }
    }
  }
  check(
    'wave pacing avoids consecutive hard levels and steps down after each hard spike',
    !backToBackHard && !badRecovery,
  )

  const easyClean = easyScores.every((m) => m.score <= 36 && m.deadlockRate <= 0.1)
  const medClean = medScores.every((m) => m.score >= 44 && m.score <= 85)
  const hardClean = hardScores.every((m) => m.score >= 100 && m.deadlockRate >= 0.8)
  check(
    'objective difficulty metrics separate Easy, Medium, and Hard tiers cleanly',
    easyClean && medClean && hardClean,
    metrics
      .map((x) => `${x.level.name}:${x.level.difficulty}=${x.m.score}`)
      .join(', '),
  )

  const avg = (from: number, to: number) =>
    metrics.slice(from, to).reduce((acc, x) => acc + x.m.score, 0) / (to - from)
  const earlyAvg = avg(0, 5)
  const midAvg = avg(5, 10)
  const lateAvg = avg(10, 15)
  check(
    'overall difficulty climbs across campaign acts (Early < Mid < Late)',
    earlyAvg < midAvg && midAvg < lateAvg,
    `early=${earlyAvg.toFixed(1)}, mid=${midAvg.toFixed(1)}, late=${lateAvg.toFixed(1)}`,
  )

  // Control test: a trivially pre-grouped 8-color board fails the Hard tier threshold.
  const trivialChunky8: Flask[] = [
    ['crimson', 'crimson', 'azure', 'azure'],
    ['azure', 'azure', 'crimson', 'crimson'],
    ['amber', 'amber', 'emerald', 'emerald'],
    ['emerald', 'emerald', 'amber', 'amber'],
    ['violet', 'violet', 'coral', 'coral'],
    ['coral', 'coral', 'violet', 'violet'],
    ['teal', 'teal', 'rose', 'rose'],
    ['rose', 'rose', 'teal', 'teal'],
    [],
    [],
  ]
  const ctrlMetrics = evaluateDifficulty(trivialChunky8)
  check(
    'control: trivially chunky 8-color layout fails the hard tier threshold',
    validateLayout(trivialChunky8) === null &&
      solvePuzzle(trivialChunky8).solvable &&
      ctrlMetrics.score < 44,
    `chunky8 score=${ctrlMetrics.score}, deadlocks=${(ctrlMetrics.deadlockRate * 100).toFixed(0)}%`,
  )
}

console.log(ok ? '\nALL POTION SORT CHECKS PASS' : '\nPOTION SORT CHECKS FAILED')
process.exit(ok ? 0 : 1)
