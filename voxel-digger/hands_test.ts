// The spade in first person: what the digger sees of its own hands.
//
//   npx tsx voxel-digger/hands_test.ts
//
// All of it is in the eye's frame: the eye at the origin, looking down −z. The
// faults to look for are ones a still picture can miss: a sleeve that ends in
// the air, a spade that leaves the picture as it goes in, a hand off the
// shaft, or a blade across the middle, where the player is looking.
import * as THREE from 'three'
import { FOREARM, SPADE_LENGTH, UPPER_ARM } from './figure'
import {
  CARRIED,
  DRIVEN_AT,
  HELD,
  LEVERED_AT,
  NEAR_SHARE,
  STRIKE_WITHIN,
  SUNK,
  buildHands,
  carriedPose,
  cutAt,
  poseHands,
  scoopPose,
  strikeAt,
} from './hands'
import { HEAD_FAR, HEAD_NEAR, HEAD_RADIUS, eyeFov, nearCornerDistance } from './head'
import { mulberry32 } from './generate'
import { DIG_TIME, DIP_TIME, type P3, type SpadePose } from './pose'
import { MOST } from './surface'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const V = (p: P3) => new THREE.Vector3(p.x, p.y, p.z)
const { group, cut } = buildHands()
const piece = (name: string) => group.getObjectByName(`held-${name}`) as THREE.Mesh
/** Every vertex of a piece, where it is drawn. */
function pointsOf(name: string): THREE.Vector3[] {
  const mesh = piece(name)
  const at = mesh.geometry.getAttribute('position') as THREE.BufferAttribute
  return Array.from({ length: at.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld))
}
function pose(p: SpadePose): void {
  poseHands(group, p)
  group.updateMatrixWorld(true)
}
/** Where a point is in the picture: 0, 0 its middle and 1 its edges. Null behind the near plane. */
function onScreen(p: THREE.Vector3, aspect: number): { x: number; y: number } | null {
  if (p.z > -HEAD_NEAR) return null
  const t = Math.tan((eyeFov(aspect) * Math.PI) / 360)
  return { x: p.x / -p.z / (t * aspect), y: p.y / -p.z / t }
}
const inside = (at: { x: number; y: number } | null) => !!at && Math.abs(at.x) < 1 && Math.abs(at.y) < 1

const SHAPES: [string, number][] = [
  ['an upright phone', 390 / 844],
  ['a phone on its side', 844 / 390],
  ['a desktop', 1280 / 800],
]
const WIDEST = 32 / 9

// ------------------------------------------------- where a scoop goes in
//
// Faces as the game meets them: an eye anywhere over a yard of cubes, at
// least its body's 0.3 from the face, looking at a point of it within reach.

interface Strike {
  eye: P3
  look: P3
  middle: P3
  axis: 0 | 1 | 2
  /** World to eye. */
  toEye: THREE.Matrix4
}
const rand = mulberry32(2611)
const strikes: Strike[] = []
while (strikes.length < 600) {
  const axis = Math.floor(rand() * 3) as 0 | 1 | 2
  const dir = axis === 1 ? (rand() < 0.8 ? -1 : 1) : rand() < 0.5 ? -1 : 1
  const eye = { x: 0, y: 0, z: 0 }
  const far = HEAD_RADIUS + rand() * 1.4
  const point = [rand() * 1.6 - 0.8, rand() * 1.6 - 0.8, rand() * 1.6 - 0.8]
  point[axis] = dir * far
  const look = V({ x: point[0], y: point[1], z: point[2] }).normalize()
  if (Math.abs(Math.asin(look.y)) > 1.4) continue
  const middle = point.map((v, i) => (i === axis ? v : v + rand() - 0.5))
  const turn = new THREE.Euler(Math.asin(look.y), Math.atan2(-look.x, -look.z), 0, 'YXZ')
  strikes.push({
    eye,
    look,
    middle: { x: middle[0], y: middle[1], z: middle[2] },
    axis,
    toEye: new THREE.Matrix4().makeRotationFromEuler(turn).invert(),
  })
}
const seen = (s: Strike, p: P3) => V(p).applyMatrix4(s.toEye)
const struck = (s: Strike) => strikeAt(s.eye, s.look, s.middle, s.axis)

{
  const xyz = (p: P3) => [p.x, p.y, p.z]
  const off = strikes.map((s) => {
    const a = xyz(struck(s))
    const m = xyz(s.middle)
    return { plane: Math.abs(a[s.axis] - m[s.axis]), along: Math.max(...a.map((v, i) => (i === s.axis ? 0 : Math.abs(v - m[i])))) }
  })
  check(
    `a scoop goes in on the face, no further than ${STRIKE_WITHIN} from its middle`,
    off.every((o) => o.plane < 1e-9 && o.along <= STRIKE_WITHIN + 1e-9),
    `${strikes.length} faces, ${Math.max(...off.map((o) => o.along)).toFixed(2)} at the most`,
  )
  for (const [name, aspect] of SHAPES) {
    const out = strikes.filter((s) => !inside(onScreen(seen(s, struck(s)), aspect))).length
    const middle = strikes.filter((s) => !inside(onScreen(seen(s, s.middle), aspect))).length
    check(`and in the picture, on ${name}`, out === 0, `${out} outside`)
    check(`the control: driven at the middle of the face, some leave it, on ${name}`, middle > 0, `${middle} of ${strikes.length} outside`)
  }
}

// ------------------------------------------------- the scoop

const moments = (time: number) => Array.from({ length: 41 }, (_, i) => (i / 40) * time)
{
  let length = 0
  let shy = 0
  let offShaft = 0
  let handGap = 0
  let ends = 0
  for (const s of strikes.slice(0, 200)) {
    const at = seen(s, struck(s))
    const driven = scoopPose(at, DRIVEN_AT, false)
    // Through the point it goes in at, and `SUNK` past it.
    const line = V(driven.tip).sub(V(driven.grip)).normalize()
    shy = Math.max(shy, V(driven.tip).addScaledVector(line, -SUNK).distanceTo(at))
    for (const reduced of [false, true]) {
      const time = reduced ? DIP_TIME : DIG_TIME
      for (const t of moments(time)) {
        const p = scoopPose(at, t, reduced)
        length = Math.max(length, Math.abs(V(p.tip).distanceTo(V(p.grip)) - SPADE_LENGTH))
        pose(p)
        for (const i of [0, 1]) {
          const hand = piece(`hand-${i}`).position
          const along = hand.clone().sub(V(p.grip))
          const shaft = V(p.tip).sub(V(p.grip)).normalize()
          offShaft = Math.max(offShaft, along.addScaledVector(shaft, -along.dot(shaft)).length())
          const wrist = new THREE.Vector3(0, -FOREARM, 0).applyMatrix4(piece(`fore-${i}`).matrixWorld)
          handGap = Math.max(handGap, wrist.distanceTo(hand))
          const elbow = new THREE.Vector3(0, -UPPER_ARM, 0).applyMatrix4(piece(`upper-${i}`).matrixWorld)
          handGap = Math.max(handGap, elbow.distanceTo(piece(`fore-${i}`).position))
        }
      }
      ends = Math.max(ends, V(scoopPose(at, 0, reduced).tip).distanceTo(V(CARRIED.tip)), V(scoopPose(at, time, reduced).tip).distanceTo(V(CARRIED.tip)))
    }
  }
  check(`by ${DRIVEN_AT} s the blade is through the point and ${SUNK} into the soil`, shy < 1e-6, `${shy.toExponential(1)} off`)
  check('the spade is the same length all through a scoop', length < 1e-6, `${length.toExponential(1)} off`)
  check('both hands stay on the shaft, and each arm meets at its elbow and wrist', offShaft < 1e-6 && handGap < 1e-4, `${offShaft.toExponential(1)} off the shaft, ${handGap.toExponential(1)} apart`)
  check('and a scoop starts and ends as the spade is carried', ends < 1e-6, `${ends.toExponential(1)} off`)
}

{
  // The sleeves come up from out of the picture. Brought forward with a hand
  // that is further than an arm is long, the shoulder was in it.
  let open = 0
  let old = 0
  let n = 0
  for (const s of strikes.slice(0, 200)) {
    const at = seen(s, struck(s))
    for (const t of moments(DIG_TIME)) {
      pose(scoopPose(at, t, false))
      n++
      for (const i of [0, 1]) {
        const shoulder = piece(`upper-${i}`).position
        const hand = piece(`hand-${i}`).position
        if (SHAPES.some(([, a]) => inside(onScreen(shoulder, a)))) open++
        const out = hand.clone().sub(shoulder)
        const spare = Math.max(0, out.length() - (UPPER_ARM + FOREARM) * 0.97)
        if (SHAPES.some(([, a]) => inside(onScreen(shoulder.clone().addScaledVector(out.normalize(), spare), a)))) old++
      }
    }
  }
  check('no sleeve ends inside the picture, at any moment of a scoop', open === 0, `${n} moments`)
  check('the control: shoulders that come forward with the hands are seen', old > 0, `${old} times`)
}

// ------------------------------------------------- carried

{
  const strides = [CARRIED, ...Array.from({ length: 24 }, (_, i) => carriedPose((i / 24) * Math.PI * 2, 1))]
  for (const [name, aspect] of SHAPES) {
    let nearest = 9
    let hands = 9
    for (const p of strides) {
      pose(p)
      for (const held of HELD)
        for (const v of pointsOf(held)) {
          const at = onScreen(v, aspect)
          // In shares of the picture's height, so a wide one is not flattered.
          if (at) nearest = Math.min(nearest, Math.hypot(at.x * aspect, at.y))
        }
      const glove = pointsOf('hand-0')
      hands = Math.min(hands, glove.filter((v) => inside(onScreen(v, aspect))).length / glove.length)
    }
    check(`carried, the spade stays clear of the middle of the picture, on ${name}`, nearest > 0.15, `${nearest.toFixed(2)} of half its height away`)
    // On an upright phone the hands are under the Dig button.
    if (aspect > 1) check(`and a hand is seen on it, on ${name}`, hands > 0.5, `${(hands * 100).toFixed(0)}% of the glove in the picture`)
  }
}

// ------------------------------------------------- the blade in the soil

{
  const face = { middle: { x: 0.1, y: -0.2, z: -0.9 }, inward: { x: 0, y: -0.6, z: -0.8 } }
  const past = (p: P3) => p.x * cut.x + p.y * cut.y + p.z * cut.z - cut.w
  cutAt(cut, 0, face)
  const whole = past(CARRIED.tip)
  cutAt(cut, DRIVEN_AT, face)
  const p = scoopPose(face.middle, DRIVEN_AT, false)
  const at = face.middle.y * cut.y + face.middle.z * cut.z
  check('a carried blade is whole, and one driven in is cut off at the face', whole <= 1e-9 && past(p.tip) > SUNK * 0.5 && Math.abs(cut.w - at) < 1e-9, `the tip ${past(p.tip).toFixed(2)} past it`)
  // Against a wall nearer than the blade reaches, it is past the wall before
  // it is swung: drawn over it, and a cut there at once would snap it off.
  const wall = { middle: { x: 0, y: 0, z: -0.35 }, inward: { x: 0, y: 0, z: -1 } }
  cutAt(cut, 0, wall)
  const first = past(CARRIED.tip)
  cutAt(cut, DRIVEN_AT, wall)
  check('against a wall it is whole as the scoop starts, and the cut has closed to the wall once it is in', first <= 1e-9 && Math.abs(cut.w - 0.35) < 1e-9)
  cutAt(cut, LEVERED_AT, face)
  const levering = cut.w < 10
  cutAt(cut, 0.4, face)
  check('it is still cut as it levers, and whole again tossing', levering && cut.w > 1e5)
}

// ------------------------------------------------- over the world
//
// The hands are drawn into the near end of the depth range. Soil nearer than
// that end would be drawn over them.
{
  const nearest = HEAD_RADIUS - MOST
  /** The depth of something at the picture's corner, that far from the eye. */
  const depthAt = (distance: number, aspect: number) => {
    const along = (distance * HEAD_NEAR) / nearCornerDistance(HEAD_NEAR, eyeFov(aspect), aspect)
    return (1 / HEAD_NEAR - 1 / along) / (1 / HEAD_NEAR - 1 / HEAD_FAR)
  }
  const depths = [...SHAPES.map(([, a]) => a), 9 / 32, WIDEST].map((a) => depthAt(nearest, a))
  check('the nearest soil there can be is behind the hands, at the corners of every picture', Math.min(...depths) > NEAR_SHARE, `at ${Math.min(...depths).toFixed(2)} of the range, the hands within ${NEAR_SHARE}`)
}

console.log(ok ? '\nALL HAND CHECKS PASSED' : '\nHAND CHECKS FAILED')
process.exit(ok ? 0 : 1)
