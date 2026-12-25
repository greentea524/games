// The first-person head's arithmetic (#206).
//
//   npx tsx voxel-digger/head_test.ts
//
// Three things the descend view rests on, each with a control that must fail.
// The near plane stays inside the head's body, so a wall is never cut open.
// The walk that decides whether a pin is seen through rock visits every cell
// the line passes through. And the outside's light dims as the head goes in.
import { BLOCK } from './block'
import {
  DEEP_RAMP,
  DEEP_SHARE,
  HEAD_FOV,
  HEAD_NEAR,
  HEAD_RADIUS,
  depthInside,
  eyeFov,
  lineOfSight,
  nearCornerDistance,
  outsideShare,
  type Vec3,
} from './head'
import { mulberry32 } from './generate'
import { MOST } from './surface'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

// ## The near plane
//
// Every screen shape from a phone held upright to an ultra-wide monitor. The
// plane's furthest point is a corner, and it must be nearer the eye than the
// head's radius: then the plane is inside the empty sphere round the eye, and
// no wall is ever nearer than that.
const ASPECTS = [0.3, 390 / 844, 0.75, 1, 4 / 3, 16 / 9, 21 / 9, 32 / 9, 4]
const corners = ASPECTS.map((a) => nearCornerDistance(HEAD_NEAR, HEAD_FOV, a))
check(
  'the near plane is inside the head at every screen shape',
  corners.every((d) => d <= HEAD_RADIUS),
  `furthest corner ${Math.max(...corners).toFixed(3)} of ${HEAD_RADIUS}, aspects ${ASPECTS[0]} to ${ASPECTS.at(-1)}`,
)
// The control: a plane at half a cube, which the touch suite also stages and
// sees through a ceiling with.
const control = ASPECTS.map((a) => nearCornerDistance(0.5, HEAD_FOV, a))
check(
  'and a near plane at 0.5 is outside it at every shape',
  control.every((d) => d > HEAD_RADIUS),
  `nearest corner ${Math.min(...control).toFixed(3)}`,
)
// The corner is where it is measured, not the middle: a plane checked by its
// middle alone passes at 0.29 and cuts walls open from its corners.
check(
  "and it is the corner that counts: a plane at 0.29 passes by its middle and not by its corners",
  0.29 <= HEAD_RADIUS && nearCornerDistance(0.29, HEAD_FOV, 1) > HEAD_RADIUS,
  `corner at 0.29: ${nearCornerDistance(0.29, HEAD_FOV, 1).toFixed(3)}`,
)

// The digger's own eyes (#215's yard). The same plane, a field of view that
// opens on an upright screen, and soil drawn up to `MOST` nearer than the cube
// it is on.
const NEAREST = HEAD_RADIUS - MOST
const eyes = ASPECTS.map((a) => nearCornerDistance(HEAD_NEAR, eyeFov(a), a))
check(
  "through the digger's eyes the near plane is short of the nearest soil there can be, at every screen shape",
  eyes.every((d) => d < NEAREST),
  `furthest corner ${Math.max(...eyes).toFixed(3)} of ${NEAREST.toFixed(2)}`,
)
check(
  'the control: a near plane at 0.15 is into it at every shape',
  ASPECTS.every((a) => nearCornerDistance(0.15, eyeFov(a), a) > NEAREST),
)
const across = (a: number) => (2 * Math.atan(Math.tan((eyeFov(a) * Math.PI) / 360) * a) * 180) / Math.PI
check(
  'the eyes see 70 degrees up and down on a wide screen, and at least 44 across on a phone held upright',
  eyeFov(16 / 9) === HEAD_FOV && eyeFov(1) === HEAD_FOV && across(390 / 844) > 44 && across(360 / 800) > 43,
  `${eyeFov(390 / 844).toFixed(0)} by ${across(390 / 844).toFixed(0)} on a phone`,
)
check(
  'the control: at 70 a phone sees 36 across',
  (2 * Math.atan(Math.tan((HEAD_FOV * Math.PI) / 360) * (390 / 844)) * 180) / Math.PI < 37,
)

// ## Line of sight
//
// A pin is faded when rock lies between the head and it. The walk must visit
// every cell the line passes through, the ones it only clips at a corner
// included, or a pin behind the corner of a wall would be drawn as in plain
// view.

const N = BLOCK.size
const cellKey = (x: number, y: number, z: number) => `${x},${y},${z}`
const cellOf = (p: Vec3) => [Math.round(p.x), Math.round(p.y), Math.round(p.z)]

/** A grid from a list of rock cells; everything else is open. */
const grid = (rock: [number, number, number][]) => {
  const set = new Set(rock.map(([x, y, z]) => cellKey(x, y, z)))
  return (x: number, y: number, z: number) => !set.has(cellKey(x, y, z))
}

check('an open row is clear end to end', lineOfSight(grid([]), { x: 0, y: 6, z: 6 }, { x: 12, y: 6, z: 6 }))
check(
  'one cube on the line blocks it',
  !lineOfSight(grid([[6, 6, 6]]), { x: 0, y: 6, z: 6 }, { x: 12, y: 6, z: 6 }),
)
check(
  'and the same cube beside the line does not',
  lineOfSight(grid([[6, 7, 6]]), { x: 0, y: 6, z: 6 }, { x: 12, y: 6, z: 6 }),
)
check(
  "neither end's own cell is tested: a pin at the bottom of its hole, a head in the open",
  lineOfSight(grid([[0, 6, 6], [12, 6, 6]]), { x: 0, y: 6, z: 6 }, { x: 12, y: 6, z: 6 }),
)
check('neighbours see each other', lineOfSight(grid([]), { x: 3, y: 3, z: 3 }, { x: 4, y: 3, z: 3 }))
check(
  'a head outside the block sees in along a straight line',
  lineOfSight(grid([]), { x: 6, y: 6, z: 16.5 }, { x: 6, y: 6, z: 9 }),
)

/**
 * Every cell a segment passes through but its two ends', by sampling it very
 * finely: the slow and obvious way, to hold the walk to.
 */
function sampledCells(from: Vec3, to: Vec3, samples: number): Set<string> {
  const ends = new Set([cellKey(...(cellOf(from) as [number, number, number])), cellKey(...(cellOf(to) as [number, number, number]))])
  const seen = new Set<string>()
  for (let i = 0; i <= samples; i++) {
    const t = i / samples
    const k = cellKey(
      Math.round(from.x + (to.x - from.x) * t),
      Math.round(from.y + (to.y - from.y) * t),
      Math.round(from.z + (to.z - from.z) * t),
    )
    if (!ends.has(k)) seen.add(k)
  }
  return seen
}

/** The cells a walk asks about, in order. */
function walked(walk: typeof lineOfSight, from: Vec3, to: Vec3): string[] {
  const asked: string[] = []
  walk(
    (x, y, z) => {
      asked.push(cellKey(x, y, z))
      return true
    },
    from,
    to,
  )
  return asked
}

/**
 * The control: a walk that steps along the line a cube at a time and asks
 * about the cell at each step. It is the obvious way to write this, and it
 * misses a cell the line only clips at a corner.
 */
const steppedWalk: typeof lineOfSight = (open, from, to) => {
  const length = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z)
  const steps = Math.ceil(length)
  const ends = new Set([cellKey(...(cellOf(from) as [number, number, number])), cellKey(...(cellOf(to) as [number, number, number]))])
  for (let i = 1; i < steps; i++) {
    const t = i / steps
    const [x, y, z] = [from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t, from.z + (to.z - from.z) * t].map(Math.round)
    if (ends.has(cellKey(x, y, z))) continue
    if (!open(x, y, z)) return false
  }
  return true
}

/** Segments from anywhere round the block to a cell's middle: a head and a pin. */
function segments(count: number, seed: number): [Vec3, Vec3][] {
  const rand = mulberry32(seed)
  const out: [Vec3, Vec3][] = []
  while (out.length < count) {
    const from = { x: -4 + rand() * (N + 8), y: -4 + rand() * (N + 8), z: -4 + rand() * (N + 8) }
    const to = { x: Math.floor(rand() * N), y: Math.floor(rand() * N), z: Math.floor(rand() * N) }
    // The walk's answer at an exact seam is a choice; samples cannot judge it.
    if ([from.x, from.y, from.z].some((v) => Math.abs((v % 1) - 0.5) < 1e-6)) continue
    out.push([from, to])
  }
  return out
}

function holdsToSampling(walk: typeof lineOfSight, cases: [Vec3, Vec3][]) {
  let missed = 0
  let wrongCount = 0
  let example = ''
  for (const [from, to] of cases) {
    const asked = walked(walk, from, to)
    const set = new Set(asked)
    const sampled = sampledCells(from, to, 4000)
    const miss = [...sampled].filter((k) => !set.has(k))
    if (miss.length) {
      missed++
      if (!example) example = `${JSON.stringify(from)} to ${JSON.stringify(to)} misses ${miss[0]}`
    }
    const [a, b] = [cellOf(from), cellOf(to)]
    const between = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) - 1
    if (asked.length !== Math.max(0, between)) wrongCount++
  }
  return { missed, wrongCount, example }
}

const cases = segments(2000, 206)
const walk = holdsToSampling(lineOfSight, cases)
check(
  'the walk visits every cell a finely sampled line passes through',
  walk.missed === 0,
  walk.missed ? `${walk.missed} of ${cases.length}: ${walk.example}` : `${cases.length} lines from round the block`,
)
check(
  'and asks about exactly as many cells as lie between the ends, one face at a time',
  walk.wrongCount === 0,
  `${walk.wrongCount} of ${cases.length} wrong`,
)
const stepped = holdsToSampling(steppedWalk, cases)
check(
  'the control, a walk that steps a cube at a time, misses cells the line clips',
  stepped.missed > 0,
  `${stepped.missed} of ${cases.length} lines`,
)
// And what that costs a player: a pin behind the corner of a wall. The line
// from (0, 0.1) to (3, 1) crosses a corner of cell (1, 1), between two of the
// control's steps.
const corner = grid([[1, 1, 6]])
const head = { x: 0, y: 0.1, z: 6 }
const pin = { x: 3, y: 1, z: 6 }
check(
  'so a pin behind the corner of a wall is behind rock, where the control sees it',
  !lineOfSight(corner, head, pin) && steppedWalk(corner, head, pin),
)

// ## The outside's light
const middle = (N - 1) / 2
check('the middle of the block is its depth from every face', depthInside({ x: middle, y: middle, z: middle }, N) === N / 2)
check('on a face the depth is 0, outside it is below', depthInside({ x: -0.5, y: 6, z: 6 }, N) === 0 && depthInside({ x: 6, y: 6, z: 14 }, N) < 0)
check('outside the block, all of the outside light', outsideShare({ x: 6, y: 6, z: 16 }, N) === 1)
check('at a hole\'s mouth, still all of it', outsideShare({ x: 6, y: 6, z: N - 0.5 }, N) === 1)
check(
  `deep inside, ${DEEP_SHARE} of it`,
  Math.abs(outsideShare({ x: middle, y: middle, z: middle }, N) - DEEP_SHARE) < 1e-12 &&
    Math.abs(outsideShare({ x: 6, y: 6, z: N - 0.5 - DEEP_RAMP }, N) - DEEP_SHARE) < 1e-12,
)
let falls = true
let last = 2
for (let z = N + 3; z >= middle; z -= 0.05) {
  const s = outsideShare({ x: middle, y: middle, z }, N)
  if (s > last + 1e-12) falls = false
  last = s
}
check('and it never rises as the head goes in', falls)

if (!ok) {
  console.log('\nHEAD CHECKS FAILED')
  process.exit(1)
}
console.log('\nALL HEAD CHECKS PASS')
