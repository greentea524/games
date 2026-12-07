/**
 * Pure-logic unit tests, campaign solvability proof, and control tests
 * for Potion Sort (#189, #196, #199).
 *
 *   npx tsx potion-sort/puzzle_test.ts
 */
import {
  CHAPTERS,
  LEVELS,
  LEVELS_KEY,
  SOLVE_BUDGET,
  chapterOf,
} from './levels'
import {
  FLASK_CAPACITY,
  MAX_EXTRA_FLASKS,
  POTION_COLORS,
  TIER_BANDS,
  addExtraFlask,
  boardShape,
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
  sameBoard,
  solvePuzzle,
  topColor,
  topRunLength,
  undo,
  validateLayout,
  type Difficulty,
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

/** The most flasks a level may start with: nine colors and two empty. */
const MAX_BASE_FLASKS = 11

check('campaign contains 100 levels', LEVELS.length === 100, `${LEVELS.length} levels`)
check('LEVELS_KEY is non-empty', LEVELS_KEY.length > 0)
check(
  'all 100 level names are unique',
  new Set(LEVELS.map((l) => l.name)).size === LEVELS.length,
)

{
  const expected: Array<[string, number, number]> = [
    ['Apprentice Bench', 1, 15],
    ["Alchemist's Shelf", 16, 35],
    ['Grand Distillery', 36, 60],
    ['Master Apothecary', 61, 85],
    ["Philosopher's Vault", 86, 100],
  ]
  const actual = CHAPTERS.map((c): [string, number, number] => [
    c.name,
    c.start + 1,
    c.start + c.count,
  ])
  const contiguous = CHAPTERS.every(
    (c, i) => c.start === (i === 0 ? 0 : CHAPTERS[i - 1].start + CHAPTERS[i - 1].count),
  )
  check(
    'five chapters cover levels 1–100 in order, with no gap or overlap',
    JSON.stringify(actual) === JSON.stringify(expected) &&
      contiguous &&
      LEVELS.every((l, i) => l.chapter === chapterOf(i)),
    actual.map(([n, a, b]) => `${n} ${a}–${b}`).join(', '),
  )
}

{
  let totalExplored = 0
  let worstExplored = 0
  const failures: string[] = []
  const unsolved: string[] = []

  for (let i = 0; i < LEVELS.length; i++) {
    const level = LEVELS[i]
    const label = `L${i + 1} (${level.name})`
    const err = validateLayout(level.flasks, FLASK_CAPACITY)
    if (err !== null) failures.push(`${label}: ${err}`)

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
    const emptiesOk =
      emptyCount === 2 || (level.difficulty === 'hard' && emptyCount === 1)

    if (!exactCounts) failures.push(`${label}: not ${level.colors} colors x4`)
    if (!emptiesOk) failures.push(`${label}: ${emptyCount} empty [${level.difficulty}]`)
    if (preSolved > 0) failures.push(`${label}: ${preSolved} flask(s) already solved`)
    if (level.flasks.length > MAX_BASE_FLASKS) {
      failures.push(`${label}: ${level.flasks.length} flasks`)
    }

    const res = solvePuzzle(level.flasks, { maxStates: SOLVE_BUDGET })
    totalExplored += res.explored
    worstExplored = Math.max(worstExplored, res.explored)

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
    if (!(res.solvable && legalReplay && isSolved(sim))) unsolved.push(label)
  }

  check(
    'every level is balanced, colors x4 from the first N, 2 empty (1 on a hard), none pre-solved',
    failures.length === 0,
    failures.length ? failures.slice(0, 6).join('; ') : `${LEVELS.length} levels`,
  )
  check(
    `every level is solved from its start within ${SOLVE_BUDGET} states and replays legally`,
    unsolved.length === 0,
    unsolved.length
      ? `unsolved: ${unsolved.join(', ')}`
      : `${totalExplored} states in all, ${worstExplored} at most`,
  )
  check(
    `no level starts with more than ${MAX_BASE_FLASKS} flasks, so + Flask makes at most ${MAX_BASE_FLASKS + 1}`,
    LEVELS.every((l) => l.flasks.length <= MAX_BASE_FLASKS) &&
      Math.max(...LEVELS.map((l) => l.flasks.length)) === MAX_BASE_FLASKS,
    `largest ${Math.max(...LEVELS.map((l) => l.flasks.length))}`,
  )
}

{
  // The handwritten chapter climbs one color at a time; later chapters step
  // back a color or two for a breather, but never below their own floor.
  const first = LEVELS.slice(0, CHAPTERS[0].count)
  const rampOk = first.every((l, i) => i === 0 || l.colors >= first[i - 1].colors)
  const chapterMax = CHAPTERS.map((c) =>
    Math.max(...LEVELS.slice(c.start, c.start + c.count).map((l) => l.colors)),
  )
  const firstIndigo = LEVELS.findIndex((l) => l.colors === POTION_COLORS.length)
  check(
    'colors open at 3, climb through chapter 1, and each chapter reaches as many as the last',
    LEVELS[0].colors === 3 &&
      rampOk &&
      chapterMax.every((m, i) => i === 0 || m >= chapterMax[i - 1]) &&
      LEVELS[LEVELS.length - 1].colors === POTION_COLORS.length,
    `chapter maxima ${chapterMax.join(', ')}`,
  )
  check(
    'the ninth color, indigo, first appears on an easy breather',
    firstIndigo >= 0 && LEVELS[firstIndigo].difficulty === 'easy',
    firstIndigo >= 0
      ? `L${firstIndigo + 1} ${LEVELS[firstIndigo].name} [${LEVELS[firstIndigo].difficulty}]`
      : 'never',
  )
}

/** Pairs of levels that are one puzzle with flasks moved or colors renamed. */
function duplicateBoards(levels: readonly { name: string; flasks: readonly Flask[] }[]): string[] {
  const byShape = new Map<string, number[]>()
  const dupes: string[] = []
  levels.forEach((level, i) => {
    const shape = boardShape(level.flasks)
    const same = byShape.get(shape) ?? []
    for (const j of same) {
      if (sameBoard(level.flasks, levels[j].flasks)) {
        dupes.push(`${levels[j].name}=${level.name}`)
      }
    }
    byShape.set(shape, [...same, i])
  })
  return dupes
}

{
  const dupes = duplicateBoards(LEVELS)
  check(
    'no two levels are the same board, even with flasks moved or colors renamed',
    dupes.length === 0,
    dupes.length ? dupes.join(', ') : `${LEVELS.length} distinct boards`,
  )

  // Control: L8 with its flasks reversed and two colors swapped is caught.
  const swap: Partial<Record<PotionColor, PotionColor>> = {
    crimson: 'azure',
    azure: 'crimson',
  }
  const disguised = [...LEVELS[7].flasks]
    .reverse()
    .map((f) => f.map((c) => swap[c] ?? c))
  const caught = duplicateBoards([...LEVELS, { name: 'Disguised Vial', flasks: disguised }])
  check(
    'control: a level with its flasks reversed and colors swapped is caught as a duplicate',
    caught.length === 1 && caught[0] === 'Vial=Disguised Vial',
    caught.join(', '),
  )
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

// --- 7. Wave-paced difficulty curve (#196, #199) ---------------------------

/**
 * Where the wave pacing breaks in a run of tiers. No two hards in a row; and
 * after a hard comes an easy breather, except in chapter 1, which was
 * handwritten for #196 with Catalyst stepping down to a medium and is kept as
 * it shipped.
 */
function pacingBreaks(tiers: readonly Difficulty[]): string[] {
  const breaks: string[] = []
  for (let i = 0; i < tiers.length - 1; i++) {
    if (tiers[i] !== 'hard') continue
    const next = tiers[i + 1]
    if (next === 'hard') breaks.push(`L${i + 1}→L${i + 2} hard twice`)
    else if (next !== 'easy' && chapterOf(i + 1) > 0) {
      breaks.push(`L${i + 1}→L${i + 2} hard then ${next}`)
    }
  }
  return breaks
}

function chapterAverages(scores: readonly number[]): number[] {
  return CHAPTERS.map((c) => {
    const slice = scores.slice(c.start, c.start + c.count)
    return slice.reduce((a, b) => a + b, 0) / slice.length
  })
}

console.log('\n7. Wave-paced difficulty curve')
{
  const metrics = LEVELS.map((level) => ({
    level,
    m: evaluateDifficulty(level.flasks),
  }))

  const inChapter = (c: number) => metrics.filter((x) => x.level.chapter === c)
  const mixes = CHAPTERS.map((_, c) => {
    const xs = inChapter(c)
    const n = (d: Difficulty) => xs.filter((x) => x.level.difficulty === d).length
    const milestones = xs.filter(
      (x) => x.level.difficulty === 'hard' && x.m.emptyFlasks === 1,
    ).length
    return { easy: n('easy'), medium: n('medium'), hard: n('hard'), milestones }
  })
  check(
    'every chapter mixes easy, medium and hard, with a 1-empty-flask hard milestone',
    mixes.every((x) => x.easy >= 3 && x.medium >= 3 && x.hard >= 3 && x.milestones >= 1),
    mixes
      .map((x, c) => `ch${c + 1} ${x.easy}/${x.medium}/${x.hard} (${x.milestones} single-empty)`)
      .join(', '),
  )

  const breaks = pacingBreaks(LEVELS.map((l) => l.difficulty))
  check(
    'no two hards in a row, and an easy breather after every hard spike',
    breaks.length === 0,
    breaks.length ? breaks.join(', ') : `${mixes.reduce((a, x) => a + x.hard, 0)} hard spikes`,
  )
  check(
    'control: a hard followed by a medium in chapter 2 breaks the pacing',
    pacingBreaks(
      LEVELS.map((l, i) => (i === 19 ? 'medium' : l.difficulty)),
    ).some((b) => b.startsWith('L19→L20')),
  )

  const { easy, medium, hard } = TIER_BANDS
  check(
    'the tier bands do not overlap',
    easy.max < medium.min && medium.max < hard.min,
    `easy ≤${easy.max}, medium ${medium.min}–${medium.max}, hard ≥${hard.min}`,
  )

  const outOfBand = metrics.filter(({ level, m }) => {
    const band = TIER_BANDS[level.difficulty]
    return (
      m.score < band.min ||
      m.score > band.max ||
      m.deadlockRate < band.minDeadlock ||
      m.deadlockRate > band.maxDeadlock
    )
  })
  check(
    'every level scores inside its tier’s band, so Easy, Medium and Hard separate cleanly',
    outOfBand.length === 0,
    outOfBand.length
      ? outOfBand
          .map((x) => `${x.level.name}:${x.level.difficulty}=${x.m.score} dl ${x.m.deadlockRate}`)
          .join(', ')
      : `${metrics.length} levels`,
  )

  const avg = (from: number, to: number) =>
    metrics.slice(from, to).reduce((acc, x) => acc + x.m.score, 0) / (to - from)
  const earlyAvg = avg(0, 5)
  const midAvg = avg(5, 10)
  const lateAvg = avg(10, 15)
  check(
    'chapter 1 climbs across its three acts (Early < Mid < Late)',
    earlyAvg < midAvg && midAvg < lateAvg,
    `early=${earlyAvg.toFixed(1)}, mid=${midAvg.toFixed(1)}, late=${lateAvg.toFixed(1)}`,
  )

  const scores = metrics.map((x) => x.m.score)
  const averages = chapterAverages(scores)
  check(
    'each chapter is harder on average than the one before',
    averages.every((a, i) => i === 0 || a > averages[i - 1]),
    averages.map((a, i) => `ch${i + 1}=${a.toFixed(1)}`).join(', '),
  )
  // Control: the same hundred levels played from the end no longer climb.
  const backwards = chapterAverages([...scores].reverse())
  check(
    'control: the campaign played backwards fails the climb',
    !backwards.every((a, i) => i === 0 || a > backwards[i - 1]),
    backwards.map((a, i) => `ch${i + 1}=${a.toFixed(1)}`).join(', '),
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
