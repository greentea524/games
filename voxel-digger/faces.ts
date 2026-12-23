// Which faces of the rock are drawn (#210).
//
// The block was one `InstancedMesh` of whole cubes (#115), drawn in no
// particular order. So every cube in view was rasterised, the buried ones
// and both faces where two cubes touch included, and the nearest only won at
// the depth test. From inside a tunnel most of the block is in view, and
// looking into one took the whole of a 60 Hz frame on a laptop's GPU.
//
// A face can only be seen across open space: the outside, a cube drilled out,
// or a cache's cells, which are never rock. So the rock is drawn as faces,
// one instance each, and only those whose neighbour across them is not rock.
// The nearest surface along any line of sight is always one of those.
//
// Since #217 a face is a run of points in one mesh and not an instance
// (`plotmesh.ts`), and is drawn rounded. Which faces, and in which slots, is
// still decided here, by the cubes.
//
// A face is a number, `cell * 6 + side`, so the slot bookkeeping is
// `instances.ts`'s, unchanged: a raycast's `instanceId` is a slot, and a slot
// only means a face through the index. There is no three.js here.

import { createIndex, type InstanceIndex } from './instances'

/**
 * The six sides of a cube, in the order three's `BoxGeometry` builds its
 * faces: +x, -x, +y, -y, +z, -z. A side's axis is `side >> 1`, and its
 * outward normal points the positive way when `side` is even.
 */
export const SIDES = 6

export const faceOf = (cell: number, side: number): number => cell * SIDES + side
export const cellOfFace = (face: number): number => Math.floor(face / SIDES)
export const sideOfFace = (face: number): number => face % SIDES
export const axisOfSide = (side: number): 0 | 1 | 2 => (side >> 1) as 0 | 1 | 2
/** +1 when the side's outward normal points the positive way along its axis. */
export const signOfSide = (side: number): 1 | -1 => (side & 1 ? -1 : 1)

/**
 * The rock as the faces need it: the block's size, and whether a cell is
 * drawn as rock now. A plot (#214) is `size` across and `height` deep, and
 * its cells are keyed as `block.ts` keys them; a cube leaves `height` out.
 */
export interface Rock {
  size: number
  height?: number
  isRock(cell: number): boolean
  /**
   * Whether other ground lies against the block on a side, so its own faces
   * there cannot be seen: the lawn round the plot. In the open unless given.
   */
  against?(side: number): boolean
}

export interface FaceOptions {
  /** Every side of every rock cell, as whole cubes drew: what `faces_test.ts` counts against. */
  all?: boolean
  /**
   * Off, a drill takes out the drilled cubes' faces and never adds the faces
   * it uncovers on the rock round them, which leaves holes in a tunnel's
   * walls. Nothing in the game passes this; `faces_test.ts` uses it to watch
   * its check go red.
   */
  expose?: boolean
}

export interface RockFaces {
  /** Slots to faces and back. Slots `0..count-1` are drawn. */
  index: InstanceIndex
  /**
   * Takes drilled cells out of the draw, after `isRock` has started saying
   * so, and adds the faces that uncovers. Returns the slots whose face
   * changed, to rewrite from `index.cellOf`; a slot past the count is not
   * drawn and needs nothing.
   */
  drill(cells: readonly number[]): number[]
}

/**
 * The cell across a side, or -1 when that is outside the block: a cube of
 * `size`, or a plot `height` deep.
 */
export function across(size: number, cell: number, side: number, height = size): number {
  const x = Math.floor(cell / (height * size))
  const y = Math.floor(cell / size) % height
  const z = cell % size
  const at = [x, y, z]
  const axis = axisOfSide(side)
  at[axis] += signOfSide(side)
  if (at[axis] < 0 || at[axis] >= (axis === 1 ? height : size)) return -1
  return (at[0] * height + at[1]) * size + at[2]
}

const heightOf = (rock: Rock): number => rock.height ?? rock.size

/** Whether a rock cell's side can be seen: nothing across it is rock, or other ground. */
export function exposed(rock: Rock, cell: number, side: number): boolean {
  const next = across(rock.size, cell, side, heightOf(rock))
  return next < 0 ? !rock.against?.(side) : !rock.isRock(next)
}

/** Every face that should be drawn now, in cell then side order. */
export function visibleFaces(rock: Rock, options: FaceOptions = {}): number[] {
  const faces: number[] = []
  const cells = rock.size * rock.size * heightOf(rock)
  for (let cell = 0; cell < cells; cell++) {
    if (!rock.isRock(cell)) continue
    for (let side = 0; side < SIDES; side++) {
      if (options.all || exposed(rock, cell, side)) faces.push(faceOf(cell, side))
    }
  }
  return faces
}

export function createRockFaces(rock: Rock, options: FaceOptions = {}): RockFaces {
  const { all = false, expose = true } = options
  const index = createIndex(visibleFaces(rock, { all }))
  return {
    index,
    drill(cells) {
      const touched = new Set<number>()
      for (const cell of cells) {
        for (let side = 0; side < SIDES; side++) {
          const removal = index.remove(faceOf(cell, side))
          if (removal) touched.add(removal.slot)
        }
      }
      if (expose) {
        for (const cell of cells) {
          for (let side = 0; side < SIDES; side++) {
            const next = across(rock.size, cell, side, heightOf(rock))
            if (next < 0 || !rock.isRock(next)) continue
            // The neighbour's side that faces the drilled cell.
            const face = faceOf(next, side ^ 1)
            if (index.slotOf(face) < 0) touched.add(index.restore(face))
          }
        }
      }
      return [...touched].filter((slot) => slot < index.count())
    },
  }
}
