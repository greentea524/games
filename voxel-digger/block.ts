// The block (#115): a cube of cells, and how to walk it.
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
  size: number
}

/**
 * The block the game is played on: thirteen a side.
 *
 * Thirteen holds three caches with room between them for the readings to
 * tell apart, and puts the gem, which is always in the inner five, under four
 * cells of cover on every side (`hunt.ts`).
 */
export const BLOCK: Block = { size: 13 }

/** Cells pack into one integer so they can live in a `Set`. */
export const key = (b: Block, x: number, y: number, z: number): number =>
  (x * b.size + y) * b.size + z
export const unkey = (b: Block, k: number): Cell => ({
  x: Math.floor(k / (b.size * b.size)),
  y: Math.floor(k / b.size) % b.size,
  z: k % b.size,
})
export const inside = (b: Block, x: number, y: number, z: number): boolean =>
  x >= 0 && y >= 0 && z >= 0 && x < b.size && y < b.size && z < b.size

/** Every cell in the block. */
export function allCells(b: Block): number[] {
  const out: number[] = []
  for (let x = 0; x < b.size; x++) {
    for (let y = 0; y < b.size; y++) {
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

/** True when a cell touches the outside of the block on at least one face. */
export function onSurface(b: Block, k: number): boolean {
  const { x, y, z } = unkey(b, k)
  const last = b.size - 1
  return x === 0 || y === 0 || z === 0 || x === last || y === last || z === last
}
