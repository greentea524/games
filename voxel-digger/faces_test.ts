// The rock is drawn as the faces that can be seen, and drilling keeps them so
// (#210).
//
//   npx tsx voxel-digger/faces_test.ts
//
// A drill takes cubes out, and the faces of the rock round them that faced
// those cubes come into view. A face set that missed one would leave a hole
// in a tunnel's wall, through which the player sees the sky. So after every
// drill of every round the set kept by `drill` must be the set worked out
// from scratch, and the slots it says changed must be enough to redraw it.
// The control forgets the faces a drill uncovers, and must fail.

import { BLOCK, PLOT, cellCount, key, unkey } from './block'
import {
  SIDES,
  across,
  cellOfFace,
  createRockFaces,
  exposed,
  sideOfFace,
  visibleFaces,
  type FaceOptions,
  type Rock,
} from './faces'
import { generateLayout } from './generate'
import { createHunt, isOver, scoop, tap, viewOf, type Hunt } from './hunt'
import { planScoop, planTap } from './solve'

const FULL = process.env.FULL === '1'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

/** Mulberry32, so a failing sequence is the same one next run. */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const size = BLOCK.size
const CELLS = size ** 3

/** The rock as the game draws it: not drilled out, and not a cache's cell. */
const rockOf = (hunt: Hunt): Rock => ({
  size,
  isRock: (cell) => !hunt.removed.has(cell) && !hunt.cacheOf.has(cell),
})

/**
 * Whether the faces kept agree with the faces worked out from scratch, and a
 * copy of the draw that is rewritten only at the slots `drill` names agrees
 * with both.
 */
function agrees(rock: Rock, kept: ReturnType<typeof createRockFaces>, drawn: number[]): string | null {
  const live = kept.index.live()
  const want = visibleFaces(rock)
  if (new Set(live).size !== live.length) return 'a face is drawn twice'
  if (live.length !== want.length) return `${live.length} faces kept, ${want.length} visible`
  const wanted = new Set(want)
  const stray = live.find((f) => !wanted.has(f))
  if (stray !== undefined) return `face ${stray} kept and not visible`
  for (let slot = 0; slot < live.length; slot++) {
    if (drawn[slot] !== live[slot]) return `slot ${slot} draws ${drawn[slot]}, not ${live[slot]}`
  }
  return null
}

/** Applies a drill to the faces and to the copy of the draw, as the game does. */
function drillInto(kept: ReturnType<typeof createRockFaces>, drawn: number[], cells: readonly number[]) {
  for (const slot of kept.drill(cells)) drawn[slot] = kept.index.cellOf(slot)
}

// --------------------------------------------------------- the block untouched

{
  const whole: Rock = { size, isRock: () => true }
  const faces = visibleFaces(whole)
  const sides = new Array(SIDES).fill(0)
  faces.forEach((f) => sides[sideOfFace(f)]++)
  check(
    'an untouched block with no caches draws its outside and nothing else: a square of faces on each side',
    faces.length === SIDES * size * size && sides.every((n) => n === size * size),
    `${faces.length} faces, ${sides.join(' / ')} by side`,
  )
  check(
    'as whole cubes it would be six faces a cube',
    visibleFaces(whole, { all: true }).length === SIDES * CELLS,
    `${SIDES * CELLS}`,
  )
  const sunk = visibleFaces({ size, isRock: () => true, against: (side) => side !== 2 })
  check(
    'with the lawn’s ground against its sides and bottom, it draws its top alone',
    sunk.length === size * size && sunk.every((f) => sideOfFace(f) === 2),
    `${sunk.length} faces`,
  )
  const corner = 0
  check(
    'a corner cube shows three faces, all on the outside',
    [0, 1, 2, 3, 4, 5].filter((s) => exposed(whole, corner, s)).join() === '1,3,5' &&
      [1, 3, 5].every((s) => across(size, corner, s) === -1),
  )
}

// --------------------------------------------------------- rounds as played

const cubeLayouts = new Map<number, ReturnType<typeof generateLayout>['layout']>()
function cubeLayout(seed: number) {
  let layout = cubeLayouts.get(seed)
  if (!layout) {
    layout = generateLayout(seed).layout
    cubeLayouts.set(seed, layout)
  }
  return layout
}

/** Plays a round by the solver, checking the faces after every drill. */
function playRound(seed: number, options: FaceOptions = {}) {
  const layout = cubeLayout(seed)
  const hunt = createHunt(layout)
  const rock = rockOf(hunt)
  const kept = createRockFaces(rock, options)
  const drawn = kept.index.live()
  let first = agrees(rock, kept, drawn)
  let drills = 0
  let most = kept.index.count()
  while (!first && !isOver(hunt)) {
    const plan = planTap(viewOf(hunt))
    if (!plan) break
    const result = tap(hunt, plan.target, plan.axis, plan.dir)
    if (!result) break
    drills++
    drillInto(kept, drawn, result.cells)
    most = Math.max(most, kept.index.count())
    first = agrees(rock, kept, drawn)
    if (first) first = `drill ${drills}: ${first}`
  }
  const cubes = [...Array(CELLS).keys()].filter((c) => rock.isRock(c)).length
  return { first, drills, most, cubes, end: kept.index.count() }
}

const ROUNDS = FULL ? 60 : 16
const CONTROL_ROUNDS = FULL ? 12 : 6
const PLOT_ROUNDS = FULL ? 12 : 6
const RANDOM_RUNS = FULL ? 200 : 40
{
  let drills = 0
  let most = 0
  let cubes = 0
  let end = 0
  const wrong: string[] = []
  for (let seed = 0; seed < ROUNDS; seed++) {
    const r = playRound(seed)
    drills += r.drills
    most = Math.max(most, r.most)
    cubes = Math.max(cubes, r.cubes)
    end = Math.max(end, r.end)
    if (r.first) wrong.push(`seed ${seed}, ${r.first}`)
  }
  check(
    `in ${ROUNDS} rounds played by the solver, after every drill the faces kept are the faces in view, and the slots rewritten draw them`,
    wrong.length === 0 && drills > ROUNDS,
    `${drills} drills${wrong.length ? '; ' + wrong.slice(0, 3).join('; ') : ''}`,
  )
  check(
    'and far fewer than whole cubes: at most a fifth of six faces a cube',
    most * 5 < SIDES * cubes,
    `at most ${most} faces, against ${SIDES * cubes} for the ${cubes} cubes left`,
  )

  let caught = 0
  for (let seed = 0; seed < CONTROL_ROUNDS; seed++) if (playRound(seed, { expose: false }).first) caught++
  check(
    'the control, which forgets the faces a drill uncovers, is wrong in every round',
    caught === CONTROL_ROUNDS,
    `${caught} of ${CONTROL_ROUNDS}`,
  )
}

// --------------------------------------------------------- the plot (#215)

// The backyard's plot is 13 across and 7 deep, and the game draws it with the
// same faces. A cell's neighbour along y is the next row of its column, so a
// walk that took the plot for a cube would step from the top layer into the
// next column's bottom, and the plot's sides would be drawn as if open.
{
  const n = PLOT.size
  const h = PLOT.height!
  const whole: Rock = { size: n, height: h, isRock: () => true }
  const faces = visibleFaces(whole)
  const sides = new Array(SIDES).fill(0)
  faces.forEach((f) => sides[sideOfFace(f)]++)
  check(
    'an untouched plot draws its outside: a 13 by 7 face on each of four sides, and 13 by 13 top and bottom',
    sides.join() === [n * h, n * h, n * n, n * n, n * h, n * h].join(),
    `${sides.join(' / ')} by side`,
  )
  const top = key(PLOT, 4, h - 1, 9)
  const below = key(PLOT, 4, h - 2, 9)
  check(
    'across the top layer is outside the plot, and under it is the next cube down its column',
    across(n, top, 2, h) === -1 && across(n, top, 3, h) === below && across(n, below, 2, h) === top,
    `${across(n, top, 2, h)}, ${across(n, top, 3, h)} of ${below}`,
  )
  check(
    'control: walked as a 13-cube block, the top layer has a cube over it',
    across(n, top, 2) !== -1,
    `${across(n, top, 2)}`,
  )

  // Rounds scooped by the solver, the faces checked after every scoop.
  const wrong: string[] = []
  let scoops = 0
  for (let seed = 0; seed < PLOT_ROUNDS; seed++) {
    const { layout } = generateLayout(seed, PLOT)
    const hunt = createHunt(layout)
    const rock: Rock = { size: n, height: h, isRock: (c) => !hunt.removed.has(c) && !hunt.cacheOf.has(c) }
    const kept = createRockFaces(rock)
    const drawn = kept.index.live()
    let first = agrees(rock, kept, drawn)
    while (!first && !isOver(hunt)) {
      const plan = planScoop(viewOf(hunt))
      if (plan === null) break
      const result = scoop(hunt, plan)
      if (!result) break
      scoops++
      if (!result.cracked) drillInto(kept, drawn, [result.cell])
      first = agrees(rock, kept, drawn)
    }
    if (first) wrong.push(`seed ${seed}: ${first}`)
  }
  check(
    `in ${PLOT_ROUNDS} plots scooped by the solver, after every scoop the faces kept are the faces in view`,
    wrong.length === 0 && scoops > PLOT_ROUNDS * 10,
    `${scoops} scoops${wrong.length ? '; ' + wrong.slice(0, 3).join('; ') : ''}`,
  )
  // Every cell of the plot has a key, and the keys run without a gap.
  const keys = new Set<number>()
  for (let c = 0; c < cellCount(PLOT); c++) {
    const { x, y, z } = unkey(PLOT, c)
    keys.add(key(PLOT, x, y, z))
  }
  check('the plot’s cells key and unkey as `block.ts` packs them', keys.size === cellCount(PLOT) && cellCount(PLOT) === n * n * h)
}

// --------------------------------------------------------- any cells, any order

// The solver drills from the outside in. Cells taken out anywhere, in batches
// of any size, cover the cases it does not: a pocket opened in the middle,
// and a batch whose cells are neighbours of each other.
{
  let batches = 0
  const wrong: string[] = []
  for (let run = 0; run < RANDOM_RUNS; run++) {
    const random = seeded(run + 1)
    const removed = new Set<number>()
    const rock: Rock = { size, isRock: (c) => !removed.has(c) }
    const kept = createRockFaces(rock)
    const drawn = kept.index.live()
    for (let b = 0; b < 40 && removed.size < CELLS; b++) {
      const batch: number[] = []
      const n = 1 + Math.floor(random() * 9)
      // Half the batches are a run of neighbours, as a drill is.
      let cell = Math.floor(random() * CELLS)
      for (let i = 0; i < n; i++) {
        if (!removed.has(cell)) {
          removed.add(cell)
          batch.push(cell)
        }
        if (random() < 0.5) {
          const next = across(size, cell, Math.floor(random() * SIDES))
          cell = next < 0 ? Math.floor(random() * CELLS) : next
        } else {
          cell = Math.floor(random() * CELLS)
        }
      }
      drillInto(kept, drawn, batch)
      batches++
      const err = agrees(rock, kept, drawn)
      if (err) {
        wrong.push(`run ${run} batch ${b}: ${err}`)
        break
      }
    }
  }
  check(
    'cells taken out anywhere and in any order keep the faces right too',
    wrong.length === 0,
    `${batches} batches${wrong.length ? '; ' + wrong.slice(0, 3).join('; ') : ''}`,
  )
}

// --------------------------------------------------------- every face in sight is kept

// The claim the drawing rests on: the first rock a line of sight meets, from
// open space or from outside, is entered through a face that is drawn.
function linesThrough(options: FaceOptions) {
  const { layout } = generateLayout(3)
  const hunt = createHunt(layout)
  const rock = rockOf(hunt)
  const kept = createRockFaces(rock, options)
  for (let i = 0; i < 12 && !isOver(hunt); i++) {
    const plan = planTap(viewOf(hunt))
    const result = plan && tap(hunt, plan.target, plan.axis, plan.dir)
    if (!result) break
    kept.drill(result.cells)
  }
  const live = new Set(kept.index.live())
  const open = [...hunt.removed]
  const random = seeded(99)
  let lines = 0
  let missing = 0
  for (let i = 0; i < 20000; i++) {
    // From somewhere open: a drilled cube, or round the block.
    let from: number[]
    if (random() < 0.5) {
      const c = open[Math.floor(random() * open.length)]
      from = [Math.floor(c / (size * size)), Math.floor(c / size) % size, c % size].map((v) => v + random() - 0.5)
    } else {
      from = [0, 1, 2].map(() => -2 + random() * (size + 4))
    }
    const d = [random() - 0.5, random() - 0.5, random() - 0.5]
    const len = Math.hypot(...d)
    const hit = firstRockFace(rock, from, d.map((v) => v / len))
    if (hit === null) continue
    lines++
    if (!live.has(hit)) missing++
  }
  return { lines, missing }
}
{
  const sight = linesThrough({})
  check(
    'every line of sight from open space meets the rock through a face that is drawn',
    sight.lines > 1000 && sight.missing === 0,
    `${sight.lines} lines met rock, ${sight.missing} through a face not drawn`,
  )
  const control = linesThrough({ expose: false })
  check(
    'the control, which forgets uncovered faces, has lines of sight through holes',
    control.missing > 0,
    `${control.missing} of ${control.lines}`,
  )
}

/**
 * The face through which a line from a point first enters rock, walked cube
 * by cube; null if it never does, or starts inside rock.
 */
function firstRockFace(rock: Rock, from: number[], d: number[]): number | null {
  // Cube coordinates put a cell's middle at its integers.
  const at = from.map((v) => Math.round(v))
  const inside = (p: number[]) => p.every((v) => v >= 0 && v < size)
  const cellAt = (p: number[]) => (p[0] * size + p[1]) * size + p[2]
  if (inside(at) && rock.isRock(cellAt(at))) return null
  const step = d.map((v) => (v > 0 ? 1 : -1))
  const next = from.map((v, i) => (d[i] === 0 ? Infinity : (at[i] + step[i] * 0.5 - v) / d[i]))
  const delta = d.map((v) => (v === 0 ? Infinity : Math.abs(1 / v)))
  for (let n = 0; n < 4 * (size + 8); n++) {
    const axis = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : next[1] < next[2] ? 1 : 2
    at[axis] += step[axis]
    next[axis] += delta[axis]
    if (inside(at) && rock.isRock(cellAt(at))) {
      // Entered moving `step` along `axis`: through the side facing back.
      const side = axis * 2 + (step[axis] > 0 ? 1 : 0)
      const face = cellAt(at) * SIDES + side
      if (cellOfFace(face) !== cellAt(at)) throw new Error('face arithmetic')
      return face
    }
    if (at.some((v) => v < -3 || v > size + 2)) return null
  }
  return null
}

console.log(ok ? '\nALL FACE CHECKS PASS' : '\nFACE CHECKS FAILED')
process.exit(ok ? 0 : 1)
