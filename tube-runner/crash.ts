// How a crash looks (#259): the tumble for each thing hit, and the coins that
// fly out of the backpack.
//
// All of it is a picture. The life, the placement, the count of coins and how
// long a crash takes are decided in `game.ts` and are not touched from here.
// It is worked out from the time since the hit and nothing else, so it is the
// same at every frame rate and `runner_test.ts` can measure any moment of it.
import type { CrashCause } from './game'
import {
  MESH_HEIGHT,
  crouchPose,
  fallPose,
  hitPose,
  mixPose,
  RUNNER_SCALE,
  standPose,
  type Pose,
} from './runner'

/** The lean the get-up starts from, which every tumble but the last ends in. */
export const GET_UP_LEAN = 0.85

/** The body's middle over its feet, in world units: what a tumble turns about. */
export const MIDDLE = (MESH_HEIGHT / 2) * RUNNER_SCALE

/** How far the figure reaches in front of its middle when it is spread flat. */
export const BODY_DEPTH = 0.12

/** One moment of a tumble. */
export interface CrashFrame {
  pose: Pose
  /** Where the body's middle is: along the road from the hit, and up. */
  along: number
  up: number
  pitch: number
  roll: number
}

interface Key extends CrashFrame {
  t: number
  /** Off the deck on the way here, so the height follows a thrown body's. */
  air?: number
}

// ------------------------------------------------------------------ poses

/** Tripped: legs caught behind, both arms out for the deck. */
const trip = (): Pose => ({
  ...hitPose(),
  chestPitch: -0.45,
  headPitch: 0.5,
  tailPitch: -2,
  hipL: -0.7,
  splayL: 0.25,
  kneeL: -1.1,
  hipR: -0.2,
  splayR: 0.3,
  kneeR: -1.5,
  armL: 2.3,
  outL: 0.5,
  elbowL: 0.5,
  armR: 2,
  outR: 0.7,
  elbowR: 0.3,
})

/** Balled up and coming apart: the middle of a somersault. */
const ragged = (): Pose => ({
  ...hitPose(),
  chestPitch: -0.35,
  chestRoll: 0.2,
  headPitch: -0.35,
  hipL: 1.5,
  splayL: 0.5,
  kneeL: -1.7,
  hipR: 0.5,
  splayR: 0.8,
  kneeR: -0.6,
  armL: 1.1,
  outL: 1.4,
  elbowL: 0.4,
  armR: -0.6,
  outR: 1.2,
  elbowR: 1.1,
})

/** Flat on the back, limbs wherever they fell. */
const sprawl = (): Pose => ({
  ...hitPose(),
  hipsPitch: 0,
  chestPitch: 0.05,
  chestRoll: 0,
  headPitch: -0.3,
  headYaw: 0.35,
  tailPitch: 0.3,
  hipL: 0.12,
  splayL: 0.75,
  kneeL: -0.12,
  ankleL: 0,
  hipR: 0.45,
  splayR: 0.5,
  kneeR: -0.8,
  ankleR: 0,
  armL: 0.1,
  outL: 1.5,
  elbowL: 0.2,
  armR: 0.15,
  outR: 1.95,
  elbowR: 0.6,
})

/** The jolt of landing: what was down comes up. */
const jolt = (): Pose => ({
  ...sprawl(),
  chestPitch: -0.3,
  headPitch: 0.3,
  headYaw: 0,
  tailPitch: -0.6,
  hipL: 0.7,
  kneeL: -0.6,
  hipR: 0.9,
  kneeR: -1.1,
  armL: 0.6,
  outL: 1.1,
  armR: 0.7,
  outR: 1.4,
})

/** Spread against a flat face, like a stamp. */
const splat = (): Pose => ({
  ...standPose(),
  chestPitch: 0.05,
  headPitch: 0.1,
  headYaw: 0.5,
  tailPitch: 0.2,
  hipL: 0.1,
  splayL: 0.75,
  kneeL: -0.15,
  hipR: 0.15,
  splayR: 0.6,
  kneeR: -0.5,
  armL: 0.35,
  outL: 2.1,
  elbowL: 0.2,
  armR: 0.35,
  outR: 1.75,
  elbowR: 0.7,
})

// ---------------------------------------------------------------- tumbles

const TURN = Math.PI * 2

const upright: Key = { t: 0, pose: hitPose(), along: 0, up: MIDDLE, pitch: 0, roll: 0 }

/** Where every tumble that is got up from ends: folded, on its feet. */
const getUp = (along: number, turns: number): Key => ({
  t: 1,
  pose: crouchPose(),
  along,
  // Folded at that lean its toes are under its heels, so it starts a little up.
  up: MIDDLE * Math.cos(GET_UP_LEAN) + 0.075,
  pitch: turns * TURN + GET_UP_LEAN,
  roll: 0,
})

/** And where the last life's does: on its back, and staying there. */
const outCold = (along: number, turns: number): Key => ({
  t: 1,
  pose: sprawl(),
  along,
  up: FLAT,
  pitch: turns * TURN + LYING,
  roll: 0,
})

/** The pitch of a body on its back, and how high its middle is there. */
const LYING = Math.PI / 2
const FLAT = 0.115

const TUMBLES: Record<'over' | 'flat' | 'back', { keys: Key[]; end: [number, number] }> = {
  // Over a hurdle: tripped, one somersault forward, down on the back.
  over: {
    keys: [
      { ...upright, pose: trip() },
      { t: 0.32, pose: ragged(), along: 0.5, up: 0.66, pitch: -2.5, roll: 0.35, air: 0.1 },
      { t: 0.6, pose: sprawl(), along: 0.95, up: 0.13, pitch: LYING - TURN, roll: 0, air: 0.02 },
      { t: 0.8, pose: jolt(), along: 1.12, up: 0.14, pitch: LYING - TURN - 0.1, roll: 0, air: 0.14 },
    ],
    end: [1.2, -1],
  },
  // Flat against a barrel, a gate or a fork's wall: stuck there for a moment,
  // then peeled off backwards.
  flat: {
    keys: [
      { ...upright, pose: splat(), along: 0 },
      { t: 0.12, pose: splat(), along: 0.02, up: 0.34, pitch: -0.08, roll: 0.05 },
      { t: 0.38, pose: splat(), along: 0.02, up: 0.29, pitch: -0.05, roll: 0.14 },
      { t: 0.68, pose: sprawl(), along: -0.3, up: 0.13, pitch: LYING, roll: 0, air: 0.03 },
      { t: 0.84, pose: jolt(), along: -0.42, up: 0.14, pitch: LYING - 0.1, roll: 0, air: 0.09 },
    ],
    end: [-0.5, 0],
  },
  // Off an arch: the bar stops the head and the feet go on, right over.
  back: {
    keys: [
      { ...upright },
      { t: 0.34, pose: ragged(), along: -0.35, up: 0.72, pitch: 3.6, roll: -0.35, air: 0.1 },
      { t: 0.62, pose: sprawl(), along: -0.7, up: 0.13, pitch: LYING + TURN, roll: 0, air: 0.02 },
      { t: 0.81, pose: jolt(), along: -0.88, up: 0.14, pitch: LYING + TURN - 0.1, roll: 0, air: 0.12 },
    ],
    end: [-0.95, 1],
  },
}

const tumbleFor = (why: CrashCause): keyof typeof TUMBLES =>
  why === 'hurdle' ? 'over' : why === 'arch' ? 'back' : 'flat'

const smooth = (n: number) => n * n * (3 - 2 * n)

/**
 * The tumble `t` of the way through, from 0 at the hit to 1.
 *
 * `last` is a life there is no getting up from: it stays down instead of
 * ending in the lean the get-up starts from.
 */
export function crashFrame(why: CrashCause, t: number, last: boolean): CrashFrame {
  const { keys, end } = TUMBLES[tumbleFor(why)]
  const all = [...keys, last ? outCold(...end) : getUp(...end)]
  const at = Math.min(1, Math.max(0, t))
  let i = 0
  while (i < all.length - 2 && at >= all[i + 1].t) i++
  const [a, b] = [all[i], all[i + 1]]
  const n = (at - a.t) / (b.t - a.t)
  const mix = (p: number, q: number) => p + (q - p) * n
  return {
    pose: mixPose(a.pose, b.pose, smooth(n)),
    along: mix(a.along, b.along),
    // A body in the air is over the straight line between two moments of it.
    up: mix(a.up, b.up) + (b.air ?? 0) * 4 * n * (1 - n),
    pitch: mix(a.pitch, b.pitch),
    roll: mix(a.roll, b.roll),
  }
}

/**
 * Where to put the figure's feet, which is where it is placed from, so that
 * its middle is where the frame says. The last frame is the get-up's first.
 */
export function feetOf(frame: CrashFrame): { along: number; up: number; side: number } {
  const over = MIDDLE * Math.cos(frame.roll)
  return {
    along: frame.along + over * Math.sin(frame.pitch),
    up: frame.up - over * Math.cos(frame.pitch),
    side: MIDDLE * Math.sin(frame.roll),
  }
}

/** Down a hole with both arms going round, looking for the edge. */
export function flailPose(t: number): Pose {
  const pose = fallPose()
  const swing = t * 15
  return {
    ...pose,
    armL: pose.armL + 0.75 * Math.sin(swing),
    outL: pose.outL + 0.35 * (1 + Math.cos(swing)),
    armR: pose.armR + 0.75 * Math.sin(swing + 2.4),
    outR: pose.outR + 0.35 * (1 + Math.cos(swing + 2.4)),
    hipL: pose.hipL + 0.4 * Math.sin(swing * 0.8 + 1),
    hipR: pose.hipR - 0.4 * Math.sin(swing * 0.8 + 1),
  }
}

// ------------------------------------------------------------------ coins

/** The most that fly out, however many the run holds. */
export const SPILL_MOST = 10

/**
 * The longest any of them lasts, in seconds from the hit.
 *
 * Gold on the deck means a coin to take, so all of them have to be gone while
 * the runner is still down: the shortest crash and get-up is 0.88 s.
 */
export const SPILL_TIME = 0.8

/** How many fly out of a run that holds `coins`. */
export const spillCount = (coins: number): number => Math.max(0, Math.min(SPILL_MOST, coins))

export interface SpilledCoin {
  /** From the hit: to the runner's right, off the deck, and back up the road. */
  side: number
  up: number
  back: number
  turn: number
  scale: number
}

const SPILL_GRAVITY = 13
/** Where the pack is, and where a coin on edge meets the deck. */
const PACK_UP = 0.36
const PACK_BACK = 0.08
const REST_UP = 0.05
/**
 * Their size against a coin on the road. At full size, this near the camera,
 * ten of them hid the runner; and a small one is not mistaken for one to take.
 */
const CHANGE = 0.36

/** Coin `i` of a spill, `age` seconds after the hit, or null once it is gone. */
export function spilledCoin(i: number, age: number): SpilledCoin | null {
  // A spread from the number alone, so no two go the same way.
  const angle = i * 2.4 + 0.6
  const odd = (i * 0.618) % 1
  const life = SPILL_TIME * (0.78 + 0.22 * odd)
  if (age < 0 || age >= life) return null
  const rise = 1.9 + 1.3 * odd
  const land = (rise + Math.sqrt(rise * rise + 2 * SPILL_GRAVITY * (PACK_UP - REST_UP))) / SPILL_GRAVITY
  const bounce = (SPILL_GRAVITY * land - rise) * 0.45
  const since = age - land
  const up =
    since < 0
      ? PACK_UP + rise * age - (SPILL_GRAVITY * age * age) / 2
      : Math.max(REST_UP, REST_UP + bounce * since - (SPILL_GRAVITY * since * since) / 2)
  return {
    side: Math.cos(angle) * (0.12 + (1.1 + 0.9 * odd) * age),
    up,
    // Always back up the road, never on: nothing gold lies ahead of a runner.
    back: PACK_BACK + (0.25 + 0.9 * Math.abs(Math.sin(angle))) * age,
    turn: angle + age * (9 + 7 * odd),
    // Shrinks away over its last third.
    scale: CHANGE * Math.min(1, (life - age) / (life / 3)),
  }
}
