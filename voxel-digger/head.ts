// Deep Signal's first-person view (#206 to #212): what can be worked out
// about the view from inside the block without a renderer.
//
// The survey, the block seen from outside, is where the puzzle is solved.
// The descend view is the same round from the eye of a miner who walks and
// climbs through the holes (`walk.ts`, #211 and #212); it was a drill head
// that flew until then. `voxel-digger/DESIGN.md` has the design. This file is
// the arithmetic the view rests on, and it imports nothing from three, so
// `head_test.ts` runs it under tsx.
//
// Positions here are in *cube coordinates*: a cell's centre is its own x, y
// and z, so cell (3, 12, 5) spans 2.5 to 3.5 across. `game.ts` turns them into
// the world's units, where the block is centred on the origin.

/** The head's field of view, in degrees, in the vertical. The survey's is 46. */
export const HEAD_FOV = 70

/**
 * The field of view through the digger's eyes, in degrees, in the vertical.
 * `HEAD_FOV` on a wide screen. On an upright phone that is a keyhole, 36
 * degrees across, so it is opened until 45 are, and no further than
 * `WIDEST_FOV`, where what is near the top and foot begins to stretch.
 */
export function eyeFov(aspect: number): number {
  const across = (2 * Math.atan(Math.tan((45 * Math.PI) / 360) / Math.max(aspect, 0.01)) * 180) / Math.PI
  return Math.max(HEAD_FOV, Math.min(WIDEST_FOV, across))
}
export const WIDEST_FOV = 84

/**
 * Nothing solid is ever nearer the eye than this, in cubes, which is what
 * lets the near plane sit inside it. It was the flying head's radius (#207).
 * The miner's eye is as far inside every side of its body (#212): half its
 * width each way, and this far under the top of its head standing or ducking.
 */
export const HEAD_RADIUS = 0.3

/**
 * The furthest the eye looks up or down: short of straight, where yaw and
 * pitch stop meaning different things. A face straight below is still met
 * within a hundredth of a cube of where the eye is aimed.
 */
export const MAX_PITCH = (89 * Math.PI) / 180

/**
 * The head camera's near plane, in cubes.
 *
 * A camera cuts away whatever is nearer than its near plane, and the plane's
 * corners are further from the eye than its middle. Pressed against a wall,
 * the eye is `HEAD_RADIUS` from it. If every point of the plane is within
 * that radius, the plane is inside the empty sphere round the eye, so it never
 * reaches into rock, and a wall is never cut open to show what is behind it.
 * `nearCornerDistance` measures it, and `head_test.ts` holds it at every
 * screen shape a player is likely to have.
 *
 * Small enough for an aspect of 8 at 70°, and no smaller: the depth buffer
 * spends its precision near the near plane.
 */
export const HEAD_NEAR = 0.05

/** The far plane. The block and the cavern round it are 17 cubes across. */
export const HEAD_FAR = 80

/**
 * How far the furthest point of the near plane is from the eye: one of its
 * corners. `aspect` is the screen's width over its height.
 */
export function nearCornerDistance(near: number, fovDegrees: number, aspect: number): number {
  const t = Math.tan((fovDegrees * Math.PI) / 360)
  return near * Math.sqrt(1 + t * t + t * aspect * (t * aspect))
}

/**
 * The headlamp: a point light carried with the head, in a warm white.
 *
 * It sits `behind` the eye, along the line of sight. A lamp at the eye put a
 * wall the head was pressed against at a fraction of a cube from it, and a
 * light that falls off with distance turns that into a white patch.
 * `decay` 1 falls off with distance; 2, the physical rate, left the end of a
 * twelve-cube tunnel black. `brightness` is a fraction of full, at one cube,
 * through `lambertIntensity` like every light on the stage (#133).
 */
export const LAMP = {
  colour: 0xffe2b8,
  brightness: 1.5,
  behind: 0.6,
  decay: 1,
  /** No reach limit: the fog ends what the lamp lights. */
  reach: 0,
} as const

/**
 * Fog in the background's colour, from `near` to `far` cubes, in descend
 * only. It closes the far end of a tunnel, which the lamp lights less and
 * less, and it is the outside's colour, so a tunnel's mouth fades into the
 * sky beyond it rather than into a different dark.
 */
export const FOG = { near: 3, far: 17 } as const

/**
 * How much of the outside light reaches a head this deep in the block.
 *
 * The block is lit by four lights that know nothing of rock, so inside it
 * they light a tunnel's walls as if it were open to the sky. Outside the
 * block, the outside's light is all there is, and it should look as it does
 * in the survey. So it is dimmed by how far inside the head is: all of it
 * outside or in a hole's mouth, down to `DEEP_SHARE` a couple of cubes in.
 */
export const DEEP_SHARE = 0.42
/** Over how many cubes inside the block the outside light goes down to `DEEP_SHARE`. */
export const DEEP_RAMP = 2

export interface Vec3 {
  x: number
  y: number
  z: number
}

/**
 * How deep inside a block of `size` cubes a point is: the distance to the
 * nearest of its faces, positive inside and negative outside.
 */
export function depthInside(p: Vec3, size: number): number {
  const lo = -0.5
  const hi = size - 0.5
  return Math.min(p.x - lo, hi - p.x, p.y - lo, hi - p.y, p.z - lo, hi - p.z)
}

/** The share of the outside light for a head at `p`: 1 outside, `DEEP_SHARE` deep inside. */
export function outsideShare(p: Vec3, size: number): number {
  const t = Math.min(1, Math.max(0, depthInside(p, size) / DEEP_RAMP))
  const eased = t * t * (3 - 2 * t)
  return 1 - (1 - DEEP_SHARE) * eased
}

/**
 * Is the straight line from `from` to the middle of the cell at `to` clear
 * of rock? `open` says whether the cell at x, y, z can be seen through.
 *
 * A walk through the grid (Amanatides and Woo), cell by cell along the line,
 * so a pin's test is a dozen steps rather than a ray against two thousand
 * cubes. Neither end's own cell is tested: the head's is open or outside the
 * block, and a pin is at the bottom of its hole.
 *
 * It steps one axis at a time, choosing only among axes not yet at the end.
 * That ends on the end cell in exactly as many steps as the cells are apart,
 * however the floating point falls. A line through a cube's edge passes one
 * of the two cubes beside it, the lower axis first.
 */
export function lineOfSight(open: (x: number, y: number, z: number) => boolean, from: Vec3, to: Vec3): boolean {
  // Shifted half a cube, so cell i spans [i, i + 1).
  const start = [from.x + 0.5, from.y + 0.5, from.z + 0.5]
  const end = [to.x + 0.5, to.y + 0.5, to.z + 0.5]
  const cell = start.map(Math.floor)
  const last = end.map(Math.floor)
  const step = [0, 0, 0]
  const tMax = [Infinity, Infinity, Infinity]
  const tDelta = [Infinity, Infinity, Infinity]
  for (let i = 0; i < 3; i++) {
    const d = end[i] - start[i]
    if (d === 0) continue
    step[i] = d > 0 ? 1 : -1
    tDelta[i] = 1 / Math.abs(d)
    const boundary = d > 0 ? cell[i] + 1 : cell[i]
    tMax[i] = Math.abs(boundary - start[i]) * tDelta[i]
  }
  const steps = Math.abs(last[0] - cell[0]) + Math.abs(last[1] - cell[1]) + Math.abs(last[2] - cell[2])
  for (let n = 0; n < steps; n++) {
    let axis = -1
    for (let i = 0; i < 3; i++) {
      if (cell[i] === last[i]) continue
      if (axis < 0 || tMax[i] < tMax[axis]) axis = i
    }
    cell[axis] += step[axis]
    tMax[axis] += tDelta[axis]
    if (n === steps - 1) break
    if (!open(cell[0], cell[1], cell[2])) return false
  }
  return true
}

/** Where the head is and which way it looks. */
export interface HeadPose extends Vec3 {
  /** Turned about the vertical, radians. 0 looks along −z, into the face at +z. */
  yaw: number
  /** Up and down, radians, positive up. */
  pitch: number
}

/**
 * The line of sight for a yaw and pitch, as the descend camera has it: Euler
 * order YXZ, yaw 0 looking along −z, pitch positive up.
 */
export function forwardOf(yaw: number, pitch: number): Vec3 {
  const c = Math.cos(pitch)
  return { x: -Math.sin(yaw) * c, y: Math.sin(pitch), z: -Math.cos(yaw) * c }
}

/** To the right of the line of sight, level whatever the pitch. */
export function rightOf(yaw: number): Vec3 {
  return { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) }
}
