// Deep Signal's fairness solver (#202).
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
// #214 added the scoop solver beside the drill's: the same reasoning from the
// readings, and the cheapest run of one-cube scoops to the cells they agree
// on, only ever from where the digger can stand and reach (`walk.ts`).
//
//   npx tsx voxel-digger/solve_test.ts
import { heightOf, inside, key, neighbours, surfaceOf, topOf, unkey, type Block } from './block'
import {
  BEDROCK,
  DRILL_DEPTH,
  GRANITE,
  READING_RANGE,
  believedGround,
  createHunt,
  drillCells,
  isDiggable,
  isOver,
  manhattan,
  runsWithin,
  score,
  scoop,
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
import { standsToDig, type Space } from './walk'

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
 * Which cells are in sight, 1 for each: what `isVisible` says of every cell,
 * marked once from the cubes dug out rather than asked cell by cell.
 */
function inSight(view: View): Uint8Array {
  const sight = surfaceOf(view.block).slice()
  for (const k of view.removed) for (const n of neighbours(view.block, k)) sight[n] = 1
  for (const k of view.removed) sight[k] = 0
  return sight
}

/**
 * How many unexplained readings point exactly at each cell that could still
 * hold part of a buried cache, and -1 for each that could not.
 *
 * A cell is ruled out when it has been seen, is part of a found cache, is on
 * the surface (the rules bury caches below it), or is nearer a reading's
 * point than the reading said: a reading of 5 means no buried cache was
 * within 4, and nothing found since changes that.
 */
function weigh(view: View, sight: Uint8Array): Int16Array {
  const b = view.block
  const weight = new Int16Array(sight.length)
  for (let k = 0; k < sight.length; k++) if (sight[k]) weight[k] = -1
  for (const k of view.removed) weight[k] = -1
  for (const cells of view.foundCells) if (cells) for (const k of cells) weight[k] = -1
  for (const r of view.readings) {
    runsWithin(b, r.at, r.value === null ? READING_RANGE : r.value - 1, (lo, hi) => {
      for (let k = lo; k <= hi; k++) weight[k] = -1
    })
  }
  for (const r of view.readings) {
    if (r.value === null || explained(view, r)) continue
    // Only the ends of a run can be exactly that far away.
    const points = (k: number) => {
      if (weight[k] >= 0 && manhattan(b, r.at, k) === r.value) weight[k]++
    }
    runsWithin(b, r.at, r.value, (lo, hi) => {
      points(lo)
      if (hi !== lo) points(hi)
    })
  }
  return weight
}

/** The cells `weigh` leaves in question, in order, each with its weight. */
export function candidates(view: View): Map<number, number> {
  const out = new Map<number, number>()
  weigh(view, inSight(view)).forEach((w, k) => {
    if (w >= 0) out.set(k, w)
  })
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

// --- the scoop (#214) ----------------------------------------------------------------

/**
 * Whether each cube asked about could be dug from somewhere the digger can
 * stand, remembered between the scoops of one round. It holds only answers
 * worked out from a `View`, and a plan made without it is the same plan.
 */
export type ReachMemory = Map<number, boolean>

/** Chooses the next cube to scoop from what a player can see. */
export type ScoopPolicy = (view: View, reach?: ReachMemory) => number | null

/**
 * Plays a backyard round with a policy, through the game's own `scoop`. The
 * round ends when its scoops are gone, which the game's does not: it is how
 * many a policy needs that is being asked.
 */
export function playScoops(layout: Layout, policy: ScoopPolicy = planScoop, options: HuntOptions = {}): Solution {
  const hunt = createHunt(layout, { limited: true, ...options })
  const start = hunt.charges
  const reach: ReachMemory = new Map()
  while (!isOver(hunt)) {
    const k = policy(viewOf(hunt), reach)
    if (k === null || !scoop(hunt, k)) break
    forgetRound(layout.block, reach, k)
  }
  return {
    cleared: hunt.found.every(Boolean),
    found: hunt.found.filter(Boolean).length,
    taps: start - hunt.charges,
    score: score(hunt),
    hunt,
  }
}

/**
 * Forgets what was in reach round a cube just struck. `standsToDig` looks at
 * no cell more than one across from the cube it is asked about, so digging
 * `k` changes nothing outside the three by three columns round it.
 */
function forgetRound(b: Block, reach: ReachMemory, k: number): void {
  const c = unkey(b, k)
  for (const cube of reach.keys()) {
    const { x, z } = unkey(b, cube)
    if (Math.abs(x - c.x) <= 1 && Math.abs(z - c.z) <= 1) reach.delete(cube)
  }
}

/** The yard as a player believes it to be: every cube of the plot not dug out is solid. */
export function spaceOf(view: View): Space {
  const b = view.block
  return { size: b.size, height: heightOf(b), yard: true, solid: (x, y, z) => !view.removed.has(key(b, x, y, z)) }
}

/**
 * The cubes a scoop can take now from somewhere the digger can stand: the
 * frontier every plan starts from. A cube on top is always in reach, from
 * standing on it. One lower down is in reach if some cell the digger can
 * stand in reaches one of its open faces (`standsToDig`).
 */
export function reachableScoops(
  view: View,
  sight = inSight(view),
  costs = scoopCosts(view, sight),
  reach: ReachMemory = new Map(),
): number[] {
  const b = view.block
  const space = spaceOf(view)
  const top = topOf(b)
  const out: number[] = []
  for (let k = 0; k < sight.length; k++) {
    if (!sight[k] || costs[k] === Infinity) continue
    let can = reach.get(k)
    if (can === undefined) {
      const c = unkey(b, k)
      can = c.y === top || standsToDig(space, c.x, c.y, c.z, 1).length > 0
      reach.set(k, can)
    }
    if (can) out.push(k)
  }
  return out
}

/**
 * Scoops it takes to dig each cube out, as believed: granite two, one if
 * already cracked, and never for bedrock, a found cache or a cube already dug
 * out. Rock out of sight is believed to be soil, as in `believedGround`, so
 * only what is in sight is asked about.
 */
function scoopCosts(view: View, sight: Uint8Array): Float64Array {
  const costs = new Float64Array(sight.length).fill(1)
  for (let k = 0; k < sight.length; k++) {
    if (!sight[k]) continue
    const rock = view.seen(k)
    if (rock === BEDROCK) costs[k] = Infinity
    else if (rock === GRANITE && !view.cracked.has(k)) costs[k] = 2
  }
  for (const cells of view.foundCells) if (cells) for (const k of cells) costs[k] = Infinity
  for (const k of view.removed) costs[k] = Infinity
  return costs
}

/**
 * The fewest scoops to dig each cube out, starting from the cubes in reach:
 * a cube can be dug once a cube beside it is. `via` leads back toward the
 * first scoop of the cheapest run. Runs are planned on the ground as
 * believed, so a run may later turn out longer; the solver plans again after
 * every scoop.
 *
 * It looks no further than `least`: the fewest scoops that dig out one of
 * the cubes marked in `wanted`, or Infinity when no run does.
 */
function scoopRuns(
  b: Block,
  costs: Float64Array,
  sources: number[],
  wanted: Uint8Array,
): { least: number; dist: Float64Array; via: Int32Array } {
  const dist = new Float64Array(costs.length).fill(Infinity)
  const via = new Int32Array(costs.length).fill(-1)
  const buckets: number[][] = []
  const push = (k: number, d: number) => (buckets[d] ??= []).push(k)
  for (const k of sources) {
    const d = costs[k]
    if (d < dist[k]) {
      dist[k] = d
      push(k, d)
    }
  }
  for (let d = 0; d < buckets.length; d++) {
    const bucket = buckets[d] ?? []
    if (bucket.some((c) => wanted[c] && dist[c] === d)) return { least: d, dist, via }
    for (const c of bucket) {
      if (dist[c] !== d) continue
      for (const n of neighbours(b, c)) {
        const nd = d + costs[n]
        if (nd < dist[n]) {
          dist[n] = nd
          via[n] = c
          push(n, nd)
        }
      }
    }
  }
  return { least: Infinity, dist, via }
}

/**
 * The next scoop for a player who reads the detector (#214): `planTap`'s
 * reasoning, one cube at a time.
 *
 * - **Chase a reading.** Where readings point at cells no find has
 *   explained, go for the cells the most of them agree on: the one that takes
 *   the fewest scoops to bring into sight, and of those, the one whose last
 *   scoop would bring the most pointed-at cells into sight with it.
 * - **Listen.** Where nothing is pointed at, scoop the cube in reach whose
 *   reading would cover the most cells that could still hold a cache, for
 *   what it costs.
 *
 * Only ever a cube in reach of somewhere the digger can stand.
 */
export function planScoop(view: View, reach?: ReachMemory): number | null {
  const b = view.block
  const sight = inSight(view)
  const weight = weigh(view, sight)
  let top = -1
  for (const w of weight) if (w > top) top = w
  if (top === -1) return null
  const costs = scoopCosts(view, sight)
  const sources = reachableScoops(view, sight, costs, reach)
  if (sources.length === 0) return null

  /**
   * The first scoop toward the cells that weigh `want`: of the runs that
   * bring one into sight in the fewest scoops, the one whose last scoop has
   * the most weight beside it. Null when no run does.
   */
  const headFor = (want: number): number | null => {
    const wanted = new Uint8Array(weight.length)
    for (let k = 0; k < weight.length; k++) if (weight[k] === want) for (const n of neighbours(b, k)) wanted[n] = 1
    const { least, dist, via } = scoopRuns(b, costs, sources, wanted)
    if (least === Infinity) return null
    let best = -1
    let bestCover = -1
    for (let k = 0; k < weight.length; k++) {
      if (weight[k] !== want) continue
      const last = neighbours(b, k).find((n) => dist[n] === least)
      if (last === undefined) continue
      let cover = 0
      for (const n of neighbours(b, last)) if (weight[n] > 0) cover += weight[n]
      if (cover > bestCover) {
        bestCover = cover
        best = last
      }
    }
    while (via[best] !== -1) best = via[best]
    return best
  }

  for (let want = top; want > 0; want--) {
    const first = headFor(want)
    if (first !== null) return first
  }

  // How many cells in question come before each key, so a run of them is
  // counted by its two ends.
  const before = new Int16Array(sight.length + 1)
  for (let k = 0; k < sight.length; k++) before[k + 1] = before[k] + (weight[k] >= 0 ? 1 : 0)
  let listen: number | null = null
  let bestValue = 0
  for (const s of sources) {
    let covered = 0
    runsWithin(b, s, READING_RANGE, (lo, hi) => {
      covered += before[hi + 1] - before[lo]
    })
    const value = covered / costs[s]
    if (value > bestValue) {
      bestValue = value
      listen = s
    }
  }
  if (listen !== null) return listen

  // Nothing a scoop in reach can hear: head for the nearest cell in question.
  // None that weighs anything can be brought into sight, or it was chased.
  return headFor(0)
}

/**
 * A digger who never reads the detector: straight shafts down a fixed list
 * of columns, each as deep as it goes before the next. The control for "the
 * detector matters" in the backyard.
 */
export function blindShafts(columns: readonly (readonly [number, number])[]): ScoopPolicy {
  return (view) => {
    const b = view.block
    const g = believedGround(view)
    for (const [x, z] of columns) {
      let y = topOf(b)
      while (y >= 0 && view.removed.has(key(b, x, y, z))) y--
      if (y < 0) continue
      const k = key(b, x, y, z)
      if (isDiggable(g, k)) return k
    }
    return null
  }
}

/** The same reasoning as `planScoop`, with the detector switched off. */
export const deafScoop: ScoopPolicy = (view, reach) => planScoop({ ...view, readings: [] }, reach)
