// The spade in the digger's hands, as the digger sees it: the first-person
// view.
//
// Seen from its own eyes the digger's body is not drawn, so this is all of it
// a player has: two arms up from the foot of the picture and the spade across
// it. They are the figure's own pieces (`figure.ts`) and the same scoop, to
// the same clock (`pose.ts`): in to the face, a lever, a toss aside, and
// back. A dip toward the face and back under reduced motion.
//
// Everything here is in the eye's frame: the eye at the origin, looking down
// −z, +x to the right and +y up, a cube to a unit. The game puts the group
// where the camera is, turned as it is.
//
// The hands are nearer than the soil is allowed to be only some of the time:
// a digger against a wall has its eye 0.3 of a cube from it, and the spade is
// longer than that. So they are drawn over the world, by giving them the near
// end of the depth range, and the blade is cut off at the face it is driven
// into, or it would be seen whole through the soil it is in.
//
// No DOM here, so `hands_test.ts` runs it under tsx.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { FOREARM, PIECES, SPADE_LENGTH, UPPER_ARM, type Piece } from './figure'
import { DIG_TIME, DIP_LIFT, DIP_SHARE, DIP_TIME, along, fit, hang, reach, type P3, type SpadePose } from './pose'

const add = (a: P3, b: P3, k = 1): P3 => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k })
const sub = (a: P3, b: P3): P3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const len = (a: P3): number => Math.hypot(a.x, a.y, a.z)
const lerp = (a: P3, b: P3, t: number): P3 => add(a, sub(b, a), t)

/**
 * Carried: low on the right, the blade ahead and turned up a little, clear of
 * the middle of the picture, and high enough for the left hand to be in it. A
 * spade with no hand on it hung there by itself.
 */
export const CARRIED: SpadePose = fit({ grip: { x: 0.36, y: -0.42, z: -0.24 }, tip: { x: 0.17, y: -0.31, z: -1.28 } })

/** How far the blade goes into the soil, in cubes. */
export const SUNK = 0.17

/** Where the spade is pushed from: under the eye and to its right, so the shaft never crosses the eye. */
const FROM: P3 = { x: 0.26, y: -0.4, z: 0 }

/**
 * Driven into a face: the blade through `target`, which is on the face, and
 * `SUNK` past it, the grip back along the line to the right hip. A face nearer
 * than the spade is long has the grip behind the eye, out of the picture.
 */
export function drivenPose(target: P3): SpadePose {
  const d = sub(FROM, target)
  const far = Math.max(1e-6, len(d))
  const tip = add(target, d, -SUNK / far)
  return { tip, grip: add(tip, d, SPADE_LENGTH / far) }
}

/** How far from a face's middle the spade may go in, along it. */
export const STRIKE_WITHIN = 0.3

/**
 * Where the spade goes into a face: where the look meets it, kept off its
 * edges. Aimed at the middle, as the figure's is, it left the picture: a wall
 * at arm's length is larger than the picture, and its middle can be out of it.
 */
export function strikeAt(eye: P3, look: P3, middle: P3, axis: 0 | 1 | 2): P3 {
  const e = [eye.x, eye.y, eye.z]
  const d = [look.x, look.y, look.z]
  const m = [middle.x, middle.y, middle.z]
  const far = Math.abs(d[axis]) < 1e-6 ? 0 : (m[axis] - e[axis]) / d[axis]
  const on = m.map((v, i) => (i === axis || far <= 0 ? v : Math.max(v - STRIKE_WITHIN, Math.min(v + STRIKE_WITHIN, e[i] + d[i] * far))))
  return { x: on[0], y: on[1], z: on[2] }
}

/** The lever: the grip pushed down and the tip where it was. */
const levered = (driven: SpadePose): SpadePose => fitFromTip({ grip: add(driven.grip, { x: 0.02, y: -0.22, z: 0.04 }), tip: driven.tip })

/** The toss: lifted out and swung up to the right. */
const tossed = (driven: SpadePose): SpadePose => fit({ grip: { x: 0.2, y: -0.42, z: -0.3 }, tip: add(driven.tip, { x: 0.62, y: 0.34, z: 0.1 }) })

/** A spade put back to its own length from its tip, which stays where it is. */
function fitFromTip(pose: SpadePose): SpadePose {
  const back = fit({ grip: pose.tip, tip: pose.grip })
  return { grip: back.tip, tip: pose.tip }
}

/** When the blade is all the way in, and when the lever is at its end, in seconds. */
export const DRIVEN_AT = 0.15
export const LEVERED_AT = 0.27

/** The spade `t` seconds into a scoop of the face it goes into at `target`, in the eye's frame. */
export function scoopPose(target: P3, t: number, reduced: boolean): SpadePose {
  const driven = drivenPose(target)
  if (reduced) {
    const dip = fit({ grip: lerp(CARRIED.grip, driven.grip, DIP_SHARE), tip: lerp(CARRIED.tip, driven.tip, DIP_SHARE) })
    return along(
      [
        [0, CARRIED],
        [DIP_LIFT, dip],
        [DIP_TIME, CARRIED],
      ],
      t,
    )
  }
  return along(
    [
      [0, CARRIED],
      [DRIVEN_AT, driven],
      [LEVERED_AT, levered(driven)],
      [0.4, tossed(driven)],
      [DIG_TIME, CARRIED],
    ],
    t,
  )
}

/**
 * Carried at a walk: the spade rides up and down with each step and across
 * with each pair, a little. The eye itself does not move: a view that nods
 * with every step makes some people ill.
 */
export function carriedPose(stride: number, step: number): SpadePose {
  const sway = { x: 0.014 * step * Math.sin(stride), y: -0.016 * step * Math.abs(Math.cos(stride)), z: 0 }
  return { grip: add(CARRIED.grip, sway), tip: add(CARRIED.tip, sway, 1.6) }
}

/** The pieces of the figure a player sees of themselves. */
export const HELD: readonly Piece[] = ['spade', 'upper-0', 'upper-1', 'fore-0', 'fore-1', 'hand-0', 'hand-1']

/** The shoulders, in the eye's frame, with the spade carried. */
const SHOULDERS = [
  { x: -0.24, y: -0.5, z: 0.06 },
  { x: 0.28, y: -0.5, z: 0.1 },
] as const
/** Where the left hand holds the shaft, down from the grip. */
const LEFT_AT = 0.42

const V = (p: P3) => new THREE.Vector3(p.x, p.y, p.z)
const DOWN = new THREE.Vector3(0, -1, 0)
const UP = new THREE.Vector3(0, 1, 0)

/**
 * The arms and the spade, all of one material, loose until `poseHands`.
 *
 * `cut` is a plane in the eye's frame, (x, y, z) its way out of the eye and w
 * its distance along that: nothing past it is drawn. A cut in the shader and
 * not one of three's clipping planes, because those are not counted when the
 * stage starts the shaders, and the spade's would be compiled as it is first
 * seen.
 */
export function buildHands(): { group: THREE.Group; cut: THREE.Vector4 } {
  const group = new THREE.Group()
  group.name = 'hands'
  const cut = new THREE.Vector4(0, 0, -1, 1e6)
  const material = new THREE.MeshLambertMaterial({ vertexColors: true })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uCut = { value: cut }
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec4 uCut;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  if (dot(-vViewPosition, uCut.xyz) > uCut.w) discard;')
  }
  material.customProgramCacheKey = () => 'deep-signal-hands'
  for (const name of HELD) {
    const geometry = mergeGeometries(PIECES[name]())
    if (!geometry) throw new Error(`the ${name} in the digger's hands has parts that do not merge`)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = `held-${name}`
    mesh.frustumCulled = false
    // Last, over everything: the near end of the depth range is theirs.
    mesh.renderOrder = 5
    mesh.onBeforeRender = (renderer) => renderer.getContext().depthRange(0, NEAR_SHARE)
    mesh.onAfterRender = (renderer) => renderer.getContext().depthRange(0, 1)
    group.add(mesh)
  }
  return { group, cut }
}

/**
 * The share of the depth range the hands are drawn into. What is `d` from the
 * eye, along its look, has a depth of about 1 − near ⁄ d. With the near plane
 * at 0.05, a tenth of the range is everything nearer than 0.056, and soil is
 * never that near, at the corners of the widest picture either.
 */
export const NEAR_SHARE = 0.1

/** Puts the arms on the spade. Returns how many times its length the longest sleeve is drawn, 1 when both arms reach. */
export function poseHands(group: THREE.Object3D, pose: SpadePose): number {
  const piece = (name: Piece) => group.getObjectByName(`held-${name}`)!
  const { grip, tip } = pose
  const shaft = V(sub(tip, grip)).normalize()
  const spade = piece('spade')
  spade.position.copy(V(grip))
  // The blade flat to the ground as far as its line allows: dish side up.
  const across = shaft.clone().cross(UP)
  if (across.lengthSq() < 1e-6) across.set(1, 0, 0)
  across.normalize()
  const back = shaft.clone().negate()
  spade.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, back, across.clone().cross(back)))

  let most = 1
  for (const i of [0, 1] as const) {
    const hand = i === 1 ? V(grip) : V(grip).addScaledVector(shaft, LEFT_AT)
    // The shoulder stays out of the picture. Brought forward with a hand that
    // is further than an arm is long, it was seen: a sleeve ending in the air.
    // So the forearm keeps its length and the sleeve behind it is drawn long.
    const shoulder = V(SHOULDERS[i])
    const out = shoulder.clone().sub(hand)
    if (out.length() > (UPPER_ARM + FOREARM) * 0.97) {
      const elbow = hand.clone().addScaledVector(out.normalize(), FOREARM)
      hang(piece(`upper-${i}`), shoulder, elbow, DOWN, UPPER_ARM)
      hang(piece(`fore-${i}`), elbow, hand, DOWN, FOREARM)
      most = Math.max(most, shoulder.distanceTo(elbow) / UPPER_ARM)
    } else {
      const bend = new THREE.Vector3(i === 0 ? -0.7 : 0.7, -1, 0.2)
      most = Math.max(most, reach(piece(`upper-${i}`), piece(`fore-${i}`), shoulder, hand, bend, UPPER_ARM, FOREARM, DOWN))
    }
    const glove = piece(`hand-${i}`)
    glove.position.copy(hand)
    glove.quaternion.copy(piece(`fore-${i}`).quaternion)
  }
  return most
}

const dot = (a: P3, b: P3): number => a.x * b.x + a.y * b.y + a.z * b.z

/**
 * Cuts the blade off at the face it is in, `t` seconds into a scoop: past the
 * face is soil. The face is its middle and its way in, in the eye's frame, and
 * null when there is nothing for the blade to be in.
 *
 * Carried in front of a wall the blade is already past it, drawn over it, and
 * a cut there at once would take a piece off it. So the cut starts at the
 * tip and closes to the face as the blade is driven in.
 */
export function cutAt(cut: THREE.Vector4, t: number, face: { middle: P3; inward: P3 } | null): void {
  if (!face || t > CUT_UNTIL) {
    cut.set(0, 0, -1, 1e6)
    return
  }
  const at = dot(face.middle, face.inward)
  const past = Math.max(0, dot(CARRIED.tip, face.inward) - at)
  cut.set(face.inward.x, face.inward.y, face.inward.z, at + past * Math.max(0, 1 - t / DRIVEN_AT))
}
/** By when the blade is out of the soil again, tossing. */
const CUT_UNTIL = 0.36
