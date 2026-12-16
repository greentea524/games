// Deep Signal's layouts: the rock and the caches of a round, from a seed (#202).
//
// A deal is made in two steps. `dealLayout` lays out rock and caches by the
// rules below and nothing more. `generateLayout` keeps dealing until a layout
// is fair: every cache reachable, and all three found by the solver in
// `solve.ts` inside the charges a round starts with, reading the detector and
// never the answer. So a round the game deals can always be cleared by a
// player who reads it well. `generate_test.ts` holds how often a deal has to
// be thrown away, so the rules are not quietly fighting the generator.
//
// A plot (#214) is dealt by the same rules, laid out per axis, and its
// fairness is the scoop solver's: a round of `SCOOPS` one-cube scoops.
//
//   npx tsx voxel-digger/generate_test.ts
import { BLOCK, cellCount, heightOf, inside, key, neighbours, onSurface, type Block } from './block'
import {
  BEDROCK,
  CACHE_SPECS,
  GRANITE,
  SOIL,
  blankLayout,
  manhattan,
  type Cache,
  type Layout,
} from './hunt'
import { play, playScoops } from './solve'

/** A small, fast, seedable generator, as Potion Sort's benches use. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Mixes numbers into one seed, so attempt 2 of seed 7 is unrelated to attempt 7 of seed 2. */
export function mixSeed(...parts: number[]): number {
  let h = 0x811c9dc5
  for (const p of parts) {
    h ^= p >>> 0
    h = Math.imul(h, 0x01000193) >>> 0
    h ^= h >>> 13
  }
  return h >>> 0
}

/** The fewest cells between two caches, so a reading is not two caches at once. */
export const MIN_APART = 5

/** Deals thrown away before `generateLayout` gives up on a seed. */
export const MAX_ATTEMPTS = 64

/**
 * One deal by the rules, with no check that it can be cleared.
 *
 * - **Bedrock** is two or three flat slabs, inside the block and never on its
 *   surface, so it is found by drilling into it.
 * - **Granite** is five to seven ragged sheets, which may reach the surface.
 * - **Caches** are placed gem first, as it is the most constrained: the gem
 *   in the inner 5×5×5, the chest and coin anywhere below the surface. Each
 *   sits in soil, at least `MIN_APART` from the others.
 *
 * On a plot (#214) the surface is the top layer alone, so bedrock and caches
 * keep off the top and may lie against the plot's underground sides; the
 * inner five is the middle five of each axis, which on a plot seven deep is
 * one to five under the lawn.
 *
 * Null when the caches could not be placed, which a new deal answers.
 */
export function dealLayout(seed: number, block: Block = BLOCK): Layout | null {
  const rand = mulberry32(seed)
  const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1))
  const dims = [block.size, heightOf(block), block.size]
  const last = dims.map((d) => d - 1)
  const layout = blankLayout(block)
  const rock = layout.rock
  const across = (normal: number) => [0, 1, 2].filter((a) => a !== normal)

  const sheet = (normal: number, plane: number, w: number, h: number, a0: number, b0: number, fill: (k: number) => void) => {
    const [u, v] = [0, 1, 2].filter((a) => a !== normal)
    for (let i = 0; i < w; i++) {
      for (let j = 0; j < h; j++) {
        const at = [0, 0, 0]
        at[normal] = plane
        at[u] = a0 + i
        at[v] = b0 + j
        if (inside(block, at[0], at[1], at[2])) fill(key(block, at[0], at[1], at[2]))
      }
    }
  }

  const slabs = 2 + (rand() < 0.5 ? 1 : 0)
  for (let s = 0; s < slabs; s++) {
    const w = int(3, 5)
    const h = int(3, 5)
    const normal = int(0, 2)
    const [u, v] = across(normal)
    sheet(normal, int(2, last[normal] - 2), w, h, int(1, Math.max(1, last[u] - w)), int(1, Math.max(1, last[v] - h)), (k) => {
      if (!onSurface(block, k)) rock[k] = BEDROCK
    })
  }

  const veins = int(5, 7)
  for (let n = 0; n < veins; n++) {
    const w = int(3, 7)
    const h = int(3, 7)
    const normal = int(0, 2)
    const [u, v] = across(normal)
    sheet(normal, int(1, last[normal] - 1), w, h, int(0, Math.max(0, dims[u] - w)), int(0, Math.max(0, dims[v] - h)), (k) => {
      if (rock[k] !== BEDROCK && rand() < 0.85) rock[k] = GRANITE
    })
  }

  const inner = dims.map((d) => Math.floor((d - 5) / 2))
  // A cache keeps off the surface: one in from every face of a block in the
  // open, under the top layer of a plot.
  const margin = (axis: number, high: boolean) => (block.sunk ? (axis === 1 && high ? 1 : 0) : 1)
  const placed: Cache[] = []
  const order = [...CACHE_SPECS].sort((a, b) => Number(b.inner) - Number(a.inner))
  for (const spec of order) {
    let cache: Cache | null = null
    for (let tries = 0; tries < 200 && !cache; tries++) {
      const [x, y, z] = [0, 1, 2].map((a) => {
        // A block in the open keeps the span it always used, the largest
        // offset on any axis, so its deals are the ones the game has always
        // dealt (seed 7 is the touch suite's and the hub card's).
        const span = Math.max(...(block.sunk ? spec.offsets.map((o) => o[a]) : spec.offsets.flat()))
        const lo = spec.inner ? inner[a] : margin(a, false)
        const hi = spec.inner ? inner[a] + 4 : last[a] - margin(a, true) - span
        return int(lo, hi)
      })
      const cells = spec.offsets.map(([dx, dy, dz]) => key(block, x + dx, y + dy, z + dz))
      if (cells.some((k) => rock[k] === BEDROCK || onSurface(block, k))) continue
      const crowded = placed.some((other) =>
        other.cells.some((a) => cells.some((c) => manhattan(block, a, c) < MIN_APART)),
      )
      if (crowded) continue
      cache = { kind: spec.kind, cells }
    }
    if (!cache) return null
    for (const k of cache.cells) rock[k] = SOIL
    placed.push(cache)
  }
  return { ...layout, caches: CACHE_SPECS.map((spec) => placed.find((c) => c.kind === spec.kind)!) }
}

/**
 * Whether every cache can be brought into sight at all, however many charges
 * it takes: some cell beside it can be dug, along a route of cells that can
 * be dug, from the surface. Bedrock and caches block the route.
 */
export function isReachable(layout: Layout): boolean {
  const { block, rock, caches } = layout
  const cacheCells = new Set(caches.flatMap((c) => c.cells))
  const passable = (k: number) => rock[k] !== BEDROCK && !cacheCells.has(k)
  const reached = new Set<number>()
  const queue: number[] = []
  const total = cellCount(block)
  for (let k = 0; k < total; k++) {
    if (onSurface(block, k) && passable(k)) {
      reached.add(k)
      queue.push(k)
    }
  }
  for (let head = 0; head < queue.length; head++) {
    for (const n of neighbours(block, queue[head])) {
      if (!reached.has(n) && passable(n)) {
        reached.add(n)
        queue.push(n)
      }
    }
  }
  return caches.every((c) => c.cells.some((k) => neighbours(block, k).some((n) => reached.has(n))))
}

/**
 * Reachable, and cleared by a player who reads the detector inside a round's
 * charges: the drill's, or on a plot the scoop's (#214).
 */
export const isFair = (layout: Layout): boolean =>
  isReachable(layout) && (layout.block.sunk ? playScoops(layout) : play(layout)).cleared

/** The first fair deal for a seed, and how many deals it took to find. */
export function generateLayout(seed: number, block: Block = BLOCK): { layout: Layout; attempts: number } {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const layout = dealLayout(mixSeed(seed, attempt), block)
    if (layout && isFair(layout)) return { layout, attempts: attempt + 1 }
  }
  throw new Error(`no fair layout for seed ${seed} in ${MAX_ATTEMPTS} deals`)
}
