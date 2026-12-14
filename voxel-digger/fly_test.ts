// Deep Signal's drill head, flying (#207).
//
//   npx tsx voxel-digger/fly_test.ts
//
// The head must never be inside rock, at any frame rate, from any side, and it
// must slide along a wall at the speed it was asked for. And every face the
// fairness solver drills must be one the head can fly to and see at the
// middle of the screen: that is what lets a first-person view change no rule.
// Each holds against a control that must fail.
import { BLOCK, key, type Block } from './block'
import { HEAD_RADIUS } from './head'
import {
  FLY_EASE,
  FLY_SPEED,
  MAX_PITCH,
  MAX_SUBSTEP,
  SHELL,
  createFlight,
  entryPose,
  fly,
  forwardOf,
  type Flight,
  type FlyInput,
  type FlyOptions,
  type Space,
} from './fly'
import { generateLayout } from './generate'
import { BEDROCK, blankLayout, createHunt, isDiggable, groundOf, type Axis, type Dir, type View } from './hunt'
import { planTap, play, type Plan } from './solve'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const RATES = [12, 20, 60, 240]
const size = BLOCK.size
const mid = (size - 1) / 2
type V = { x: number; y: number; z: number }

/** A block whose rock is exactly these cells. */
function spaceOf(rock: Iterable<[number, number, number]>, block: Block = BLOCK): Space {
  const solid = new Set<number>()
  for (const [x, y, z] of rock) solid.add(key(block, x, y, z))
  return { size: block.size, solid: (x, y, z) => solid.has(key(block, x, y, z)) }
}

/**
 * How far the head's centre is from the nearest rock, worked out here and not
 * by `fly.ts`. Any cube within a head's radius of the centre is among the 27
 * round the centre's own cell.
 */
function clearance(p: V, space: Space): number {
  let best = Infinity
  const cx = Math.round(p.x)
  const cy = Math.round(p.y)
  const cz = Math.round(p.z)
  for (let x = cx - 1; x <= cx + 1; x++) {
    for (let y = cy - 1; y <= cy + 1; y++) {
      for (let z = cz - 1; z <= cz + 1; z++) {
        if (x < 0 || y < 0 || z < 0 || x >= space.size || y >= space.size || z >= space.size) continue
        if (!space.solid(x, y, z)) continue
        const dx = Math.max(x - 0.5 - p.x, 0, p.x - (x + 0.5))
        const dy = Math.max(y - 0.5 - p.y, 0, p.y - (y + 0.5))
        const dz = Math.max(z - 0.5 - p.z, 0, p.z - (z + 0.5))
        best = Math.min(best, Math.hypot(dx, dy, dz))
      }
    }
  }
  return best
}

/** Points the head at a place, as a player turning to face it would. */
function aimAt(f: Flight, to: V): void {
  const dx = to.x - f.x
  const dy = to.y - f.y
  const dz = to.z - f.z
  const level = Math.hypot(dx, dz)
  if (level > 1e-9) f.yaw = Math.atan2(-dx, -dz)
  f.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, Math.atan2(dy, level)))
}

interface Run {
  /** The least clearance at the end of any frame. */
  least: number
  undone: number
  substeps: number
  frames: number
}

/** Flies with one input held for `seconds`, at `rate` frames a second. */
function hold(f: Flight, input: FlyInput, seconds: number, rate: number, space: Space, options?: FlyOptions): Run {
  const frames = Math.round(seconds * rate)
  const run: Run = { least: clearance(f, space), undone: 0, substeps: 0, frames }
  for (let i = 0; i < frames; i++) {
    const step = fly(f, input, 1 / rate, space, options)
    run.undone += step.undone
    run.substeps += step.substeps
    run.least = Math.min(run.least, clearance(f, space))
  }
  return run
}

const FORWARD: FlyInput = { forward: 1, strafe: 0 }
const inRock = (least: number) => least < HEAD_RADIUS - 1e-9
const SLAB = (axis: Axis, at: number): [number, number, number][] => {
  const out: [number, number, number][] = []
  for (let u = 0; u < size; u++) {
    for (let w = 0; w < size; w++) {
      const c: [number, number, number] = [0, 0, 0]
      c[axis] = at
      c[(axis + 1) % 3] = u
      c[(axis + 2) % 3] = w
      out.push(c)
    }
  }
  return out
}

// --- never in rock, never through it ------------------------------------------------

{
  // A lone cube in the middle of the block, flown at from all 26 directions:
  // its six faces, twelve edges and eight corners. From three cubes out, aimed
  // at its middle, flying forward for two and a half seconds.
  const lone = spaceOf([[mid, mid, mid]])
  const problems: string[] = []
  let flights = 0
  let touched = 0
  for (const rate of RATES) {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          if (!dx && !dy && !dz) continue
          const len = Math.hypot(dx, dy, dz)
          const start = { x: mid - (3 * dx) / len, y: mid - (3 * dy) / len, z: mid - (3 * dz) / len }
          const f = createFlight({ ...start, yaw: 0, pitch: 0 })
          aimAt(f, { x: mid, y: mid, z: mid })
          const run = hold(f, FORWARD, 2.5, rate, lone)
          flights++
          const ahead = ((f.x - mid) * dx + (f.y - mid) * dy + (f.z - mid) * dz) / len
          const end = clearance(f, lone)
          if (inRock(run.least)) problems.push(`${rate} Hz from ${dx},${dy},${dz}: ${run.least.toFixed(4)} from rock`)
          if (ahead > -0.5) problems.push(`${rate} Hz from ${dx},${dy},${dz}: through, ${ahead.toFixed(2)} past the middle`)
          if (run.undone) problems.push(`${rate} Hz from ${dx},${dy},${dz}: ${run.undone} substeps undone`)
          if (end < HEAD_RADIUS + 1e-3) touched++
        }
      }
    }
  }
  check(
    'flown at a lone cube from all 26 sides at 12, 20, 60 and 240 frames a second, the head is never inside it',
    problems.length === 0,
    problems.length ? problems.slice(0, 4).join('; ') : `${flights} flights`,
  )
  check('and every one of those flights reached the cube and stopped against it', touched === flights, `${touched} of ${flights}`)
}

{
  // A wall a cube thick across the whole block, flown at head on and at a
  // slant along each axis, from either side.
  const problems: string[] = []
  let flights = 0
  for (const rate of RATES) {
    for (const axis of [0, 1, 2] as Axis[]) {
      const wall = spaceOf(SLAB(axis, mid))
      for (const side of [-1, 1]) {
        for (const slant of [0, 0.5, 1.2]) {
          const start = { x: mid, y: mid, z: mid }
          const along = ((axis + 1) % 3) as Axis
          const p = [start.x, start.y, start.z]
          p[axis] = mid + side * 3
          const to = [mid, mid, mid]
          to[along] += 3 * slant
          const f = createFlight({ x: p[0], y: p[1], z: p[2], yaw: 0, pitch: 0 })
          aimAt(f, { x: to[0], y: to[1], z: to[2] })
          const run = hold(f, FORWARD, 2, rate, wall)
          flights++
          const at = [f.x, f.y, f.z][axis]
          if (inRock(run.least)) problems.push(`${rate} Hz axis ${axis} side ${side} slant ${slant}: in rock`)
          if (Math.sign(at - mid) !== side) problems.push(`${rate} Hz axis ${axis} side ${side} slant ${slant}: through`)
          if (run.undone) problems.push(`${rate} Hz axis ${axis}: ${run.undone} undone`)
        }
      }
    }
  }
  check(
    'flown at a wall a cube thick, head on and slanting, from both sides of each axis, it never gets in or through',
    problems.length === 0,
    problems.length ? problems.slice(0, 4).join('; ') : `${flights} flights`,
  )
}

{
  // A stall: one long frame, as a tab coming back or a shader compiling gives.
  // The head arrives at full speed from anywhere between touching the wall and
  // a cube off it, and the frame is a quarter of a second to two seconds.
  const wall = spaceOf(SLAB(2, mid))
  const through = (options?: FlyOptions) => {
    let passed = 0
    let tried = 0
    let inside = 0
    for (const frame of [0.25, 0.5, 1, 2]) {
      for (let gap = HEAD_RADIUS; gap <= HEAD_RADIUS + 1; gap += 0.02) {
        const f = createFlight({ x: mid, y: mid, z: mid + 0.5 + gap, yaw: 0, pitch: 0 })
        f.vz = -FLY_SPEED
        fly(f, FORWARD, frame, wall, options)
        tried++
        if (f.z < mid) passed++
        if (inRock(clearance(f, wall))) inside++
      }
    }
    return { passed, tried, inside }
  }
  const real = through()
  check(
    'a stall of a quarter second to two seconds, at full speed into the wall, never puts the head through it',
    real.passed === 0 && real.inside === 0,
    `${real.passed} of ${real.tried} through, ${real.inside} in rock`,
  )
  const control = through({ substep: Infinity })
  check(
    'the control, stepped once a frame with no substeps, goes through the wall on the same stalls',
    control.passed > 0,
    `${control.passed} of ${control.tried} through`,
  )
  // The ticket asked for the control to go through at 12 frames a second. At
  // this speed a frame there is a third of a cube, and a head stepped once a
  // frame lands at most a thirtieth of a cube inside the rock: put back out by
  // the near face. Only a frame long enough to carry it past a cube's middle
  // takes it through, so the control is a stall.
  const twelve = (() => {
    const f = createFlight({ x: mid, y: mid, z: mid + 3, yaw: 0, pitch: 0 })
    hold(f, FORWARD, 2, 12, wall, { substep: Infinity })
    return f.z > mid
  })()
  console.log(
    `       (at 12 frames a second a frame moves ${(FLY_SPEED / 12).toFixed(2)} cubes; the control ${twelve ? 'stays in front' : 'goes through'} there)`,
  )
}

{
  // A random cave, a third rock, flown through with the input changing every
  // quarter second, for a minute at each frame rate.
  let seed = 0x2077
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 32
  }
  const rock: [number, number, number][] = []
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      for (let z = 0; z < size; z++) {
        if (rand() < 0.35 && !(x === mid && y === mid && z === mid)) rock.push([x, y, z])
      }
    }
  }
  const cave = spaceOf(rock)
  let least = Infinity
  let undone = 0
  let seconds = 0
  let travelled = 0
  for (const rate of RATES) {
    const f = createFlight({ x: mid, y: mid, z: mid, yaw: 0, pitch: 0 })
    for (let t = 0; t < 60 / 0.25; t++) {
      f.yaw = rand() * 2 * Math.PI
      f.pitch = (rand() * 2 - 1) * MAX_PITCH
      const input = { forward: rand() * 2 - 1, strafe: rand() * 2 - 1 }
      const before = { x: f.x, y: f.y, z: f.z }
      const run = hold(f, input, 0.25, rate, cave)
      least = Math.min(least, run.least)
      undone += run.undone
      seconds += 0.25
      travelled += Math.hypot(f.x - before.x, f.y - before.y, f.z - before.z)
    }
  }
  check(
    'flown at random through a cave a third rock for a minute at each frame rate, it is never inside rock',
    !inRock(least) && undone === 0,
    `${least.toFixed(4)} the closest; ${travelled.toFixed(0)} cubes flown`,
  )
}

// --- how it moves --------------------------------------------------------------------

{
  // The same flight at every frame rate: forward, then sideways while turned,
  // then letting go. Nothing in the way, so only the stepping could differ.
  const empty = spaceOf([])
  const at = RATES.map((rate) => {
    const f = createFlight({ x: mid, y: mid, z: mid, yaw: 0.3, pitch: 0.2 })
    hold(f, FORWARD, 0.5, rate, empty)
    f.yaw += 1.1
    f.pitch = -0.4
    hold(f, { forward: 0.5, strafe: -1 }, 0.5, rate, empty)
    hold(f, { forward: 0, strafe: 0 }, 0.5, rate, empty)
    return f
  })
  const spread = Math.max(...at.map((f) => Math.hypot(f.x - at[0].x, f.y - at[0].y, f.z - at[0].z)))
  check('with nothing in the way, the same input flies to the same place at every frame rate', spread < 1e-9, `${spread.toExponential(1)} apart`)
}

{
  const empty = spaceOf([])
  const f = createFlight({ x: mid, y: mid, z: mid, yaw: 0, pitch: 0 })
  hold(f, FORWARD, 2, 60, empty)
  const top = Math.hypot(f.vx, f.vy, f.vz)
  const g = createFlight({ x: mid, y: mid, z: mid, yaw: 0, pitch: 0 })
  hold(g, { forward: 1, strafe: 1 }, 2, 60, empty)
  const diagonal = Math.hypot(g.vx, g.vy, g.vz)
  check(
    'it tops out at its speed, and a diagonal is no faster',
    Math.abs(top - FLY_SPEED) < 1e-6 && Math.abs(diagonal - FLY_SPEED) < 1e-6,
    `${top.toFixed(3)} and ${diagonal.toFixed(3)} cubes a second`,
  )
  // One frame as long as the ease: it is solved exactly, so any frame will do.
  const h = createFlight({ x: mid, y: mid, z: mid, yaw: 0, pitch: 0 })
  fly(h, FORWARD, FLY_EASE, empty)
  const eased = Math.hypot(h.vx, h.vy, h.vz) / FLY_SPEED
  const from = h.z
  hold(h, { forward: 0, strafe: 0 }, 2, 240, empty)
  const coast = from - h.z
  const k = createFlight({ x: mid, y: mid, z: mid, yaw: 0, pitch: 0 })
  hold(k, FORWARD, 2, 240, empty)
  let settle = 0
  while (Math.hypot(k.vx, k.vy, k.vz) > 0.05 * FLY_SPEED) {
    fly(k, { forward: 0, strafe: 0 }, 1 / 240, empty)
    settle += 1 / 240
  }
  check(
    'it eases in and out: two thirds of its speed after one ease, and stopped within a third of a second of letting go',
    Math.abs(eased - (1 - Math.exp(-1))) < 1e-3 && settle <= 0.37 && coast < FLY_SPEED * FLY_EASE,
    `${(eased * 100).toFixed(0)}% after ${FLY_EASE} s; under 5% ${settle.toFixed(2)} s after letting go`,
  )
  const pitched = createFlight({ x: mid, y: mid, z: mid, yaw: 0.7, pitch: 0.6 })
  hold(pitched, FORWARD, 2, 60, empty)
  const fw = forwardOf(0.7, 0.6)
  const along = (pitched.vx * fw.x + pitched.vy * fw.y + pitched.vz * fw.z) / FLY_SPEED
  const level = createFlight({ x: mid, y: mid, z: mid, yaw: 0.7, pitch: 0.6 })
  hold(level, { forward: 0, strafe: 1 }, 2, 60, empty)
  check(
    'forward flies where it looks, pitch included, and a strafe stays level',
    Math.abs(along - 1) < 1e-6 && Math.abs(level.vy) < 1e-12 && Math.abs(level.y - mid) < 1e-12,
    `climbing at ${pitched.vy.toFixed(2)} cubes a second looking up; strafing ${level.vy.toFixed(3)}`,
  )
  check('a frame is cut into substeps no longer than the radius', MAX_SUBSTEP < HEAD_RADIUS, `${MAX_SUBSTEP} of ${HEAD_RADIUS}`)
}

{
  // The shell: flown away from the block's middle along each axis for ten
  // seconds, and on the diagonal, the head stops with its body inside a
  // space four cubes deep round the block, against the space's edge.
  const empty = spaceOf([])
  const edge = SHELL + 0.5 - HEAD_RADIUS
  const problems: string[] = []
  for (const [dx, dy, dz] of [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
    [1, 1, 1],
    [-1, -1, -1],
  ]) {
    const f = createFlight({ x: mid, y: mid, z: mid, yaw: 0, pitch: 0 })
    aimAt(f, { x: mid + dx, y: mid + dy, z: mid + dz })
    hold(f, FORWARD, 10, 30, empty)
    const out = [f.x, f.y, f.z].map((v, i) => ([dx, dy, dz][i] > 0 ? v - (size - 1) : [dx, dy, dz][i] < 0 ? -v : 0))
    const furthest = Math.max(...out)
    if (Math.abs(furthest - edge) > 1e-6) problems.push(`${dx},${dy},${dz}: ${furthest.toFixed(3)} out`)
  }
  check(
    `flown away from the block, it stops ${SHELL} cubes out, its body inside the shell`,
    problems.length === 0,
    problems.length ? problems.join('; ') : `the middle ${edge.toFixed(1)} past the outer cubes' middles`,
  )
}

{
  // Sliding. A long flat floor, wall or ceiling, flown along while pressing
  // into it at 30°. Every cube of it meets the next at a seam, and a seam has
  // an edge the head brushes as it crosses. Its speed along the surface must
  // be the part of its speed that is along it, unchanged, however many seams
  // it crosses. Measured over the last second of two and a half.
  const slant = (30 * Math.PI) / 180
  const cases: { name: string; axis: Axis; side: 1 | -1; along: V }[] = [
    { name: 'on a floor along x', axis: 1, side: 1, along: { x: 1, y: 0, z: 0 } },
    { name: 'on a floor across both seams', axis: 1, side: 1, along: { x: Math.SQRT1_2, y: 0, z: Math.SQRT1_2 } },
    { name: 'under a ceiling along -z', axis: 1, side: -1, along: { x: 0, y: 0, z: -1 } },
    { name: 'up a wall', axis: 0, side: 1, along: { x: 0, y: 1, z: 0 } },
    { name: 'along a wall, leftward', axis: 2, side: -1, along: { x: -1, y: 0, z: 0 } },
  ]
  const slide = (options?: FlyOptions) => {
    const results: { name: string; rate: number; ratio: number; least: number }[] = []
    for (const c of cases) {
      const surface = spaceOf(SLAB(c.axis, mid))
      for (const rate of RATES) {
        // Start against the surface, a cube in from the slab's edge on the
        // way it is flown.
        const n = [0, 0, 0]
        n[c.axis] = c.side
        const start = [mid - c.along.x * 5.5, mid - c.along.y * 5.5, mid - c.along.z * 5.5]
        start[c.axis] = mid + c.side * (0.5 + HEAD_RADIUS)
        const f = createFlight({ x: start[0], y: start[1], z: start[2], yaw: 0, pitch: 0 })
        // Aimed along the surface and 30° into it.
        const aim = {
          x: c.along.x * Math.cos(slant) - n[0] * Math.sin(slant),
          y: c.along.y * Math.cos(slant) - n[1] * Math.sin(slant),
          z: c.along.z * Math.cos(slant) - n[2] * Math.sin(slant),
        }
        aimAt(f, { x: f.x + aim.x, y: f.y + aim.y, z: f.z + aim.z })
        const wished = forwardOf(f.yaw, f.pitch)
        const expected = FLY_SPEED * (wished.x * c.along.x + wished.y * c.along.y + wished.z * c.along.z)
        const first = hold(f, FORWARD, 1.5, rate, surface, options)
        const from = f.x * c.along.x + f.y * c.along.y + f.z * c.along.z
        const last = hold(f, FORWARD, 1, rate, surface, options)
        const to = f.x * c.along.x + f.y * c.along.y + f.z * c.along.z
        results.push({ name: c.name, rate, ratio: (to - from) / expected, least: Math.min(first.least, last.least) })
      }
    }
    return results
  }
  const real = slide()
  const worst = real.reduce((a, b) => (Math.abs(b.ratio - 1) > Math.abs(a.ratio - 1) ? b : a))
  check(
    'sliding along a floor, a wall or a ceiling at 30° into it, it keeps the speed along the surface at every frame rate',
    real.every((r) => Math.abs(r.ratio - 1) < 0.01 && !inRock(r.least)),
    `worst ${(worst.ratio * 100).toFixed(2)}% (${worst.name}, ${worst.rate} Hz)`,
  )
  const control = slide({ slide: false })
  const lost = control.filter((r) => Math.abs(r.ratio - 1) >= 0.01)
  const fastest = control.reduce((a, b) => (b.ratio > a.ratio ? b : a))
  check(
    'the control, which undoes a substep that meets rock rather than sliding, sticks to the surface',
    lost.length === control.length,
    `${lost.length} of ${control.length} slides off by 1% or more; the best ${(fastest.ratio * 100).toFixed(1)}% (${fastest.name}, ${fastest.rate} Hz)`,
  )
}

// --- reach equals sight -----------------------------------------------------------------
//
// Every face the solver drills must be one the head can fly to and see at the
// middle of the screen. The route is planned over cells, and the flight is
// what proves it: the head is flown along the route through `fly.ts`, steered
// as a player would steer it, and has to arrive. Then it turns to the face,
// and a ray from the middle of the screen must meet that face of that cube
// first: what `probe(0.5, 0.5)` would drill.

const LO = -SHELL
const HI = size - 1 + SHELL
type C = [number, number, number]
const centre = (c: C): V => ({ x: c[0], y: c[1], z: c[2] })
const cellAt = (p: V): C => [Math.round(p.x), Math.round(p.y), Math.round(p.z)]

/** The shortest route of cells from one to another, through cells `open` allows. */
function route(from: C, to: C, open: (c: C) => boolean): C[] | null {
  const span = HI - LO + 1
  const id = (c: C) => ((c[0] - LO) * span + (c[1] - LO)) * span + (c[2] - LO)
  const back = new Map<number, number>()
  const cells = new Map<number, C>()
  const start = id(from)
  back.set(start, -1)
  cells.set(start, from)
  const queue = [from]
  for (let head = 0; head < queue.length; head++) {
    const c = queue[head]
    if (c[0] === to[0] && c[1] === to[1] && c[2] === to[2]) {
      const path: C[] = []
      for (let k = id(c); k !== -1; k = back.get(k)!) path.push(cells.get(k)!)
      return path.reverse()
    }
    for (const [dx, dy, dz] of [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ]) {
      const n: C = [c[0] + dx, c[1] + dy, c[2] + dz]
      if (n.some((v) => v < LO || v > HI) || !open(n)) continue
      const k = id(n)
      if (back.has(k)) continue
      back.set(k, id(c))
      cells.set(k, n)
      queue.push(n)
    }
  }
  return null
}

/**
 * Flies the head along a route of cells, aiming at each cell's middle in turn
 * and pressing forward, slowing for the last. True when it arrives within a
 * tenth of a cube of the last cell's middle, inside a generous time.
 */
function pilot(f: Flight, path: C[], rate: number, space: Space, options?: FlyOptions): { arrived: boolean; least: number; undone: number } {
  let least = clearance(f, space)
  let undone = 0
  let next = 1
  const goal = centre(path[path.length - 1])
  const limit = Math.round(rate * (3 + (2 * path.length) / FLY_SPEED))
  for (let frame = 0; frame < limit; frame++) {
    while (next < path.length - 1) {
      const w = centre(path[next])
      if (Math.hypot(w.x - f.x, w.y - f.y, w.z - f.z) > 0.3) break
      next++
    }
    const w = next < path.length ? centre(path[next]) : goal
    const d = Math.hypot(w.x - f.x, w.y - f.y, w.z - f.z)
    const toGoal = Math.hypot(goal.x - f.x, goal.y - f.y, goal.z - f.z)
    if (toGoal < 0.1) return { arrived: true, least, undone }
    aimAt(f, w)
    const last = next >= path.length - 1
    const step = fly(f, { forward: last ? Math.min(1, d / 0.6) : 1, strafe: 0 }, 1 / rate, space, options)
    undone += step.undone
    least = Math.min(least, clearance(f, space))
  }
  return { arrived: false, least, undone }
}

/** The first rock a ray meets, and the face it enters by, as `probe` would find it. */
function firstRock(from: V, dir: V, space: Space): { cell: C; axis: Axis; dir: Dir } | null {
  const cell = cellAt(from)
  const d = [dir.x, dir.y, dir.z]
  const p = [from.x + 0.5, from.y + 0.5, from.z + 0.5]
  const step = d.map((v) => (v > 0 ? 1 : v < 0 ? -1 : 0))
  const tDelta = d.map((v) => (v === 0 ? Infinity : 1 / Math.abs(v)))
  const tMax = d.map((v, i) => (v === 0 ? Infinity : (v > 0 ? cell[i] + 1 - p[i] : p[i] - cell[i]) / Math.abs(v)))
  for (let n = 0; n < 200; n++) {
    const axis = (tMax[0] <= tMax[1] && tMax[0] <= tMax[2] ? 0 : tMax[1] <= tMax[2] ? 1 : 2) as Axis
    cell[axis] += step[axis]
    tMax[axis] += tDelta[axis]
    if (cell.some((v) => v < LO || v > HI)) return null
    if (cell.every((v) => v >= 0 && v < space.size) && space.solid(cell[0], cell[1], cell[2])) {
      return { cell: [...cell] as C, axis, dir: step[axis] as Dir }
    }
  }
  return null
}

interface Reach {
  reached: boolean
  seen: boolean
  least: number
  undone: number
}

/**
 * Flies the head from where it is to the open cell in front of a planned
 * drill's face, turns to the face, and casts from the middle of the screen.
 * `plan` routes through any cell it allows: the cells the head can be in,
 * unless a control says otherwise.
 */
function reachAndSee(f: Flight, plan: Plan, space: Space, rate: number, options?: FlyOptions, routeThrough?: (c: C) => boolean): Reach {
  const b = BLOCK
  const t = [Math.floor(plan.target / (b.size * b.size)), Math.floor(plan.target / b.size) % b.size, plan.target % b.size]
  const front: C = [t[0], t[1], t[2]]
  front[plan.axis] -= plan.dir
  const open = (c: C) => !(c.every((v) => v >= 0 && v < b.size) && space.solid(c[0], c[1], c[2]))
  const path = route(cellAt(f), front, routeThrough ?? open)
  if (!path) return { reached: false, seen: false, least: clearance(f, space), undone: 0 }
  const flight = pilot(f, path, rate, space, options)
  if (!flight.arrived) return { reached: false, seen: false, least: flight.least, undone: flight.undone }
  // The middle of the face: half a cube from the cube's middle, toward the head.
  const fc = [t[0], t[1], t[2]]
  fc[plan.axis] -= plan.dir * 0.5
  aimAt(f, { x: fc[0], y: fc[1], z: fc[2] })
  const hit = firstRock(f, forwardOf(f.yaw, f.pitch), space)
  const seen =
    !!hit && hit.cell[0] === t[0] && hit.cell[1] === t[1] && hit.cell[2] === t[2] && hit.axis === plan.axis && hit.dir === plan.dir
  return { reached: true, seen, least: flight.least, undone: flight.undone }
}

/** Where the descend view starts with nothing to look at: over the top face's middle, looking down. */
const opening = () => createFlight(entryPose(null, spaceOf([]), 0))

/** Plays the solver's round for a seed, flying to every face before it is drilled. */
function flyRound(seed: number, rate: number, options?: FlyOptions) {
  const { layout } = generateLayout(seed)
  const f = opening()
  const tally = {
    faces: 0,
    reached: 0,
    seen: 0,
    least: Infinity,
    undone: 0,
    misses: [] as string[],
    entered: 0,
    fellBack: 0,
    entryMisses: [] as string[],
  }
  play(layout, (view: View) => {
    const plan = planTap(view)
    if (!plan) return plan
    const space: Space = { size, solid: (x, y, z) => !view.removed.has(key(BLOCK, x, y, z)) }
    // Going into descend with this face under the middle of the screen: the
    // head must be clear of rock and the face first under its crosshair.
    const t = [Math.floor(plan.target / (size * size)), Math.floor(plan.target / size) % size, plan.target % size]
    const pose = entryPose({ x: t[0], y: t[1], z: t[2], axis: plan.axis, dir: plan.dir }, space, 0.7)
    const two = [...t]
    two[plan.axis] -= 2 * plan.dir
    if (two.every((v) => v >= 0 && v < size) && space.solid(two[0], two[1], two[2])) tally.fellBack++
    const first = firstRock(pose, forwardOf(pose.yaw, pose.pitch), space)
    if (
      !inRock(clearance(pose, space)) &&
      !!first &&
      first.cell.every((v, i) => v === t[i]) &&
      first.axis === plan.axis &&
      first.dir === plan.dir
    ) {
      tally.entered++
    } else {
      tally.entryMisses.push(`seed ${seed} tap ${tally.faces + 1}`)
    }
    const r = reachAndSee(f, plan, space, rate, options)
    tally.faces++
    if (r.reached) tally.reached++
    if (r.seen) tally.seen++
    else tally.misses.push(`seed ${seed} tap ${tally.faces}: ${r.reached ? 'not seen' : 'not reached'}`)
    tally.least = Math.min(tally.least, r.least)
    tally.undone += r.undone
    return plan
  })
  return tally
}

const ROUNDS = 60
{
  const started = performance.now()
  let faces = 0
  let seen = 0
  let least = Infinity
  let undone = 0
  let entered = 0
  let fellBack = 0
  const misses: string[] = []
  const entryMisses: string[] = []
  for (let seed = 0; seed < ROUNDS; seed++) {
    const t = flyRound(seed, RATES[seed % RATES.length])
    faces += t.faces
    seen += t.seen
    least = Math.min(least, t.least)
    undone += t.undone
    entered += t.entered
    fellBack += t.fellBack
    misses.push(...t.misses)
    entryMisses.push(...t.entryMisses)
  }
  check(
    `going into descend at any of those faces, the head starts clear of rock with the face first under its crosshair`,
    faces > 0 && entered === faces,
    `${entered} of ${faces}${entryMisses.length ? '; ' + entryMisses.slice(0, 3).join(', ') : ''}`,
  )
  check(
    'and the rule needs its fallback: two cubes out from the face is rock in some, where it starts one out',
    fellBack > 0,
    `${fellBack} of ${faces}; always two out would have started those inside rock`,
  )
  check(
    `in the solver's first ${ROUNDS} rounds, every face it drills is flown to through fly.ts and seen at the middle of the screen`,
    faces > 0 && seen === faces,
    `${seen} of ${faces} faces; ${((performance.now() - started) / 1000).toFixed(1)} s${misses.length ? '; ' + misses.slice(0, 3).join(', ') : ''}`,
  )
  check('and the head was never inside rock on the way', !inRock(least) && undone === 0, `${least.toFixed(4)} the closest`)
}

{
  // The control: a pocket opened in the middle of the block and sealed by
  // bedrock on five sides. The rules say its floor can be drilled, since it
  // is beside a cube dug out. Nothing can fly there. Given a route straight
  // through the seal, as if the planner knew no rock, the flight must still
  // not arrive: the flight is the judge, not the route.
  const b = BLOCK
  const layout = blankLayout(b)
  const pocket = key(b, mid, mid, mid)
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
  hunt.removed.add(pocket)
  const floor = key(b, mid, mid - 1, mid)
  const plan: Plan = { target: floor, axis: 1, dir: -1 }
  const space: Space = { size, solid: (x, y, z) => !hunt.removed.has(key(b, x, y, z)) }
  check('the control: the floor of a sealed pocket can be drilled by the rules', isDiggable(groundOf(hunt), floor))
  const planned = reachAndSee(opening(), plan, space, 60)
  const forced = reachAndSee(opening(), plan, space, 60, undefined, () => true)
  check(
    'and cannot be reached: no route, and flown straight at through the seal it never arrives',
    !planned.reached && !forced.reached && !inRock(forced.least),
    `planned: ${planned.reached ? 'reached' : 'no route'}; forced: ${forced.reached ? 'arrived' : 'stopped'} ${forced.least.toFixed(3)} from rock`,
  )
}

{
  // A second control: a head too big for a hole a cube wide. If every face
  // were in the open, this would reach them all and the check above would
  // prove nothing about fitting through holes.
  let faces = 0
  let reached = 0
  for (let seed = 0; seed < 12; seed++) {
    const t = flyRound(seed, 60, { radius: 0.55 })
    faces += t.faces
    reached += t.reached
  }
  check(
    'the control: a head 1.1 cubes across cannot reach some of the same faces',
    reached < faces,
    `${reached} of ${faces} reached in 12 rounds`,
  )
}

console.log(ok ? '\nALL FLY CHECKS PASS' : '\nSOME FLY CHECKS FAILED')
process.exit(ok ? 0 : 1)
