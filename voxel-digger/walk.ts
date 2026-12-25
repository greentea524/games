// Deep Signal's miner, walking (#211, #212): how the descend view moves.
//
// The miner is a box 0.6 cubes wide and 1.7 tall that walks, jumps, climbs
// and crawls. It replaced the flying drill head of #207 in #212; the design
// is "The miner" in `voxel-digger/DESIGN.md`. This file is the movement and
// where descend puts the miner, with no three, so `walk_test.ts` runs it
// under tsx.
//
// Positions are in cube coordinates, as in `head.ts`: a cell's centre is its
// own x, y and z, so cell i spans i − 0.5 to i + 0.5. The miner's position is
// the middle of its feet.
//
// The world round the block: the block stands on four thin stilts at its
// corners, `UNDER` cubes over a floor of ground, inside a cavern whose walls
// are `SHELL` cubes out from it, under a ceiling as far above. The ground,
// the walls and the ceiling are whole cells, so the same grid holds
// everything but the stilts.
//
// Or, since #214, the yard: the plot sunk in a lawn that runs `YARD` cubes
// out on every side to a fence, with open air `SKY` cubes over it. The
// lawn is whole cells at the plot's level, so the digger walks off the plot
// onto it without a step, and there are no stilts. The spade's reach is here
// too, because it is the digger's: where it can stand, and what it can reach
// from there.
import { HEAD_RADIUS, MAX_PITCH, forwardOf, rightOf, type HeadPose, type Vec3 } from './head'

/** How many cubes out from the block the cavern's walls are, and its ceiling above it. */
export const SHELL = 2

/** The rock the miner moves among. */
export interface Space {
  /** The block's size, in cubes on a side, or the plot's across. */
  size: number
  /** The plot's depth in cubes, for the yard: `size` unless given. */
  height?: number
  /** The yard round a plot (#214), in place of the cavern round a block. */
  yard?: boolean
  /** Is this cell of the block rock, or a cache? Only ever asked of cells inside it. */
  solid(x: number, y: number, z: number): boolean
}

/** How far the yard's lawn runs out from the plot to the fence, in cubes (#214). */
export const YARD = 4
/** How high the yard's air reaches over the lawn before the world's edge: out of a jump's reach. */
export const SKY = 4

/**
 * What stands on the yard's lawn (#216), as whole cells solid to the digger:
 * a shed in one far corner and a tree's trunk in the other. A corner of the
 * lawn is the one part of it no digging is done from. Each reaches the sky,
 * as the fence does, because nothing in the yard is climbed but the ground.
 */
export const SHED = { lo: [-4, -4], hi: [-2, -2], high: 3 } as const
/** The trunk's cell, given how many cubes across the plot is. */
export const trunkOf = (size: number): { x: number; z: number } => ({ x: size + 1, z: -3 })

/** Which prop, if any, stands on this column of the lawn. */
export function propAt(size: number, x: number, z: number): 'shed' | 'tree' | null {
  if (x >= SHED.lo[0] && x <= SHED.hi[0] && z >= SHED.lo[1] && z <= SHED.hi[1]) return 'shed'
  const t = trunkOf(size)
  return x === t.x && z === t.z ? 'tree' : null
}

/** Half the body's width, in cubes. Narrower than a cube, so it passes a hole one cube wide. */
export const HALF_WIDTH = 0.3
/** The body's height standing, in cubes: under two cubes, so it walks under the block. */
export const STAND_HEIGHT = 1.7
/** The body's height ducking: under one cube, so it crawls through a gap one cube high. */
export const DUCK_HEIGHT = 0.9
/**
 * The eye's height above the feet, standing and ducking: `HEAD_RADIUS` under
 * the top of the head, as it is that far from each side, so nothing solid is
 * ever nearer the eye than that and the near plane is never in rock (#212).
 */
export const STAND_EYE = STAND_HEIGHT - HEAD_RADIUS
export const DUCK_EYE = DUCK_HEIGHT - HEAD_RADIUS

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
  /**
   * Holding on to rock beside it, where descend put it (#212): it does not
   * fall until it is asked to walk or jump, or the rock is drilled away.
   */
  clinging: boolean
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
  /** Whether a miner put clinging holds on. Off is the control for clinging (#212). */
  cling?: boolean
  /** Whether the yard's fence, shed and tree are climbed, as they were: the control for #216. */
  climbFence?: boolean
}

export interface WalkStep {
  steps: number
}

/** A box: its least corner and its greatest. */
export interface Box {
  min: [number, number, number]
  max: [number, number, number]
}

/** Where a miner is put: its feet, which way it looks, and how it stands. */
export interface Placing {
  x: number
  y: number
  z: number
  yaw?: number
  pitch?: number
  ducked?: boolean
  /** Holding on to rock beside it rather than standing (#212). */
  clinging?: boolean
}

/**
 * How far from the body's sides rock may be for a miner to cling to it, in
 * cubes. A miner in the middle of a cell is 0.2 from its sides.
 */
export const CLING_REACH = 0.25

export function createMiner(at: Placing): Miner {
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
    ducked: at.ducked ?? false,
    grounded: false,
    climbing: false,
    clinging: at.clinging ?? false,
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

/** The plot's depth in a space. */
const heightIn = (space: Space): number => space.height ?? space.size

/** The outermost cells the miner may be in, in the cavern or the yard. */
export function boundsOf(space: Space): { lo: [number, number, number]; hi: [number, number, number] } {
  if (!space.yard) return bounds(space.size)
  const n = space.size
  return { lo: [-YARD, 0, -YARD], hi: [n - 1 + YARD, heightIn(space) - 1 + SKY, n - 1 + YARD] }
}

/**
 * Is this cell solid: rock in the block, or the ground, a wall or the ceiling
 * outside it? Everything but the stilts. In the yard, the lawn round the
 * plot is solid up to the plot's top, and the air over it is open but for
 * the shed and the tree (#216).
 */
export function cellSolid(space: Space, x: number, y: number, z: number): boolean {
  const n = space.size
  const h = heightIn(space)
  if (x >= 0 && y >= 0 && z >= 0 && x < n && y < h && z < n) return space.solid(x, y, z)
  const { lo, hi } = boundsOf(space)
  if (x < lo[0] || y < lo[1] || z < lo[2] || x > hi[0] || y > hi[1] || z > hi[2]) return true
  return !!space.yard && (y < h || propAt(n, x, z) !== null)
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
/** The stilts a space has: the cavern's four, and none in the yard. */
const stilts = (space: Space): Box[] => {
  if (space.yard) return []
  let s = stiltCache.get(space.size)
  if (!s) stiltCache.set(space.size, (s = stiltsOf(space.size)))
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
  return stilts(space).some((s) => [0, 1, 2].every((k) => s.min[k] < box.max[k] - EPS && s.max[k] > box.min[k] + EPS))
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
  for (const s of stilts(space)) {
    if (!o.every((k) => s.min[k] < box.max[k] - EPS && s.max[k] > box.min[k] + EPS)) continue
    if (d > 0 && s.min[axis] >= box.max[axis] - EPS) allowed = Math.min(allowed, Math.max(0, s.min[axis] - box.max[axis]))
    if (d < 0 && s.max[axis] <= box.min[axis] + EPS) allowed = Math.max(allowed, Math.min(0, s.max[axis] - box.min[axis]))
  }
  return allowed
}

/** The four ways out of the body's sides, level: +x, −x, +z, −z. */
const SIDEWAYS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
]

/**
 * Which ways there is rock, or a stilt, within `CLING_REACH` straight out
 * from the body's sides. Not round a corner: a miner holds a wall, not the
 * edge of one.
 */
export function rockBeside(m: Pick<Miner, 'x' | 'y' | 'z' | 'ducked'>, space: Space): [number, number][] {
  const body = bodyOf(m, m.ducked ? DUCK_HEIGHT : STAND_HEIGHT)
  return SIDEWAYS.filter(([dx, dz]) => {
    const r = CLING_REACH
    return overlaps(
      {
        min: [body.min[0] + Math.min(0, dx * r), body.min[1], body.min[2] + Math.min(0, dz * r)],
        max: [body.max[0] + Math.max(0, dx * r), body.max[1], body.max[2] + Math.max(0, dz * r)],
      },
      space,
    )
  })
}

/** Is there rock within `CLING_REACH` straight out from any of the body's sides? */
export const besideRock = (m: Pick<Miner, 'x' | 'y' | 'z' | 'ducked'>, space: Space): boolean => rockBeside(m, space).length > 0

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

/** How near under a climber's feet a gap's floor must be for it to duck into the gap. */
const LEDGE = 0.1

/** Would a ducking body moved `d` along `axis` stand on something within `LEDGE` under it? */
function ledgeUnder(m: Miner, axis: number, d: number, space: Space): boolean {
  const moved = { x: m.x, y: m.y, z: m.z, ducked: true }
  if (axis === 0) moved.x += d
  else moved.z += d
  const drop = sweep(bodyOf(moved, DUCK_HEIGHT), 1, -LEDGE, space)
  return drop > -LEDGE + 1e-9
}

/** One step of `h` seconds. */
function stepOnce(m: Miner, input: WalkInput, h: number, space: Space, options: WalkOptions): void {
  const useSweep = options.sweep !== false
  const move = (box: Box, axis: number, d: number) => (useSweep ? sweep(box, axis, d, space) : teleport(box, axis, d, space))

  // Clinging, it holds on until asked to move, or until there is nothing
  // beside it to hold. Looking and drilling do not let go. Letting go, it
  // may jump off the rock as if from the ground.
  if (m.clinging) {
    const asked = input.forward !== 0 || input.strafe !== 0 || input.jump
    if (!asked && options.cling !== false && besideRock(m, space)) {
      m.vx = m.vy = m.vz = 0
      m.grounded = false
      m.climbing = false
      m.aloft = 0
      return
    }
    m.clinging = false
    m.aloft = 0
  }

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
    if (Math.abs(got) < Math.abs(d) - 1e-12 && !m.ducked && (m.grounded || m.climbing) && options.duck !== false) {
      // Too low to walk into standing: duck into it, if ducking goes further.
      // Only from the ground, or climbing with the gap's floor just under its
      // feet (#214): in the air a jump at a wall would tuck under any
      // overhang in it instead of catching the wall, but a climber reaching
      // a gap one cube high in the side of a shaft crawls into it.
      const low = move(bodyOf(m, DUCK_HEIGHT), axis, d)
      if (Math.abs(low) > Math.abs(got) + 1e-6 && (m.grounded || ledgeUnder(m, axis, low, space))) {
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

  // Up and down. In the yard only the ground is climbed: standing on the
  // lawn, what is pushed into is the fence, the shed or the tree, and the
  // digger went up them, the fence's height or no (#216).
  const climbs = !space.yard || options.climbFence || m.y < heightIn(space) - 0.5 - EPS
  m.climbing = pushing && climbs && options.climb !== false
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
  let got = move(bodyOf(m, heightOf(m)), 1, dy)
  if (m.climbing && !m.ducked && dy > 0 && got < dy - 1e-12 && options.duck !== false) {
    // Climbing into a ceiling: duck, if ducking climbs further (#214). A
    // digger in a hole under a gap one cube high, which is what digging out
    // the floor of a crawlway leaves, climbs up into the gap and crawls on;
    // standing, its head met the ceiling a fifth of a cube short of the
    // ledge, and it could never leave. Only while climbing, so a jump still
    // catches a wall rather than tucking under an overhang in it.
    const low = move(bodyOf(m, DUCK_HEIGHT), 1, dy)
    if (low > got + 1e-6) {
      m.ducked = true
      got = low
    }
  }
  m.y += got
  const stopped = Math.abs(got) < Math.abs(dy) - 1e-12
  if (stopped) m.vy = 0
  m.grounded = stopped && dy < 0
  m.aloft = m.grounded ? 0 : m.aloft + h
}

// --- where descend puts the miner (#212) ----------------------------------------

/** A face of a cube: the cube, and the way a drill in through that face goes. */
export interface Face {
  x: number
  y: number
  z: number
  axis: 0 | 1 | 2
  dir: 1 | -1
}

/** Can a miner stand in this cell: open, over something solid? */
export const canStand = (space: Space, x: number, y: number, z: number): boolean =>
  !cellSolid(space, x, y, z) && cellSolid(space, x, y - 1, z)

/** Can a miner cling in this cell: open, and beside rock, standing or ducking? */
export function canCling(space: Space, x: number, y: number, z: number): boolean {
  if (cellSolid(space, x, y, z)) return false
  return besideRock({ x, y: y - 0.5, z, ducked: cellSolid(space, x, y + 1, z) }, space)
}

/** The eye of a miner in the middle of a cell, ducking if there is no room to stand. */
export function eyeIn(space: Space, x: number, y: number, z: number): Vec3 {
  const low = cellSolid(space, x, y + 1, z)
  return { x, y: y - 0.5 + (low ? DUCK_EYE : STAND_EYE), z }
}

/** The middle of the face a drill goes in by. */
export function faceMiddle(face: Face): Vec3 {
  const at = [face.x, face.y, face.z]
  at[face.axis] -= face.dir * 0.5
  return { x: at[0], y: at[1], z: at[2] }
}

/**
 * The yaw and pitch that look from one point at another, the pitch held
 * short of straight. Straight up or down there is no yaw to look along, so
 * the one given is kept.
 */
export function aim(from: Vec3, to: Vec3, yaw: number): { yaw: number; pitch: number } {
  const dx = to.x - from.x
  const dz = to.z - from.z
  const level = Math.hypot(dx, dz)
  const pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, Math.atan2(to.y - from.y, level)))
  return { yaw: level > 1e-9 ? Math.atan2(-dx, -dz) : yaw, pitch }
}

/**
 * The first cube a line of sight meets in the block, and the face it goes in
 * by: a walk through the grid, cell to cell. Null if it leaves the cavern.
 */
export function sightLine(space: Space, from: Vec3, dir: Vec3): Face | null {
  const n = space.size
  const h = heightIn(space)
  const { lo, hi } = boundsOf(space)
  const cell = [Math.round(from.x), Math.round(from.y), Math.round(from.z)]
  const d = [dir.x, dir.y, dir.z]
  const p = [from.x + 0.5, from.y + 0.5, from.z + 0.5]
  const step = d.map((v) => (v > 0 ? 1 : v < 0 ? -1 : 0))
  const tDelta = d.map((v) => (v === 0 ? Infinity : 1 / Math.abs(v)))
  const tMax = d.map((v, i) => (v === 0 ? Infinity : (v > 0 ? cell[i] + 1 - p[i] : p[i] - cell[i]) / Math.abs(v)))
  // A line crosses at most one face per cell along each axis before it
  // leaves the world: a few more than that is enough.
  const span = hi[0] - lo[0] + hi[1] - lo[1] + hi[2] - lo[2] + 6
  for (let i = 0; i < span; i++) {
    const axis = (tMax[0] <= tMax[1] && tMax[0] <= tMax[2] ? 0 : tMax[1] <= tMax[2] ? 1 : 2) as 0 | 1 | 2
    cell[axis] += step[axis]
    tMax[axis] += tDelta[axis]
    if (cell.some((v, k) => v < lo[k] || v > hi[k])) return null
    const inPlot = cell[0] >= 0 && cell[0] < n && cell[1] >= 0 && cell[1] < h && cell[2] >= 0 && cell[2] < n
    if (inPlot && space.solid(cell[0], cell[1], cell[2])) {
      return { x: cell[0], y: cell[1], z: cell[2], axis, dir: step[axis] as 1 | -1 }
    }
    // The lawn round a plot stops a line too, but is not the plot's to dig.
    if (!inPlot && space.yard && cellSolid(space, cell[0], cell[1], cell[2])) return null
  }
  return null
}

const sameFace = (a: Face | null, b: Face) =>
  !!a && a.x === b.x && a.y === b.y && a.z === b.z && a.axis === b.axis && a.dir === b.dir

/**
 * Is the face first under the crosshair of an eye turned to its middle,
 * from here and from a tenth of a cube off it each way? The margin is so
 * that the renderer's ray, and a miner a hair off the middle, agree.
 */
export function seesFace(space: Space, eye: Vec3, face: Face): boolean {
  const middle = faceMiddle(face)
  for (const [dx, dz] of [
    [0, 0],
    [0.1, 0],
    [-0.1, 0],
    [0, 0.1],
    [0, -0.1],
  ]) {
    const from = { x: eye.x + dx, y: eye.y, z: eye.z + dz }
    const look = aim(from, middle, 0)
    if (!sameFace(sightLine(space, from, forwardOf(look.yaw, look.pitch)), face)) return false
  }
  return true
}

/**
 * Where an eye would see a face from best, in cubes out along its outward
 * side: about as far as the middle of the second cube out, which is where
 * #208's head went in, a little further so a face is not crowded.
 */
export const ENTRY_OUT = 1.75
/** What clinging costs against standing, in cubes of distance from the best place. */
export const CLING_COST = 0.25
/** What each cube nearer than one an eye is to the face costs: a face that near fills the screen. */
export const CROWD_COST = 2

/**
 * Where descend puts the miner (#212), looking at the face: in the middle
 * of a cell it can stand in or cling in, from which the face is first under
 * its crosshair, nearest by its eye to the place `ENTRY_OUT` out in front of
 * the face. Clinging costs a little more than standing, and an eye nearer
 * the face than a cube costs more. So a face on top is looked down on from
 * over it, one deep in a tunnel from the tunnel's floor, and one high on the
 * block's side from the cavern's wall across from it.
 *
 * With no face, on the middle of the top, or on whatever is under it once
 * that has been drilled, looking straight down; `yaw` is kept, so going in
 * keeps the survey's sense of which way is which. Null if no cell sees the
 * face, which the solver's faces never are (`walk_test.ts`).
 */
export function entryFor(face: Face | null, space: Space, yaw: number): Placing | null {
  const n = space.size
  const { lo, hi } = boundsOf(space)
  if (!face) {
    const mid = (n - 1) / 2
    let y = n
    while (y > lo[1] && !cellSolid(space, mid, y - 1, mid)) y--
    return { x: mid, y: y - 0.5, z: mid, yaw, pitch: -MAX_PITCH, ducked: cellSolid(space, mid, y + 1, mid) }
  }
  const middle = faceMiddle(face)
  const best = { ...middle }
  if (face.axis === 0) best.x -= face.dir * ENTRY_OUT
  else if (face.axis === 1) best.y -= face.dir * ENTRY_OUT
  else best.z -= face.dir * ENTRY_OUT
  const places: { x: number; y: number; z: number; eye: Vec3; ducked: boolean; clinging: boolean; cost: number }[] = []
  for (let x = lo[0]; x <= hi[0]; x++) {
    for (let y = lo[1]; y <= hi[1]; y++) {
      for (let z = lo[2]; z <= hi[2]; z++) {
        const standing = canStand(space, x, y, z)
        if (!standing && !canCling(space, x, y, z)) continue
        const ducked = cellSolid(space, x, y + 1, z)
        const eye = eyeIn(space, x, y, z)
        let at = { x, z }
        if (!standing) {
          // Pressed against the rock it holds, so that pushing into it
          // climbs at once: the rock most nearly behind it as it looks at
          // the face.
          const away = { x: eye.x - middle.x, z: eye.z - middle.z }
          const [dx, dz] = rockBeside({ x, y: y - 0.5, z, ducked }, space).reduce((a, b) =>
            b[0] * away.x + b[1] * away.z > a[0] * away.x + a[1] * away.z ? b : a,
          )
          const press = 0.5 - HALF_WIDTH
          at = { x: x + dx * press, z: z + dz * press }
          eye.x = at.x
          eye.z = at.z
        }
        const near = Math.hypot(eye.x - middle.x, eye.y - middle.y, eye.z - middle.z)
        const cost =
          Math.hypot(eye.x - best.x, eye.y - best.y, eye.z - best.z) +
          (standing ? 0 : CLING_COST) +
          Math.max(0, 1 - near) * CROWD_COST
        places.push({ x: at.x, y, z: at.z, eye, ducked, clinging: !standing, cost })
      }
    }
  }
  places.sort((a, b) => a.cost - b.cost)
  for (const p of places) {
    if (!seesFace(space, p.eye, face)) continue
    const look = aim(p.eye, middle, yaw)
    return { x: p.x, y: p.y - 0.5, z: p.z, ...look, ducked: p.ducked, clinging: p.clinging }
  }
  return null
}

// --- the spade's reach (#214) ----------------------------------------------------

/**
 * How far the spade reaches, from the middle of the digger's body to the
 * middle of the face it digs by. A digger standing in a cell reaches the cube
 * under its feet (0.85), the walls beside it at its feet and its head (0.61
 * and 0.82) and the top of the cube one ahead and one down (1.31), but not a
 * wall two over its head (1.72) nor the bottom of a hole one ahead (2.1): it
 * steps down into a hole to dig its floor.
 */
export const REACH = 1.5

/**
 * The margin a plan keeps inside `REACH`: a digger walked to a cell stands
 * within a tenth of a cube of its middle, not on it.
 */
export const REACH_MARGIN = 0.1

/** The middle of a body whose feet are at `feet`, standing or ducking. */
export const middleOf = (feet: Vec3, ducked: boolean): Vec3 => ({
  x: feet.x,
  y: feet.y + (ducked ? DUCK_HEIGHT : STAND_HEIGHT) / 2,
  z: feet.z,
})

/**
 * Can a spade held at `middle` dig this face: its middle within `reach`, and
 * the first rock that a line from `middle` to it meets?
 */
export function canReach(space: Space, middle: Vec3, face: Face, reach = REACH): boolean {
  const target = faceMiddle(face)
  const d = { x: target.x - middle.x, y: target.y - middle.y, z: target.z - middle.z }
  const len = Math.hypot(d.x, d.y, d.z)
  if (len > reach) return false
  if (len < 1e-9) return false
  return sameFace(sightLine(space, middle, { x: d.x / len, y: d.y / len, z: d.z / len }), face)
}

/**
 * Can a digger standing in this cell (its feet at the cell's floor, ducking
 * if there is no room to stand) dig this face? Planned with `REACH_MARGIN` in
 * hand, and from a tenth of a cube off the middle each way as well, as
 * `seesFace` is, so a digger walked there and standing a hair off still can.
 */
export function reachesFrom(space: Space, x: number, y: number, z: number, face: Face): boolean {
  const ducked = cellSolid(space, x, y + 1, z)
  for (const [dx, dz] of [
    [0, 0],
    [0.1, 0],
    [-0.1, 0],
    [0, 0.1],
    [0, -0.1],
  ]) {
    const middle = middleOf({ x: x + dx, y: y - 0.5, z: z + dz }, ducked)
    if (!canReach(space, middle, face, REACH - REACH_MARGIN)) return false
  }
  return true
}

/** The faces of a cell in the plot open to the air or to a cube dug out, as a dig goes in by them. */
export function openFacesOf(space: Space, x: number, y: number, z: number): Face[] {
  const out: Face[] = []
  const at = [x, y, z]
  for (const axis of [0, 1, 2] as const) {
    for (const step of [-1, 1] as const) {
      const n = [...at]
      n[axis] += step
      if (!cellSolid(space, n[0], n[1], n[2])) out.push({ x, y, z, axis, dir: (-step) as 1 | -1 })
    }
  }
  return out
}

/**
 * The cells a digger could stand in to dig this cell, by any of its open
 * faces: open, over something solid, and reaching the face from there. The
 * digger can get to any of them: every cube dug was dug beside one already
 * open, so all of it is joined to the air, and a digger falls into a pit and
 * climbs out of one. `walk_test.ts` walks there to prove it. It stops once
 * it has found `most` of them, for a caller who only asks if there is one.
 */
export function standsToDig(
  space: Space,
  x: number,
  y: number,
  z: number,
  most = Infinity,
): { cell: [number, number, number]; face: Face }[] {
  const faces = openFacesOf(space, x, y, z)
  const out: { cell: [number, number, number]; face: Face }[] = []
  if (faces.length === 0) return out
  // Only these cells can be near enough. A face's middle is within half a
  // cube of its cube's, and a body's middle is 0.35 over its cell's middle
  // standing, 0.05 under it ducking: within `REACH` that puts the cell no
  // more than one across and from two under to one over.
  for (let sx = x - 1; sx <= x + 1; sx++) {
    for (let sy = y - 2; sy <= y + 1; sy++) {
      for (let sz = z - 1; sz <= z + 1; sz++) {
        if (!canStand(space, sx, sy, sz)) continue
        for (const face of faces) {
          if (reachesFrom(space, sx, sy, sz, face)) {
            out.push({ cell: [sx, sy, sz], face })
            if (out.length >= most) return out
            break
          }
        }
      }
    }
  }
  return out
}
