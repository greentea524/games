// The runner: a jointed figure, and the poses it is put in.
//
// It was twenty capsules and spheres in three shades of mint, with arms and
// legs that swung as straight sticks from the shoulder and the hip. At the
// size a phone draws it, 78 pixels tall, that is a stick figure. This one has
// knees, elbows, ankles, a waist and a neck, clothes in colours of their own,
// and a dark edge like everything else on the road.
//
// The camera is behind the runner, so the back is the face of this character:
// the hair and the headphones, the hood, the pack and the soles of the shoes
// are what a player sees, and they are drawn larger than life for it.
//
// Nothing here knows the rules. `game.ts` chooses a pose and puts the group on
// the road. `runner_test.ts` holds the drawn body to the rule's two heights.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { BODY_HEIGHT } from './course'
import { OUTLINE } from './constants'
import { FIRST_OUTFIT, KIT, type Outfit, type OutfitPart } from './outfits'

/** The height the figure is modelled at, the top of the headphones included. */
export const MESH_HEIGHT = 0.8
/** Model units to world units. */
export const RUNNER_SCALE = BODY_HEIGHT / MESH_HEIGHT

/** The pack's light strip: the jacket's mint, brighter than a surface can be. */
const GLOW = 1.7

// ------------------------------------------------------------- the skeleton
//
// In model units, from the deck up. A joint's position is where it turns.

const ANKLE = 0.062
const SHIN = 0.125
const THIGH = 0.13
/** The hips' height with both legs straight. */
export const STAND = ANKLE + SHIN + THIGH
const WAIST = 0.035
const NECK = 0.19
const SHOULDER = { x: 0.13, y: 0.145 }
const UPPER_ARM = 0.105

/** The sole's two ends, below and either side of the ankle. */
const HEEL_Z = 0.05
const TOE_Z = -0.095

// ----------------------------------------------------------------- the parts

/** One cross-section: its height, half-width, half-depth, and middle. */
type Ring = readonly [y: number, w: number, d: number, z?: number, x?: number]

/**
 * A closed skin over a stack of cross-sections, lowest first.
 *
 * `square` is the superellipse's exponent: 2 is round and 4 is a box with
 * soft corners. Everything the runner is made of comes from this, because a
 * body is nothing but shapes that change width on the way up.
 */
function loft(rings: readonly Ring[], colour: number, square = 2, sides = 14, glow = 1) {
  const positions: number[] = []
  const index: number[] = []
  const power = 2 / square
  const bulge = (n: number) => Math.sign(n) * Math.abs(n) ** power
  for (const [y, w, d, z = 0, x = 0] of rings) {
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2
      positions.push(x + w * bulge(Math.cos(a)), y, z + d * bulge(Math.sin(a)))
    }
  }
  for (let ring = 0; ring < rings.length - 1; ring++) {
    for (let i = 0; i < sides; i++) {
      const a = ring * sides + i
      const b = ring * sides + ((i + 1) % sides)
      index.push(a, a + sides, b, b, a + sides, b + sides)
    }
  }
  const cap = (ring: number, up: boolean) => {
    const [y, , , z = 0, x = 0] = rings[ring]
    const middle = positions.length / 3
    positions.push(x, y, z)
    for (let i = 0; i < sides; i++) {
      const a = ring * sides + i
      const b = ring * sides + ((i + 1) % sides)
      if (up) index.push(middle, b, a)
      else index.push(middle, a, b)
    }
  }
  cap(0, false)
  cap(rings.length - 1, true)

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  const c = new THREE.Color(colour)
  const colours: number[] = []
  for (let i = 0; i < positions.length / 3; i++) {
    colours.push(c.r * glow, c.g * glow, c.b * glow)
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
  return geometry
}

/** A soft-cornered box, by its middle and its half-sizes. */
function box(at: readonly [number, number, number], half: readonly [number, number, number], colour: number, glow = 1) {
  const [x, y, z] = at
  const [w, h, d] = half
  return loft([[y - h, w * 0.9, d * 0.9, z, x], [y - h * 0.7, w, d, z, x], [y + h * 0.7, w, d, z, x], [y + h, w * 0.9, d * 0.9, z, x]], colour, 4, 12, glow)
}

/** Turns a shape modelled standing up to lie along the road, top end first. */
const forward = (geometry: THREE.BufferGeometry) => geometry.rotateX(-Math.PI / 2)

function headParts() {
  const cup = (side: number) =>
    loft([[-0.014, 0.034, 0.034], [-0.008, 0.044, 0.044], [0.01, 0.044, 0.044], [0.018, 0.032, 0.032]], KIT.pale)
      .rotateZ((-side * Math.PI) / 2)
      .translate(side * 0.112, 0.112, 0.004)
  const light = (side: number) =>
    loft([[0, 0.02, 0.02], [0.006, 0.018, 0.018]], KIT.jacket, 2, 12, GLOW)
      .rotateZ((-side * Math.PI) / 2)
      .translate(side * 0.13, 0.112, 0.004)
  const band = new THREE.TorusGeometry(0.115, 0.011, 8, 18, Math.PI)
  const pale = new THREE.Color(KIT.pale)
  const bandColours = Array.from({ length: band.getAttribute('position').count }, () => [pale.r, pale.g, pale.b])
  band.setAttribute('color', new THREE.Float32BufferAttribute(bandColours.flat(), 3))
  band.deleteAttribute('uv')
  band.scale(1, 1.05, 1.5).translate(0, 0.12, 0.004)

  return [
    loft([[-0.03, 0.038, 0.038], [0.03, 0.036, 0.036]], KIT.skin),
    // The jaw, the cheeks and the crown.
    loft(
      [
        [0.008, 0.04, 0.046, -0.014],
        [0.026, 0.072, 0.078, -0.008],
        [0.065, 0.095, 0.098],
        [0.12, 0.1, 0.102],
        [0.17, 0.086, 0.09],
        [0.205, 0.05, 0.054],
      ],
      KIT.skin,
      2.3,
    ),
    // The hair, a shell a little behind the head: over the crown and down to
    // the nape, with the face left out in front of it.
    loft(
      [
        [0.02, 0.05, 0.03, 0.062],
        [0.045, 0.082, 0.05, 0.05],
        [0.09, 0.104, 0.078, 0.034],
        [0.14, 0.11, 0.108, 0.008],
        [0.185, 0.096, 0.102, 0.004],
        [0.222, 0.06, 0.066, 0.004],
        [0.234, 0.024, 0.028, 0.004],
      ],
      KIT.hair,
      2.2,
    ),
    // A fringe, swept to one side.
    loft([[-0.05, 0.014, 0.014], [0, 0.034, 0.022], [0.05, 0.02, 0.016]], KIT.hair)
      .rotateZ(1.15)
      .translate(0.02, 0.165, -0.092),
    ...[-1, 1].map((side) => box([side * 0.038, 0.1, -0.1], [0.012, 0.018, 0.006], KIT.eye)),
    ...[-1, 1].flatMap((side) => [cup(side), light(side)]),
    band,
  ]
}

/** The ponytail, hung from its tie so it can stream and swing. */
function tailParts() {
  return [
    loft([[-0.012, 0.024, 0.024], [0.012, 0.024, 0.024]], KIT.jacket),
    loft(
      [
        [-0.15, 0.006, 0.006],
        [-0.125, 0.022, 0.018],
        [-0.075, 0.036, 0.028],
        [-0.03, 0.03, 0.026],
        [0.006, 0.016, 0.016],
      ],
      KIT.hairLight,
    ),
  ]
}

function chestParts() {
  return [
    // The hem's elastic, then the jacket: full at the chest, not a tube.
    loft([[-0.058, 0.096, 0.078], [-0.05, 0.103, 0.084], [-0.03, 0.103, 0.084], [-0.024, 0.098, 0.08]], KIT.jacketShade, 2.4),
    loft(
      [
        [-0.036, 0.1, 0.082],
        [-0.012, 0.115, 0.093],
        [0.05, 0.121, 0.094],
        [0.11, 0.132, 0.093],
        [0.15, 0.126, 0.084],
        [0.178, 0.09, 0.066],
        [0.192, 0.05, 0.044],
      ],
      KIT.jacket,
      2.5,
    ),
    // The hood, down: a thick roll round the neck and a pouch behind it.
    loft([[-0.02, 0.066, 0.06], [-0.006, 0.084, 0.076], [0.012, 0.082, 0.074], [0.026, 0.062, 0.056]], KIT.jacketShade)
      .rotateX(0.32)
      .translate(0, 0.186, 0.014),
    loft([[-0.05, 0.03, 0.014], [-0.03, 0.068, 0.032], [0.004, 0.088, 0.04], [0.03, 0.07, 0.03]], KIT.jacketShade)
      .rotateX(0.2)
      .translate(0, 0.168, 0.086),
    // The pack: a body, a flap, a pocket and a strip that lights.
    box([0, 0.042, 0.118], [0.078, 0.083, 0.041], KIT.pack),
    box([0, 0.104, 0.122], [0.082, 0.026, 0.045], KIT.packShade),
    box([0, 0.004, 0.158], [0.054, 0.032, 0.013], KIT.packShade),
    box([0, 0.066, 0.161], [0.05, 0.009, 0.006], KIT.jacket, GLOW),
    ...[-1, 1].map((side) => box([side * 0.076, 0.17, 0.02], [0.017, 0.012, 0.085], KIT.packShade)),
  ]
}

const pelvisParts = () => [
  loft([[-0.05, 0.05, 0.055], [-0.03, 0.088, 0.076], [0.02, 0.099, 0.082], [0.05, 0.092, 0.076]], KIT.trousers, 2.4),
]

const upperArmParts = () => [
  loft([[-0.118, 0.034, 0.034], [-0.09, 0.041, 0.041], [-0.04, 0.045, 0.045], [0.01, 0.047, 0.047], [0.034, 0.034, 0.034], [0.044, 0.014, 0.014]], KIT.jacket),
]

const forearmParts = () => [
  loft([[-0.072, 0.036, 0.036], [-0.04, 0.043, 0.043], [0, 0.041, 0.041], [0.024, 0.026, 0.026]], KIT.jacket),
  loft([[-0.086, 0.034, 0.034], [-0.08, 0.037, 0.037], [-0.068, 0.037, 0.037], [-0.062, 0.034, 0.034]], KIT.jacketShade),
  loft([[-0.146, 0.016, 0.018], [-0.134, 0.029, 0.031], [-0.108, 0.033, 0.036], [-0.082, 0.025, 0.027]], KIT.skin),
]

const thighParts = (side: number) => [
  loft([[-0.152, 0.036, 0.038], [-0.12, 0.048, 0.052], [-0.06, 0.055, 0.061], [0, 0.057, 0.065], [0.03, 0.04, 0.046]], KIT.trousers),
  box([side * 0.053, -0.07, 0], [0.006, 0.06, 0.012], KIT.jacket),
]

const shinParts = (side: number) => [
  loft([[-0.094, 0.036, 0.038], [-0.05, 0.045, 0.049], [-0.01, 0.047, 0.05], [0.022, 0.032, 0.034]], KIT.trousers),
  box([side * 0.043, -0.045, 0], [0.006, 0.042, 0.012], KIT.jacket),
  loft([[-0.106, 0.036, 0.038], [-0.1, 0.039, 0.041], [-0.086, 0.039, 0.041], [-0.08, 0.036, 0.038]], KIT.jacketShade),
  loft([[-0.135, 0.028, 0.03], [-0.095, 0.03, 0.032]], KIT.pale),
]

const shoeParts = () => [
  // The sole, wide and thick: with the knee bent it is turned to the camera,
  // and one pale sole after the other is what says "running" from behind.
  forward(loft([[-HEEL_Z, 0.034, 0.011, -0.05], [-HEEL_Z + 0.012, 0.043, 0.012, -0.05], [0.03, 0.046, 0.012, -0.05], [0.075, 0.044, 0.012, -0.05], [-TOE_Z, 0.026, 0.01, -0.048]], KIT.pale, 3)),
  forward(loft([[-0.046, 0.03, 0.028, -0.014], [-0.03, 0.038, 0.036, -0.008], [0.005, 0.039, 0.034, -0.012], [0.04, 0.041, 0.024, -0.024], [0.072, 0.036, 0.015, -0.032], [0.088, 0.02, 0.008, -0.036]], KIT.pack, 2.4)),
  // The heel tab.
  box([0, -0.012, 0.045], [0.017, 0.024, 0.006], KIT.jacket),
]

// ----------------------------------------------------------------- the poses

/**
 * Every joint's angle, in radians, and the hips' height.
 *
 * Forward is -z. A leg or an arm hangs down, so a positive `hip`, `arm` or
 * `elbow` swings it forward and a negative `knee` folds the shin back; for
 * the hips, chest and head a positive pitch leans back.
 */
export interface Pose {
  hipsY: number
  hipsPitch: number
  hipsYaw: number
  hipsRoll: number
  chestPitch: number
  chestYaw: number
  chestRoll: number
  headPitch: number
  headYaw: number
  tailPitch: number
  tailRoll: number
  hipL: number
  splayL: number
  kneeL: number
  ankleL: number
  hipR: number
  splayR: number
  kneeR: number
  ankleR: number
  armL: number
  outL: number
  elbowL: number
  armR: number
  outR: number
  elbowR: number
}

const REST: Pose = {
  hipsY: STAND,
  hipsPitch: 0,
  hipsYaw: 0,
  hipsRoll: 0,
  chestPitch: 0,
  chestYaw: 0,
  chestRoll: 0,
  headPitch: 0,
  headYaw: 0,
  tailPitch: -0.35,
  tailRoll: 0,
  hipL: 0,
  splayL: 0.05,
  kneeL: -0.05,
  ankleL: 0.05,
  hipR: 0,
  splayR: 0.05,
  kneeR: -0.05,
  ankleR: 0.05,
  armL: 0,
  outL: 0.2,
  elbowL: 0.3,
  armR: 0,
  outR: 0.2,
  elbowR: 0.3,
}

const JOINTS = Object.keys(REST) as (keyof Pose)[]

/** The figure at ease, arms at its sides. */
export const standPose = (): Pose => ({ ...REST })

/** Part of the way from one pose to another. */
export function mixPose(from: Pose, to: Pose, t: number): Pose {
  const out = { ...from }
  for (const joint of JOINTS) out[joint] = from[joint] + (to[joint] - from[joint]) * t
  return out
}

/** The lower end of one leg's sole, as a height from its hip joint. */
function soleBelow(hipsPitch: number, hip: number, knee: number, ankle: number): number {
  const thigh = hipsPitch + hip
  const shin = thigh + knee
  const foot = shin + ankle
  const ankleY = -THIGH * Math.cos(thigh) - SHIN * Math.cos(shin)
  // A point `z` behind the ankle and `ANKLE` below it, turned by the foot.
  const at = (z: number) => ankleY - ANKLE * Math.cos(foot) - z * Math.sin(foot)
  return Math.min(at(HEEL_Z), at(TOE_Z))
}

/** The hips' height that puts the lower foot on the deck. */
function planted(pose: Pose): number {
  return -Math.min(
    soleBelow(pose.hipsPitch, pose.hipL, pose.kneeL, pose.ankleL),
    soleBelow(pose.hipsPitch, pose.hipR, pose.kneeR, pose.ankleR),
  )
}

const smooth = (from: number, to: number, n: number) => {
  const t = Math.min(1, Math.max(0, (n - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

/**
 * One leg through a stride. `p` is 0 as the thigh passes under the body on
 * its way forward, and `effort` is how big the stride is.
 *
 * The knee folds as the leg comes through and is nearly straight as it goes
 * back, which is the whole difference between a leg and a pendulum.
 */
function leg(p: number, effort: number, hipsPitch: number) {
  const hip = 0.24 + 0.82 * effort * Math.sin(p)
  const through = Math.max(0, Math.cos(p - 0.38))
  const knee = -(0.24 + 1.55 * effort * through ** 1.3)
  const shin = hipsPitch + hip + knee
  // On the deck the foot is flat, then peels off the toe. In the air it hangs
  // a little below square to the shin.
  const onDeck = smooth(0.05, 0.55, -Math.cos(p - 0.38))
  const peel = -0.85 * smooth(0.45, 1, -Math.sin(p))
  const foot = (shin - 0.25) * (1 - onDeck) + peel * onDeck
  return { hip, knee, ankle: foot - shin }
}

/**
 * The run. `phase` is the stride in radians and `effort` runs from a jog to
 * a sprint, 0.6 to 1.
 *
 * `calm` is the reduced-motion preference: the stride stays, because it is
 * what says the runner is running, and the rise and fall and the hair go.
 */
export function runPose(phase: number, effort: number, calm = false): Pose {
  const s = Math.sin(phase)
  const lean = -0.1 * effort
  const l = leg(phase, effort, lean)
  const r = leg(phase + Math.PI, effort, lean)
  const twist = calm ? 0 : 0.2 * effort * s
  const pose: Pose = {
    ...REST,
    hipsPitch: lean,
    hipsYaw: -twist * 0.6,
    // The hip drops on the side of the leg coming through, and the shoulders
    // tip the other way: from behind, this is most of what a run looks like.
    hipsRoll: -twist * 0.5,
    chestRoll: twist * 0.95,
    chestPitch: -0.16 * effort,
    chestYaw: twist * 1.9,
    headPitch: 0.2 * effort,
    headYaw: -twist * 1.3,
    tailPitch: calm ? -0.8 : -0.85 + 0.2 * Math.sin(phase * 2 + 0.6),
    tailRoll: calm ? 0 : 0.42 * Math.sin(phase + 0.5),
    hipL: l.hip,
    kneeL: l.knee,
    ankleL: l.ankle,
    hipR: r.hip,
    kneeR: r.knee,
    ankleR: r.ankle,
    // Each arm goes with the other side's leg, elbow bent, and folds further
    // as the hand comes up in front.
    armL: -0.12 - 0.95 * effort * s,
    armR: -0.12 + 0.95 * effort * s,
    outL: 0.36 + 0.14 * effort * s,
    outR: 0.36 - 0.14 * effort * s,
    elbowL: 1.5 - 0.35 * s,
    elbowR: 1.5 + 0.35 * s,
  }
  pose.hipsY = calm ? calmHips(effort) : planted(pose)
  return pose
}

const calmCache = new Map<number, number>()
/** One height that keeps both feet out of the deck for the whole stride. */
function calmHips(effort: number): number {
  const key = Math.round(effort * 50) / 50
  let height = calmCache.get(key)
  if (height === undefined) {
    height = 0
    for (let i = 0; i < 48; i++) height = Math.max(height, runPose((i / 48) * Math.PI * 2, key).hipsY)
    calmCache.set(key, height)
  }
  return height
}

/** The jump, from take-off at 0 to landing at 1: a stride held, then a reach. */
export function jumpPose(t: number): Pose {
  const up: Pose = {
    ...REST,
    hipsPitch: -0.12,
    chestPitch: -0.12,
    headPitch: 0.16,
    tailPitch: -0.5,
    hipL: 1.35,
    kneeL: -1.55,
    ankleL: 0,
    hipR: -0.45,
    kneeR: -0.85,
    ankleR: -0.55,
    armL: -1.05,
    outL: 0.6,
    elbowL: 0.9,
    armR: 1.9,
    outR: 0.35,
    elbowR: 0.8,
  }
  const down: Pose = {
    ...up,
    hipsPitch: -0.05,
    tailPitch: -1.9,
    hipL: 0.75,
    kneeL: -0.55,
    ankleL: -0.1,
    hipR: 0.1,
    kneeR: -0.75,
    ankleR: -0.1,
    armL: -0.4,
    outL: 1.15,
    armR: 0.5,
    outR: 1.15,
    elbowR: 0.6,
  }
  return mixPose(up, down, smooth(0.3, 0.95, t))
}

/**
 * The slide: flat out on the pack, feet first, both arms wide.
 *
 * The old figure was squashed to half its height. This one lies down, and
 * there is little room to: the pack is under it and the arch is over it.
 * `runner_test.ts` holds it to both.
 */
export const slidePose = (): Pose => ({
  ...REST,
  hipsY: 0.166,
  hipsPitch: 1.38,
  chestPitch: 0.12,
  headPitch: -0.75,
  tailPitch: 0.35,
  hipL: 0.02,
  splayL: 0.85,
  kneeL: -0.08,
  ankleL: -0.35,
  hipR: 0.3,
  splayR: 0.75,
  kneeR: -0.9,
  ankleR: -0.2,
  armL: -0.3,
  outL: 1,
  elbowL: 0.15,
  armR: 0.35,
  outR: 1.5,
  elbowR: 0.4,
})

/** Thrown: everything flung outward, so the silhouette says hit at once. */
export const hitPose = (): Pose => ({
  ...REST,
  chestPitch: 0.3,
  headPitch: 0.35,
  tailPitch: 0.4,
  hipL: 0.95,
  splayL: 0.5,
  kneeL: -0.7,
  hipR: -0.5,
  splayR: 0.55,
  kneeR: -0.9,
  armL: 1.7,
  outL: 0.95,
  elbowL: 0.35,
  armR: 1.3,
  outR: 1.2,
  elbowR: 0.5,
})

/** Down a hole: both arms thrown up for an edge that is not there. */
export const fallPose = (): Pose => ({
  ...REST,
  chestPitch: 0.1,
  headPitch: 0.45,
  tailPitch: -2.4,
  hipL: 0.75,
  splayL: 0.2,
  kneeL: -1.1,
  hipR: -0.25,
  splayR: 0.25,
  kneeR: -0.6,
  armL: 2.75,
  outL: 0.35,
  elbowL: 0.2,
  armR: 2.6,
  outR: 0.45,
  elbowR: 0.35,
})

/** The start of the get-up: folded low, both hands down to push from. */
export const crouchPose = (): Pose => ({
  ...REST,
  hipsY: 0.19,
  hipsPitch: -0.55,
  chestPitch: -0.45,
  headPitch: 0.6,
  tailPitch: -0.2,
  hipL: 1.75,
  splayL: 0.2,
  kneeL: -2.05,
  ankleL: 0.5,
  hipR: 0.85,
  splayR: 0.25,
  kneeR: -1.95,
  ankleR: 0.3,
  armL: 1.05,
  outL: 0.35,
  elbowL: 0.15,
  armR: 1.05,
  outR: 0.35,
  elbowR: 0.15,
})

// ---------------------------------------------------------------- the figure

export interface Runner {
  /** Stands on the deck at the runner's place, already at world scale. */
  group: THREE.Group
  /** Turns about the feet: a tumble's pivot. */
  body: THREE.Group
  set(pose: Pose): void
  /** Repaints the figure in an outfit's colours. Its shape is not touched. */
  dress(colours: Outfit['colours']): void
}

/** How far the dark edge stands off the skin, in model units. */
const EDGE = 0.0085

export function createRunner(): Runner {
  /** The colours of every piece, and which part of the kit each vertex is. */
  const painted: { colour: THREE.BufferAttribute; parts: (OutfitPart | null)[]; glow: number[] }[] = []
  const kit = Object.entries(KIT).map(([part, hex]) => ({ part, colour: new THREE.Color(hex) }))
  /**
   * Finds the part a vertex was built as from its colour, once. An outfit is
   * then one pass over the colours and no geometry is made or thrown away.
   */
  function register(geometry: THREE.BufferGeometry): void {
    const colour = geometry.getAttribute('color') as THREE.BufferAttribute
    const parts: (OutfitPart | null)[] = []
    const glow: number[] = []
    for (let i = 0; i < colour.count; i++) {
      const [r, g, b] = [colour.getX(i), colour.getY(i), colour.getZ(i)]
      const found = [1, GLOW].flatMap((by) =>
        kit
          .filter((k) => Math.abs(k.colour.r * by - r) + Math.abs(k.colour.g * by - g) + Math.abs(k.colour.b * by - b) < 1e-4)
          .map((k) => ({ part: k.part, by })),
      )[0]
      if (!found) throw new Error('a vertex of the runner is no colour of the kit')
      parts.push(found.part in FIRST_OUTFIT.colours ? (found.part as OutfitPart) : null)
      glow.push(found.by)
    }
    painted.push({ colour, parts, glow })
  }

  // Three flat steps of light instead of a gradient, to go with the edge.
  const steps = new THREE.DataTexture(new Uint8Array([120, 120, 190, 255]), 4, 1, THREE.RedFormat)
  steps.minFilter = THREE.NearestFilter
  steps.magFilter = THREE.NearestFilter
  steps.needsUpdate = true
  const skin = new THREE.MeshToonMaterial({
    vertexColors: true,
    gradientMap: steps,
    // A floor, so the runner is never darker than the deck behind them.
    emissive: 0x0c1218,
  })
  const edge = new THREE.MeshBasicMaterial({ color: OUTLINE, side: THREE.BackSide })

  /** One rigid piece: its parts merged, and the same shape swollen behind it. */
  function limb(parts: THREE.BufferGeometry[]): THREE.Group {
    const geometry = mergeGeometries(parts)
    if (!geometry) throw new Error('the runner has parts that do not merge')
    register(geometry)
    const shell = geometry.clone()
    const at = shell.getAttribute('position')
    const out = shell.getAttribute('normal')
    for (let i = 0; i < at.count; i++) {
      at.setXYZ(i, at.getX(i) + out.getX(i) * EDGE, at.getY(i) + out.getY(i) * EDGE, at.getZ(i) + out.getZ(i) * EDGE)
    }
    const group = new THREE.Group()
    group.add(new THREE.Mesh(geometry, skin), new THREE.Mesh(shell, edge))
    return group
  }

  const hips = limb(pelvisParts())
  const chest = limb(chestParts())
  chest.position.y = WAIST
  const head = limb(headParts())
  head.position.y = NECK
  const tail = limb(tailParts())
  tail.position.set(0, 0.165, 0.112)
  head.add(tail)
  chest.add(head)
  hips.add(chest)

  const legs = [-1, 1].map((side) => {
    const thigh = limb(thighParts(side))
    thigh.position.set(side * 0.056, 0, 0)
    const shin = limb(shinParts(side))
    shin.position.y = -THIGH
    const shoe = limb(shoeParts())
    shoe.position.y = -SHIN
    shin.add(shoe)
    thigh.add(shin)
    hips.add(thigh)
    return { thigh, shin, shoe }
  })
  const arms = [-1, 1].map((side) => {
    const upper = limb(upperArmParts())
    upper.position.set(side * SHOULDER.x, SHOULDER.y, 0)
    const forearm = limb(forearmParts())
    forearm.position.y = -UPPER_ARM
    upper.add(forearm)
    chest.add(upper)
    return { upper, forearm }
  })

  const body = new THREE.Group()
  body.add(hips)
  const group = new THREE.Group()
  group.add(body)
  group.scale.setScalar(RUNNER_SCALE)

  function set(pose: Pose): void {
    hips.position.y = pose.hipsY
    hips.rotation.set(pose.hipsPitch, pose.hipsYaw, pose.hipsRoll)
    chest.rotation.set(pose.chestPitch, pose.chestYaw, pose.chestRoll)
    head.rotation.set(pose.headPitch, pose.headYaw, 0)
    tail.rotation.set(pose.tailPitch, 0, pose.tailRoll)
    const [left, right] = legs
    left.thigh.rotation.set(pose.hipL, 0, -pose.splayL)
    left.shin.rotation.x = pose.kneeL
    left.shoe.rotation.x = pose.ankleL
    right.thigh.rotation.set(pose.hipR, 0, pose.splayR)
    right.shin.rotation.x = pose.kneeR
    right.shoe.rotation.x = pose.ankleR
    const [armLeft, armRight] = arms
    armLeft.upper.rotation.set(pose.armL, 0, -pose.outL)
    armLeft.forearm.rotation.x = pose.elbowL
    armRight.upper.rotation.set(pose.armR, 0, pose.outR)
    armRight.forearm.rotation.x = pose.elbowR
  }
  function dress(colours: Outfit['colours']): void {
    const mixed = Object.fromEntries(
      Object.entries(colours).map(([part, hex]) => [part, new THREE.Color(hex)]),
    ) as Record<OutfitPart, THREE.Color>
    for (const { colour, parts, glow } of painted) {
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i]
        if (part === null) continue
        const c = mixed[part]
        colour.setXYZ(i, c.r * glow[i], c.g * glow[i], c.b * glow[i])
      }
      colour.needsUpdate = true
    }
  }

  set(standPose())
  return { group, body, set, dress }
}
