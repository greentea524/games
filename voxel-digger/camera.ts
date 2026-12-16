// The yard's camera (#215): behind the digger and above it, over its right
// shoulder, never in soil.
//
// The digger is seen from behind, so the camera stands back along the line
// it looks down. Three things move it in from there:
//
//   - Soil between the digger and where the camera would be. The camera
//     comes in along the line to the first place a box round it would touch
//     soil, so its near plane is never cut into the ground (`head.ts` made
//     the same rule for the eye).
//   - A pit. In a pit that line meets the pit's wall at once, and the camera
//     would sit against the digger's back. A pit is open to the sky, so the
//     camera rises instead: it looks down more steeply until the line is
//     clear for `PIT_CLEAR`, and looks down into the pit from over its rim.
//   - The digger's own size: ducked in a crawlway its head is lower, and the
//     point the camera follows comes down with it.
//
// The follow point is the digger's shoulder, not its head, so the digger is
// drawn to the left of the middle and what it is about to dig is not hidden
// behind it. Over the right shoulder because the spade is held in the right.
//
// Pure: positions are in the plot's cells, a cube to a unit, cell `c` from
// `c − 0.5` to `c + 0.5`, as `walk.ts` has them. `camera_test.ts` holds the
// camera out of soil along walked rounds, with a camera held at its full
// distance as the control.
import { forwardOf, rightOf, type Vec3 } from './head'

/** Is a cell soil (or anything else the camera must not enter)? */
export type Solid = (x: number, y: number, z: number) => boolean

/** How far behind its follow point the camera stands when nothing is in the way, in cubes. */
export const BOOM = 4.4
/** How far right of the digger's middle the camera follows, in cubes. */
export const SHOULDER = 0.42
/** The follow point's height over the feet, standing; ducked it is lowered to fit. */
export const LIFT = 1.5
/** How far the follow point stays under a ceiling, in cubes. */
export const HEADROOM = 0.25
/**
 * Half the side of the box round the camera that must be clear of soil. The
 * near plane's corners are 0.07 from the camera at 0.05 and a 55° field, at
 * any screen shape the game is played on; three times that, for a spring that
 * lags a frame behind.
 */
export const MARGIN = 0.22
/** In a pit, the camera looks down more steeply until this much of the line behind is clear. */
export const PIT_CLEAR = 2.8
/**
 * The steepest the camera looks down, radians: all but straight. A shaft one
 * cube wide has room for a camera only over it, and at the old −1.42 the line
 * back left the shaft through its wall a cube up, and the camera sat in the
 * digger's hat. The camera's turn is set from the digger's yaw and not from
 * its line, so nothing is lost looking straight down.
 */
export const STEEPEST = -1.565
/** The camera's pitch is the digger's, held between these. */
export const PITCH_LOW = -1.35
export const PITCH_HIGH = 0.45
/** The step a line is walked in, in cubes: well under `MARGIN`, so a wall is not stepped over. */
const STEP = 0.04

/** Is a box `margin` on a side of a point clear of every solid cell? */
export function clearAt(solid: Solid, p: Vec3, margin = MARGIN): boolean {
  const x0 = Math.round(p.x - margin)
  const x1 = Math.round(p.x + margin)
  const y0 = Math.round(p.y - margin)
  const y1 = Math.round(p.y + margin)
  const z0 = Math.round(p.z - margin)
  const z1 = Math.round(p.z + margin)
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) if (solid(x, y, z)) return false
    }
  }
  return true
}

/**
 * How far along a line from `from` the box stays clear, up to `max`. The
 * line is walked in steps of `STEP`, so a wall thinner than that between two
 * steps is never stepped over: a cell is a cube.
 */
export function clearLength(solid: Solid, from: Vec3, dir: Vec3, max: number, margin = MARGIN): number {
  if (!clearAt(solid, from, margin)) return 0
  let last = 0
  for (let t = STEP; t <= max + 1e-9; t += STEP) {
    const p = { x: from.x + dir.x * t, y: from.y + dir.y * t, z: from.z + dir.z * t }
    if (!clearAt(solid, p, margin)) return last
    last = t
  }
  return max
}

/**
 * The point the camera follows: up from the middle of the body to `LIFT`
 * over the feet, and out to the right shoulder, each leg of that stopped
 * short of soil. `height` is the body's, standing or ducked.
 */
export function followPoint(solid: Solid, feet: Vec3, height: number, yaw: number): Vec3 {
  const middle = { x: feet.x, y: feet.y + height / 2, z: feet.z }
  const want = Math.max(0, Math.min(LIFT, height + 0.2) - height / 2)
  const up = Math.min(want, clearLength(solid, middle, { x: 0, y: 1, z: 0 }, want + HEADROOM, MARGIN) - HEADROOM)
  const lifted = { x: middle.x, y: middle.y + Math.max(0, up), z: middle.z }
  const right = rightOf(yaw)
  const out = Math.max(0, clearLength(solid, lifted, right, SHOULDER, MARGIN))
  return { x: lifted.x + right.x * out, y: lifted.y, z: lifted.z + right.z * out }
}

/** The line from the follow point back to the camera, for a pitch: the way the camera looks, reversed. */
export const backOf = (yaw: number, pitch: number): Vec3 => {
  const f = forwardOf(yaw, pitch)
  return { x: -f.x, y: -f.y, z: -f.z }
}

/**
 * The pitch the camera looks down at from a follow point: the digger's own,
 * unless it is in a pit and the line back is not clear for `PIT_CLEAR`. Then
 * the shallowest steeper pitch whose line is, or failing all of them, the
 * one whose line is longest.
 */
export function pitchFor(
  solid: Solid,
  follow: Vec3,
  yaw: number,
  pitch: number,
  inPit: boolean,
  steepest = STEEPEST,
): number {
  const own = Math.max(PITCH_LOW, Math.min(PITCH_HIGH, pitch))
  if (!inPit) return own
  if (clearLength(solid, follow, backOf(yaw, own), PIT_CLEAR) >= PIT_CLEAR) return own
  let best = own
  let longest = -1
  const tries: number[] = []
  for (let p = own - 0.06; p > steepest; p -= 0.06) tries.push(p)
  tries.push(steepest)
  for (const p of tries) {
    const len = clearLength(solid, follow, backOf(yaw, p), PIT_CLEAR)
    if (len >= PIT_CLEAR) return p
    if (len > longest) {
      longest = len
      best = p
    }
  }
  return best
}

/** One value and its speed, on a spring. */
export interface Spring {
  value: number
  speed: number
}

/**
 * Moves a critically damped spring toward `target` over `dt`, solved exactly
 * in substeps of at most 1/120 s, with the target moved across them in a
 * straight line from where it was last frame. Solving a whole frame as if
 * the target stood still lagged less than half as far at 12 frames a second
 * as at 120 (Tube Runner, #154).
 */
export function springTo(s: Spring, from: number, target: number, omega: number, dt: number): void {
  if (dt <= 0) return
  const n = Math.max(1, Math.ceil(dt * 120))
  const h = dt / n
  const e = Math.exp(-omega * h)
  for (let i = 1; i <= n; i++) {
    const goal = from + ((target - from) * i) / n
    const d = s.value - goal
    const k = (s.speed + omega * d) * h
    s.speed = (s.speed - omega * k) * e
    s.value = goal + (d + k) * e
  }
}
