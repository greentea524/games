// How the digger moves (#215): walking, and a dig to watch.
//
// A scoop takes `DIG_TIME`. The spade goes in to the face, levers, and
// comes out, and the cube goes as it comes out, at `DIG_LIFT`; then it tosses
// the soil aside and comes back to rest. Under reduced motion a scoop is a
// short dip toward the face and back, `DIP_TIME` long, and the cube goes at
// its bottom (`DIP_LIFT`); the game throws no clods then.
//
// The spade is posed by two points in the digger's own frame (feet at the
// origin, facing −z, +x to its right): where the grip is and where the
// blade's tip is. Keyframes are blended with an ease, and the spade is then
// put back to its own length along the line between them, so it never
// stretches. The arms and legs bend at the elbow and knee to put the hands on
// the spade and the feet on the ground, and the body leans and the knees give
// so that they reach.
//
// The same scoop from the digger's own eyes is `hands.ts`.
//
// No DOM here, so `figure_test.ts` runs it under tsx.
import * as THREE from 'three'
import { ANKLE, FOREARM, HIP_X, NECK, SHIN, SHOULDER, SPADE_LENGTH, STAND, THIGH, UPPER_ARM, WAIST, type Piece } from './figure'

export interface P3 {
  x: number
  y: number
  z: number
}

/** A scoop's length, and when in it the cube goes, in seconds. */
export const DIG_TIME = 0.5
export const DIG_LIFT = 0.28
/** Under reduced motion: a dip toward the face and back, and when the cube goes. */
export const DIP_TIME = 0.22
export const DIP_LIFT = 0.11
/** How far a dip goes toward the face, as a share of the way. */
export const DIP_SHARE = 0.35

/** The spade, by its grip and the tip of its blade, in the digger's frame. */
export interface SpadePose {
  grip: P3
  tip: P3
}

const add = (a: P3, b: P3, k = 1): P3 => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k })
const sub = (a: P3, b: P3): P3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const len = (a: P3): number => Math.hypot(a.x, a.y, a.z)
const lerp = (a: P3, b: P3, t: number): P3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t })
const ease = (t: number): number => t * t * (3 - 2 * t)

/** At rest: carried upright at the right side, clear of the legs, inside the walking box. */
export const REST: SpadePose = {
  grip: { x: 0.236, y: 1.12, z: -0.14 },
  tip: { x: 0.236, y: 1.12 - SPADE_LENGTH, z: -0.14 },
}

/** Where the arms push the spade from: the middle of the chest. */
const CHEST: P3 = { x: 0.05, y: 1.1, z: -0.05 }

/**
 * The spade driven into a face: the tip just past the face's middle, the
 * grip back along the line toward the chest. A face under the digger's own
 * feet is met at the front of the body, not through its legs.
 */
export function thrustPose(target: P3): SpadePose {
  let p = target
  if (Math.hypot(p.x, p.z) < 0.32 && p.y < 0.4) p = { x: p.x, y: p.y, z: Math.min(p.z, -0.32) }
  // A face nearer than the spade is long has the grip drawn back past the
  // body, so the shaft goes by the right side and not through the chest.
  const past = Math.max(0, Math.min(1, (SPADE_LENGTH - len(sub(p, CHEST))) / 0.3))
  const from = { ...CHEST, x: CHEST.x + 0.2 * past }
  const d = sub(p, from)
  const far = Math.max(1e-6, len(d))
  const dir = { x: d.x / far, y: d.y / far, z: d.z / far }
  const back = Math.max(-0.47, Math.min(0.6, far - SPADE_LENGTH))
  const grip = add(from, dir, back)
  return { grip, tip: add(grip, dir, SPADE_LENGTH) }
}

/** The lever: the grip pulled down and in toward the body, the tip where it was. */
export function leverPose(thrust: SpadePose): SpadePose {
  const level = Math.hypot(thrust.grip.x, thrust.grip.z)
  const inward = level > 1e-6 ? { x: -thrust.grip.x / level, y: 0, z: -thrust.grip.z / level } : { x: 0, y: 0, z: 0 }
  return { grip: add(add(thrust.grip, { x: 0, y: -0.2, z: 0 }), inward, 0.12), tip: thrust.tip }
}

/** The toss: lifted out and swung up to the right, the soil thrown off the blade. */
export function tossPose(thrust: SpadePose): SpadePose {
  return {
    grip: { x: 0.12, y: 0.98, z: -0.2 },
    tip: add(thrust.tip, { x: 0.34, y: 0.6, z: 0.05 }),
  }
}

/**
 * The spade `t` seconds into a scoop of the face whose middle is `target`,
 * in the digger's frame. Past the end, at rest.
 */
export function digPose(target: P3, t: number, reduced: boolean): SpadePose {
  const thrust = thrustPose(target)
  const keys: [number, SpadePose][] = reduced
    ? [
        [0, REST],
        [DIP_LIFT, { grip: lerp(REST.grip, thrust.grip, DIP_SHARE), tip: lerp(REST.tip, thrust.tip, DIP_SHARE) }],
        [DIP_TIME, REST],
      ]
    : [
        [0, REST],
        [0.15, thrust],
        [0.27, leverPose(thrust)],
        [0.4, tossPose(thrust)],
        [DIG_TIME, REST],
      ]
  return along(keys, t)
}

/** Where the spade is `t` seconds along a run of keyframes: at the first before it, and the last after. */
export function along(keys: readonly (readonly [number, SpadePose])[], t: number): SpadePose {
  if (t <= keys[0][0]) return keys[0][1]
  for (let i = 1; i < keys.length; i++) {
    const [t1, b] = keys[i]
    if (t > t1) continue
    const [t0, a] = keys[i - 1]
    const k = ease((t - t0) / (t1 - t0))
    return fit({ grip: lerp(a.grip, b.grip, k), tip: lerp(a.tip, b.tip, k) })
  }
  return keys[keys.length - 1][1]
}

/** A spade put back to its own length along the line from its grip toward its tip. */
export function fit(pose: SpadePose): SpadePose {
  const d = sub(pose.tip, pose.grip)
  const far = len(d)
  if (far < 1e-6) return REST
  return { grip: pose.grip, tip: add(pose.grip, d, SPADE_LENGTH / far) }
}

/** How far the spade's tip is from where it rests: what a swing is measured by. */
export const swingOf = (pose: SpadePose): number => len(sub(pose.tip, REST.tip))

/** What the figure is doing this frame. */
export interface Stance {
  /** How far through its stride, radians. */
  stride: number
  /** How far the legs swing, 0 standing to 1 at a walk. */
  step: number
  /** Off the ground, 0 to 1. */
  aloft: number
  /** Squatting, 0 to 1. A squat is `SQUAT_HEIGHT` high. */
  squat: number
  spade: SpadePose
}

/** How high the figure is squatting, the hat's crown included. */
export const SQUAT_HEIGHT = 1.18

/** How far a swing has to be before both hands are on the spade and the body is behind it. */
const COMMITTED = 0.3
/** Where the hands are on the spade, down from its grip: the right one carrying it, and the left one digging. */
const CARRIED_AT = 0.27
const LEFT_AT = 0.26
/** How far down the shaft the left hand may slide, to where the shoulder is nearest it. */
const SLIDES = [0.13, 0.56] as const

const V = (p: P3) => new THREE.Vector3(p.x, p.y, p.z)
const basis = new THREE.Matrix4()

/** Hangs a piece from one point toward another down its own −y, its front (−z) as near `front` as that leaves. */
export function hang(piece: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, front: THREE.Vector3, length: number): void {
  const up = from.clone().sub(to)
  const far = up.length()
  up.normalize()
  const side = up.clone().cross(front.clone().negate()).normalize()
  basis.makeBasis(side, up, side.clone().cross(up))
  piece.position.copy(from)
  piece.quaternion.setFromRotationMatrix(basis)
  piece.scale.set(1, far / length, 1)
}

/**
 * A limb of two pieces from a joint to where its end has to be, bent toward
 * `pole`. Returns how many times its own length it was stretched to get
 * there: 1 when it reaches.
 */
export function reach(upper: THREE.Object3D, lower: THREE.Object3D, joint: THREE.Vector3, end: THREE.Vector3, pole: THREE.Vector3, a: number, b: number, front: THREE.Vector3): number {
  const line = end.clone().sub(joint)
  const far = Math.max(1e-4, line.length())
  const stretch = Math.max(1, far / ((a + b) * 0.999))
  const [la, lb] = [a * stretch, b * stretch]
  const along = Math.max(-la, Math.min(la, (la * la - lb * lb + far * far) / (2 * far)))
  line.divideScalar(far)
  const out = pole.clone().addScaledVector(line, -pole.dot(line)).normalize()
  const bend = joint.clone().addScaledVector(line, along).addScaledVector(out, Math.sqrt(Math.max(0, la * la - along * along)))
  hang(upper, joint, bend, front, a)
  hang(lower, bend, end, front, b)
  return stretch
}

const FRONT = new THREE.Vector3(0, 0, -1)
const mix = (a: number, b: number, t: number): number => a + (b - a) * t
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))

/** Poses the digger. Returns how far its most stretched limb had to stretch, 1 when they all reach. */
export function applyStance(figure: THREE.Object3D, stance: Stance): number {
  const piece = (name: Piece) => figure.getObjectByName(name)!
  const { stride, step, aloft, squat } = stance
  const { grip, tip } = stance.spade
  /** 0 carrying the spade, 1 digging with it. */
  const digging = ease(clamp(swingOf(stance.spade) / COMMITTED, 0, 1))
  const down = (k: number): P3 => lerp(grip, tip, k / Math.max(1e-6, len(sub(tip, grip))))
  const right = down(CARRIED_AT * (1 - digging))
  const held = down(LEFT_AT)

  // The body goes to its work: over a low dig, bent at the waist and the knees.
  const work = lerp(grip, held, 0.6)
  const lean = mix(0.03 + 0.1 * step + 0.1 * aloft, clamp((1.02 - work.y) * 1.15 + (-work.z - 0.2) * 1.1, -0.12, 1.2), digging)
  const give = digging * clamp((0.95 - work.y) * 0.42, 0, 0.27)
  const walking = step * (1 - aloft) * (1 - digging)
  const hips = new THREE.Vector3(
    0,
    mix(STAND - 0.012 - 0.035 * walking + 0.014 * walking * Math.cos(stride * 2) - give, 0.29, squat),
    mix(0.02 + give * 0.5, 0.09, squat),
  )
  const pelvis = piece('pelvis')
  pelvis.position.copy(hips)
  pelvis.rotation.set(-lean * 0.35, -0.12 * walking * Math.cos(stride), 0)

  const chest = piece('chest')
  const bent = mix(lean, Math.max(lean, 0.42), squat)
  // Leaning turns the shoulders a little toward the hand that is further out.
  const twist = 0.14 * walking * Math.cos(stride) + digging * clamp((grip.z - held.z) * -0.6, -0.35, 0.1)
  chest.rotation.set(-bent, twist, 0, 'YXZ')
  chest.position.set(0, WAIST * Math.cos(bent * 0.35), -WAIST * Math.sin(bent * 0.35)).add(hips)

  const head = piece('head')
  const at = (x: number, y: number) => new THREE.Vector3(x, y, 0).applyEuler(chest.rotation).add(chest.position)
  head.position.copy(at(0, NECK))
  // The head stays up, but looks down at what is dug.
  head.rotation.set(-bent * mix(0.4, 0.25, squat), twist * 0.3, 0, 'YXZ')

  let most = 1
  for (const i of [0, 1] as const) {
    const side = i === 0 ? -1 : 1
    // A foot goes back along the ground under the body, then swings through.
    const p = stride + i * Math.PI
    const swing = Math.max(0, -Math.sin(p)) * walking
    const foot = new THREE.Vector3(
      side * mix(HIP_X + 0.012, 0.135, Math.max(squat, digging)),
      ANKLE + 0.13 * swing,
      -0.19 * Math.cos(p) * walking + digging * (i === 0 ? -0.13 : 0.12),
    )
    let toe = 0.35 * swing * Math.cos(p) - 0.5 * Math.max(0, Math.cos(p + Math.PI)) * swing
    if (aloft > 0) {
      foot.lerp(new THREE.Vector3(side * 0.1, i === 0 ? 0.36 : 0.24, i === 0 ? -0.14 : 0.16), aloft)
      toe = mix(toe, i === 0 ? -0.15 : -0.6, aloft)
    }
    const boot = piece(`boot-${i}`)
    boot.position.copy(foot)
    boot.rotation.set(toe, -side * 0.14, 0, 'YXZ')
    const hip = new THREE.Vector3(side * HIP_X, -0.01, 0).applyEuler(pelvis.rotation).add(hips)
    const knees = new THREE.Vector3(side * mix(0.12, 0.55, squat), 0, -1)
    most = Math.max(most, reach(piece(`thigh-${i}`), piece(`shin-${i}`), hip, foot, knees, THIGH, SHIN, FRONT))
  }

  for (const i of [0, 1] as const) {
    const side = i === 0 ? -1 : 1
    const shoulder = at(side * SHOULDER.x, SHOULDER.y)
    let hand = V(right)
    if (i === 0) {
      // Free, the left arm swings against the left leg, and goes out in a jump.
      const free = new THREE.Vector3(
        -0.236 - 0.12 * aloft,
        mix(0.74 + 0.05 * walking * Math.abs(Math.cos(stride)) + 0.22 * aloft, 0.42, squat),
        0.2 * Math.cos(stride) * walking - 0.05 - 0.14 * squat,
      )
      const shaft = V(sub(tip, grip)).normalize()
      const near = clamp(shoulder.clone().sub(V(grip)).dot(shaft), ...SLIDES)
      hand = free.lerp(V(grip).addScaledVector(shaft, near), digging)
    }
    const elbow = new THREE.Vector3(side * mix(0.08, 0.8, digging), mix(-0.3, -0.5, digging), 1)
    most = Math.max(most, reach(piece(`upper-${i}`), piece(`fore-${i}`), shoulder, hand, elbow, UPPER_ARM, FOREARM, FRONT))
    const glove = piece(`hand-${i}`)
    glove.position.copy(hand)
    glove.quaternion.copy(piece(`fore-${i}`).quaternion)
  }

  const spade = piece('spade')
  spade.position.copy(V(grip))
  // Carried, the blade is turned edge on, so it clears the leg beside it.
  spade.quaternion
    .setFromUnitVectors(DOWN, V(sub(tip, grip)).normalize())
    .multiply(new THREE.Quaternion().setFromAxisAngle(DOWN, (Math.PI / 2) * (1 - digging)))
  return most
}

const DOWN = new THREE.Vector3(0, -1, 0)
