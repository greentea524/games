// Voxel Digger's detector hunt: the rules (#202).
//
// Three caches are buried in a block of ground. The player has a fixed number
// of drill charges, and every drill reports how far its end is from the
// nearest cache not yet found. The design is in `DESIGN.md`; this file is the
// rules alone, with no rendering, so `hunt_test.ts` can hold every one.
//
// The rules a player can see and the ones they cannot are kept apart on
// purpose. `Hunt` is the whole truth. `View` is what a player knows: what has
// been dug, the rock of every cell in sight, the caches found and the readings
// taken. The fairness solver in `solve.ts` is given a `View` and nothing else,
// so it cannot aim at an answer it has not found.
import { BLOCK, inside, key, neighbours, onSurface, unkey, type Block } from './block'

/** Drill charges a round starts with. One tap spends one. */
export const CHARGES = 12

/**
 * How many cubes one column of a drill takes before it stops.
 *
 * The old drill went clean through the block, which with three caches to
 * find would let a player who never reads the detector sweep most of it in a
 * dozen taps. A drill that bites four deep makes depth cost charges, so the
 * readings are what save them.
 */
export const DRILL_DEPTH = 4

/** The furthest a reading reaches, in cells. Past it the detector reads nothing. */
export const READING_RANGE = 6

/** Added for each charge left when all three caches are found. */
export const CLEAR_BONUS = 10

/** How far a tap's patch reaches from the cube tapped: 1 makes it 3×3. */
export const BRUSH = 1

export const SOIL = 0
export const GRANITE = 1
export const BEDROCK = 2
export type Rock = typeof SOIL | typeof GRANITE | typeof BEDROCK

export type CacheKind = 'coin' | 'chest' | 'gem'

export interface CacheSpec {
  kind: CacheKind
  name: string
  value: number
  /** The cells it fills, from its low corner. */
  offsets: readonly (readonly [number, number, number])[]
  /** Only ever buried in the block's inner 5×5×5. */
  inner: boolean
}

/** The three caches every round buries, one of each. */
export const CACHE_SPECS: readonly CacheSpec[] = [
  { kind: 'coin', name: 'Coin pouch', value: 10, offsets: [[0, 0, 0]], inner: false },
  {
    kind: 'chest',
    name: 'Chest',
    value: 30,
    // Two by two across, one high: it lies flat.
    offsets: [
      [0, 0, 0],
      [1, 0, 0],
      [0, 0, 1],
      [1, 0, 1],
    ],
    inner: false,
  },
  { kind: 'gem', name: 'Gem', value: 50, offsets: [[0, 0, 0]], inner: true },
]

export const specOf = (kind: CacheKind): CacheSpec => CACHE_SPECS.find((s) => s.kind === kind)!

export interface Cache {
  kind: CacheKind
  cells: readonly number[]
}

/** One round's ground: the rock of every cell, and where the caches are. */
export interface Layout {
  block: Block
  /** Indexed by cell key. A cache's cells are soil underneath it. */
  rock: Uint8Array
  caches: readonly Cache[]
}

/** An empty layout: all soil, nothing buried. Tests and the generator start here. */
export function blankLayout(block: Block = BLOCK): Layout {
  return { block, rock: new Uint8Array(block.size ** 3), caches: [] }
}

export interface Reading {
  /** The cell at the bottom of the core it was taken in. */
  at: number
  /** Distance to the nearest unfound cache, or null for nothing in range. */
  value: number | null
  /**
   * Which caches had been found when it was taken. A reading is about the
   * caches still buried then, so a player reasoning from it later needs this.
   */
  found: readonly boolean[]
}

/** A round in play: the truth, and what has happened so far. */
export interface Hunt {
  layout: Layout
  /** Cell key to the index of the cache it belongs to. */
  cacheOf: ReadonlyMap<number, number>
  removed: Set<number>
  /** The cells dug out, in order. */
  dug: number[]
  found: boolean[]
  charges: number
  /** How deep a column bites: `DRILL_DEPTH`, unless a check stages another drill. */
  depth: number
  readings: Reading[]
}

export interface HuntOptions {
  charges?: number
  depth?: number
}

export function createHunt(layout: Layout, { charges = CHARGES, depth = DRILL_DEPTH }: HuntOptions = {}): Hunt {
  const cacheOf = new Map<number, number>()
  layout.caches.forEach((cache, i) => cache.cells.forEach((k) => cacheOf.set(k, i)))
  return {
    layout,
    cacheOf,
    removed: new Set(),
    dug: [],
    found: layout.caches.map(() => false),
    charges,
    depth,
    readings: [],
  }
}

// --- what a drill meets ---------------------------------------------------------
//
// The drill is written once, against `Ground`, so the round and the solver's
// predictions use the same rules. A hunt is ground as it truly is. A view is
// ground as a player believes it to be: rock they have not seen is assumed to
// be soil, and a cache they have not found is assumed not to be there.

export interface Ground {
  block: Block
  removed: ReadonlySet<number>
  /** The rock a column walking into this cell meets. */
  rock(k: number): Rock
  /** True for a cell no drill can take: bedrock, or a cache. */
  solid(k: number): boolean
}

export function groundOf(hunt: Hunt): Ground {
  const { block, rock } = hunt.layout
  return {
    block,
    removed: hunt.removed,
    rock: (k) => rock[k] as Rock,
    solid: (k) => hunt.cacheOf.has(k) || rock[k] === BEDROCK,
  }
}

/**
 * Can the player see this cell? On the outside of the block, or beside a cell
 * dug out. Generous down a crooked shaft, as the guessing round's was, and for
 * the same reason: nothing here depends on it being stingier.
 */
export function isVisible(block: Block, removed: ReadonlySet<number>, k: number): boolean {
  if (removed.has(k)) return false
  if (onSurface(block, k)) return true
  return neighbours(block, k).some((n) => removed.has(n))
}

/** A cell a tap can start on: in sight, and not bedrock or a cache. */
export function isDiggable(g: Ground, k: number): boolean {
  return isVisible(g.block, g.removed, k) && !g.solid(k)
}

/** An axis by index: 0 is x, 1 is y, 2 is z. */
export type Axis = 0 | 1 | 2
/** Which way along an axis: toward higher coordinates, or lower. */
export type Dir = 1 | -1

/**
 * The faces a cell shows, each as the way a drill tapped there travels:
 * `dir` points into the rock, away from the open side.
 */
export function openFaces(g: Ground, k: number): { axis: Axis; dir: Dir }[] {
  const c = unkey(g.block, k)
  const at = [c.x, c.y, c.z]
  const out: { axis: Axis; dir: Dir }[] = []
  for (const axis of [0, 1, 2] as Axis[]) {
    for (const step of [-1, 1] as Dir[]) {
      const n = [...at]
      n[axis] += step
      if (!inside(g.block, n[0], n[1], n[2]) || g.removed.has(key(g.block, n[0], n[1], n[2]))) {
        out.push({ axis, dir: -step as Dir })
      }
    }
  }
  return out
}

/**
 * The patch a tap covers on the tapped layer: the target and what surrounds
 * it across the face, within `radius`, grown outward so bedrock, a cache or
 * rock still out of sight stops it the way a wall would. Open cells are
 * included, because a column carries on through them.
 */
function patch(g: Ground, target: number, axis: Axis, radius: number): number[] {
  const b = g.block
  if (!isDiggable(g, target)) return []
  const t = unkey(b, target)
  const origin = [t.x, t.y, t.z]
  const [u, w] = ([0, 1, 2] as Axis[]).filter((a) => a !== axis)
  const seen = new Set<number>([target])
  const queue = [target]
  for (let head = 0; head < queue.length; head++) {
    const c = unkey(b, queue[head])
    const at = [c.x, c.y, c.z]
    for (const [du, dw] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const n = [...at]
      n[u] += du
      n[w] += dw
      if (Math.abs(n[u] - origin[u]) > radius || Math.abs(n[w] - origin[w]) > radius) continue
      if (!inside(b, n[0], n[1], n[2])) continue
      const nk = key(b, n[0], n[1], n[2])
      if (seen.has(nk)) continue
      seen.add(nk)
      if (g.removed.has(nk) || isDiggable(g, nk)) queue.push(nk)
    }
  }
  return queue
}

export interface Drill {
  /** Every cube the tap takes, column by column, nearest first. */
  cells: number[]
  /** The deepest cube of the tapped cube's own column: where the reading is taken. */
  end: number
}

/**
 * The cubes one tap takes.
 *
 * The 3×3 patch around `target`, and each of its columns carried along
 * `axis` in direction `dir`. A column takes at most `DRILL_DEPTH` cubes, and
 * stops before:
 *
 * - bedrock or a cache, which it can never take;
 * - granite it *meets*: walking from soil, or out of an open hole, into
 *   granite. A column that starts on granite drills through it, so going on
 *   past a vein costs exactly one more charge;
 * - the edge of the block.
 *
 * Open space is passed through and costs nothing. Null when the target
 * cannot be tapped.
 */
export function drillCells(
  g: Ground,
  target: number,
  axis: Axis,
  dir: Dir,
  depth = DRILL_DEPTH,
  radius = BRUSH,
): Drill | null {
  const b = g.block
  const starts = patch(g, target, axis, radius)
  if (starts.length === 0) return null
  const cells: number[] = []
  let end = target
  for (const start of starts) {
    const c = unkey(b, start)
    const at = [c.x, c.y, c.z]
    let prev: 'start' | 'open' | 'soil' | 'granite' = 'start'
    let taken = 0
    while (taken < depth && inside(b, at[0], at[1], at[2])) {
      const k = key(b, at[0], at[1], at[2])
      if (g.removed.has(k)) {
        prev = 'open'
      } else {
        if (g.solid(k)) break
        const rock = g.rock(k)
        if (rock === GRANITE && prev !== 'start' && prev !== 'granite') break
        cells.push(k)
        taken++
        prev = rock === GRANITE ? 'granite' : 'soil'
        if (start === target) end = k
      }
      at[axis] += dir
    }
  }
  return { cells, end }
}

// --- the round -----------------------------------------------------------------

/** Every cell's coordinates, packed: the solver measures distances by the million. */
const COORDS = new Map<number, Int16Array>()
function coords(b: Block): Int16Array {
  let table = COORDS.get(b.size)
  if (!table) {
    table = new Int16Array(b.size ** 3 * 3)
    for (let k = 0; k < b.size ** 3; k++) {
      const c = unkey(b, k)
      table[k * 3] = c.x
      table[k * 3 + 1] = c.y
      table[k * 3 + 2] = c.z
    }
    COORDS.set(b.size, table)
  }
  return table
}

export const manhattan = (b: Block, p: number, q: number): number => {
  const c = coords(b)
  const i = p * 3
  const j = q * 3
  return Math.abs(c[i] - c[j]) + Math.abs(c[i + 1] - c[j + 1]) + Math.abs(c[i + 2] - c[j + 2])
}

/** The distance from `at` to the nearest cell of an unfound cache, or null past range. */
export function readingAt(hunt: Hunt, at: number): number | null {
  const b = hunt.layout.block
  let best = Infinity
  hunt.layout.caches.forEach((cache, i) => {
    if (hunt.found[i]) return
    for (const k of cache.cells) best = Math.min(best, manhattan(b, at, k))
  })
  return best <= READING_RANGE ? best : null
}

export const isOver = (hunt: Hunt): boolean => hunt.charges <= 0 || hunt.found.every(Boolean)

export interface TapResult extends Drill {
  reading: Reading
  /** Indices of the caches this tap uncovered. */
  newlyFound: number[]
}

/**
 * Spends a charge on a drill, and reads the detector at the bottom of it.
 *
 * A cache is found the moment any cube of it is in sight. The reading is
 * taken after that, so a drill that finds the coin points on to the next.
 * Null, and nothing spent, when the round is over or the target cannot be
 * tapped. There is no undo: it would let a player take a drill back after
 * seeing what it read.
 */
export function tap(hunt: Hunt, target: number, axis: Axis, dir: Dir): TapResult | null {
  if (isOver(hunt)) return null
  const drill = drillCells(groundOf(hunt), target, axis, dir, hunt.depth)
  if (!drill || drill.cells.length === 0) return null
  for (const k of drill.cells) {
    hunt.removed.add(k)
    hunt.dug.push(k)
  }
  hunt.charges--
  const b = hunt.layout.block
  const newlyFound: number[] = []
  hunt.layout.caches.forEach((cache, i) => {
    if (hunt.found[i]) return
    if (cache.cells.some((k) => isVisible(b, hunt.removed, k))) {
      hunt.found[i] = true
      newlyFound.push(i)
    }
  })
  const reading: Reading = { at: drill.end, value: readingAt(hunt, drill.end), found: [...hunt.found] }
  hunt.readings.push(reading)
  return { ...drill, reading, newlyFound }
}

/** A round's score in its parts, as the end of a round shows it (#204). */
export interface Tally {
  /** The value of the caches found. */
  treasure: number
  /** `CLEAR_BONUS` for each charge left, when all three were found; else 0. */
  bonus: number
  total: number
}

export function tally(hunt: Hunt): Tally {
  let treasure = 0
  hunt.layout.caches.forEach((cache, i) => {
    if (hunt.found[i]) treasure += specOf(cache.kind).value
  })
  const bonus = hunt.found.every(Boolean) ? CLEAR_BONUS * hunt.charges : 0
  return { treasure, bonus, total: treasure + bonus }
}

/** The value of the caches found, and the bonus for charges left if all three were. */
export const score = (hunt: Hunt): number => tally(hunt).total

// --- what a player knows ---------------------------------------------------------

export interface View {
  block: Block
  removed: ReadonlySet<number>
  /** The rock of a cell in sight; undefined for one out of sight or dug out. */
  seen(k: number): Rock | undefined
  found: readonly boolean[]
  /** The cells of each cache found, null for one still buried. */
  foundCells: readonly (readonly number[] | null)[]
  readings: readonly Reading[]
  charges: number
}

/** Everything a player can know about a round, and nothing else. */
export function viewOf(hunt: Hunt): View {
  const { block, rock, caches } = hunt.layout
  return {
    block,
    removed: hunt.removed,
    // A cache cell in sight belongs to a found cache, so it is reported
    // through `foundCells` and never here.
    seen: (k) =>
      isVisible(block, hunt.removed, k) && !hunt.cacheOf.has(k) ? (rock[k] as Rock) : undefined,
    found: [...hunt.found],
    foundCells: caches.map((cache, i) => (hunt.found[i] ? cache.cells : null)),
    readings: hunt.readings,
    charges: hunt.charges,
  }
}

/** Ground as a player believes it to be: unseen rock is soil, unfound caches absent. */
export function believedGround(view: View): Ground {
  const foundSet = new Set<number>()
  for (const cells of view.foundCells) if (cells) for (const k of cells) foundSet.add(k)
  return {
    block: view.block,
    removed: view.removed,
    rock: (k) => view.seen(k) ?? SOIL,
    solid: (k) => foundSet.has(k) || view.seen(k) === BEDROCK,
  }
}
