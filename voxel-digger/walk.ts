// Deep Signal's miner, walking (#211): how the descend view is to move.
//
// The miner is a box 0.6 cubes wide and 1.7 tall that walks, jumps, climbs
// and crawls. It replaces the flying drill head of `fly.ts`; the design is
// "The miner" in `voxel-digger/DESIGN.md`. This file is the movement alone,
// with no three, so `walk_test.ts` runs it under tsx.
//
// Positions are in cube coordinates, as in `head.ts`: a cell's centre is its
// own x, y and z, so cell i spans i − 0.5 to i + 0.5. The miner's position is
// the middle of its feet.
//
// The world round the block: the block stands on four thin stilts at its
// corners, `UNDER` cubes over a floor of ground, inside walls `SHELL` cubes
// out from it, under a ceiling as far above. The ground, the walls and the
// ceiling are whole cells, so the same grid holds everything but the stilts.
import { MAX_PITCH, SHELL, forwardOf, rightOf, type Space } from './fly'
import type { HeadPose, Vec3 } from './head'

/** Half the body's width, in cubes. Narrower than a cube, so it passes a hole one cube wide. */
export const HALF_WIDTH = 0.3
/** The body's height standing, in cubes: under two cubes, so it walks under the block. */
export const STAND_HEIGHT = 1.7
/** The body's height ducking: under one cube, so it crawls through a gap one cube high. */
export const DUCK_HEIGHT = 0.9
/** The eye's height above the feet, standing and ducking. */
export const STAND_EYE = 1.5
export const DUCK_EYE = 0.75

/** Walking speed, in cubes a second, and the slower speed ducking. */
export const WALK_SPEED = 4.3
export const DUCK_SPEED = 2.2
/** How fast the miner climbs, in cubes a second: a wall as tall as the block takes six seconds. */
export const CLIMB_SPEED = 2.2

/** Gravity, in cubes a second per second. */
export const GRAVITY = 28
/** The fastest the miner falls, in cubes a second. */
export const MAX_FALL = 24
/** How high a jump lifts the feet, in cubes: enough to clear one cube. */
export const JUMP_HEIGHT = 1.25

/**
 * The length of one step of the simulation, in seconds. However long a frame
 * is, the miner moves by whole steps of this length, so a jump follows the
 * same path at 12 frames a second as at 240.
 */
export const STEP = 1 / 120

/**
 * How quickly the walking speed follows the stick: the time constant of an
 * ease, in seconds, on the ground and in the air.
 */
export const EASE_GROUND = 0.05
export const EASE_AIR = 0.3

/**
 * How long after leaving the ground a jump still works, in seconds: a jump
 * pressed a moment after walking off an edge is not lost.
 */
export const COYOTE = 0.1

/**
 * How squarely the miner must push into rock to climb it: the cosine of the
 * widest angle between the push and the wall's normal. A push at a glancing
 * angle slides along the wall instead.
 */
export const CLIMB_COS = Math.cos((40 * Math.PI) / 180)

/** Open cubes between the ground and the block's underside. */
export const UNDER = 2

/** Half the width of a stilt, in cubes. A stilt stands on each of the block's four vertical edges. */
export const STILT_HALF = 0.15

/**
 * The speed of a jump. Each step adds gravity's pull before it moves, which
 * takes half a step's fall off the height, so the speed is that much more
 * than the height alone would ask.
 */
export const JUMP_SPEED = Math.sqrt(2 * GRAVITY * JUMP_HEIGHT) + (GRAVITY * STEP) / 2

/** What counts as touching rather than overlapping, in cubes. */
const EPS = 1e-6

/** The miner as it moves. */
export interface Miner {
  /** The middle of the feet. */
  x: number
  y: number
  z: number
  /** Where the feet were at the start of the last step, for drawing between steps. */
  px: number
  py: number
  pz: number
  /** Turned about the vertical, radians. 0 looks along −z. */
  yaw: number
  /** Up and down, radians, held short of straight. */
  pitch: number
  vx: number
  vy: number
  vz: number
  ducked: boolean
  /** Standing on something at the end of the last step. */
  grounded: boolean
  /** Pushing into rock and going up it in the last step. */
  climbing: boolean
  /** Seconds since last on the ground. */
  aloft: number
  /** Time not yet stepped, in seconds: always less than one step. */
  acc: number
}

/** What the player asks this frame. */
export interface WalkInput {
  /** Forward along the level line of sight, from −1 to 1. */
  forward: number
  /** To the right, from −1 to 1. */
  strafe: number
  /** Jump: held, it jumps again on landing. */
  jump: boolean
}

export interface WalkOptions {
  /**
   * The length of a step. `'frame'` steps once a frame by the frame's own
   * length: the control for frame rates.
   */
  step?: number | 'frame'
  /**
   * Whether a move stops at what it meets. Off, a move is made whole and the
   * body is then pushed out of what it overlaps the shortest way: the control
   * for passing through a cube.
   */
  sweep?: boolean
  /** Whether pushing into rock climbs it. Off is the control for getting out of a shaft. */
  climb?: boolean
  /** Whether the miner ducks into a gap too low to stand in. Off is the control for crawling. */
  duck?: boolean
}

export interface WalkStep {
  steps: number
}

/** A box: its least corner and its greatest. */
export interface Box {
  min: [number, number, number]
  max: [number, number, number]
}

export function createMiner(at: { x: number; y: number; z: number; yaw?: number; pitch?: number }): Miner {
  return {
    x: at.x,
    y: at.y,
    z: at.z,
    px: at.x,
    py: at.y,
    pz: at.z,
    yaw: at.yaw ?? 0,
    pitch: clampPitch(at.pitch ?? 0),
    vx: 0,
    vy: 0,
    vz: 0,
    ducked: false,
    grounded: false,
    climbing: false,
    aloft: 0,
    acc: 0,
  }
}

const clampPitch = (pitch: number) => Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch))

/** Turns the miner's head: yaw about the vertical, pitch up and down. */
export function lookMiner(m: Miner, dYaw: number, dPitch: number): void {
  m.yaw += dYaw
  m.pitch = clampPitch(m.pitch + dPitch)
}

export const heightOf = (m: Miner): number => (m.ducked ? DUCK_HEIGHT : STAND_HEIGHT)

/**
 * Where the eye is and which way it looks, for the camera. `blend` draws the
 * miner between its last two steps, by how far the time not yet stepped has
 * come, so a frame rate that is not a whole number of steps does not judder.
 */
export function eyeOf(m: Miner, blend = false): HeadPose {
  const t = blend ? m.acc / STEP : 1
  const eye = m.ducked ? DUCK_EYE : STAND_EYE
  return {
    x: m.px + (m.x - m.px) * t,
    y: m.py + (m.y - m.py) * t + eye,
    z: m.pz + (m.z - m.pz) * t,
    yaw: m.yaw,
    pitch: m.pitch,
  }
}

/** The line of sight from the eye. */
export const sightOf = (m: Miner): Vec3 => forwardOf(m.yaw, m.pitch)

// --- the world ----------------------------------------------------------------

/** The outermost cells the miner may be in, on each axis, for a block of `size`. */
export function bounds(size: number): { lo: [number, number, number]; hi: [number, number, number] } {
  return {
    lo: [-SHELL, -UNDER, -SHELL],
    hi: [size - 1 + SHELL, size - 1 + SHELL, size - 1 + SHELL],
  }
}

/**
 * Is this cell solid: rock in the block, or the ground, a wall or the ceiling
 * outside it? Everything but the stilts.
 */
export function cellSolid(space: Space, x: number, y: number, z: number): boolean {
  const n = space.size
  if (x >= 0 && y >= 0 && z >= 0 && x < n && y < n && z < n) return space.solid(x, y, z)
  const { lo, hi } = bounds(n)
  return x < lo[0] || y < lo[1] || z < lo[2] || x > hi[0] || y > hi[1] || z > hi[2]
}

/** The four stilts, on the block's vertical edges from the ground to its underside. */
export function stiltsOf(size: number): Box[] {
  const ends = [-0.5, size - 0.5]
  const boxes: Box[] = []
  for (const x of ends) {
    for (const z of ends) {
      boxes.push({ min: [x - STILT_HALF, -UNDER - 0.5, z - STILT_HALF], max: [x + STILT_HALF, -0.5, z + STILT_HALF] })
    }
  }
  return boxes
}

const stiltCache = new Map<number, Box[]>()
const stilts = (size: number) => {
  let s = stiltCache.get(size)
  if (!s) stiltCache.set(size, (s = stiltsOf(size)))
  return s
}

/** The body's box, at a height. */
export function bodyOf(m: Pick<Miner, 'x' | 'y' | 'z'>, height: number): Box {
  return {
    min: [m.x - HALF_WIDTH, m.y, m.z - HALF_WIDTH],
    max: [m.x + HALF_WIDTH, m.y + height, m.z + HALF_WIDTH],
  }
}

/** The cells whose span overlaps the open interval from `a` to `b`. */
const cellRange = (a: number, b: number): [number, number] => [Math.floor(a - 0.5) + 1, Math.ceil(b + 0.5) - 1]

/** Does the box overlap anything solid? Touching is not overlapping. */
export function overlaps(box: Box, space: Space): boolean {
  const [x0, x1] = cellRange(box.min[0] + EPS, box.max[0] - EPS)
  const [y0, y1] = cellRange(box.min[1] + EPS, box.max[1] - EPS)
  const [z0, z1] = cellRange(box.min[2] + EPS, box.max[2] - EPS)
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) if (cellSolid(space, x, y, z)) return true
    }
  }
  return stilts(space.size).some((s) => [0, 1, 2].every((k) => s.min[k] < box.max[k] - EPS && s.max[k] > box.min[k] + EPS))
}

/**
 * How far the box can move along an axis, up to `d`, before it meets
 * something solid. It stops touching what it meets. Every cell the move
 * would sweep through is looked at, so a move of any length stops at the
 * first face, which is what keeps a fall from passing through a floor.
 */
function sweep(box: Box, axis: number, d: number, space: Space): number {
  if (d === 0) return 0
  const o = [0, 1, 2].filter((k) => k !== axis)
  const ranges = o.map((k) => cellRange(box.min[k] + EPS, box.max[k] - EPS))
  let allowed = d
  if (d > 0) {
    const front = box.max[axis]
    const lo = Math.ceil(front - EPS + 0.5)
    const hi = Math.ceil(front + d + 0.5) - 1
    for (let i = lo; i <= hi; i++) {
      const face = i - 0.5
      if (face - front >= allowed) break
      if (layerSolid(space, axis, i, o, ranges)) {
        allowed = Math.max(0, face - front)
        break
      }
    }
  } else {
    const front = box.min[axis]
    const hi = Math.floor(front + EPS - 0.5)
    const lo = Math.floor(front + d - 0.5) + 1
    for (let i = hi; i >= lo; i--) {
      const face = i + 0.5
      if (face - front <= allowed) break
      if (layerSolid(space, axis, i, o, ranges)) {
        allowed = Math.min(0, face - front)
        break
      }
    }
  }
  for (const s of stilts(space.size)) {
    if (!o.every((k) => s.min[k] < box.max[k] - EPS && s.max[k] > box.min[k] + EPS)) continue
    if (d > 0 && s.min[axis] >= box.max[axis] - EPS) allowed = Math.min(allowed, Math.max(0, s.min[axis] - box.max[axis]))
    if (d < 0 && s.max[axis] <= box.min[axis] + EPS) allowed = Math.max(allowed, Math.min(0, s.max[axis] - box.min[axis]))
  }
  return allowed
}

/** Is any cell solid in layer `i` along `axis`, within the ranges on the other two? */
function layerSolid(space: Space, axis: number, i: number, o: number[], ranges: [number, number][]): boolean {
  const c = [0, 0, 0]
  c[axis] = i
  for (let a = ranges[0][0]; a <= ranges[0][1]; a++) {
    c[o[0]] = a
    for (let b = ranges[1][0]; b <= ranges[1][1]; b++) {
      c[o[1]] = b
      if (cellSolid(space, c[0], c[1], c[2])) return true
    }
  }
  return false
}

/**
 * The control's move: made whole, then pushed out of whatever it overlaps
 * along the same axis, the shorter way. A move that ends past the middle of
 * a cube comes out of its far side. It knows nothing of the stilts.
 */
function teleport(box: Box, axis: number, d: number, space: Space): number {
  const moved: Box = { min: [...box.min], max: [...box.max] }
  moved.min[axis] += d
  moved.max[axis] += d
  const o = [0, 1, 2].filter((k) => k !== axis)
  const ranges = o.map((k) => cellRange(moved.min[k] + EPS, moved.max[k] - EPS))
  const [a0, a1] = cellRange(moved.min[axis] + EPS, moved.max[axis] - EPS)
  let low = Infinity
  let high = -Infinity
  for (let i = a0; i <= a1; i++) {
    if (!layerSolid(space, axis, i, o, ranges)) continue
    low = Math.min(low, i - 0.5)
    high = Math.max(high, i + 0.5)
  }
  if (low === Infinity) return d
  const back = low - moved.max[axis]
  const on = high - moved.min[axis]
  return d + (Math.abs(back) <= Math.abs(on) ? back : on)
}

// --- moving -------------------------------------------------------------------

/**
 * Moves the miner through a frame of `dt` seconds: as many whole steps of
 * `STEP` as the frame and what was left over from the last one make. The
 * input holds for the whole frame.
 */
export function walk(m: Miner, input: WalkInput, dt: number, space: Space, options: WalkOptions = {}): WalkStep {
  if (!(dt > 0)) return { steps: 0 }
  if (options.step === 'frame') {
    m.px = m.x
    m.py = m.y
    m.pz = m.z
    stepOnce(m, input, dt, space, options)
    return { steps: 1 }
  }
  const h = options.step ?? STEP
  m.acc += dt
  let steps = 0
  // A hair of tolerance, so that twelve frames of a twelfth of a second make
  // exactly the steps one second does, whatever the rounding.
  while (m.acc >= h - 1e-9) {
    m.px = m.x
    m.py = m.y
    m.pz = m.z
    stepOnce(m, input, h, space, options)
    m.acc -= h
    steps++
  }
  if (m.acc < 0) m.acc = 0
  return { steps }
}

/** One step of `h` seconds. */
function stepOnce(m: Miner, input: WalkInput, h: number, space: Space, options: WalkOptions): void {
  const useSweep = options.sweep !== false
  const move = (box: Box, axis: number, d: number) => (useSweep ? sweep(box, axis, d, space) : teleport(box, axis, d, space))

  // Stand up wherever there is room to.
  if (m.ducked && !overlaps(bodyOf(m, STAND_HEIGHT), space)) m.ducked = false

  // What the stick asks for, level, no faster on a diagonal.
  const fw = forwardOf(m.yaw, 0)
  const rt = rightOf(m.yaw)
  const ask = Math.hypot(input.forward, input.strafe)
  const scale = ask > 1 ? 1 / ask : 1
  const wx = (fw.x * input.forward + rt.x * input.strafe) * scale
  const wz = (fw.z * input.forward + rt.z * input.strafe) * scale
  const wish = Math.hypot(wx, wz)
  const speed = m.ducked ? DUCK_SPEED : WALK_SPEED
  const k = 1 - Math.exp(-h / (m.grounded ? EASE_GROUND : EASE_AIR))
  m.vx += (wx * speed - m.vx) * k
  m.vz += (wz * speed - m.vz) * k

  // Across, an axis at a time. A move stopped short by rock it was pushed
  // squarely into is a climb.
  let pushing = false
  for (const axis of [0, 2]) {
    const v = axis === 0 ? m.vx : m.vz
    const d = v * h
    if (d === 0) continue
    let got = move(bodyOf(m, heightOf(m)), axis, d)
    if (Math.abs(got) < Math.abs(d) - 1e-12 && !m.ducked && m.grounded && options.duck !== false) {
      // Too low to walk into standing: duck into it, if ducking goes further.
      // Only from the ground: in the air a jump at a wall would tuck under
      // any overhang in it instead of catching the wall.
      const low = move(bodyOf(m, DUCK_HEIGHT), axis, d)
      if (Math.abs(low) > Math.abs(got) + 1e-6) {
        m.ducked = true
        got = low
      }
    }
    if (axis === 0) m.x += got
    else m.z += got
    if (Math.abs(got) < Math.abs(d) - 1e-12) {
      if (axis === 0) m.vx = 0
      else m.vz = 0
      const into = (axis === 0 ? wx : wz) * Math.sign(d)
      if (wish > 0.3 && into >= CLIMB_COS * wish) pushing = true
    }
  }

  // Up and down.
  m.climbing = pushing && options.climb !== false
  if (m.climbing) {
    m.vy = CLIMB_SPEED
  } else {
    if (input.jump && m.aloft <= COYOTE && m.vy <= 0) {
      m.vy = JUMP_SPEED
      // Spent: no second jump until the ground is met again.
      m.aloft = Infinity
    }
    m.vy = Math.max(m.vy - GRAVITY * h, -MAX_FALL)
  }
  const dy = m.vy * h
  const got = move(bodyOf(m, heightOf(m)), 1, dy)
  m.y += got
  const stopped = Math.abs(got) < Math.abs(dy) - 1e-12
  if (stopped) m.vy = 0
  m.grounded = stopped && dy < 0
  m.aloft = m.grounded ? 0 : m.aloft + h
}
