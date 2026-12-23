// The survey's cutaway (#216): the yard from outside, with the ground between
// each pit and the eye taken away, so every pit and every reading shows in
// section.
//
// Pure: which cubes the survey leaves out, which sides of the yard, and which
// faces it may show the kind of. `game.ts` draws it, and `cutaway_test.ts`
// holds it.
//
// What is cut is a wedge in front of each cube dug, opening toward the eye as
// it is seen from that cube: the camera stands near enough that two pits are
// looked into from different ways round. It goes from that cube's floor up,
// and only as far out as a line of sight stays under the lawn. So a pit near
// the middle is opened by a notch when seen from above, and to the yard's
// edge when seen from the side.
//
// The cut must not tell the player anything the yard has not. A section goes
// through ground nobody has dug, and what is in it is for the player to find:
// so a face there is drawn as soil by its depth and nothing else, whatever
// the cube is, and a cache not found is ground like the rest of it. #215's
// survey drew the plot's sides with the granite and bedrock in them.
import { heightOf, key, unkey, type Block } from './block'
import { axisOfSide, cellOfFace, sideOfFace, signOfSide } from './faces'

/** The survey looks from one of sixteen sectors. A turn past this much of one over its edge moves on to the next. */
const SECTOR = Math.PI / 8
const HOLD = 0.07
/** The pitches a cut is worked out for: the steepest of these under the view's own. */
const PITCHES = [1.4, 1.25, 1.1, 0.95, 0.8, 0.55, 0.35, 0.2, 0] as const
/** Seen from further under than this, nothing is cut: the ground is between the eye and every pit. */
const FROM_UNDER = -0.12
/** Half a wedge's width at its point, in cubes, and how fast it widens: past half a sector, what `HOLD` adds, and a step of distance. */
const HALF = 0.75
const SPREAD = Math.tan(SECTOR / 2 + HOLD + 0.18)
/** The camera's distance is taken in steps of this ratio, so a zoom does not cut the ground again at every notch. */
const STEP = 1.2
/** How far under the lawn's top the survey looks, in cubes. */
export const LOOKS_AT = 1.5

/** Where a cut is seen from: a sixteenth of a turn, and a pitch, or from under. */
export interface CutView {
  sector: number
  /** Index in `PITCHES`, or -1 from under. */
  pitch: number
  /** The camera's distance from what it looks at, in steps of `STEP`, for a distance in cubes. */
  far: number
  /** Which of `YARD_SIDES` are cut away. */
  near: readonly boolean[]
}

const turnBetween = (a: number, b: number) => {
  const d = (((b - a) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)
  return d - Math.PI
}

/** The cut a view asks for, keeping the last one while the view is still near it, so a turn back and forth over an edge does not flicker. */
export function cutViewOf(block: Block, yaw: number, pitch: number, distance: number, last?: CutView): CutView {
  const far = Math.round(Math.log(distance) / Math.log(STEP))
  let sector = ((Math.round(yaw / SECTOR) % 16) + 16) % 16
  if (last && Math.abs(turnBetween(last.sector * SECTOR, yaw)) <= SECTOR / 2 + HOLD) sector = last.sector
  if (pitch < FROM_UNDER) return { sector, pitch: -1, far, near: YARD_SIDES.map(() => false) }
  // A side goes when the camera is out past the plot's edge on it, which is
  // when a pit at that edge is looked into through it. So none does from
  // overhead. Once gone it stays until the camera is well back over the plot.
  const e = towardEye(yaw)
  const out = distance * Math.cos(pitch)
  const near = YARD_SIDES.map((s, i) => (s.x * e.x + s.z * e.z) * out > block.size / 2 - (last?.near[i] ? 1.2 : 0.2))
  return { sector, pitch: PITCHES.findIndex((p) => pitch >= p || p === 0), far, near }
}

export const sameView = (a: CutView, b: CutView): boolean => a.sector === b.sector && a.pitch === b.pitch && a.far === b.far && a.near.every((v, i) => v === b.near[i])

/** The way from the plot to the eye, level: a yaw of 0 looks from +z, as the survey's camera does. */
export const towardEye = (yaw: number): { x: number; z: number } => ({ x: Math.sin(yaw), z: Math.cos(yaw) })

/** The four sides of the yard, by their outward way. */
export const YARD_SIDES: readonly { x: number; z: number }[] = [
  { x: 1, z: 0 },
  { x: -1, z: 0 },
  { x: 0, z: 1 },
  { x: 0, z: -1 },
]

/** The cubes the survey leaves out in front of each cube dug, besides those. */
export function cutCells(block: Block, dug: Iterable<number>, view: CutView): Set<number> {
  const cut = new Set<number>()
  if (view.pitch < 0) return cut
  const h = heightOf(block)
  const n = block.size
  // The eye, in the plot's cells.
  const way = towardEye(view.sector * SECTOR)
  const out = STEP ** view.far * Math.cos(PITCHES[view.pitch])
  const mid = (n - 1) / 2
  const eye = { x: mid + way.x * out, y: h - 0.5 - LOOKS_AT + STEP ** view.far * Math.sin(PITCHES[view.pitch]), z: mid + way.z * out }
  // Only the lowest cube dug of each column matters: a higher one's wedge is
  // over it, and shorter.
  const lowest = new Map<number, number>()
  for (const k of dug) {
    const { x, y, z } = unkey(block, k)
    const c = x * n + z
    lowest.set(c, Math.min(lowest.get(c) ?? Infinity, y))
  }
  for (const [c, floor] of lowest) {
    const cx = Math.floor(c / n)
    const cz = c % n
    const long = Math.max(1e-6, Math.hypot(eye.x - cx, eye.z - cz))
    const e = { x: (eye.x - cx) / long, z: (eye.z - cz) / long }
    // A little lower than the line to the eye, for the distance's step.
    const slope = ((eye.y - floor) / long) * 0.9
    // How far out that line, from the cube's middle, is still in the ground.
    const far = slope > 0 ? (h - 0.5 - floor) / slope + 0.8 : Infinity
    for (let x = 0; x < n; x++) {
      for (let z = 0; z < n; z++) {
        const dx = x - cx
        const dz = z - cz
        const along = dx * e.x + dz * e.z
        const aside = Math.abs(dx * e.z - dz * e.x)
        // The cube's own column too: a pit dug sideways has ground over it.
        const own = dx === 0 && dz === 0
        if (!own && (along < 0.2 || along > far || aside > HALF + SPREAD * along)) continue
        for (let y = floor; y < h; y++) cut.add(key(block, x, y, z))
      }
    }
  }
  return cut
}

/**
 * Is a face of the plot one the player has seen: the plot's top, or one that
 * looks into a cube that has been dug? Only these say what they are of. Any
 * other the survey shows is a section. A found cache's own cubes are not
 * dug, and `hunt.ts`'s `View` does not count the ground behind it as seen.
 */
export function faceSeen(block: Block, face: number, dug: ReadonlySet<number>): boolean {
  const side = sideOfFace(face)
  const p = unkey(block, cellOfFace(face))
  const at = [p.x, p.y, p.z]
  at[axisOfSide(side)] += signOfSide(side)
  const [x, y, z] = at
  if (y >= heightOf(block)) return true
  if (x < 0 || y < 0 || z < 0 || x >= block.size || z >= block.size) return false
  return dug.has(key(block, x, y, z))
}

