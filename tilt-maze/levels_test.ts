// Tilt Maze's boards, played to the goal (#198).
//
//   npx tsx tilt-maze/levels_test.ts
//
// `tilt_test.ts` shows a route exists on every board: a flood fill over the
// cells. That is the weaker claim, and it says nothing about ice, where a
// route that exists can still be one nobody can hold a marble to. So every
// board is also played here, headless, by a controller steering through
// `createRun`: the game's own frame, with its eased lean, its drops and its
// rest on the goal. A board passes only if the game would have said "Cleared".
//
// The controller is a careful player. It follows the shortest route through
// the cells, slows for each turn and for the goal, and leads the lean,
// which eases toward what is asked over about 0.4 s. It is no proof that a
// person finds a board fair, only that it can be won by the rules the game
// plays. It runs at 60 frames a second and at 20, the slowest the game
// steps: on a slow machine each frame is clamped to 1/20 s.
//
// The control is the same controller in a hurry, not slowing for turns. It
// must lose boards, or a solver that "wins" everything would be measuring
// nothing.

import { GRAVITY, MAX_TILT, TILT_RATE, cellCentre, createRun } from './physics'
import { CHAPTERS, LEVELS, chapterOf, findCell } from './levels'

let ok = true
const check = (name: string, pass: boolean, note = '') => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ` — ${note}` : ''}`)
}

// --- the chapters ---------------------------------------------------------

/** The boards as they shipped, in order: a save's `reached` names one of these. */
const SHIPPED = ['Roll', 'Gap', 'Corridor', 'Rim', 'Sieve', 'Spiral', 'Bridge', 'Needle']

{
  check(
    'the Workshop is the eight boards as they shipped, in the same order',
    CHAPTERS[0].theme === 'workshop' && LEVELS.slice(0, 8).map((l) => l.name).join() === SHIPPED.join(),
    LEVELS.slice(0, 8).map((l) => l.name).join(', '),
  )
  const tiled = (chapters: { start: number; count: number }[]) =>
    chapters.every((c, i) => c.count > 0 && c.start === (i === 0 ? 0 : chapters[i - 1].start + chapters[i - 1].count)) &&
    chapters[chapters.length - 1].start + chapters[chapters.length - 1].count === LEVELS.length
  check('the chapters cover every board once, in order', tiled([...CHAPTERS]), CHAPTERS.map((c) => `${c.name} ${c.start + 1}–${c.start + c.count}`).join(', '))
  check('control: a chapter list with a gap does not', !tiled([{ start: 0, count: 8 }, { start: 9, count: 7 }]))
  check(
    'chapterOf finds every board its chapter',
    LEVELS.every((_, i) => {
      const c = CHAPTERS[chapterOf(i)]
      return i >= c.start && i < c.start + c.count
    }),
  )
  check('the names are all different', new Set(LEVELS.map((l) => l.name)).size === LEVELS.length)

  const uses = (i: number, cell: string) => LEVELS[i].grid.some((row) => row.includes(cell))
  const range = (c: (typeof CHAPTERS)[number]) => Array.from({ length: c.count }, (_, k) => c.start + k)
  check('no Workshop board has ice or snow', range(CHAPTERS[0]).every((i) => !uses(i, 'i') && !uses(i, 's')))
  for (const chapter of CHAPTERS.slice(1)) {
    check(
      `the ${chapter.name} chapter uses both new surfaces, and says what they do`,
      range(chapter).some((i) => uses(i, 'i')) && range(chapter).some((i) => uses(i, 's')) && !!chapter.intro,
    )
  }
}

// --- the solver -----------------------------------------------------------

type P = { x: number; z: number }

/** Cell centres along a shortest route from start to goal, or null. */
function route(grid: string[]): P[] | null {
  const start = findCell(grid, 'S')!
  const goal = findCell(grid, 'G')!
  const open = (c: number, r: number) =>
    r >= 0 && r < grid.length && c >= 0 && c < grid[r].length && grid[r][c] !== '#' && grid[r][c] !== 'o'
  const steps = [[1, 0], [-1, 0], [0, 1], [0, -1]]
  const dist = new Map<string, number>([[`${goal.col},${goal.row}`, 0]])
  const queue = [goal]
  while (queue.length) {
    const { col, row } = queue.shift()!
    const d = dist.get(`${col},${row}`)!
    for (const [dc, dr] of steps) {
      const c = col + dc
      const r = row + dr
      if (!open(c, r) || dist.has(`${c},${r}`)) continue
      dist.set(`${c},${r}`, d + 1)
      queue.push({ col: c, row: r })
    }
  }
  if (!dist.has(`${start.col},${start.row}`)) return null
  const cells = [start]
  for (let cur = start; dist.get(`${cur.col},${cur.row}`)! > 0; ) {
    const d = dist.get(`${cur.col},${cur.row}`)!
    const [dc, dr] = steps.find(([dc, dr]) => dist.get(`${cur.col + dc},${cur.row + dr}`) === d - 1)!
    cur = { col: cur.col + dc, row: cur.row + dr }
    cells.push(cur)
  }
  return cells.map((c) => cellCentre(c.col, c.row, grid))
}

interface Play {
  won: boolean
  /** Seconds of play to the win, or the limit. */
  time: number
  drops: number
}

/**
 * Plays `grid` through `createRun` at `fps`, holding to the route at up to
 * `speed` units a second.
 */
function play(grid: string[], { fps = 60, speed: cruise = 2.2, rush = false, limit = 60 } = {}): Play {
  const pts = route(grid)
  if (!pts) return { won: false, time: 0, drops: 0 }
  const run = createRun(grid)
  const dt = 1 / fps

  const seg = pts.slice(1).map((b, i) => ({ a: pts[i], b, len: Math.hypot(b.x - pts[i].x, b.z - pts[i].z) }))
  const along = [0]
  for (const s of seg) along.push(along[along.length - 1] + s.len)
  const total = along[along.length - 1]
  const turns = pts
    .slice(1, -1)
    .map((p, k) => k + 1)
    .filter((i) => pts[i].x - pts[i - 1].x !== pts[i + 1].x - pts[i].x || pts[i].z - pts[i - 1].z !== pts[i + 1].z - pts[i].z)
    .map((i) => along[i])
  const at = (s: number): P => {
    if (!seg.length) return pts[0]
    s = Math.max(0, Math.min(total, s))
    let i = 0
    while (i < seg.length - 1 && along[i + 1] < s) i++
    const u = (s - along[i]) / seg[i].len
    return { x: seg[i].a.x + (seg[i].b.x - seg[i].a.x) * u, z: seg[i].a.z + (seg[i].b.z - seg[i].a.z) * u }
  }

  /** A rolling ball's acceleration at full lean: what one unit of steer buys. */
  const accel = (GRAVITY * Math.sin(MAX_TILT) * 5) / 7
  /** How quickly to brake, in u/s², when planning the speed for a turn or the goal. */
  const BRAKE = 1.5
  /** The speed to take a turn at. */
  const TURN = 0.6
  /** How hard to pull back onto the route, per unit off it. */
  const RETURN = 2.5
  /** How hard to correct the velocity, per u/s it is wrong. */
  const GAIN = 3
  /** How soon the lean should arrive at what is wanted, in seconds. */
  const LEAD = 0.08
  const lead = 1 / (TILT_RATE * LEAD)

  let segment = 0
  let drops = 0
  for (let t = 0; t < limit; t += dt) {
    const p = { x: run.sim.ball.position.x, z: run.sim.ball.position.z }
    const v = { x: run.sim.ball.velocity.x, z: run.sim.ball.velocity.z }

    // Where on the route the ball is: the nearest point, searched near the
    // last one so a route that doubles back is not short-cut.
    let best = Infinity
    let s = along[segment]
    for (let i = Math.max(0, segment - 2); i < Math.min(seg.length, segment + 4); i++) {
      const { a, b, len } = seg[i]
      const u = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / (len * len)))
      const d = Math.hypot(p.x - (a.x + (b.x - a.x) * u), p.z - (a.z + (b.z - a.z) * u))
      if (d < best) {
        best = d
        s = along[i] + u * len
        segment = i
      }
    }

    const near = at(s)
    const ahead = at(s + 0.45)
    const left = total - s
    let target = Math.min(cruise, Math.sqrt(2 * BRAKE * left))
    const turn = turns.find((d) => d > s + 0.05)
    if (turn !== undefined && !rush) target = Math.min(target, Math.sqrt(TURN * TURN + 2 * BRAKE * (turn - s)))
    const dl = Math.hypot(ahead.x - near.x, ahead.z - near.z) || 1
    const want =
      left < 0.05
        ? { x: (near.x - p.x) * 2, z: (near.z - p.z) * 2 }
        : {
            x: ((ahead.x - near.x) / dl) * target + (near.x - p.x) * RETURN,
            z: ((ahead.z - near.z) / dl) * target + (near.z - p.z) * RETURN,
          }
    const clamp = (n: number) => Math.max(-1, Math.min(1, n))
    const lean = { x: clamp((GAIN * (want.x - v.x)) / accel) * MAX_TILT, z: clamp((GAIN * (want.z - v.z)) / accel) * MAX_TILT }
    const steerX = clamp((run.tilt.x + (lean.x - run.tilt.x) * lead) / MAX_TILT)
    const steerZ = clamp((run.tilt.z + (lean.z - run.tilt.z) * lead) / MAX_TILT)

    const outcome = run.frame(dt, steerX, steerZ)
    if (outcome === 'fell') {
      drops++
      segment = 0
    } else if (outcome === 'rested') {
      return { won: true, time: t, drops }
    }
  }
  return { won: false, time: limit, drops }
}

// --- every board, played --------------------------------------------------

for (const fps of [60, 20]) {
  for (const level of LEVELS) {
    const result = play(level.grid, { fps })
    check(
      `${level.name}: a careful player clears it at ${fps} frames a second`,
      result.won && result.drops === 0,
      result.won ? `${result.time.toFixed(1)} s` : `not in ${result.time} s, ${result.drops} drop(s)`,
    )
  }
}

// --- and the control ------------------------------------------------------

{
  const hurried = CHAPTERS.slice(1).flatMap((c) => LEVELS.slice(c.start, c.start + c.count))
  const lost = hurried.filter((level) => !play(level.grid, { speed: 3, rush: true, limit: 30 }).won)
  check(
    'control: the same player in a hurry, not slowing for turns, loses new boards',
    lost.length >= hurried.length / 2,
    `lost ${lost.length} of ${hurried.length}: ${lost.map((l) => l.name).join(', ')}`,
  )
  const sealed = ['#######', '#S.oG.#', '#######']
  check('control: a goal past a hole has no route to play', route(sealed) === null && !play(sealed).won)
}

console.log(ok ? '\nALL TILT MAZE BOARD CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
