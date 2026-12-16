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
// stretches. The arms point from the shoulders to the hands and stretch a
// little to reach them, as drawn characters do.
//
// No DOM here, so `pose_test.ts` runs it under tsx.
import * as THREE from 'three'
import { ARM_LENGTH, HIPS, SHOULDERS, SPADE_LENGTH } from './models'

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

/** At rest: held upright in front of the right hip, inside the walking box. */
export const REST: SpadePose = {
  grip: { x: 0.13, y: 1.12, z: -0.2 },
  tip: { x: 0.13, y: 1.12 - SPADE_LENGTH, z: -0.2 },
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
  const d = sub(p, CHEST)
  const far = Math.max(1e-6, len(d))
  const dir = { x: d.x / far, y: d.y / far, z: d.z / far }
  const back = Math.max(-0.65, Math.min(0.6, far - SPADE_LENGTH))
  const grip = add(CHEST, dir, back)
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
    grip: add(REST.grip, { x: 0.02, y: 0.12, z: -0.05 }),
    tip: add(thrust.tip, { x: 0.38, y: 0.6, z: 0.1 }),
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
  if (t <= 0) return REST
  for (let i = 1; i < keys.length; i++) {
    const [t1, b] = keys[i]
    if (t > t1) continue
    const [t0, a] = keys[i - 1]
    const k = ease((t - t0) / (t1 - t0))
    return fit({ grip: lerp(a.grip, b.grip, k), tip: lerp(a.tip, b.tip, k) })
  }
  return REST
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
  /** Off the ground. */
  aloft: boolean
  spade: SpadePose
  /** The left hand on the shaft, as in a dig; otherwise it hangs. */
  twoHands: boolean
}

const DOWN = new THREE.Vector3(0, -1, 0)
const scratch = new THREE.Vector3()

/** Turns a joint's −y toward a point, stretched to reach it within reason. */
function pointAt(joint: THREE.Object3D, at: P3, length: number) {
  scratch.set(at.x - joint.position.x, at.y - joint.position.y, at.z - joint.position.z)
  const far = scratch.length()
  if (far < 1e-6) return
  joint.quaternion.setFromUnitVectors(DOWN, scratch.divideScalar(far))
  joint.scale.set(1, Math.max(0.55, Math.min(1.45, far / length)), 1)
}

/** Poses the digger's joints, as `buildDigger` names them. */
export function applyStance(figure: THREE.Object3D, stance: Stance): void {
  const swing = stance.aloft ? 0 : Math.sin(stance.stride) * 0.55 * stance.step
  HIPS.forEach((_, i) => {
    const leg = figure.getObjectByName(`leg-${i}`)
    if (!leg) return
    leg.rotation.set(stance.aloft ? -0.35 : i === 0 ? swing : -swing, 0, 0)
  })
  const spade = figure.getObjectByName('spade')
  const { grip, tip } = stance.spade
  if (spade) {
    spade.position.set(grip.x, grip.y, grip.z)
    scratch.set(tip.x - grip.x, tip.y - grip.y, tip.z - grip.z).normalize()
    spade.quaternion.setFromUnitVectors(DOWN, scratch)
  }
  const shaft = len(sub(tip, grip))
  const left: P3 = stance.twoHands
    ? lerp(grip, tip, 0.38 / Math.max(shaft, 1e-6))
    : {
        x: SHOULDERS[0][0] - 0.02,
        y: SHOULDERS[0][1] - ARM_LENGTH,
        z: SHOULDERS[0][2] + Math.sin(stance.stride) * 0.12 * stance.step,
      }
  const hands: P3[] = [left, grip]
  SHOULDERS.forEach((_, i) => {
    const arm = figure.getObjectByName(`arm-${i}`)
    const hand = figure.getObjectByName(`hand-${i}`)
    if (arm) pointAt(arm, hands[i], ARM_LENGTH)
    if (hand) hand.position.set(hands[i].x, hands[i].y, hands[i].z)
  })
}
