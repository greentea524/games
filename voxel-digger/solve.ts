// Voxel Digger's fairness solver (#202).
//
// A player who reads the detector, written down. It is given a `View` — what
// has been dug, the rock in sight, the caches found and the readings taken —
// and never the layout, so it cannot aim at a cache it has not found. It
// drills through the game's own `tap`, so it is held to the same rules a
// player is. The generator deals only layouts this clears inside the charges
// a round starts with (`generate.ts`), which makes every round dealt winnable
// by reading alone.
//
// It is greedy and simple on purpose. It only has to prove that the readings
// are enough. A stronger solver would let the generator deal rounds a weaker
// player could not clear.
//
//   npx tsx voxel-digger/solve_test.ts
import { onSurface, inside, key, neighbours, unkey } from './block'
import {
  DRILL_DEPTH,
  GRANITE,
  READING_RANGE,
  believedGround,
  createHunt,
  drillCells,
  isDiggable,
  isOver,
  manhattan,
  score,
  tap,
  viewOf,
  type Axis,
  type Dir,
  type Ground,
  type Hunt,
  type HuntOptions,
  type Layout,
  type Reading,
  type View,
} from './hunt'

export interface Plan {
  target: number
  axis: Axis
  dir: Dir
}

/** Chooses the next tap from what a player can see. */
export type Policy = (view: View) => Plan | null

export interface Solution {
  cleared: boolean
  found: number
  taps: number
  score: number
  hunt: Hunt
}

/** Plays a round with a policy, through the game's own `tap`. */
export function play(layout: Layout, policy: Policy = planTap, options: HuntOptions = {}): Solution {
  const hunt = createHunt(layout, options)
  while (!isOver(hunt)) {
    const plan = policy(viewOf(hunt))
    if (!plan || !tap(hunt, plan.target, plan.axis, plan.dir)) break
  }
  return {
    cleared: hunt.found.every(Boolean),
    found: hunt.found.filter(Boolean).length,
    taps: hunt.readings.length,
    score: score(hunt),
    hunt,
  }
}

// --- reasoning from the readings ---------------------------------------------------

/**
 * Whether a reading has been accounted for by a cache found since. A reading
 * says some cache buried *then* was exactly that far away; once a cache found
 * later sits at that distance, the reading asks nothing more of the ground.
 */
function explained(view: View, r: Reading): boolean {
  return view.foundCells.some(
    (cells, i) => cells !== null && !r.found[i] && cells.some((k) => manhattan(view.block, r.at, k) === r.value),
  )
}

/**
 * The cells that could still hold part of a buried cache, each weighted by
 * how many unexplained readings point exactly at it.
 *
 * A cell is ruled out when it has been seen, is part of a found cache, is on
 * the surface (the rules bury caches below it), or is nearer a reading's
 * point than the reading said: a reading of 5 means no buried cache was
 * within 4, and nothing found since changes that.
 */
export function candidates(view: View): Map<number, number> {
  const b = view.block
  const foundSet = new Set<number>()
  for (const cells of view.foundCells) if (cells) for (const k of cells) foundSet.add(k)
  const open = view.readings.filter((r) => r.value !== null && !explained(view, r))
  const out = new Map<number, number>()
  const total = b.size ** 3
  for (let k = 0; k < total; k++) {
    if (onSurface(b, k) || view.removed.has(k) || foundSet.has(k) || view.seen(k) !== undefined) continue
    let ruledOut = false
    for (const r of view.readings) {
      const d = manhattan(b, r.at, k)
      if (r.value === null ? d <= READING_RANGE : d < r.value) {
        ruledOut = true
        break
      }
    }
    if (ruledOut) continue
    let weight = 0
    for (const r of open) if (manhattan(b, r.at, k) === r.value) weight++
    out.set(k, weight)
  }
  return out
}

/** The charges a straight drill from `start` needs to take `cells`, as the ground is believed. */
function chargesFor(g: Ground, cells: number[]): number | null {
  let charges = 1
  let taken = 0
  let prev: 'start' | 'soil' | 'granite' = 'start'
  for (const k of cells) {
    if (g.solid(k)) return null
    const rock = g.rock(k)
    if (taken === DRILL_DEPTH || (rock === GRANITE && prev === 'soil')) {
      charges++
      taken = 0
      prev = 'start'
    }
    taken++
    prev = rock === GRANITE ? 'granite' : 'soil'
  }
  return charges
}

/**
 * The cheapest straight drill that brings `target` into sight.
 *
 * Walks out from the target along each of the six directions to the first
 * opening — the edge of the block or a hole already dug — and taps the cell
 * just inside it, drilling back toward the target.
 */
export function lineTo(g: Ground, target: number): (Plan & { charges: number }) | null {
  const b = g.block
  const t = unkey(b, target)
  const origin = [t.x, t.y, t.z]
  let best: (Plan & { charges: number }) | null = null
  for (const axis of [0, 1, 2] as Axis[]) {
    for (const step of [-1, 1] as Dir[]) {
      const between: number[] = []
      const at = [...origin]
      for (;;) {
        at[axis] += step
        if (!inside(b, at[0], at[1], at[2])) break
        const k = key(b, at[0], at[1], at[2])
        if (g.removed.has(k)) break
        between.push(k)
      }
      // `between` runs outward from the target's neighbour to the cell at the
      // opening. That last cell is the one to tap.
      if (between.length === 0) continue
      const start = between[between.length - 1]
      if (!isDiggable(g, start)) continue
      const charges = chargesFor(g, [...between].reverse())
      if (charges === null) continue
      if (!best || charges < best.charges) best = { target: start, axis, dir: -step as Dir, charges }
    }
  }
  return best
}

/** The cells a plan would bring into sight, as the ground is believed. */
function uncovered(g: Ground, plan: Plan): { cells: Set<number>; end: number } | null {
  const drill = drillCells(g, plan.target, plan.axis, plan.dir)
  if (!drill) return null
  const removed = new Set(g.removed)
  for (const k of drill.cells) removed.add(k)
  const cells = new Set<number>()
  for (const k of drill.cells) {
    cells.add(k)
    for (const n of neighbours(g.block, k)) if (!removed.has(n)) cells.add(n)
  }
  return { cells, end: drill.end }
}

/** One cell in from the middle of each third of every face: the places to listen first. */
function probes(g: Ground): Plan[] {
  const b = g.block
  const last = b.size - 1
  const marks = [1, 3, 5].map((i) => Math.floor((last * i) / 6))
  const out: Plan[] = []
  for (const axis of [0, 1, 2] as Axis[]) {
    for (const dir of [1, -1] as Dir[]) {
      const [u, w] = ([0, 1, 2] as Axis[]).filter((a) => a !== axis)
      for (const mu of marks) {
        for (const mw of marks) {
          const at = [0, 0, 0]
          at[u] = mu
          at[w] = mw
          at[axis] = dir === 1 ? 0 : last
          // The first cell along the line still in the ground: the face, or
          // the bottom of a hole already drilled there.
          while (inside(b, at[0], at[1], at[2]) && g.removed.has(key(b, at[0], at[1], at[2]))) at[axis] += dir
          if (!inside(b, at[0], at[1], at[2])) continue
          const k = key(b, at[0], at[1], at[2])
          if (isDiggable(g, k)) out.push({ target: k, axis, dir })
        }
      }
    }
  }
  return out
}

/**
 * The next tap for a player who reads the detector.
 *
 * - **Chase a reading.** Where readings point at cells no find has explained,
 *   go for the cells the most of them agree on: the cheapest to reach first,
 *   then whichever tap would bring the most of them into sight.
 * - **Listen.** Where nothing is pointed at, drill wherever the reading
 *   would cover the most cells that could still hold a cache.
 */
export function planTap(view: View): Plan | null {
  const g = believedGround(view)
  const cells = candidates(view)
  if (cells.size === 0) return null

  let top = 0
  for (const w of cells.values()) top = Math.max(top, w)
  if (top > 0) {
    for (let want = top; want > 0; want--) {
      const routes: (Plan & { charges: number })[] = []
      for (const [k, w] of cells) {
        if (w !== want) continue
        const route = lineTo(g, k)
        if (route) routes.push(route)
      }
      if (routes.length === 0) continue
      const cheapest = Math.min(...routes.map((r) => r.charges))
      let best: Plan | null = null
      let bestCover = -1
      const tried = new Set<string>()
      for (const route of routes) {
        if (route.charges !== cheapest) continue
        const id = `${route.target}:${route.axis}:${route.dir}`
        if (tried.has(id)) continue
        tried.add(id)
        const sight = uncovered(g, route)
        if (!sight) continue
        let cover = 0
        for (const k of sight.cells) cover += cells.get(k) ?? 0
        if (cover > bestCover) {
          bestCover = cover
          best = route
        }
      }
      if (best) return { target: best.target, axis: best.axis, dir: best.dir }
    }
  }

  let best: Plan | null = null
  let bestReach = 0
  for (const probe of probes(g)) {
    const sight = uncovered(g, probe)
    if (!sight) continue
    let reach = 0
    for (const k of cells.keys()) if (manhattan(view.block, sight.end, k) <= READING_RANGE) reach++
    if (reach > bestReach) {
      bestReach = reach
      best = probe
    }
  }
  if (best) return best

  // Nothing a probe can hear: head for the nearest cell still in question.
  let nearest: (Plan & { charges: number }) | null = null
  for (const k of cells.keys()) {
    const route = lineTo(g, k)
    if (route && (!nearest || route.charges < nearest.charges)) nearest = route
  }
  return nearest ? { target: nearest.target, axis: nearest.axis, dir: nearest.dir } : null
}

// --- players who do not read it ---------------------------------------------------

/** A straight line in from a face: which face, and where on it. */
export interface Line {
  axis: Axis
  /** 1 drills in from the face at 0, -1 from the face at the far side. */
  dir: Dir
  u: number
  w: number
}

/**
 * A player who drills a fixed pattern and never looks at the detector: each
 * tap goes down the next line of the pattern, continuing its hole if it has
 * one. The control for "the detector matters".
 */
export function blind(pattern: readonly Line[]): Policy {
  return (view) => {
    const g = believedGround(view)
    const b = view.block
    const last = b.size - 1
    const made = view.readings.length
    for (let i = 0; i < pattern.length; i++) {
      const line = pattern[(made + i) % pattern.length]
      const [u, w] = ([0, 1, 2] as Axis[]).filter((a) => a !== line.axis)
      const at = [0, 0, 0]
      at[u] = line.u
      at[w] = line.w
      at[line.axis] = line.dir === 1 ? 0 : last
      while (inside(b, at[0], at[1], at[2]) && view.removed.has(key(b, at[0], at[1], at[2]))) at[line.axis] += line.dir
      if (!inside(b, at[0], at[1], at[2])) continue
      const k = key(b, at[0], at[1], at[2])
      if (isDiggable(g, k)) return { target: k, axis: line.axis, dir: line.dir }
    }
    return null
  }
}

/** The same reasoning as `planTap`, with the detector switched off. */
export const deaf: Policy = (view) => planTap({ ...view, readings: [] })
