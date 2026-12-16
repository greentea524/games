// Deep Signal's yard camera stays out of soil (#215).
//
//   npx tsx voxel-digger/camera_test.ts
//
// The camera stands behind the digger along the line it looks down, comes in
// where soil is in the way, and in a pit looks down from over the rim. The
// game places it with these same functions each frame (`game.ts`'s
// `placeYardCamera`), so this places it the same way: at every spot the
// solver's digger stands to take a cube, over the first rounds it plays, and
// in three staged places, a lawn, a shaft and a crawlway.
//
// Two controls. A camera held at its full distance, never coming in, is in
// soil at a good share of those spots. And a camera that may look down no
// steeper than −1.42, as first written, sits inside the digger's hat at the
// foot of a shaft one cube wide: the line back leaves the shaft through its
// wall a cube up.
import { PLOT, heightOf as depthOf, key } from './block'
import { generateLayout } from './generate'
import type { View } from './hunt'
import { planScoop, playScoops, spaceOf } from './solve'
import {
  DUCK_HEIGHT,
  STAND_HEIGHT,
  aim,
  cellSolid,
  eyeIn,
  faceMiddle,
  standsToDig,
  type Space,
} from './walk'
import {
  BOOM,
  MARGIN,
  PIT_CLEAR,
  STEEPEST,
  backOf,
  clearAt,
  clearLength,
  followPoint,
  pitchFor,
  type Solid,
} from './camera'
import type { Vec3 } from './head'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const N = PLOT.size
const H = depthOf(PLOT)
/** Rounds of the solver played. */
const ROUNDS = 12
/**
 * How far the near plane's corners reach from the camera: 0.05 out at a 55°
 * field, on a screen up to 2.2 times as wide as it is tall. A box this size
 * round the camera clear of soil is a near plane that never cuts into it.
 */
const NEAR = Math.hypot(0.05, 0.05 * Math.tan((27.5 * Math.PI) / 180), 0.05 * Math.tan((27.5 * Math.PI) / 180) * 2.2)
/** The old steepest pitch, the control in shafts. */
const OLD_STEEPEST = -1.42
/** A camera nearer the follow point than this is inside the digger: its hat's brim is 0.24 across the middle. */
const IN_THE_HAT = 0.6

/** What the camera may not enter, as `game.ts` has it: the plot's rock, and the lawn and all under it. */
const cameraSolidOf = (removed: ReadonlySet<number>): Solid => (x, y, z) => {
  if (x >= 0 && y >= 0 && z >= 0 && x < N && y < H && z < N) return !removed.has(key(PLOT, x, y, z))
  return y < H
}

interface Shot {
  at: Vec3
  boom: number
  pitch: number
}

/**
 * Where the camera stands for a digger with its feet at `feet`, looking at
 * `yaw` and `pitch`: `game.ts`'s placement, settled, with no spring between.
 * `full` holds it at its full distance along the digger's own look.
 */
function cameraFor(
  solid: Solid,
  space: Space,
  feet: Vec3,
  yaw: number,
  pitch: number,
  options: { full?: boolean; steepest?: number } = {},
): Shot {
  const ducked = cellSolid(space, Math.round(feet.x), Math.round(feet.y + 0.5) + 1, Math.round(feet.z))
  const height = ducked ? DUCK_HEIGHT : STAND_HEIGHT
  const from = followPoint(solid, feet, height, yaw)
  const inPit = feet.y < H - 0.5 - 0.3
  const look = options.full ? Math.max(-1.35, Math.min(0.45, pitch)) : pitchFor(solid, from, yaw, pitch, inPit, options.steepest)
  const back = backOf(yaw, look)
  const boom = options.full ? BOOM : clearLength(solid, from, back, BOOM)
  return { at: { x: from.x + back.x * boom, y: from.y + back.y * boom, z: from.z + back.z * boom }, boom, pitch: look }
}

const inSoil = (solid: Solid, shot: Shot) => !clearAt(solid, shot.at, NEAR)

// ---------------------------------------------------------------- staged

console.log('three places')

{
  const removed = new Set<number>()
  const solid = cameraSolidOf(removed)
  const space: Space = { size: N, height: H, yard: true, solid: (x, y, z) => !removed.has(key(PLOT, x, y, z)) }
  const lawn = cameraFor(solid, space, { x: 6, y: H - 0.5, z: 6 }, 0.35, -0.95)
  check(
    'on the lawn, the camera stands back its full distance at the digger’s own pitch',
    Math.abs(lawn.boom - BOOM) < 1e-9 && Math.abs(lawn.pitch + 0.95) < 1e-9 && !inSoil(solid, lawn),
    `boom ${lawn.boom.toFixed(2)}, pitch ${lawn.pitch.toFixed(2)}`,
  )

  // A shaft one cube wide, four deep, with the digger at its foot.
  for (let y = H - 1; y >= H - 4; y--) removed.add(key(PLOT, 6, y, 5))
  const feet = { x: 6, y: H - 4.5, z: 5 }
  const shaft = cameraFor(solid, space, feet, 0.35, -1.4)
  check(
    'at the foot of a shaft one cube wide, it looks down the shaft from over the rim',
    !inSoil(solid, shaft) && shaft.boom >= PIT_CLEAR && shaft.at.y > H - 0.5,
    `boom ${shaft.boom.toFixed(2)}, pitch ${shaft.pitch.toFixed(3)}, camera ${shaft.at.y.toFixed(2)} high against the lawn's ${H - 0.5}`,
  )
  const old = cameraFor(solid, space, feet, 0.35, -1.4, { steepest: OLD_STEEPEST })
  check(
    `control: no steeper than ${OLD_STEEPEST}, it is in the digger’s hat`,
    old.boom < IN_THE_HAT,
    `boom ${old.boom.toFixed(2)}`,
  )

  // A crawlway one cube high off the shaft's foot, the digger ducked in it.
  removed.add(key(PLOT, 6, H - 4, 4))
  removed.add(key(PLOT, 6, H - 4, 3))
  const crawl = cameraFor(solid, space, { x: 6, y: H - 4.5, z: 3 }, 0, -0.1)
  check(
    'in a crawlway one cube high, it comes in behind the digger and stays out of the rock',
    !inSoil(solid, crawl) && crawl.boom < BOOM,
    `boom ${crawl.boom.toFixed(2)}: back along the crawlway into the shaft`,
  )
  const crawlFull = cameraFor(solid, space, { x: 6, y: H - 4.5, z: 3 }, 0, -0.1, { full: true })
  check('control: held at its full distance there, it is in the rock', inSoil(solid, crawlFull))
}

// ---------------------------------------------------------------- played

console.log(`\nthe solver's first ${ROUNDS} rounds, at every spot it can dig each cube from`)

{
  const started = performance.now()
  let shots = 0
  let stuck = 0
  let full = 0
  let fullInSoil = 0
  let hat = 0
  let oldHat = 0
  let inPits = 0
  const where: string[] = []
  for (let seed = 0; seed < ROUNDS; seed++) {
    const { layout } = generateLayout(seed, PLOT)
    playScoops(layout, (view: View) => {
      const k = planScoop(view)
      if (k === null) return k
      const space = spaceOf(view)
      const solid = cameraSolidOf(view.removed)
      const c = { x: Math.floor(k / (H * N)), y: Math.floor(k / N) % H, z: k % N }
      for (const spot of standsToDig(space, c.x, c.y, c.z)) {
        const [sx, sy, sz] = spot.cell
        const feet = { x: sx, y: sy - 0.5, z: sz }
        const look = aim(eyeIn(space, sx, sy, sz), faceMiddle(spot.face), 0)
        const shot = cameraFor(solid, space, feet, look.yaw, look.pitch)
        shots++
        if (feet.y < H - 0.5 - 0.3) inPits++
        if (inSoil(solid, shot)) {
          stuck++
          if (where.length < 3) where.push(`seed ${seed} at ${sx},${sy},${sz}`)
        }
        if (shot.boom >= BOOM - 1e-9) full++
        if (shot.boom < IN_THE_HAT) hat++
        if (inSoil(solid, cameraFor(solid, space, feet, look.yaw, look.pitch, { full: true }))) fullInSoil++
        if (cameraFor(solid, space, feet, look.yaw, look.pitch, { steepest: OLD_STEEPEST }).boom < IN_THE_HAT) oldHat++
      }
      return k
    })
  }
  const pct = (n: number) => `${((100 * n) / shots).toFixed(1)}%`
  check(
    'the camera is never in soil',
    shots > 0 && stuck === 0,
    `${stuck} of ${shots} spots, ${inPits} of them down in the plot; ${((performance.now() - started) / 1000).toFixed(1)} s${where.length ? '; ' + where.join(', ') : ''}`,
  )
  check('control: held at its full distance, it is in soil at one spot in twenty', fullInSoil > shots / 20, `${fullInSoil}, ${pct(fullInSoil)}`)
  // Nearer than the hat's brim the game fades the digger; in a crawlway there
  // is nowhere else for a camera behind it to be.
  check(
    'it stands back its full distance at most of them',
    full > shots / 2,
    `full distance at ${pct(full)}; nearer than ${IN_THE_HAT} at ${hat} (${pct(hat)}), against ${oldHat} no steeper than ${OLD_STEEPEST}`,
  )
}

console.log(`\nthe numbers: the near plane's corners are ${NEAR.toFixed(3)} out, under the margin of ${MARGIN}; steepest ${STEEPEST}`)
check('the margin kept round the camera covers its near plane', NEAR < MARGIN)

console.log(ok ? '\nPASS' : '\nFAIL')
process.exit(ok ? 0 : 1)
