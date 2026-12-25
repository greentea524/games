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
import { cellCount, heightOf, onSurface, inside, key, neighbours, topOf, unkey } from './block'
import {
  DRILL_DEPTH,
  GRANITE,
  READING_RANGE,
  believedGround,
  createHunt,
  drillCells,
  isDiggable,
  isOver,
  isVisible,
  manhattan,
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
  const total = cellCount(b)
  // What is in sight, marked once from the cubes dug out: the cells beside
  // them. Cells on the surface are left out below anyway.
  const beside = new Uint8Array(total)
  for (const k of view.removed) for (const n of neighbours(b, k)) beside[n] = 1
  for (let k = 0; k < total; k++) {
    if (beside[k] || onSurface(b, k) || view.removed.has(k) || foundSet.has(k)) continue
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

// --- the scoop (#214) ----------------------------------------------------------------

/** Chooses the next cube to scoop from what a player can see. */
export type ScoopPolicy = (view: View) => number | null

/**
 * Plays a backyard round with a policy, through the game's own `scoop`. The
 * round ends when its scoops are gone, which the game's does not: it is how
 * many a policy needs that is being asked.
 */
export function playScoops(layout: Layout, policy: ScoopPolicy = planScoop, options: HuntOptions = {}): Solution {
  const hunt = createHunt(layout, { limited: true, ...options })
  const start = hunt.charges
  while (!isOver(hunt)) {
    const k = policy(viewOf(hunt))
    if (k === null || !scoop(hunt, k)) break
  }
  return {
    cleared: hunt.found.every(Boolean),
    found: hunt.found.filter(Boolean).length,
    taps: start - hunt.charges,
    score: score(hunt),
    hunt,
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
export function reachableScoops(view: View, space: Space = spaceOf(view)): number[] {
  const b = view.block
  const g = believedGround(view)
  const top = topOf(b)
  const out: number[] = []
  const total = cellCount(b)
  for (let k = 0; k < total; k++) {
    if (!isDiggable(g, k)) continue
    const c = unkey(b, k)
    if (c.y === top || standsToDig(space, c.x, c.y, c.z).length > 0) out.push(k)
  }
  return out
}

/**
 * Scoops it takes to dig each cube out, as believed: granite two, one if
 * already cracked, and never for bedrock or a found cache. Worked out once a
 * plan: asking the ground cube by cube looks up what is in sight each time.
 */
function scoopCosts(view: View, g: Ground): Float64Array {
  const total = cellCount(view.block)
  const costs = new Float64Array(total)
  for (let k = 0; k < total; k++) {
    if (g.removed.has(k)) costs[k] = 0
    else if (g.solid(k)) costs[k] = Infinity
    else costs[k] = g.rock(k) === GRANITE && !view.cracked.has(k) ? 2 : 1
  }
  return costs
}

/**
 * The fewest scoops to dig each cube out, starting from the cubes in reach:
 * a cube can be dug once a cube beside it is. `via` leads back toward the
 * first scoop of the cheapest run. Runs are planned on the ground as
 * believed, so a run may later turn out longer; the solver plans again after
 * every scoop.
 */
function scoopRuns(view: View, g: Ground, costs: Float64Array, sources: number[]): { dist: Float64Array; via: Int32Array } {
  const b = view.block
  const total = cellCount(b)
  const dist = new Float64Array(total).fill(Infinity)
  const via = new Int32Array(total).fill(-1)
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
    for (const c of buckets[d] ?? []) {
      if (dist[c] !== d) continue
      for (const n of neighbours(b, c)) {
        if (g.removed.has(n)) continue
        const nd = d + costs[n]
        if (nd < dist[n]) {
          dist[n] = nd
          via[n] = c
          push(n, nd)
        }
      }
    }
  }
  return { dist, via }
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
export function planScoop(view: View): number | null {
  const b = view.block
  const g = believedGround(view)
  const cells = candidates(view)
  if (cells.size === 0) return null
  const sources = reachableScoops(view)
  if (sources.length === 0) return null
  const costs = scoopCosts(view, g)
  const { dist, via } = scoopRuns(view, g, costs, sources)
  const firstOf = (k: number) => {
    while (via[k] !== -1) k = via[k]
    return k
  }
  /** The cube whose scoop brings `t` into sight most cheaply, and what the run to it costs. */
  const revealer = (t: number): { cell: number; cost: number } | null => {
    if (isVisible(b, g.removed, t)) return null
    let best: { cell: number; cost: number } | null = null
    for (const n of neighbours(b, t)) {
      if (dist[n] < (best?.cost ?? Infinity)) best = { cell: n, cost: dist[n] }
    }
    return best
  }
  const coverOf = (n: number) => {
    let cover = 0
    for (const m of neighbours(b, n)) cover += cells.get(m) ?? 0
    return cover
  }

  let top = 0
  for (const w of cells.values()) top = Math.max(top, w)
  for (let want = top; want > 0; want--) {
    let best: { cell: number; cost: number; cover: number } | null = null
    for (const [k, w] of cells) {
      if (w !== want) continue
      const r = revealer(k)
      if (!r) continue
      const cover = coverOf(r.cell)
      if (!best || r.cost < best.cost || (r.cost === best.cost && cover > best.cover)) best = { ...r, cover }
    }
    if (best) return firstOf(best.cell)
  }

  // Every cell in question against every cube in reach: packed, as the
  // detector-off control asks it of the whole plot on every scoop.
  const packed = new Int16Array(cells.size * 3)
  let i = 0
  for (const k of cells.keys()) {
    const c = unkey(b, k)
    packed[i++] = c.x
    packed[i++] = c.y
    packed[i++] = c.z
  }
  let listen: number | null = null
  let bestValue = 0
  for (const s of sources) {
    const c = unkey(b, s)
    let reach = 0
    for (let j = 0; j < packed.length; j += 3) {
      if (Math.abs(packed[j] - c.x) + Math.abs(packed[j + 1] - c.y) + Math.abs(packed[j + 2] - c.z) <= READING_RANGE) reach++
    }
    const value = reach / costs[s]
    if (value > bestValue) {
      bestValue = value
      listen = s
    }
  }
  if (listen !== null) return listen

  // Nothing a scoop in reach can hear: head for the nearest cell in question.
  let nearest: { cell: number; cost: number } | null = null
  for (const k of cells.keys()) {
    const r = revealer(k)
    if (r && r.cost < (nearest?.cost ?? Infinity)) nearest = r
  }
  return nearest ? firstOf(nearest.cell) : null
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
export const deafScoop: ScoopPolicy = (view) => planScoop({ ...view, readings: [] })
