// The block (#115): a cube of cells, and how to walk it.
//
// Since #214 it can also be a plot: a box of cells sunk in a lawn, shallower
// than it is wide, with only its top open to the air. Its sides and underside
// are underground, so "on the surface" means the top layer alone, and every
// rule that asks it (what is in sight, where a cache may lie, where digging
// can start) is right for a plot without knowing about one.
//
// A cell is packed into one integer, so a set of cells is a `Set<number>`.
// What is in a cell, rock or a cache or nothing, is the hunt's business
// (`hunt.ts`); this file knows only the grid.
//
// It held the four buried shapes of the guessing round too, drawn as ASCII
// layers, until #204 retired that round.

export interface Cell {
  x: number
  y: number
  z: number
}

/** A block: how many cells it is on a side. */
export interface Block {
  /** Cells across, in x and z. */
  size: number
  /** Cells deep, in y: `size` unless given (#214). */
  height?: number
  /**
   * Sunk in the ground, with only its top open to the air: the backyard's
   * plot (#214). A block that is not sunk stands in the open on every side.
   */
  sunk?: boolean
}

/** How many cells deep a block is. */
export const heightOf = (b: Block): number => b.height ?? b.size
/** How many cells a block holds. */
export const cellCount = (b: Block): number => b.size * heightOf(b) * b.size
/** The top layer's y. */
export const topOf = (b: Block): number => heightOf(b) - 1

/**
 * The block the game is played on: thirteen a side.
 *
 * Thirteen holds three caches with room between them for the readings to
 * tell apart, and puts the gem, which is always in the inner five, under four
 * cells of cover on every side (`hunt.ts`).
 */
export const BLOCK: Block = { size: 13 }

/**
 * The backyard's plot (#214): thirteen across, as the block was, and
 * shallower than it is wide, sunk in a lawn with only its top open. A pit
 * thirteen deep would be over seven times the digger's height; the depth is
 * measured, with the round's scoops, by `solve_test.ts`.
 */
export const PLOT: Block = { size: 13, height: 7, sunk: true }

/**
 * Cells pack into one integer so they can live in a `Set`. For a cube this
 * is the packing it always was, so a cell's key is unchanged.
 */
export const key = (b: Block, x: number, y: number, z: number): number =>
  (x * heightOf(b) + y) * b.size + z
export const unkey = (b: Block, k: number): Cell => ({
  x: Math.floor(k / (heightOf(b) * b.size)),
  y: Math.floor(k / b.size) % heightOf(b),
  z: k % b.size,
})
export const inside = (b: Block, x: number, y: number, z: number): boolean =>
  x >= 0 && y >= 0 && z >= 0 && x < b.size && y < heightOf(b) && z < b.size

/** Every cell in the block. */
export function allCells(b: Block): number[] {
  const out: number[] = []
  for (let x = 0; x < b.size; x++) {
    for (let y = 0; y < heightOf(b); y++) {
      for (let z = 0; z < b.size; z++) out.push(key(b, x, y, z))
    }
  }
  return out
}

const STEPS = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
]

/** The six face neighbours of a cell that are still inside the block. */
export function neighbours(b: Block, k: number): number[] {
  const { x, y, z } = unkey(b, k)
  const out: number[] = []
  for (const [dx, dy, dz] of STEPS) {
    if (inside(b, x + dx, y + dy, z + dz)) out.push(key(b, x + dx, y + dy, z + dz))
  }
  return out
}

/**
 * True when a cell touches the air on at least one face: any outside face of
 * a block in the open, or the top of a sunk one.
 */
export function onSurface(b: Block, k: number): boolean {
  const { x, y, z } = unkey(b, k)
  if (b.sunk) return y === topOf(b)
  const last = b.size - 1
  return x === 0 || y === 0 || z === 0 || x === last || y === topOf(b) || z === last
}
