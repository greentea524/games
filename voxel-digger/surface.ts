// The soil's surface as it is drawn (#217): the faces of `faces.ts`, each cut
// into a small grid whose points are moved so that an edge the spade left is
// rounded, the foot of a wall is filled a little, and a dug side is uneven.
//
// The digger still walks on cubes (`walk.ts`), so no point moves further than
// `MOST` from where the cube has it, or the digger would stand on air or sink
// into the ground.
//
// Where a point goes is worked out from where it was and what has been dug
// round it, and from nothing about the face it is on. So two faces that share
// an edge move it alike and no crack opens between them. It is also why the
// survey's cut changes no shape: the ground it takes away still counts as
// ground here, and a section is a flat slice through it.
//
// `solid` must count a cache nobody has found as ground. An edge beside one
// would be rounded differently otherwise, and tell the player it is there.
//
// Pure: `game.ts` draws it and `surface_test.ts` measures it.
import { heightOf, unkey, type Block } from './block'
import { axisOfSide, cellOfFace, sideOfFace, signOfSide } from './faces'

/** The furthest a point is drawn from the cube's own surface, in cubes. */
export const MOST = 0.14
/** How far from an edge its rounding reaches, in cubes: the reach of the average below. */
export const ROUND = 0.24
/** How uneven a dug side is, in cubes, each way. */
export const ROUGH = 0.06

/** Where the grid's lines cross a face: close together by its edges, where the rounding is. */
export const LINES = [0, 0.09, 0.19, 0.32, 0.5, 0.68, 0.81, 0.91, 1] as const
/** Points on a face, and the most corners the triangles between them have. */
export const POINTS = LINES.length ** 2
export const CORNERS = (LINES.length - 1) ** 2 * 6

export interface SurfaceOptions {
  /** The rounding's reach: at most a half. */
  round?: number
  /** The furthest a point may move: Infinity is the full smoothing, the check's control. */
  most?: number
  rough?: number
}

/** Is this cell ground, in the plot or round it? */
export type SolidAt = (x: number, y: number, z: number) => boolean

/** What is round the plot: the lawn's ground on every side and under it, and air over it. */
export function groundIn(block: Block, solid: (x: number, y: number, z: number) => boolean): SolidAt {
  const n = block.size
  const h = heightOf(block)
  return (x, y, z) => {
    if (y >= h) return false
    if (x < 0 || z < 0 || y < 0 || x >= n || z >= n) return true
    return solid(x, y, z)
  }
}

/** The corners of a face's triangles, as points of its grid. The same for every face. */
export function gridCorners(): number[] {
  const n = LINES.length
  const out: number[] = []
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < n - 1; j++) {
      const a = i * n + j
      const b = a + n
      // Split toward the face's middle, so a rounded corner is not creased across.
      if (i < (n - 1) / 2 === j < (n - 1) / 2) out.push(a, b, b + 1, a, b + 1, a + 1)
      else out.push(a, b, a + 1, b, b + 1, a + 1)
    }
  }
  return out
}

/**
 * Is anything dug beside this cell, or cornering on it? If not its faces are
 * flat, and stay on the cube. Most of the plot is like that all round.
 */
export function stirred(block: Block, solid: SolidAt, cell: number): boolean {
  const { x, y, z } = unkey(block, cell)
  const top = heightOf(block) - 1
  for (let i = x - 1; i <= x + 1; i++) {
    for (let j = y - 1; j <= Math.min(top, y + 1); j++) {
      for (let k = z - 1; k <= z + 1; k++) if (!solid(i, j, k)) return true
    }
  }
  return false
}

/**
 * The corners of a flat face's triangles: a fan from its middle. An edge
 * takes all its points only where a face that is not flat meets it, for no
 * crack to open there, which is what `fine` says of its four edges in turn:
 * the grid's first line, its last, and the two across them. A lawn drawn in
 * the whole grid cost a desktop's GPU as much again as the rest of the yard.
 */
export function fanCorners(fine: readonly boolean[]): number[] {
  const n = LINES.length
  const middle = (n * n - 1) / 2
  const edges = [
    (i: number) => n - 1 - i,
    (i: number) => (n - 1) * n + i,
    (i: number) => i * n,
    (i: number) => (n - 1 - i) * n + n - 1,
  ]
  const out: number[] = []
  edges.forEach((at, e) => {
    const by = fine[e] ? 1 : n - 1
    for (let i = 0; i < n - 1; i += by) out.push(middle, at(i), at(i + by))
  })
  return out
}

/** The cells round each edge of a face besides its own, in `fanCorners`' order: a face that shares the edge is on one of them. */
export function cellsAtEdges(block: Block, face: number): number[][] {
  const side = sideOfFace(face)
  const axis = axisOfSide(side)
  const sign = signOfSide(side)
  const c = unkey(block, cellOfFace(face))
  const h = heightOf(block)
  const u = sign > 0 ? (axis + 1) % 3 : (axis + 2) % 3
  const v = sign > 0 ? (axis + 2) % 3 : (axis + 1) % 3
  return [
    [u, -1],
    [u, 1],
    [v, -1],
    [v, 1],
  ].map(([way, by]) =>
    [
      [by, 0],
      [0, sign],
      [by, sign],
    ].flatMap(([along, out]) => {
      const p = [c.x, c.y, c.z]
      p[way] += along
      p[axis] += out
      const [x, y, z] = p
      return x >= 0 && y >= 0 && z >= 0 && x < block.size && y < h && z < block.size ? [(x * h + y) * block.size + z] : []
    }),
  )
}

/** Where a face's points are on the cube, in the plot's cells. */
export function facePoints(block: Block, face: number, into: Float32Array, at = 0): void {
  const side = sideOfFace(face)
  const axis = axisOfSide(side)
  const c = unkey(block, cellOfFace(face))
  const mid = [c.x, c.y, c.z]
  // Which way round, so the triangles face out of the cube on every side.
  const first = (axis + 1) % 3
  const second = (axis + 2) % 3
  const u = signOfSide(side) > 0 ? first : second
  const v = signOfSide(side) > 0 ? second : first
  let k = at
  for (const a of LINES) {
    for (const b of LINES) {
      into[k + axis] = mid[axis] + signOfSide(side) * 0.5
      into[k + u] = mid[u] + a - 0.5
      into[k + v] = mid[v] + b - 0.5
      k += 3
    }
  }
}

// The unevenness: a few waves at odd angles, about a cube long. Its slope is
// wanted for the light as well as its height.
const WAVES = [
  [6.1, 2.3, 2.7, 0.4],
  [-3.2, 4.6, 5.1, 1.9],
  [2.3, -5.7, 6.9, 4.2],
  [8.3, 3.1, -5.4, 2.6],
] as const

/**
 * Moves one face's points to where they are drawn, and says which way the
 * surface faces at each. `places` holds `facePoints` on the way in.
 */
export function shapeFace(
  block: Block,
  solid: SolidAt,
  face: number,
  places: Float32Array,
  normals: Float32Array,
  at = 0,
  { round = ROUND, most = MOST, rough = ROUGH }: SurfaceOptions = {},
): void {
  const side = sideOfFace(face)
  const axis = axisOfSide(side)
  const sign = signOfSide(side)
  const c = unkey(block, cellOfFace(face))
  const mid = [c.x, c.y, c.z]
  const n = block.size
  const top = heightOf(block) - 0.5
  // The cells round this one, as 1 for ground, looked up once.
  const near = new Uint8Array(27)
  for (let i = 0; i < 27; i++) {
    near[i] = solid(mid[0] + Math.floor(i / 9) - 1, mid[1] + (Math.floor(i / 3) % 3) - 1, mid[2] + (i % 3) - 1) ? 1 : 0
  }
  const step = [9, 3, 1]
  const front = near[13 + step[axis] * sign] === 1
  if (!stirred(block, solid, cellOfFace(face))) {
    for (let i = 0; i < POINTS * 3; i++) normals[at + i] = i % 3 === axis ? sign : 0
    return
  }

  /**
   * How much of the box `round` about `p` is ground, and in `slope` which way
   * it thickens. The box is less than a cell across, so it is in two cells at
   * most each way, and eight in all. Written out, because it is most of the
   * work: 48,000 points of it when the survey opens.
   */
  const slope = [0, 0, 0]
  const wide = 2 * round
  const average = (): number => {
    // In cells from the low corner of the 27.
    const fx = p[0] - mid[0] + 1.5 - round
    const fy = p[1] - mid[1] + 1.5 - round
    const fz = p[2] - mid[2] + 1.5 - round
    const ix = fx < 1 ? 0 : 1
    const iy = fy < 1 ? 0 : 1
    const iz = fz < 1 ? 0 : 1
    let x = (fx + wide - ix - 1) / wide
    let y = (fy + wide - iy - 1) / wide
    let z = (fz + wide - iz - 1) / wide
    x = x < 0 ? 0 : x > 1 ? 1 : x
    y = y < 0 ? 0 : y > 1 ? 1 : y
    z = z < 0 ? 0 : z > 1 ? 1 : z
    const c = ix * 9 + iy * 3 + iz
    const a00 = near[c] * (1 - z) + near[c + 1] * z
    const a01 = near[c + 3] * (1 - z) + near[c + 4] * z
    const a10 = near[c + 9] * (1 - z) + near[c + 10] * z
    const a11 = near[c + 12] * (1 - z) + near[c + 13] * z
    const low = a00 * (1 - y) + a01 * y
    const high = a10 * (1 - y) + a11 * y
    slope[0] = (high - low) / wide
    slope[1] = ((a01 - a00) * (1 - x) + (a11 - a10) * x) / wide
    slope[2] =
      (((near[c + 1] - near[c]) * (1 - y) + (near[c + 4] - near[c + 3]) * y) * (1 - x) +
        ((near[c + 10] - near[c + 9]) * (1 - y) + (near[c + 13] - near[c + 12]) * y) * x) /
      wide
    return low * (1 - x) + high * x
  }

  const home = [0, 0, 0]
  const p = [0, 0, 0]
  const out = [0, 0, 0]
  const bend = [0, 0, 0]
  /** Keeps a point on the plot's edge on it, where the lawn's own flat ground carries on, and within `most`. */
  const hold = () => {
    const x = home[0] <= -0.5 || home[0] >= n - 0.5
    const z = home[2] <= -0.5 || home[2] >= n - 0.5
    if (x) p[0] = home[0]
    if (z) p[2] = home[2]
    // Level with the lawn there too, or its square edge would show over a hole's rim.
    if (home[1] <= -0.5 || ((x || z) && home[1] > top - 1e-6)) p[1] = home[1]
    const d = Math.sqrt((p[0] - home[0]) ** 2 + (p[1] - home[1]) ** 2 + (p[2] - home[2]) ** 2)
    if (d > most) for (let a = 0; a < 3; a++) p[a] = home[a] + ((p[a] - home[a]) * most) / d
  }
  /** Is this point on the ground's surface, and not inside it: does a cell that it touches have air in it? */
  const onSurface = (): boolean => {
    const reach = home.map((v, a) => {
      const from = v - mid[a] + 1.5
      const whole = Math.round(from)
      return Math.abs(from - whole) < 1e-4 ? [whole - 1, whole] : [Math.floor(from)]
    })
    return reach[0].some((x) => reach[1].some((y) => reach[2].some((z) => !near[x * 9 + y * 3 + z])))
  }
  for (let i = 0; i < POINTS; i++) {
    const k = at + i * 3
    for (let a = 0; a < 3; a++) p[a] = home[a] = places[k + a]
    // A section's points are inside the ground, and stay where they are but
    // where the rounding or the unevenness has come in past them.
    const inside = front && !onSurface()
    // To where the box about the point is half ground: nowhere on a flat
    // side, into the ground at an edge, and out of it in a corner.
    for (let turn = 0; turn < 4; turn++) {
      const short = 0.5 - average()
      if (inside && turn === 0 && short <= 0) break
      const steep = slope[0] ** 2 + slope[1] ** 2 + slope[2] ** 2
      if (Math.abs(short) < 1e-4 || steep < 0.02) break
      for (let a = 0; a < 3; a++) p[a] += (short * slope[a]) / steep
      hold()
    }
    const deep = average() - 0.5
    const steep = Math.sqrt(slope[0] ** 2 + slope[1] ** 2 + slope[2] ** 2)
    // Out of the ground; the side's own way where the ground is whole.
    out[0] = out[1] = out[2] = 0
    out[axis] = sign
    if (steep > 0.05) for (let a = 0; a < 3; a++) out[a] = -slope[a] / steep
    // Only what has been dug is uneven. The turf stays level, and at a rim it
    // wanders in and out.
    const turf = home[1] > top - 1e-6
    const uneven = steep > 0.05 ? rough : 0
    bend[0] = bend[1] = bend[2] = 0
    if (uneven) {
      let high = 0
      for (const w of WAVES) {
        const t = w[0] * home[0] + w[1] * home[1] + w[2] * home[2] + w[3]
        high += Math.sin(t) / WAVES.length
        for (let a = 0; a < 3; a++) bend[a] += (Math.cos(t) * w[a] * uneven) / WAVES.length
      }
      const by = inside ? Math.min(0, high * uneven + deep / steep) : high * uneven
      for (let a = 0; a < 3; a++) if (!turf || a !== 1) p[a] += out[a] * by
      if (turf) bend[0] = bend[1] = bend[2] = 0
      hold()
    }
    // A section is a flat slice, whatever is cut at its edge.
    if (front) {
      out[0] = out[1] = out[2] = 0
      out[axis] = sign
    } else {
      const along = bend[0] * out[0] + bend[1] * out[1] + bend[2] * out[2]
      for (let a = 0; a < 3; a++) out[a] -= bend[a] - along * out[a]
    }
    const long = Math.sqrt(out[0] ** 2 + out[1] ** 2 + out[2] ** 2)
    for (let a = 0; a < 3; a++) {
      places[k + a] = p[a]
      normals[k + a] = out[a] / long
    }
  }
}

/** The cells whose faces a change to these cells can move: them, and all that touch them. */
export function touchedBy(block: Block, cells: Iterable<number>): Set<number> {
  const h = heightOf(block)
  const n = block.size
  const out = new Set<number>()
  for (const cell of cells) {
    const { x, y, z } = unkey(block, cell)
    for (let i = Math.max(0, x - 1); i <= Math.min(n - 1, x + 1); i++) {
      for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++) {
        for (let k = Math.max(0, z - 1); k <= Math.min(n - 1, z + 1); k++) out.add((i * h + j) * n + k)
      }
    }
  }
  return out
}
