// What the ball is rolling on, and what it kicks up there: Minigolf's grass
// clippings, as rules.
//
// Pure — no three.js — so `underfoot_test.ts` can hold them: a ball rolling on
// turf kicks clippings and a ball on ice, snow or sand does not, a ball in the
// air or down the cup kicks nothing, and the clippings are a colour that shows
// on the turf they come from. `clippings.ts` draws them.
//
// The ball's contact is worked out from where it is, against the hole's boxes,
// rather than read from the physics: the clippings are decoration and must not
// reach into the simulation `course_test.ts` and the solver depend on.
import { BALL_RADIUS, CUP_RADIUS, groundOf } from './physics'
import type { Ground, Hole } from './holes'
import type { Terrain } from './terrain'

/** The green a ball is resting on, and which way its surface faces. */
export interface Underfoot {
  ground: Ground
  /** The surface's normal, in world space. Up on the flat; leaning on a ramp. */
  normal: { x: number; y: number; z: number }
  /** How far the ball's centre is from resting on it: 0 is touching. */
  gap: number
}

/**
 * How far off touching still counts as rolling on a green: a little above,
 * for the step between two physics substeps, and more below, where cannon
 * lets a ball sink into a contact before it pushes it out. A ball hopping
 * off a seam is in the air and kicks nothing.
 */
const ABOVE = 0.012
const BELOW = 0.05
/** And how far past a green's edge, so a seam between two is not a gap. */
const EDGE = 0.02

/**
 * The green under a ball centred at `x, y, z`, or null when it is touching
 * none: in the air, against a rail, or over the cup.
 */
export function underfoot(hole: Hole, x: number, y: number, z: number): Underfoot | null {
  // Over the cup the green is not there: the ball is dropping, or riding the
  // rim, and the rim is not grass.
  if (Math.hypot(x - hole.cup.x, z - hole.cup.z) < CUP_RADIUS) return null
  let best: Underfoot | null = null
  for (const box of hole.boxes) {
    if (box.surface !== 'green') continue
    const a = box.tiltX ?? 0
    const b = box.tiltZ ?? 0
    // Into the box's own frame. Its rotation is three's Euler XYZ with no
    // turn about y, R = Rx(a)·Rz(b), so the inverse is Rz(b)ᵀ·Rx(a)ᵀ.
    const dx = x - box.x
    const dy = y - box.y
    const dz = z - box.z
    const ca = Math.cos(a)
    const sa = Math.sin(a)
    const cb = Math.cos(b)
    const sb = Math.sin(b)
    const y1 = ca * dy + sa * dz
    const lz = -sa * dy + ca * dz
    const lx = cb * dx + sb * y1
    const ly = -sb * dx + cb * y1
    if (Math.abs(lx) > box.w / 2 + EDGE || Math.abs(lz) > box.d / 2 + EDGE) continue
    const gap = ly - box.h / 2 - BALL_RADIUS
    if (gap > ABOVE || gap < -BELOW) continue
    if (best && Math.abs(best.gap) <= Math.abs(gap)) continue
    // R·(0, 1, 0): the box's top, turned into the world.
    best = { ground: groundOf(box), normal: { x: -sb, y: ca * cb, z: sa * cb }, gap }
  }
  return best
}

/** Below this speed the ball is creeping, and kicks nothing up. */
export const KICK_SPEED = 0.8

/**
 * How many clippings a second the ball kicks up from a ground at a speed.
 * Only turf has grass to cut: ice, snow and sand are left alone.
 */
export function clippingRate(ground: Ground, speed: number): number {
  if (ground !== 'turf' || speed < KICK_SPEED) return 0
  return Math.min(70, 12 * speed)
}

type RGB = readonly [number, number, number]

/** `rgba(r, g, b, a)` to its colour, alpha dropped. */
function parseRgba(s: string): RGB {
  const m = s.match(/(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/)
  if (!m) throw new Error(`not an rgba colour: ${s}`)
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

const toHex = ([r, g, b]: RGB) => (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b)

/**
 * The colours of cut grass on a course: the turf's own blade tips as
 * `grass.ts` paints them, one paler and one a step toward the blades' mids.
 * Fresh clippings are the blades' paler ends turned over, so they show as
 * flecks on the mown stripes. A mid is the Parkland's light stripe again, and
 * half way to it was too near the turf to see (`underfoot_test.ts`).
 */
export function clippingColours(t: Terrain): number[] {
  const tip = parseRgba(t.turf.blades.tip[0])
  const mid = parseRgba(t.turf.blades.mid[0])
  const pale: RGB = [tip[0] + (255 - tip[0]) * 0.25, tip[1] + (255 - tip[1]) * 0.25, tip[2] + (255 - tip[2]) * 0.25]
  const deeper: RGB = [tip[0] + (mid[0] - tip[0]) * 0.2, tip[1] + (mid[1] - tip[1]) * 0.2, tip[2] + (mid[2] - tip[2]) * 0.2]
  return [toHex(tip), toHex(pale), toHex(deeper)]
}
