// Deep Signal's miner walks, jumps, climbs and crawls, and never passes
// through rock (#211).
//
//   npx tsx voxel-digger/walk_test.ts
//
// The miner moves by whole steps of `STEP`, so a jump follows one path at
// every frame rate. Each check has a control that must fail: stepping by the
// frame, a move made whole and pushed out after, a miner that cannot climb,
// one that cannot duck. The last part is reach: every face the solver drills
// is walked to and seen, by a route planned over cells and then walked
// through `walk.ts`.
import { BLOCK, PLOT, heightOf as depthOf, key, unkey } from './block'
import { MAX_PITCH, forwardOf } from './head'
import { generateLayout, mulberry32 } from './generate'
import { BEDROCK, PAR, blankLayout, createHunt, groundOf, isDiggable, isOver, scoop, viewOf, type Axis, type Dir, type View } from './hunt'
import { planScoop, planTap, play, playScoops, spaceOf, type Plan } from './solve'
import {
  CLIMB_SPEED,
  DUCK_EYE,
  DUCK_HEIGHT,
  REACH,
  SHELL,
  SKY,
  YARD,
  STAND_EYE,
  STAND_HEIGHT,
  STEP,
  UNDER,
  bounds,
  boundsOf,
  canReach,
  cellSolid,
  createMiner,
  entryFor,
  lookMiner,
  eyeOf,
  heightOf,
  middleOf,
  standsToDig,
  walk,
  type Miner,
  type WalkInput,
  type Space,
  type WalkOptions,
} from './walk'

const FULL = process.env.FULL === '1'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const RATES = [12, 20, 60, 240]
const size = BLOCK.size
const TOP = size - 0.5
const spaceWhere = (solid: (x: number, y: number, z: number) => boolean): Space => ({ size, solid })
const full = spaceWhere(() => true)

/**
 * Is the miner's body in anything solid? Worked out here from the world's
 * plan, not by `walk.ts`, so a fault in its collision cannot also excuse
 * itself: the block's rock, the ground `UNDER` cubes down, the walls and
 * ceiling `SHELL` cubes out, and a stilt 0.3 wide on each of the block's
 * four vertical edges, from the ground to the block.
 */
function inSolid(m: Miner, space: Space): boolean {
  if (space.yard) return inSolidYard(m, space)
  const h = m.ducked ? DUCK_HEIGHT : STAND_HEIGHT
  const lo = [m.x - 0.3, m.y, m.z - 0.3]
  const hi = [m.x + 0.3, m.y + h, m.z + 0.3]
  const e = 1e-6
  const first = lo.map((v) => Math.round(v + e))
  const last = hi.map((v) => Math.round(v - e))
  for (let x = first[0]; x <= last[0]; x++) {
    for (let y = first[1]; y <= last[1]; y++) {
      for (let z = first[2]; z <= last[2]; z++) {
        const outside = [x, y, z].some((v, i) => v < (i === 1 ? -UNDER : -SHELL) || v > size - 1 + SHELL)
        const inBlock = [x, y, z].every((v) => v >= 0 && v < size)
        if (outside || (inBlock && space.solid(x, y, z))) return true
      }
    }
  }
  if (lo[1] >= -0.5 - e) return false
  return [-0.5, size - 0.5].some((sx) => [-0.5, size - 0.5].some((sz) => Math.abs(m.x - sx) < 0.45 - e && Math.abs(m.z - sz) < 0.45 - e))
}

/**
 * Is this cell of the yard solid (#214)? From the yard's plan, not from
 * `walk.ts`: the plot's cubes not dug, the lawn round it to the plot's top,
 * nothing under the plot's floor or over the sky, the fence `YARD` out, and
 * on the lawn the shed, three cubes square in the corner of least x and z,
 * and the tree's trunk near the corner of most x and least z (#216).
 */
function yardSolid(space: Space, x: number, y: number, z: number): boolean {
  const h = depthOf(PLOT)
  if (x >= 0 && z >= 0 && x < size && z < size && y >= 0 && y < h) return space.solid(x, y, z)
  if (x < -YARD || z < -YARD || x > size - 1 + YARD || z > size - 1 + YARD) return true
  if (y < 0 || y > h - 1 + SKY) return true
  if (y < h) return true
  return (x >= -4 && x <= -2 && z >= -4 && z <= -2) || (x === 14 && z === -3)
}

/** Is the digger's body in anything solid in the yard? */
function inSolidYard(m: Miner, space: Space): boolean {
  const h = m.ducked ? DUCK_HEIGHT : STAND_HEIGHT
  const lo = [m.x - 0.3, m.y, m.z - 0.3]
  const hi = [m.x + 0.3, m.y + h, m.z + 0.3]
  const e = 1e-6
  const first = lo.map((v) => Math.round(v + e))
  const last = hi.map((v) => Math.round(v - e))
  for (let x = first[0]; x <= last[0]; x++) {
    for (let y = first[1]; y <= last[1]; y++) {
      for (let z = first[2]; z <= last[2]; z++) if (yardSolid(space, x, y, z)) return true
    }
  }
  return false
}

const STILL: WalkInput = { forward: 0, strafe: 0, jump: false }
const AHEAD: WalkInput = { forward: 1, strafe: 0, jump: false }
const LEAP: WalkInput = { forward: 1, strafe: 0, jump: true }

/** The yaw that faces along +x, −x, +z or −z. Yaw 0 looks along −z. */
const FACING = { '+x': -Math.PI / 2, '-x': Math.PI / 2, '+z': Math.PI, '-z': 0 }

interface Run {
  /** Where the feet were at the end of every frame. */
  path: { t: number; x: number; y: number; z: number }[]
  /** Frames that ended with the body overlapping something solid. */
  inRock: number
  highest: number
  lowest: number
}

/** Holds an input, or follows a script of one, for some seconds at a frame rate. */
function run(
  m: Miner,
  input: WalkInput | ((t: number, m: Miner) => WalkInput),
  seconds: number,
  rate: number,
  space: Space,
  options?: WalkOptions,
): Run {
  const frames = Math.round(seconds * rate)
  const r: Run = { path: [], inRock: 0, highest: m.y, lowest: m.y }
  for (let f = 0; f < frames; f++) {
    walk(m, typeof input === 'function' ? input(f / rate, m) : input, 1 / rate, space, options)
    if (inSolid(m, space)) r.inRock++
    r.path.push({ t: (f + 1) / rate, x: m.x, y: m.y, z: m.z })
    r.highest = Math.max(r.highest, m.y)
    r.lowest = Math.min(r.lowest, m.y)
  }
  return r
}

/** One long frame: a stall. */
function stall(m: Miner, input: WalkInput, seconds: number, space: Space, options?: WalkOptions) {
  walk(m, input, seconds, space, options)
  return inSolid(m, space)
}

const settle = (m: Miner, space: Space) => run(m, STILL, 0.5, 120, space)

// --- standing, and the same path at every frame rate ------------------------------

{
  const worst = RATES.map((rate) => {
    const m = createMiner({ x: 6, y: TOP, z: 6 })
    const r = run(m, STILL, 2, rate, full)
    return { rate, moved: Math.max(r.highest - TOP, TOP - r.lowest), grounded: m.grounded, inRock: r.inRock }
  })
  check(
    'on top of the block, standing still, the miner stays put and stands on it at every frame rate',
    worst.every((w) => w.moved < 1e-9 && w.grounded && w.inRock === 0),
    worst.map((w) => `${w.rate} Hz ${w.moved.toExponential(1)}`).join(', '),
  )
}

/** Running and jumping across the top for a second and a half, at the end of each quarter second. */
function quarters(rate: number, options?: WalkOptions) {
  const m = createMiner({ x: 1, y: TOP, z: 6, yaw: FACING['+x'] + 0.3 })
  const r = run(m, LEAP, 1.5, rate, full, options)
  return r.path.filter((_, f) => (f + 1) % (rate / 4) === 0)
}

{
  const base = quarters(240)
  let worst = 0
  for (const rate of RATES) {
    quarters(rate).forEach((p, i) => (worst = Math.max(worst, Math.hypot(p.x - base[i].x, p.y - base[i].y, p.z - base[i].z))))
  }
  check(
    'running and jumping, it is in the same place every quarter second at 12, 20, 60 and 240 frames a second',
    worst < 1e-9 && base.length === 6,
    `${worst.toExponential(1)} cubes apart at most`,
  )
  const cbase = quarters(240, { step: 'frame' })
  let cworst = 0
  for (const rate of RATES) {
    quarters(rate, { step: 'frame' }).forEach(
      (p, i) => (cworst = Math.max(cworst, Math.hypot(p.x - cbase[i].x, p.y - cbase[i].y, p.z - cbase[i].z))),
    )
  }
  check('the control, stepped by each frame, is somewhere else at each rate', cworst > 0.02, `${cworst.toFixed(3)} cubes apart`)
}

// --- jumping ------------------------------------------------------------------

{
  // On a floor in the open, well under the cavern's ceiling.
  const floor = spaceWhere((_x, y) => y <= 5)
  const m = createMiner({ x: 6, y: 5.5, z: 6 })
  const r = run(m, { forward: 0, strafe: 0, jump: true }, 0.5, 120, floor)
  const apex = r.highest - 5.5
  check('a jump lifts the feet more than a cube and not much more', apex > 1.15 && apex < 1.35, `${apex.toFixed(3)} cubes`)
}

// A floor at the top of y 5 and a step one cube high from x 8 on.
const stepped = spaceWhere((x, y) => y <= 5 || (y === 6 && x >= 8))
{
  const results = RATES.map((rate) => {
    const m = createMiner({ x: 3, y: 5.5, z: 6, yaw: FACING['+x'] })
    // Jump held until over the step, then walk on a little and stop.
    const r = run(m, (_t, mm) => (mm.x < 8.2 ? LEAP : mm.x < 9.5 ? AHEAD : STILL), 4, rate, stepped, { climb: false })
    return { rate, y: m.y, x: m.x, inRock: r.inRock }
  })
  check(
    'running at a step one cube high with jump held, it lands on top, at every frame rate, without climbing',
    results.every((r) => Math.abs(r.y - 6.5) < 1e-6 && r.x > 8 && r.inRock === 0),
    results.map((r) => `${r.rate} Hz at ${r.x.toFixed(1)},${r.y.toFixed(2)}`).join('; '),
  )
  const m = createMiner({ x: 3, y: 5.5, z: 6, yaw: FACING['+x'] })
  run(m, AHEAD, 2, 60, stepped, { climb: false })
  check('the control, which does not jump, is stopped by the step', m.x < 7.71 && m.y === 5.5, `at ${m.x.toFixed(2)},${m.y}`)
}

// --- never through rock -----------------------------------------------------------

// A floor one cube thick at y 6, with nothing above it but the ceiling.
const slab = spaceWhere((_x, y) => y === 6)
const CEILING_FEET = size - 1 + SHELL + 0.5 - STAND_HEIGHT
{
  const results = RATES.map((rate) => {
    const m = createMiner({ x: 6, y: CEILING_FEET, z: 6 })
    const r = run(m, STILL, 3, rate, slab)
    return { rate, y: m.y, inRock: r.inRock }
  })
  const m = createMiner({ x: 6, y: CEILING_FEET, z: 6 })
  const stalled = stall(m, STILL, 2, slab)
  check(
    'a fall from the ceiling onto a floor one cube thick lands on it at every frame rate, and in one frame of two seconds',
    results.every((r) => Math.abs(r.y - 6.5) < 1e-6 && r.inRock === 0) && Math.abs(m.y - 6.5) < 1e-6 && !stalled,
    results.map((r) => `${r.rate} Hz ${r.y.toFixed(3)}`).join(', ') + `; stalled ${m.y.toFixed(3)}`,
  )
  // The control: one whole move a frame, pushed out after. At these frame
  // rates a frame's fall is shorter than the body and the slab together, so
  // it is the stall that carries it through.
  const c = createMiner({ x: 6, y: CEILING_FEET, z: 6 })
  stall(c, STILL, 2, slab, { step: 'frame', sweep: false })
  check('the control, which moves whole and is pushed out after, falls through it in the stall', c.y < 5.5, `at ${c.y.toFixed(2)}`)
}
{
  // A ceiling one cube thick just over the head, jumped into.
  const lid = spaceWhere((_x, y) => y <= 5 || y === 8)
  const results = RATES.map((rate) => {
    const m = createMiner({ x: 6, y: 5.5, z: 6 })
    const r = run(m, (t) => ({ forward: 0, strafe: 0, jump: t < 0.1 }), 2, rate, lid)
    return { rate, top: r.highest + STAND_HEIGHT, inRock: r.inRock, y: m.y }
  })
  check(
    'a jump into a ceiling one cube thick stops under it, at every frame rate',
    results.every((r) => r.top <= 7.5 + 1e-9 && r.inRock === 0 && Math.abs(r.y - 5.5) < 1e-6),
    results.map((r) => `${r.rate} Hz head ${r.top.toFixed(3)}`).join(', '),
  )
}
{
  // A wall one cube thick at x 8, walked into for two seconds in one frame.
  const wall = spaceWhere((x, y) => y <= 5 || x === 8)
  const m = createMiner({ x: 6, y: 5.5, z: 6, yaw: FACING['+x'] })
  settle(m, wall)
  const stalled = stall(m, AHEAD, 2, wall, { climb: false })
  const c = createMiner({ x: 6, y: 5.5, z: 6, yaw: FACING['+x'] })
  settle(c, wall)
  stall(c, AHEAD, 2, wall, { climb: false, step: 'frame', sweep: false })
  check(
    'walked into a wall one cube thick for a frame of two seconds, it stops against it',
    !stalled && Math.abs(m.x - 7.2) < 1e-6,
    `at x ${m.x.toFixed(3)}; the control, pushed out after a whole move, at ${c.x.toFixed(2)}`,
  )
  check('the control goes through the wall', c.x > 8.5, `at x ${c.x.toFixed(2)}`)
}

// --- climbing -----------------------------------------------------------------

// The untouched block with a shaft three by three and four deep down its top.
const SHAFT = new Set<number>()
for (let x = 5; x <= 7; x++) for (let z = 5; z <= 7; z++) for (let y = 9; y <= 12; y++) SHAFT.add(key(BLOCK, x, y, z))
const shaft = spaceWhere((x, y, z) => !SHAFT.has(key(BLOCK, x, y, z)))
{
  const results = RATES.map((rate) => {
    const m = createMiner({ x: 6, y: 8.5, z: 6, yaw: FACING['+x'] })
    const r = run(m, (_t, mm) => (mm.x < 8 ? AHEAD : STILL), 6, rate, shaft)
    return { rate, y: m.y, x: m.x, inRock: r.inRock, grounded: m.grounded }
  })
  check(
    'pushing into the wall of a shaft four deep climbs it, and over the edge onto the top, at every frame rate',
    results.every((r) => Math.abs(r.y - TOP) < 1e-6 && r.x > 7.5 && r.inRock === 0 && r.grounded),
    results.map((r) => `${r.rate} Hz at ${r.x.toFixed(1)},${r.y.toFixed(2)}`).join('; '),
  )
  const c = createMiner({ x: 6, y: 8.5, z: 6, yaw: FACING['+x'] })
  const cr = run(c, LEAP, 6, 60, shaft, { climb: false })
  check('the control, which cannot climb, jumps and stays in the shaft', cr.highest < 10.5 && c.y < 9, `highest feet ${cr.highest.toFixed(2)}`)

  // Climbing takes as long as the wall is tall, at the climbing speed: from
  // leaving the floor to standing on the top.
  const m = createMiner({ x: 6, y: 8.5, z: 6, yaw: FACING['+x'] })
  let t = 0
  let left = -1
  while (!(m.y >= TOP - 1e-9 && m.grounded) && t < 6) {
    walk(m, AHEAD, STEP, shaft)
    t += STEP
    if (left < 0 && m.y > 8.5) left = t
  }
  const took = t - left
  check(
    'a wall four cubes tall takes the time to climb four cubes, and a moment to get over the edge',
    took >= 4 / CLIMB_SPEED && took < 4 / CLIMB_SPEED + 0.2,
    `${took.toFixed(2)} s, against ${(4 / CLIMB_SPEED).toFixed(2)}`,
  )

  // Letting go drops it.
  const g = createMiner({ x: 6, y: 8.5, z: 6, yaw: FACING['+x'] })
  const up = run(g, AHEAD, 0.8, 60, shaft)
  const climbed = up.highest - 8.5
  run(g, STILL, 1.5, 60, shaft)
  check('letting go part way up drops it back to the bottom', climbed > 1 && Math.abs(g.y - 8.5) < 1e-6 && g.grounded, `${climbed.toFixed(2)} up, then at ${g.y.toFixed(2)}`)
}
{
  // A long wall at x 8 on a floor: pushed into at a glancing angle the miner
  // slides along it; pushed into squarely it climbs.
  const wall = spaceWhere((x, y) => y <= 5 || (x === 8 && y <= 9))
  const glance = createMiner({ x: 7, y: 5.5, z: 2, yaw: FACING['+x'] + 0.9 })
  const gr = run(glance, AHEAD, 1.5, 60, wall)
  const square = createMiner({ x: 7, y: 5.5, z: 2, yaw: FACING['+x'] + 0.4 })
  const sr = run(square, AHEAD, 1.5, 60, wall)
  check(
    'pushed into at 52° from square it slides along the wall; at 23° it climbs',
    gr.highest === 5.5 && Math.abs(glance.z - 2) > 3 && sr.highest > 7,
    `glancing: highest ${gr.highest.toFixed(2)}, ${Math.abs(glance.z - 2).toFixed(1)} along; square: highest ${sr.highest.toFixed(2)}`,
  )
}

// --- crawling -----------------------------------------------------------------

// A floor at y 5 and a wall at x 8 up to the top, with one hole a cube square
// at its foot.
const holed = spaceWhere((x, y, z) => y <= 5 || (x === 8 && !(y === 6 && z === 6)))
{
  const results = RATES.map((rate) => {
    const m = createMiner({ x: 4, y: 5.5, z: 6, yaw: FACING['+x'] })
    // Through, and on to stop short of the cavern's wall.
    const r = run(m, (_t, mm) => (mm.x < 11 ? AHEAD : STILL), 4, rate, holed)
    return { rate, x: m.x, highest: r.highest, ducked: m.ducked, inRock: r.inRock }
  })
  check(
    'walking at a hole one cube high, it ducks, crawls through, and stands up beyond it, at every frame rate',
    results.every((r) => r.x > 10 && r.highest < 5.5 + 1e-9 && !r.ducked && r.inRock === 0),
    results.map((r) => `${r.rate} Hz at x ${r.x.toFixed(1)}`).join(', '),
  )
  const m = createMiner({ x: 4, y: 5.5, z: 6, yaw: FACING['+x'] })
  let lowest = Infinity
  run(m, (_t, mm) => {
    if (mm.x > 7.3 && mm.x < 8.7) lowest = Math.min(lowest, heightOf(mm))
    return AHEAD
  }, 4, 60, holed)
  check('and in the hole it is ducking, under a cube tall', lowest === DUCK_HEIGHT, `${lowest}`)
  const c = createMiner({ x: 4, y: 5.5, z: 6, yaw: FACING['+x'] })
  run(c, AHEAD, 4, 60, holed, { duck: false, climb: false })
  check('the control, which cannot duck, is stopped at the hole', c.x < 7.71, `at x ${c.x.toFixed(2)}`)
}

// --- the ground, the stilts and the walls -------------------------------------------

{
  // From outside the block, in under it to the middle, between the stilts.
  const m = createMiner({ x: -SHELL, y: -UNDER - 0.5, z: 6, yaw: FACING['+x'] })
  const r = run(m, (_t, mm) => (mm.x < 6 ? AHEAD : STILL), 4, 60, full)
  check(
    'on the ground it walks in under the block standing, the cubes over it two high',
    m.x >= 6 && m.y === -UNDER - 0.5 && !m.ducked && m.grounded && r.inRock === 0,
    `at ${m.x.toFixed(2)},${m.y}, ${m.ducked ? 'ducking' : 'standing'}`,
  )
  // A stilt stops it squarely, and slides it round at an angle; it is never
  // inside one.
  // The stilt on the block's corner at -0.5, -0.5, 0.15 each way.
  const stiltFace = -0.5 - 0.15
  const s = createMiner({ x: -SHELL, y: -UNDER - 0.5, z: -0.5, yaw: FACING['+x'] })
  const sr = run(s, AHEAD, 2, 60, full, { climb: false })
  const d = createMiner({ x: -SHELL, y: -UNDER - 0.5, z: -SHELL - 0.1, yaw: Math.PI / 4 + Math.PI })
  const dr = run(d, (_t, mm) => (mm.x < 3 ? AHEAD : STILL), 3, 60, full)
  check(
    'walked squarely at a stilt it stops against it; at an angle it slides round; never inside one',
    Math.abs(s.x - (stiltFace - 0.3)) < 1e-6 && sr.inRock === 0 && d.x >= 3 && dr.inRock === 0,
    `stopped at x ${s.x.toFixed(3)}; slid round to ${d.x.toFixed(1)},${d.z.toFixed(1)}`,
  )
  // Walked away from the block, the shell's wall stops it.
  const w = createMiner({ x: 6, y: -UNDER - 0.5, z: 6, yaw: FACING['-x'] })
  const wr = run(w, AHEAD, 6, 60, full)
  const { lo } = bounds(size)
  check(
    `walked away from the block, the cavern's wall ${SHELL} cubes out stops it`,
    Math.abs(w.x - (lo[0] - 0.5 + 0.3)) < 1e-6 && wr.inRock === 0,
    `at x ${w.x.toFixed(3)}`,
  )
}
{
  // From the ground beside the block, a jump reaches its side, and pushing
  // into it climbs to the top.
  const m = createMiner({ x: size + 0.5, y: -UNDER - 0.5, z: 6, yaw: FACING['-x'] })
  // Run up, jump half a cube short of the side, and let go of jump once off
  // the ground, as a player would; stop once on the top.
  settle(m, full)
  let jumped = false
  const r = run(
    m,
    (_t, mm) => {
      if (!mm.grounded) jumped = true
      if (mm.y >= TOP - 1e-9 && mm.grounded) return STILL
      return jumped || mm.x > size + 0.3 ? AHEAD : LEAP
    },
    12,
    60,
    full,
  )
  check(
    'from the ground, a jump at the block’s side catches it, and it climbs onto the top',
    Math.abs(m.y - TOP) < 1e-6 && m.x - 0.3 < size - 0.5 && m.grounded && r.inRock === 0,
    `at ${m.x.toFixed(2)},${m.y.toFixed(2)}`,
  )
  const c = createMiner({ x: size + 0.5, y: -UNDER - 0.5, z: 6, yaw: FACING['-x'] })
  const cr = run(c, AHEAD, 1.2, 60, full)
  check(
    'the control, which does not jump, walks in under the block and never leaves the ground',
    cr.highest === -UNDER - 0.5 && c.x < size - 1,
    `highest ${cr.highest}, at x ${c.x.toFixed(1)}`,
  )
}

// --- reach: walked, not searched ------------------------------------------------
//
// Every face the solver drills must be one the miner can put under the
// crosshair from somewhere it walked to. A route is planned over the cells
// the miner can stand in, with five kinds of move: a walk, a crawl, a fall
// off an edge, a climb up a wall pushed into, and a jump at a wall that is
// caught and climbed. The planner is only a guess: the route is proved by
// driving `walk.ts` along it with a player's inputs, turning toward the next
// cell and pushing the stick. Where the miner comes to rest somewhere the
// route did not say, it plans again from there. At the end it turns to the
// face, and a ray from the eye must meet that face of that cube first.

type C = [number, number, number]
type V = { x: number; y: number; z: number }
// The cavern's and the yard's together: a cell outside one world is solid in
// it, so the planner never goes there.
const YARD_BOUNDS = boundsOf({ size, height: depthOf(PLOT), yard: true, solid: () => true })
const LO = bounds(size).lo.map((v, i) => Math.min(v, YARD_BOUNDS.lo[i]))
const HI = bounds(size).hi.map((v, i) => Math.max(v, YARD_BOUNDS.hi[i]))
const inWorld = (c: C) => c.every((v, i) => v >= LO[i] && v <= HI[i])
const above = (c: C, n = 1): C => [c[0], c[1] + n, c[2]]
const same = (a: C, b: C) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2]
const openIn = (space: Space) => (c: C) => !cellSolid(space, c[0], c[1], c[2])

type MoveKind = 'walk' | 'crawl' | 'fall' | 'climb' | 'jump'
const KINDS: MoveKind[] = ['walk', 'crawl', 'fall', 'climb', 'jump']
interface Move {
  kind: MoveKind
  from: C
  to: C
}

const HORIZONTAL: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
]

/**
 * Where a miner climbing the wall in column `w`, from standing at `c`, comes
 * over the top: the first level with room to stand in the wall's column, or
 * a gap there one cube high with a floor under it, which it ducks into
 * (#214). A climber whose head meets a ceiling ducks and climbs on, so its
 * own column must only be open at each level it reaches. Null if its own
 * column closes first.
 */
function climbTo(c: C, w: C, open: (c: C) => boolean): C | null {
  for (let level = c[1] + 1; level <= HI[1]; level++) {
    if (!open([c[0], level, c[2]])) return null
    if (open([w[0], level, w[2]]) && (open([w[0], level + 1, w[2]]) || !open([w[0], level - 1, w[2]]))) return [w[0], level, w[2]]
    if (!open([c[0], level + 1, c[2]])) return null
  }
  return null
}

/** The moves the planner believes a miner at `c` can make. */
function movesFrom(c: C, open: (c: C) => boolean): Move[] {
  const out: Move[] = []
  const standing = open(above(c))
  for (const [dx, dz] of HORIZONTAL) {
    const n: C = [c[0] + dx, c[1], c[2] + dz]
    if (!inWorld(n)) continue
    if (open(n)) {
      if (!open(above(n, -1))) {
        out.push({ kind: standing && open(above(n)) ? 'walk' : 'crawl', from: c, to: n })
      } else {
        let k = n[1] - 1
        while (open([n[0], k - 1, n[2]])) k--
        out.push({ kind: 'fall', from: c, to: [n[0], k, n[2]] })
      }
      // Rock in that column at the height a jump reaches is a wall to catch.
      if (standing && open(above(c, 2)) && (!open(above(n)) || !open(above(n, 2)))) {
        const top = climbTo(c, n, open)
        if (top) out.push({ kind: 'jump', from: c, to: top })
      }
    } else if (standing) {
      const top = climbTo(c, n, open)
      if (top) out.push({ kind: 'climb', from: c, to: top })
    }
  }
  return out
}

const SPAN = HI.map((h, i) => h - LO[i] + 1)
const cellId = (c: C) => ((c[0] - LO[0]) * SPAN[1] + (c[1] - LO[1])) * SPAN[2] + (c[2] - LO[2])

/** The fewest moves from a cell to any cell `goal` accepts. */
function planRoute(from: C, goal: (c: C) => boolean, open: (c: C) => boolean): Move[] | null {
  const back = new Map<number, Move | null>([[cellId(from), null]])
  const queue: C[] = [from]
  for (let head = 0; head < queue.length; head++) {
    const c = queue[head]
    if (goal(c)) {
      const route: Move[] = []
      for (let mv = back.get(cellId(c)); mv; mv = back.get(cellId(mv.from))) route.push(mv)
      return route.reverse()
    }
    for (const mv of movesFrom(c, open)) {
      const k = cellId(mv.to)
      if (back.has(k)) continue
      back.set(k, mv)
      queue.push(mv.to)
    }
  }
  return null
}

/** The first rock a ray meets, and the face it enters by, as the crosshair would find it. */
function firstRock(from: V, dir: V, space: Space): { cell: C; axis: Axis; dir: Dir } | null {
  const cell: C = [Math.round(from.x), Math.round(from.y), Math.round(from.z)]
  const d = [dir.x, dir.y, dir.z]
  const p = [from.x + 0.5, from.y + 0.5, from.z + 0.5]
  const step = d.map((v) => (v > 0 ? 1 : v < 0 ? -1 : 0))
  const tDelta = d.map((v) => (v === 0 ? Infinity : 1 / Math.abs(v)))
  const tMax = d.map((v, i) => (v === 0 ? Infinity : (v > 0 ? cell[i] + 1 - p[i] : p[i] - cell[i]) / Math.abs(v)))
  for (let n = 0; n < 200; n++) {
    const axis = (tMax[0] <= tMax[1] && tMax[0] <= tMax[2] ? 0 : tMax[1] <= tMax[2] ? 1 : 2) as Axis
    cell[axis] += step[axis]
    tMax[axis] += tDelta[axis]
    if (!inWorld(cell)) return null
    if (cell.every((v) => v >= 0 && v < space.size) && space.solid(cell[0], cell[1], cell[2])) {
      return { cell: [...cell] as C, axis, dir: step[axis] as Dir }
    }
  }
  return null
}

/** The yaw and pitch that look from one place at another, the pitch held short of straight. */
function aim(from: V, to: V): { yaw: number; pitch: number } {
  const dx = to.x - from.x
  const dz = to.z - from.z
  const level = Math.hypot(dx, dz)
  const pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, Math.atan2(to.y - from.y, level)))
  return { yaw: level > 1e-9 ? Math.atan2(-dx, -dz) : 0, pitch }
}

const cellOf = (target: number): C => [Math.floor(target / (size * size)), Math.floor(target / size) % size, target % size]
/**
 * How far off square an eye sees a face, in degrees: the angle between the
 * face's outward side and the line from its middle to the eye.
 */
function slant(eye: V, plan: Plan): number {
  const mid = faceMiddle(plan)
  const to = [eye.x - mid.x, eye.y - mid.y, eye.z - mid.z]
  return (Math.acos((-plan.dir * to[plan.axis]) / Math.hypot(...to)) * 180) / Math.PI
}
const SQUARE_ENOUGH = 70

/** The middle of the face a plan drills in by. */
function faceMiddle(plan: Plan): V {
  const t = cellOf(plan.target)
  t[plan.axis] -= plan.dir * 0.5
  return { x: t[0], y: t[1], z: t[2] }
}
function sees(eye: V, plan: Plan, space: Space): boolean {
  const look = aim(eye, faceMiddle(plan))
  const hit = firstRock(eye, forwardOf(look.yaw, look.pitch), space)
  return !!hit && same(hit.cell, cellOf(plan.target)) && hit.axis === plan.axis && hit.dir === plan.dir
}

/**
 * Whether a miner standing in a cell sees the face: from the eye over the
 * cell's middle, and from a tenth of a cube off it each way, so a miner that
 * stops a little short still sees it.
 */
function seenFrom(c: C, plan: Plan, space: Space, open: (c: C) => boolean): boolean {
  const eye = c[1] - 0.5 + (open(above(c)) ? STAND_EYE : DUCK_EYE)
  const at = (dx: number, dz: number) => sees({ x: c[0] + dx, y: eye, z: c[2] + dz }, plan, space)
  return at(0, 0) && at(0.1, 0) && at(-0.1, 0) && at(0, 0.1) && at(0, -0.1)
}

const feetCell = (m: Miner): C => [Math.round(m.x), Math.round(m.y + 0.5), Math.round(m.z)]

/** The cells a miner may come to rest in during a move without having left the route. */
function restingPlaces(mv: Move): C[] {
  if (mv.kind === 'fall') return [mv.from, [mv.to[0], mv.from[1], mv.to[2]], mv.to]
  if (mv.kind === 'climb' || mv.kind === 'jump') return [mv.from, mv.to, [mv.from[0], mv.to[1], mv.from[2]]]
  return [mv.from, mv.to]
}

/**
 * Drives the miner along a route as a player would: at each move it first
 * steps to the middle of the cell it is in, then turns toward the next cell's
 * middle and pushes the stick, easing off as it nears it. A jump is pressed
 * once, from the ground. The move is done when the miner stands within a
 * tenth of a cube of that middle and nearly still, and the route when it stands so in the
 * last cell, or in the cell it started in if the route is empty.
 */
function follow(m: Miner, route: Move[], rate: number, space: Space, options?: WalkOptions) {
  const start = feetCell(m)
  let inRock = 0
  const done: MoveKind[] = []
  const frame = (input: WalkInput) => {
    walk(m, input, 1 / rate, space, options)
    if (inSolid(m, space)) inRock++
  }
  const toward = (c: C, jump = false): number => {
    const dx = c[0] - m.x
    const dz = c[2] - m.z
    const dist = Math.hypot(dx, dz)
    if (dist > 1e-6) m.yaw = Math.atan2(-dx, -dz)
    frame({ forward: Math.min(1, dist / 0.35), strafe: 0, jump })
    return dist
  }
  // Standing there, and nearly still: at 12 frames a second the stick is
  // held a twelfth of a second at a time, and a miner that reached the
  // middle still moving slid a fifth of a cube past it once let go.
  const standsAt = (c: C) =>
    m.grounded && Math.abs(m.y - (c[1] - 0.5)) < 1e-6 && Math.hypot(c[0] - m.x, c[2] - m.z) < 0.1 && Math.hypot(m.vx, m.vz) < 0.5
  for (const mv of route) {
    // To the middle of the cell it starts from.
    for (let f = 0; !standsAt(mv.from); f++) {
      if (f > rate * 1.5) return { finished: false, inRock, done }
      toward(mv.from)
      if (m.grounded && !same(feetCell(m), mv.from)) return { finished: false, inRock, done }
    }
    const limit = Math.round(rate * (2.5 + 0.8 * Math.abs(mv.to[1] - mv.from[1])))
    const resting = restingPlaces(mv)
    let jumped = false
    for (let f = 0; !standsAt(mv.to); f++) {
      if (f > limit) return { finished: false, inRock, done }
      const press = mv.kind === 'jump' && !jumped && m.grounded
      if (mv.kind === 'jump' && !m.grounded) jumped = true
      toward(mv.to, press)
      if (m.grounded && !resting.some((c) => same(c, feetCell(m)))) return { finished: false, inRock, done }
    }
    done.push(mv.kind)
  }
  // An empty route, already where it sees the face, still steps to the middle.
  const last = route.length ? route[route.length - 1].to : start
  for (let f = 0; !standsAt(last); f++) {
    if (f > rate * 1.5) return { finished: false, inRock, done }
    toward(last)
  }
  return { finished: true, inRock, done }
}

interface Reach {
  reached: boolean
  seen: boolean
  inRock: number
  replans: number
  moves: MoveKind[]
}

const MAX_REPLANS = 4

/**
 * Walks the miner from where it is to somewhere it sees a planned drill's
 * face, then turns to the face and casts from the eye. `forced` is a route
 * to drive instead of planning one, for the control.
 */
function reachAndSee(m: Miner, plan: Plan, space: Space, rate: number, options?: WalkOptions, forced?: Move[]): Reach {
  const open = openIn(space)
  const r: Reach = { reached: false, seen: false, inRock: 0, replans: 0, moves: [] }
  for (;;) {
    // Come to rest first: a drill may have taken the floor away.
    r.inRock += run(m, STILL, 0.5, rate, space, options).inRock
    const route = forced ?? planRoute(feetCell(m), (c) => seenFrom(c, plan, space, open), open)
    if (!route) return r
    const went = follow(m, route, rate, space, options)
    r.inRock += went.inRock
    r.moves.push(...went.done)
    if (went.finished) break
    if (forced || ++r.replans > MAX_REPLANS) return r
  }
  r.reached = true
  r.inRock += run(m, STILL, 0.3, rate, space, options).inRock
  const eye = eyeOf(m)
  const look = aim(eye, faceMiddle(plan))
  m.yaw = look.yaw
  m.pitch = look.pitch
  r.seen = sees(eye, plan, space)
  return r
}

/** Where a round starts: on the ground in front of the block's +z face, looking at it. */
const opening = () => createMiner({ x: (size - 1) / 2, y: -UNDER - 0.5, z: size + 1, yaw: 0 })

const cubeLayouts = new Map<number, ReturnType<typeof generateLayout>['layout']>()
function cubeLayout(seed: number) {
  let layout = cubeLayouts.get(seed)
  if (!layout) {
    layout = generateLayout(seed).layout
    cubeLayouts.set(seed, layout)
  }
  return layout
}

const plotLayouts = new Map<number, ReturnType<typeof generateLayout>['layout']>()
function plotLayout(seed: number) {
  let layout = plotLayouts.get(seed)
  if (!layout) {
    layout = generateLayout(seed, PLOT).layout
    plotLayouts.set(seed, layout)
  }
  return layout
}

/** Plays the solver's round for a seed, walking to see every face before it is drilled. */
function walkRound(seed: number, rate: number, options?: WalkOptions) {
  const layout = cubeLayout(seed)
  const m = opening()
  const tally = { faces: 0, reached: 0, seen: 0, inRock: 0, replans: 0, moves: [] as MoveKind[], misses: [] as string[] }
  play(layout, (view: View) => {
    const plan = planTap(view)
    if (!plan) return plan
    const space: Space = { size, solid: (x, y, z) => !view.removed.has(key(BLOCK, x, y, z)) }
    const r = reachAndSee(m, plan, space, rate, options)
    tally.faces++
    if (r.reached) tally.reached++
    if (r.seen) tally.seen++
    else tally.misses.push(`seed ${seed} tap ${tally.faces}: ${r.reached ? 'not seen' : 'not reached'}`)
    tally.inRock += r.inRock
    tally.replans += r.replans
    tally.moves.push(...r.moves)
    return plan
  })
  return tally
}

const ROUNDS = FULL ? 60 : 16
const CONTROL_ROUNDS = FULL ? 12 : 6
{
  const started = performance.now()
  let faces = 0
  let seen = 0
  let inRock = 0
  let replans = 0
  const moves: MoveKind[] = []
  const misses: string[] = []
  for (let seed = 0; seed < ROUNDS; seed++) {
    const t = walkRound(seed, RATES[seed % RATES.length])
    faces += t.faces
    seen += t.seen
    inRock += t.inRock
    replans += t.replans
    moves.push(...t.moves)
    misses.push(...t.misses)
  }
  const count = (k: MoveKind) => moves.filter((v) => v === k).length
  check(
    `in the solver's first ${ROUNDS} rounds, every face it drills is walked to through walk.ts and seen at the crosshair`,
    faces > 0 && seen === faces,
    `${seen} of ${faces} faces; ${((performance.now() - started) / 1000).toFixed(1)} s${misses.length ? '; ' + misses.slice(0, 3).join(', ') : ''}`,
  )
  check('and the miner was never inside rock on the way', inRock === 0, `${inRock} frames`)
  check(
    'the routes walked, fell, climbed and jumped',
    count('walk') > 0 && count('fall') > 0 && count('climb') > 0 && count('jump') > 0,
    KINDS.map((k) => `${count(k)} ${k}`).join(', ') + `; planned again ${replans} times`,
  )
}

{
  // The control: a pocket in the middle of the block, sealed by bedrock on
  // five sides, with a tunnel from the +x face up to the bedrock. The rules
  // say the pocket's floor can be drilled, since it is beside a cube dug out.
  // Nothing can see it. Given a route straight through the seal, as if the
  // planner knew no rock, the miner walks the tunnel and must still be stopped.
  const b = BLOCK
  const mid = (size - 1) / 2
  const layout = blankLayout(b)
  for (const [dx, dy, dz] of [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ]) {
    layout.rock[key(b, mid + dx, mid + dy, mid + dz)] = BEDROCK
  }
  const hunt = createHunt({ ...layout, caches: [{ kind: 'coin', cells: [key(b, 1, 1, 1)] }] })
  hunt.removed.add(key(b, mid, mid, mid))
  for (let x = mid + 2; x < size; x++) for (const y of [mid, mid + 1]) hunt.removed.add(key(b, x, y, mid))
  const floor = key(b, mid, mid - 1, mid)
  const plan: Plan = { target: floor, axis: 1, dir: -1 }
  const space: Space = { size, solid: (x, y, z) => !hunt.removed.has(key(b, x, y, z)) }
  check('the control: the floor of a sealed pocket can be drilled by the rules', isDiggable(groundOf(hunt), floor))
  const planned = reachAndSee(opening(), plan, space, 60)
  const inTunnel = createMiner({ x: mid + 2, y: mid - 0.5, z: mid, yaw: FACING['-x'] })
  const forced = reachAndSee(inTunnel, plan, space, 60, undefined, [
    { kind: 'walk', from: [mid + 2, mid, mid], to: [mid, mid, mid] },
  ])
  check(
    'and cannot be reached: no route, and walked straight at through the seal the miner is stopped',
    !planned.reached && !forced.reached && planned.inRock === 0 && forced.inRock === 0,
    `planned: ${planned.reached ? 'reached' : 'no route'}; forced: ${forced.reached ? 'arrived' : 'stopped'} at ${inTunnel.x.toFixed(2)},${inTunnel.y.toFixed(2)}`,
  )
  // And the tunnel's mouth, in the side of the block, is climbed into from
  // the ground: the planner finds the route and the miner walks it.
  const mouth: Plan = { target: key(b, mid + 1, mid, mid), axis: 0, dir: -1 }
  const climbed = reachAndSee(opening(), mouth, space, 60)
  check(
    'a miner on the ground climbs the side into the tunnel to see the bedrock at its end',
    climbed.seen && climbed.inRock === 0 && (climbed.moves.includes('climb') || climbed.moves.includes('jump')),
    `${climbed.seen ? 'seen' : 'not seen'} after ${climbed.moves.length} moves, the last ${climbed.moves[climbed.moves.length - 1]}`,
  )
}

{
  // A second control: a miner that cannot climb. If every face were in sight
  // from the ground, it would see them all and the check above would prove
  // nothing about climbing.
  let faces = 0
  let seen = 0
  for (let seed = 0; seed < CONTROL_ROUNDS; seed++) {
    const t = walkRound(seed, 60, { climb: false })
    faces += t.faces
    seen += t.seen
  }
  check('the control: a miner that cannot climb does not see some of the same faces', seen < faces, `${seen} of ${faces} in ${CONTROL_ROUNDS} rounds`)
}

// --- out of a hole under a crawlway (#214) -------------------------------------
//
// Digging out the floor of a crawlway leaves the digger in a hole one cube
// deep whose only ways on are the crawlway's gaps, one cube high. Standing,
// its head meets the ceiling a fifth of a cube short of the gap's floor.

{
  // A crawlway along z at y 9 through solid rock, its floor dug out at z 6.
  const crawlway = spaceWhere((x, y, z) => !((x === 6 && y === 9 && z >= 3 && z <= 9) || (x === 6 && y === 8 && z === 6)))
  const results = RATES.map((rate) => {
    const m = createMiner({ x: 6, y: 7.5, z: 6, yaw: FACING['-z'] })
    const r = run(m, (_t, mm) => (mm.z > 4 ? AHEAD : STILL), 4, rate, crawlway)
    return { rate, y: m.y, z: m.z, inRock: r.inRock, ducked: m.ducked, grounded: m.grounded }
  })
  check(
    'pushed toward a gap one cube high from a hole under it, it ducks, climbs into the gap and crawls on, at every frame rate',
    results.every((r) => Math.abs(r.y - 8.5) < 1e-6 && r.z < 5 && r.ducked && r.grounded && r.inRock === 0),
    results.map((r) => `${r.rate} Hz at z ${r.z.toFixed(1)}, feet ${r.y.toFixed(2)}${r.ducked ? ', ducked' : ''}`).join('; '),
  )
  // A gap one cube high in the side of a shaft: climbing past, it crawls in.
  const shaftGap = spaceWhere((x, y, z) => !((x === 6 && z === 6 && y >= 8) || (x === 6 && y === 9 && z >= 3 && z <= 5)))
  const side = RATES.map((rate) => {
    const m = createMiner({ x: 6, y: 7.5, z: 6, yaw: FACING['-z'] })
    const r = run(m, (_t, mm) => (mm.z > 4 ? AHEAD : STILL), 4, rate, shaftGap)
    return { rate, y: m.y, z: m.z, inRock: r.inRock, ducked: m.ducked, grounded: m.grounded }
  })
  check(
    'climbing a shaft past a gap one cube high in its side, it ducks into the gap, at every frame rate',
    side.every((r) => Math.abs(r.y - 8.5) < 1e-6 && r.z < 5 && r.ducked && r.grounded && r.inRock === 0),
    side.map((r) => `${r.rate} Hz at z ${r.z.toFixed(1)}, feet ${r.y.toFixed(2)}`).join('; '),
  )
  // The control: a digger that never ducks stays in the hole.
  const c = createMiner({ x: 6, y: 7.5, z: 6, yaw: FACING['-z'] })
  const cr = run(c, AHEAD, 4, 60, crawlway, { duck: false })
  check('the control, which cannot duck, stays in the hole', c.y < 8 && Math.abs(c.z - 6) < 0.5 && cr.inRock === 0, `feet ${c.y.toFixed(2)}, z ${c.z.toFixed(2)}, highest ${cr.highest.toFixed(2)}`)
}

// --- the spade's reach, walked (#214) ----------------------------------------------
//
// In the backyard the digger takes one cube a scoop, from where it stands.
// Every cube the scoop solver takes must be one the digger can walk to within
// reach of: a route planned over the cells it can stand in, by the same five
// moves, and proved by driving `walk.ts` along it. Then, from where the
// digger actually came to rest, the middle of its body must be within
// `REACH` of the middle of one of the cube's open faces, with nothing solid
// on the line between, both judged here from the yard's plan.

/** The middle of a face of a plot cube that is open to the air or a dug cube, from the yard's plan. */
function openFaceMiddles(space: Space, k: number): V[] {
  const c = unkey(PLOT, k)
  const at = [c.x, c.y, c.z]
  const out: V[] = []
  for (const axis of [0, 1, 2]) {
    for (const step of [-1, 1]) {
      const n = [...at]
      n[axis] += step
      if (yardSolid(space, n[0], n[1], n[2])) continue
      const mid = [...at]
      mid[axis] += step * 0.5
      out.push({ x: mid[0], y: mid[1], z: mid[2] })
    }
  }
  return out
}

/** Can a spade held at the digger's middle reach one of the cube's open faces: near enough, and nothing solid between? */
function spadeReaches(m: Miner, k: number, space: Space): { reaches: boolean; nearest: number } {
  const middle = { x: m.x, y: m.y + (m.ducked ? DUCK_HEIGHT : STAND_HEIGHT) / 2, z: m.z }
  let nearest = Infinity
  for (const face of openFaceMiddles(space, k)) {
    const d = { x: face.x - middle.x, y: face.y - middle.y, z: face.z - middle.z }
    const len = Math.hypot(d.x, d.y, d.z)
    nearest = Math.min(nearest, len)
    if (len > REACH) continue
    let clear = true
    for (let t = 0; t < len - 0.02 && clear; t += 0.01) {
      const f = t / len
      const p = [middle.x + d.x * f, middle.y + d.y * f, middle.z + d.z * f].map(Math.round)
      if (yardSolid(space, p[0], p[1], p[2])) clear = false
    }
    if (clear) return { reaches: true, nearest: len }
  }
  return { reaches: false, nearest }
}

interface Dig {
  reached: boolean
  reaches: boolean
  inRock: number
  replans: number
  moves: MoveKind[]
}

/** Walks the digger to somewhere `walk.ts` says the spade reaches cube `k` from, and judges the reach from there. */
function reachToDig(m: Miner, k: number, space: Space, rate: number, options?: WalkOptions): Dig {
  const open = openIn(space)
  const c = unkey(PLOT, k)
  const spots = new Set(standsToDig(space, c.x, c.y, c.z).map((s) => cellId(s.cell)))
  const r: Dig = { reached: false, reaches: false, inRock: 0, replans: 0, moves: [] }
  for (;;) {
    // Come to rest first: the last scoop may have been the floor.
    r.inRock += run(m, STILL, 0.5, rate, space, options).inRock
    const route = planRoute(feetCell(m), (s) => spots.has(cellId(s)), open)
    if (!route) return r
    const went = follow(m, route, rate, space, options)
    r.inRock += went.inRock
    r.moves.push(...went.done)
    if (went.finished) break
    if (++r.replans > MAX_REPLANS) return r
  }
  r.reached = true
  r.inRock += run(m, STILL, 0.3, rate, space, options).inRock
  r.reaches = spadeReaches(m, k, space).reaches
  return r
}

/** Where a backyard round starts: on the lawn in the middle of the plot. */
const onTheLawn = () => createMiner({ x: (size - 1) / 2, y: depthOf(PLOT) - 0.5, z: (size - 1) / 2, yaw: 0 })

/** Plays the scoop solver's round for a seed, walking within reach of every cube before it is taken. */
function digRound(seed: number, rate: number, options?: WalkOptions) {
  const layout = plotLayout(seed)
  const m = onTheLawn()
  const tally = { scoops: 0, reaches: 0, inRock: 0, replans: 0, moves: [] as MoveKind[], misses: [] as string[], cleared: false }
  const result = playScoops(layout, (view: View) => {
    const k = planScoop(view)
    if (k === null) return k
    const r = reachToDig(m, k, spaceOf(view), rate, options)
    tally.scoops++
    if (r.reaches) tally.reaches++
    else tally.misses.push(`seed ${seed} scoop ${tally.scoops}: ${r.reached ? 'out of reach' : 'not reached'}`)
    tally.inRock += r.inRock
    tally.replans += r.replans
    tally.moves.push(...r.moves)
    return k
  })
  tally.cleared = result.cleared
  return tally
}

{
  const started = performance.now()
  let scoops = 0
  let reaches = 0
  let inRock = 0
  let replans = 0
  let cleared = 0
  const moves: MoveKind[] = []
  const misses: string[] = []
  for (let seed = 0; seed < ROUNDS; seed++) {
    const t = digRound(seed, RATES[seed % RATES.length])
    scoops += t.scoops
    reaches += t.reaches
    inRock += t.inRock
    replans += t.replans
    if (t.cleared) cleared++
    moves.push(...t.moves)
    misses.push(...t.misses)
  }
  const count = (k: MoveKind) => moves.filter((v) => v === k).length
  check(
    `in the scoop solver's first ${ROUNDS} rounds, the digger walks within reach of every cube it takes`,
    scoops > 0 && reaches === scoops && cleared === ROUNDS,
    `${reaches} of ${scoops} scoops, ${cleared} rounds cleared; ${((performance.now() - started) / 1000).toFixed(1)} s${misses.length ? '; ' + misses.slice(0, 3).join(', ') : ''}`,
  )
  check('and was never inside soil on the way', inRock === 0, `${inRock} frames`)
  check(
    'the routes walked, fell and climbed out of pits',
    count('walk') > 0 && count('fall') > 0 && count('climb') + count('jump') > 0,
    KINDS.map((k) => `${count(k)} ${k}`).join(', ') + `; planned again ${replans} times`,
  )
}

{
  // The control: a digger that cannot climb. Every pit it drops into is one
  // it stays in, so it must fail to reach some of the same cubes, or the
  // check above proves nothing about getting out of a hole.
  let scoops = 0
  let reaches = 0
  for (let seed = 0; seed < CONTROL_ROUNDS; seed++) {
    const t = digRound(seed, 60, { climb: false })
    scoops += t.scoops
    reaches += t.reaches
  }
  check('the control: a digger that cannot climb does not reach some of the same cubes', reaches < scoops, `${reaches} of ${scoops} in ${CONTROL_ROUNDS} rounds`)
}

// --- out of whatever it digs --------------------------------------------------------
//
// A round has no limit on its digs, so a player can dig themselves into places
// the solver never makes: caverns under the lawn, a shaft under a slab of
// bedrock. This one digs whatever its spade reaches, down more often than not,
// for three times par, and every few digs must be able to get back to the lawn.
// Where no route leads out it may dig one, as a player would: the highest cube
// it can walk to within reach of, again and again.

interface Roamed {
  tries: number
  walkedOut: number
  dugOut: number
  most: number
  inRock: number
  trapped: string[]
}

function roam(seed: number, digs: number, options?: WalkOptions): Roamed {
  const rand = mulberry32(seed * 7 + 1)
  const hunt = createHunt(plotLayout(seed))
  const height = depthOf(PLOT)
  const space = spaceOf(viewOf(hunt))
  const open = openIn(space)
  const m = onTheLawn()
  const r: Roamed = { tries: 0, walkedOut: 0, dugOut: 0, most: 0, inRock: 0, trapped: [] }
  const rest = (who: Miner) => {
    r.inRock += run(who, STILL, 0.4, 60, space, options).inRock
  }
  /** The cubes a spade reaches from standing in a cell. */
  const reachedFrom = (feet: V, ducked: boolean, c: C) => {
    const middle = middleOf(feet, ducked)
    const out: { k: number; y: number }[] = []
    for (let x = c[0] - 1; x <= c[0] + 1; x++)
      for (let y = c[1] - 1; y <= c[1] + 3; y++)
        for (let z = c[2] - 1; z <= c[2] + 1; z++) {
          if (x < 0 || y < 0 || z < 0 || x >= size || y >= height || z >= size) continue
          const k = key(PLOT, x, y, z)
          if (!isDiggable(groundOf(hunt), k)) continue
          if (([0, 1, 2] as Axis[]).some((axis) => ([1, -1] as Dir[]).some((dir) => canReach(space, middle, { x, y, z, axis, dir })))) out.push({ k, y })
        }
    return out
  }
  /** Is it out, walking a copy of it from here? */
  const walksOut = (): boolean => {
    const q = { ...m }
    for (let i = 0; i <= MAX_REPLANS; i++) {
      rest(q)
      const route = planRoute(feetCell(q), (c) => c[1] >= height, open)
      if (!route) return false
      const went = follow(q, route, 60, space, options)
      r.inRock += went.inRock
      if (went.finished) return true
    }
    return false
  }
  for (let d = 0; d < digs && !isOver(hunt); d++) {
    rest(m)
    const near = reachedFrom(m, m.ducked, feetCell(m))
    const under = near.filter((n) => n.y < feetCell(m)[1])
    const from = under.length > 0 && rand() < 0.5 ? under : near
    if (from.length > 0) scoop(hunt, from[Math.floor(rand() * from.length)].k)
    if (d % 6 !== 5) continue
    r.tries++
    if (walksOut()) {
      r.walkedOut++
      continue
    }
    let more = 0
    let out = false
    while (!out && more < 60) {
      rest(m)
      const cells: C[] = []
      planRoute(feetCell(m), (c) => (cells.push(c), false), open)
      let best: { k: number; y: number; from: C } | null = null
      for (const c of cells)
        for (const n of reachedFrom({ x: c[0], y: c[1] - 0.5, z: c[2] }, !open(above(c)), c)) if (!best || n.y > best.y) best = { ...n, from: c }
      if (!best) break
      const to = best.from
      const route = planRoute(feetCell(m), (c) => same(c, to), open)
      if (route) r.inRock += follow(m, route, 60, space, options).inRock
      scoop(hunt, best.k)
      more++
      out = walksOut()
    }
    r.most = Math.max(r.most, more)
    if (out) r.dugOut++
    else {
      r.trapped.push(`seed ${seed} after ${d + 1} digs, at ${feetCell(m).join()}`)
      break
    }
  }
  return r
}

{
  const started = performance.now()
  // Seeds 8, 86 and 114 are among the six of the first 120 that dig themselves
  // in somewhere with no way to walk out, so digging out is always tried too.
  const seeds = FULL ? Array.from({ length: 120 }, (_, i) => i) : [0, 8, 86, 114]
  const all = seeds.map((seed) => roam(seed, 3 * PAR))
  const sum = (f: (r: Roamed) => number) => all.reduce((n, r) => n + f(r), 0)
  const trapped = all.flatMap((r) => r.trapped)
  check(
    `digging whatever it likes for ${3 * PAR} digs, the digger can always get back to the lawn`,
    trapped.length === 0 && sum((r) => r.walkedOut) > 0 && sum((r) => r.dugOut) > 0,
    `${sum((r) => r.tries)} tries: walked out of ${sum((r) => r.walkedOut)}, dug out of ${sum((r) => r.dugOut)} with ${Math.max(...all.map((r) => r.most))} more at the most; ${((performance.now() - started) / 1000).toFixed(1)} s${trapped.length ? '; ' + trapped.slice(0, 3).join(', ') : ''}`,
  )
  check('and is never inside soil on the way', sum((r) => r.inRock) === 0, `${sum((r) => r.inRock)} frames`)
  // The control: one that cannot climb is trapped by its own first hole or two.
  const flat = roam(0, 3 * PAR, { climb: false })
  check('the control: a digger that cannot climb is trapped', flat.trapped.length > 0, flat.trapped[0] ?? 'never')
}

{
  // The yard's edges (#216). A digger on the lawn walked into the fence, the
  // shed or the tree stops at it with its feet on the grass. The control is
  // the climbing rule as it was, which took it up all three.
  const space: Space = { size, height: depthOf(PLOT), yard: true, solid: () => true }
  const LAWN = depthOf(PLOT) - 0.5
  const pushes: [string, number, number, number][] = [
    ['the fence', 6, 15.5, Math.PI],
    ['the shed', -3, 0.5, 0],
    ['the tree', 14, 0, 0],
  ]
  const push = (options: WalkOptions) =>
    pushes.map(([name, x, z, yaw]) => {
      const m = createMiner({ x, y: LAWN, z, yaw })
      let highest = m.y
      let inside = 0
      for (let i = 0; i < 120; i++) {
        walk(m, { forward: 1, strafe: 0, jump: false }, 1 / 60, space, options)
        highest = Math.max(highest, m.y)
        if (inSolid(m, space)) inside++
      }
      return { name, up: highest - LAWN, moved: Math.hypot(m.x - x, m.z - z), inside }
    })
  const held = push({})
  check(
    'pushed into the fence, the shed or the tree for two seconds, the digger walks up to it and stays on the grass',
    held.every((p) => p.up < 1e-6 && p.inside === 0 && p.moved > 0.3 && p.moved < 4),
    held.map((p) => `${p.name} ${p.moved.toFixed(2)} along, ${p.up.toFixed(2)} up`).join('; '),
  )
  const climbed = push({ climbFence: true })
  check('the control: as climbing was, it goes up all three', climbed.every((p) => p.up > 1), climbed.map((p) => `${p.name} ${p.up.toFixed(2)} up`).join('; '))
}

{
  // And the reach itself has a far side. A cube under the top has no open
  // face until the cube over it is dug; then the digger beside the hole on
  // the lawn is too far from it, 2.1 from its top, and must step down into
  // the hole, where it is 0.85.
  const removed = new Set<number>()
  const space: Space = { size, height: depthOf(PLOT), yard: true, solid: (x, y, z) => !removed.has(key(PLOT, x, y, z)) }
  const top = depthOf(PLOT) - 1
  const below = key(PLOT, 6, top - 1, 6)
  const beside = createMiner({ x: 5, y: top + 0.5, z: 6, yaw: FACING['+x'] })
  const before = spadeReaches(beside, below, space)
  removed.add(key(PLOT, 6, top, 6))
  const fromLawn = spadeReaches(beside, below, space)
  const inHole = spadeReaches(createMiner({ x: 6, y: top - 0.5, z: 6, yaw: 0 }), below, space)
  check(
    'a cube under the top is out of reach until the one over it is dug, and then from the hole but not the lawn beside it',
    !before.reaches && !fromLawn.reaches && inHole.reaches,
    `from the lawn ${fromLawn.nearest.toFixed(2)}, in the hole ${inHole.nearest.toFixed(2)}, reach ${REACH}`,
  )
  // And by distance alone, with nothing between: from the lawn the next
  // cube's top is in reach, and the one after is not.
  const fresh: Space = { size, height: depthOf(PLOT), yard: true, solid: () => true }
  const standing = createMiner({ x: 2, y: top + 0.5, z: 6, yaw: FACING['+x'] })
  const next = spadeReaches(standing, key(PLOT, 3, top, 6), fresh)
  const after = spadeReaches(standing, key(PLOT, 4, top, 6), fresh)
  check(
    'from the lawn the next cube is in reach and the one after it is not, with nothing between',
    next.reaches && !after.reaches,
    `${next.nearest.toFixed(2)} and ${after.nearest.toFixed(2)}`,
  )
}

// --- going in (#212) -----------------------------------------------------------
//
// Descend puts the miner in the nearest cell it can stand in from which the
// face under the survey's point is under the crosshair. At every face the
// solver drills, it must land clear of rock, standing on something, with
// that face first under its crosshair, all judged here rather than by
// `walk.ts`: by `inSolid`, the world's plan, and the test's own walk
// through the grid. And it must stay there: a second of standing still
// moves it nowhere.

{
  let faces = 0
  let entered = 0
  let ducking = 0
  let clinging = 0
  let clingers = 0
  let unpressed = 0
  let slowClimbs = 0
  let ground = 0
  let farthest = 0
  // How far off square each face is seen: the angle between its outward
  // side and the line from its middle to the eye.
  const slants: number[] = []
  const misses: string[] = []
  // The control: the nearest cell to stand in, whether or not it sees.
  let blind = 0
  let blindSlants = 0
  for (let seed = 0; seed < ROUNDS; seed++) {
    play(cubeLayout(seed), (view: View) => {
      const plan = planTap(view)
      if (!plan) return plan
      const space: Space = { size, solid: (x, y, z) => !view.removed.has(key(BLOCK, x, y, z)) }
      const t = cellOf(plan.target)
      const face = { x: t[0], y: t[1], z: t[2], axis: plan.axis, dir: plan.dir }
      faces++
      const at = entryFor(face, space, 0.7)
      if (!at) {
        misses.push(`seed ${seed} tap ${faces}: nowhere`)
        return plan
      }
      const m = createMiner(at)
      const eye = eyeOf(m)
      const hit = firstRock(eye, forwardOf(m.yaw, m.pitch), space)
      const below = Math.round(m.y - 0.5)
      const standing =
        Math.abs(m.y - (below + 0.5)) < 1e-9 &&
        (below < -UNDER || ([m.x, below, m.z].every((v) => v >= 0 && v < size) && space.solid(m.x, below, m.z)))
      const onSomething = at.clinging ? besideByJudge(m, space) : standing
      const clear = !inSolid(m, space)
      const sees = !!hit && same(hit.cell, t) && hit.axis === plan.axis && hit.dir === plan.dir
      run(m, STILL, 1, 60, space)
      const stays = Math.hypot(m.x - at.x, m.y - at.y, m.z - at.z) < 1e-9
      if (at.clinging) {
        // Pushed back into the rock it holds, it climbs at once. The rock is
        // the side it touches, by the judge: a push into it is a stick
        // turned to the miner's yaw.
        const side = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ].find(([dx, dz]) => inSolid({ ...m, x: m.x + dx * 0.01, z: m.z + dz * 0.01 }, space))
        if (!side) unpressed++
        else {
          const fw = forwardOf(m.yaw, 0)
          const into = { forward: side[0] * fw.x + side[1] * fw.z, strafe: side[0] * Math.cos(m.yaw) - side[1] * Math.sin(m.yaw), jump: false }
          // It climbs from the first frame and never drops below where it
          // went in. In a crawlway the ceiling stops the climb a few
          // hundredths up, which is still a climb.
          const c = createMiner(at)
          let climbed = false
          const r = run(c, (_t, m) => ((climbed ||= m.climbing), into), 0.25, 60, space)
          climbed ||= c.climbing
          if (!climbed || r.lowest < at.y - 1e-9 || c.y <= at.y) slowClimbs++
        }
        clingers++
      }
      if (clear && onSomething && sees && stays) entered++
      else misses.push(`seed ${seed} tap ${faces}: ${[!clear && 'in rock', !onSomething && 'on nothing', !sees && 'not seen', !stays && 'moved'].filter(Boolean).join(', ')}`)
      if (at.ducked) ducking++
      if (at.clinging) clinging++
      else if (at.y === -UNDER - 0.5) ground++
      farthest = Math.max(farthest, Math.hypot(eye.x - faceMiddle(plan).x, eye.y - faceMiddle(plan).y, eye.z - faceMiddle(plan).z))
      slants.push(slant(eye, plan))
      // The control's pick, by the same measure but blind.
      const nearest = nearestStand(space, faceMiddle(plan))
      const look = aim(nearest.eye, faceMiddle(plan))
      const blindHit = firstRock(nearest.eye, forwardOf(look.yaw, look.pitch), space)
      if (!(blindHit && same(blindHit.cell, t) && blindHit.axis === plan.axis && blindHit.dir === plan.dir)) blind++
      if (slant(nearest.eye, plan) > SQUARE_ENOUGH) blindSlants++
      return plan
    })
  }
  check(
    `going in at any of the solver's ${faces} faces, the miner stands on something or clings beside rock, clear of rock, with the face first under its crosshair, and stays`,
    faces > 0 && entered === faces,
    `${entered} of ${faces}; ${ground} standing on the ground, ${clinging} clinging, ${ducking} ducking, the farthest eye ${farthest.toFixed(1)} cubes from its face${misses.length ? '; ' + misses.slice(0, 3).join(', ') : ''}`,
  )
  check('the control: the nearest place to stand, chosen blind, does not see the face in some', blind > 0, `${blind} of ${faces} unseen`)
  // Clinging is why a face on the block's side is seen from in front of
  // it: standing alone, the miner stood on the ground and looked up at most
  // of them edge on, 266 of 487 past this bound (#212).
  slants.sort((a, b) => a - b)
  check(
    `and every face is seen within ${SQUARE_ENOUGH}° of square on`,
    slants.length === faces && slants[slants.length - 1] <= SQUARE_ENOUGH,
    `median ${slants[Math.floor(slants.length / 2)].toFixed(1)}°, the most ${slants[slants.length - 1].toFixed(1)}°`,
  )
  check(`the control: the nearest place to stand sees some faces past ${SQUARE_ENOUGH}°`, blindSlants > 0, `${blindSlants} of ${faces}`)
  check(
    'every miner gone in clinging is pressed to its rock, and pushed back into it climbs at once, never dropping first',
    clingers > 0 && unpressed === 0 && slowClimbs === 0,
    `${clingers} clinging; ${unpressed} not touching, ${slowClimbs} dropping or not climbing`,
  )
  // And the judge can tell: a miner put in the face's own cube is in rock.
  const space: Space = { size, solid: () => true }
  check('and a miner put inside the block is in rock to the judge', inSolid(createMiner({ x: 6, y: 5.5, z: 6 }), space))
}

// --- clinging (#212) -------------------------------------------------------------
//
// Going in may put the miner clinging to rock beside it, in the air. It
// holds on until it is asked to walk or jump, then it is a miner like any
// other: pushed into the rock it climbs, and otherwise it falls. It lets go
// when the rock it holds is drilled away. Put clinging with clinging off is
// the control.

{
  // Against the cavern's wall on the +z side, in front of the block, three
  // cubes over the ground.
  const at = { x: 6, y: 1.5, z: size - 1 + SHELL + 0.2, yaw: 0, clinging: true }
  const held = createMiner(at)
  run(held, STILL, 1, 60, full)
  check('a miner put clinging holds on for a second with nothing asked of it', held.y === at.y && held.z === at.z && !inSolid(held, full), `y ${held.y.toFixed(2)}`)
  const looked = createMiner(at)
  lookMiner(looked, 1, -0.5)
  run(looked, STILL, 0.5, 60, full)
  check('and looking about does not let go', looked.y === at.y)
  const climb = createMiner({ ...at, yaw: Math.PI })
  run(climb, AHEAD, 0.5, 60, full)
  check('pushed into the rock it holds, it climbs', climb.y > at.y + 0.5, `${(climb.y - at.y).toFixed(2)} up`)
  const away = createMiner(at)
  run(away, AHEAD, 0.5, 60, full)
  check('walked away from it, it lets go and falls', away.y < at.y - 0.5 && !away.clinging, `${(away.y - at.y).toFixed(2)}`)
  const jumped = createMiner(at)
  const j = run(jumped, { forward: 0, strafe: 0, jump: true }, 0.3, 60, full)
  check('and it can jump off it', j.highest > at.y + 0.5, `${(j.highest - at.y).toFixed(2)} up`)
  // Clinging to the block's side, and then that side drilled away: a slot
  // three wide and two deep, top to bottom, where it held.
  const side = { x: 6, y: 5.5, z: size, clinging: true }
  const onBlock = createMiner(side)
  run(onBlock, STILL, 0.5, 60, full)
  const slot = spaceWhere((x, _y, z) => !(x >= 5 && x <= 7 && z >= size - 2))
  const bare = createMiner(side)
  run(bare, STILL, 0.5, 60, slot)
  check(
    'clinging to the block’s side it holds, and with that side drilled away it falls',
    onBlock.y === side.y && bare.y < side.y - 0.5,
    `${(bare.y - side.y).toFixed(2)}`,
  )
  const control = createMiner(at)
  run(control, STILL, 0.5, 60, full, { cling: false })
  check('the control: put clinging with clinging off, it falls at once', control.y < at.y - 0.5, `${(control.y - at.y).toFixed(2)}`)
}

{
  // With no face, on the middle of the top, looking straight down; and once
  // a shaft is drilled there, at the bottom of the shaft.
  const top = entryFor(null, full, 0.7)
  const down = entryFor(null, shaft, 0.7)
  check(
    'with no face, the miner goes in on the middle of the top looking down, or at the bottom of a shaft drilled there',
    !!top && top.x === 6 && top.y === TOP && top.z === 6 && top.pitch === -MAX_PITCH && top.yaw === 0.7 && !!down && down.y === 8.5,
    `${JSON.stringify(top)}; ${JSON.stringify(down)}`,
  )
}

/** Is there rock within a quarter of a cube of the body's sides, by the test's own judge? */
function besideByJudge(m: Miner, space: Space): boolean {
  return [
    [0.25, 0],
    [-0.25, 0],
    [0, 0.25],
    [0, -0.25],
  ].some(([dx, dz]) => inSolid({ ...m, x: m.x + dx, z: m.z + dz }, space))
}

/** The cell nearest a point that a miner can stand in, by its eye: the control's blind choice. */
function nearestStand(space: Space, to: V): { eye: V } {
  const open = openIn(space)
  let best: { eye: V; d: number } | null = null
  for (let x = LO[0]; x <= HI[0]; x++) {
    for (let y = LO[1]; y <= HI[1]; y++) {
      for (let z = LO[2]; z <= HI[2]; z++) {
        if (!open([x, y, z]) || open([x, y - 1, z])) continue
        const eye = { x, y: y - 0.5 + (open([x, y + 1, z]) ? STAND_EYE : DUCK_EYE), z }
        const d = Math.hypot(eye.x - to.x, eye.y - to.y, eye.z - to.z)
        if (!best || d < best.d) best = { eye, d }
      }
    }
  }
  return best!
}

console.log(ok ? '\nALL WALK CHECKS PASS' : '\nWALK CHECKS FAILED')
process.exit(ok ? 0 : 1)
