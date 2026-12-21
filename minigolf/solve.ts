// Minigolf's greedy solver (#113, #141), apart from the checks that use it
// (#197) so a course can be played on its own while it is being written:
//
//   npx tsx minigolf/course_test.ts
//
// Pure: cannon-es and the holes, no three.js.
import { BALL_RADIUS, createSim, type Sim } from './physics'
import type { Hole } from './holes'

/**
 * How far a ball still has to travel to reach the cup — along the course, not
 * through it (#141).
 *
 * This was straight-line distance plus a penalty per unit of height, which is
 * right for a course whose route only ever closes on the cup, and #113's three
 * holes all did. #141's did not, and the greedy solver parked in the obvious
 * trap: on `Shelf` it sat on the floor directly under the cup, 0.6 below it
 * and — by that measure — nearer than anywhere on the ramp that leads up; on
 * `Summit`, a U, it pressed against the wall between the legs, the nearest
 * point in plan to a cup on the other side. Six strokes of standing still.
 *
 * So the measure is a walking distance: a grid over the course's surfaces,
 * where walls block and a change of level only connects along a ramp, filled
 * outward from the cup. It changes only which stroke looks like progress. The
 * physics still decides every outcome, and a hole the ball cannot finish still
 * fails — see `routeCost` for why unreachable is a fallback and not a verdict.
 */
const CELL = 0.2
/** Largest rise between neighbouring cells that still counts as one surface. */
const STEP = 0.08

/** The top of whatever green is under (x, z), or null for none. */
export function surfaceAt(hole: Hole, x: number, z: number): number | null {
  let top: number | null = null
  for (const b of hole.boxes) {
    if (b.surface !== 'green' || Math.abs(x - b.x) > b.w / 2) continue
    let y: number
    if (b.tiltX) {
      // The top face's centre sits half a slab out along the tilted normal;
      // from there the surface runs along the tilted local z axis.
      const c = Math.cos(b.tiltX)
      const s = Math.sin(b.tiltX)
      const tz = b.z + (b.h / 2) * s
      const ty = b.y + (b.h / 2) * c
      const u = (z - tz) / c
      if (Math.abs(u) > b.d / 2) continue
      y = ty - u * s
    } else {
      if (Math.abs(z - b.z) > b.d / 2) continue
      y = b.y + b.h / 2
    }
    if (top === null || y > top) top = y
  }
  return top
}

/** Is there a wall at (x, z) standing above a surface at `y`? */
function walled(hole: Hole, x: number, z: number, y: number): boolean {
  // Slightly under the ball's radius: a ball resting against a wall must still
  // land in a cell the field can see.
  const r = 0.1
  return hole.boxes.some(
    (b) =>
      b.surface === 'wall' &&
      Math.abs(x - b.x) <= b.w / 2 + r &&
      Math.abs(z - b.z) <= b.d / 2 + r &&
      b.y + b.h / 2 > y + 0.05 &&
      b.y - b.h / 2 < y + 0.3,
  )
}

interface RouteField {
  /** Walking distance from (x, y, z) to the cup; Infinity if unconnected. */
  from(x: number, y: number, z: number): number
}

export function routeField(hole: Hole): RouteField {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
  for (const b of hole.boxes) {
    minX = Math.min(minX, b.x - b.w / 2)
    maxX = Math.max(maxX, b.x + b.w / 2)
    minZ = Math.min(minZ, b.z - b.d / 2)
    maxZ = Math.max(maxZ, b.z + b.d / 2)
  }
  const nx = Math.ceil((maxX - minX) / CELL) + 1
  const nz = Math.ceil((maxZ - minZ) / CELL) + 1
  const height = new Array<number | null>(nx * nz)
  for (let i = 0; i < nx; i++) {
    for (let k = 0; k < nz; k++) {
      const x = minX + i * CELL
      const z = minZ + k * CELL
      const y = surfaceAt(hole, x, z)
      height[i * nz + k] = y !== null && !walled(hole, x, z, y) ? y : null
    }
  }
  const cellOf = (x: number, z: number) => [
    Math.round((x - minX) / CELL),
    Math.round((z - minZ) / CELL),
  ]

  // Dijkstra outward from the cup. A few thousand cells; the plain scan for
  // the nearest unsettled cell is fast enough and easy to read.
  const dist = new Array<number>(nx * nz).fill(Infinity)
  const done = new Array<boolean>(nx * nz).fill(false)
  const [ci, ck] = cellOf(hole.cup.x, hole.cup.z)
  dist[ci * nz + ck] = 0
  for (;;) {
    let at = -1
    for (let n = 0; n < dist.length; n++) {
      if (!done[n] && dist[n] < Infinity && (at < 0 || dist[n] < dist[at])) at = n
    }
    if (at < 0) break
    done[at] = true
    const i = Math.floor(at / nz)
    const k = at % nz
    for (let di = -1; di <= 1; di++) {
      for (let dk = -1; dk <= 1; dk++) {
        const a = i + di
        const c = k + dk
        if ((!di && !dk) || a < 0 || c < 0 || a >= nx || c >= nz) continue
        const n = a * nz + c
        const h0 = height[at]
        const h1 = height[n]
        if (h0 === null || h1 === null || Math.abs(h1 - h0) > STEP * Math.hypot(di, dk)) continue
        const d = dist[at] + CELL * Math.hypot(di, dk)
        if (d < dist[n]) dist[n] = d
      }
    }
  }

  return {
    from(x, y, z) {
      // The nearest cell on the ball's own level, within a couple of cells: a
      // ball against a wall sits on the edge of the walled-off band.
      const [i, k] = cellOf(x, z)
      const floor = y - BALL_RADIUS
      let best = Infinity
      for (let di = -2; di <= 2; di++) {
        for (let dk = -2; dk <= 2; dk++) {
          const a = i + di
          const c = k + dk
          if (a < 0 || c < 0 || a >= nx || c >= nz) continue
          const h = height[a * nz + c]
          if (h === null || Math.abs(h - floor) > 0.2) continue
          best = Math.min(best, dist[a * nz + c] + CELL * Math.hypot(di, dk))
        }
      }
      return best
    },
  }
}

/**
 * The solver's measure of a resting ball: its walking distance to the cup.
 *
 * Where the field has no route — which is exactly the case for a broken hole —
 * this falls back to the old straight-line measure, offset so any connected
 * position beats any unconnected one. The field is a guide and not a judge: if
 * an unconnected field ended the solve, a hole could be failed by a grid
 * artefact, and both controls below would be caught by the map instead of by
 * the ball actually failing to get there. They are not; the ball plays on.
 */
function routeCost(sim: Sim, hole: Hole, field: RouteField): number {
  const p = sim.ball.position
  const walk = field.from(p.x, p.y, p.z)
  if (walk < Infinity) return walk
  return 1000 + Math.hypot(p.x - hole.cup.x, p.z - hole.cup.z) + 2 * Math.abs(p.y - hole.cup.y)
}

interface Stroke {
  dirX: number
  dirZ: number
  power: number
}

/** Stroke candidates ordered outward from `aimAngle` so straight putts hole early. */
function candidates(aimAngle: number, angles: number, powers: readonly number[]): Stroke[] {
  const out: Stroke[] = []
  const step = (Math.PI * 2) / angles
  const order: number[] = [0]
  for (let k = 1; k <= Math.floor(angles / 2); k++) {
    order.push(k)
    if (k * 2 < angles) order.push(-k)
  }
  for (const offset of order) {
    const a = aimAngle + offset * step
    const dirX = Math.cos(a)
    const dirZ = Math.sin(a)
    for (const power of powers) {
      out.push({ dirX, dirZ, power })
    }
  }
  return out
}

const COARSE_ANGLES = 18
const COARSE_POWERS = [0.4, 0.7, 1] as const
const FINE_ANGLES = 36
const FINE_POWERS = [0.25, 0.4, 0.55, 0.7, 0.85, 1] as const

const SETTLE_LIMIT = 14

/**
 * Runs one stroke to its conclusion: holed, off the course, or at rest.
 *
 * The at-rest detector is what ends the stroke, which makes this a check on
 * that too — a detector that never fired would hang here rather than pass.
 */
function playStroke(sim: Sim, stroke: Stroke): 'holed' | 'off' | 'rest' | 'rolling' {
  sim.putt(stroke.dirX, stroke.dirZ, stroke.power)
  for (let t = 0; t < SETTLE_LIMIT; t += 1 / 120) {
    sim.step(1 / 120)
    if (sim.holed()) return 'holed'
    if (sim.offCourse()) return 'off'
    if (sim.atRest()) return 'rest'
  }
  return 'rolling'
}

function copyBall(from: Sim, to: Sim) {
  to.ball.position.copy(from.ball.position)
  to.ball.quaternion.copy(from.ball.quaternion)
  to.ball.velocity.setZero()
  to.ball.angularVelocity.setZero()
  to.ball.force.setZero()
  to.ball.torque.setZero()
  to.ball.wakeUp()
}

function runSolve(
  hole: Hole,
  budget: number,
  field: RouteField,
  angles: number,
  powers: readonly number[],
): Stroke[] | null {
  const sim = createSim(hole)
  const probe = createSim(hole)
  const strokes: Stroke[] = []
  const visited: [number, number, number][] = []

  for (let n = 0; n < budget; n++) {
    const p0 = sim.ball.position
    visited.push([p0.x, p0.y, p0.z])
    const aim = Math.atan2(hole.cup.z - p0.z, hole.cup.x - p0.x)
    const currentCost = routeCost(sim, hole, field)
    let best: Stroke | null = null
    let bestCost = currentCost - 0.05

    for (const stroke of candidates(aim, angles, powers)) {
      copyBall(sim, probe)
      const outcome = playStroke(probe, stroke)
      if (outcome === 'off') continue
      if (outcome === 'holed') {
        best = stroke
        break
      }
      const cost = routeCost(probe, hole, field)
      if (cost < bestCost) {
        bestCost = cost
        best = stroke
      }
    }
    if (!best) return null

    strokes.push(best)
    const outcome = playStroke(sim, best)
    if (outcome === 'holed') return strokes
    if (outcome === 'off') return null
    const p = sim.ball.position
    if (visited.some(([vx, vy, vz]) => Math.hypot(p.x - vx, p.y - vy, p.z - vz) < 0.05)) return null
  }
  return null
}

/**
 * Plays a hole greedily and returns the strokes taken, or null if it could not
 * be finished within `budget`.
 *
 * Greedy rather than optimal on purpose. A search good enough to find a
 * one-in-a-thousand line would call a hole playable that no person could
 * finish; this one only ever takes the stroke that ends nearest the cup, which
 * is roughly what a player does. If greedy can finish it, it is finishable.
 *
 * Tries a coarser grid first (proving playability with even wider aim margins)
 * and falls back to the full 36×6 grid before declaring a hole unplayable.
 */
export function solve(hole: Hole, budget: number): Stroke[] | null {
  const field = routeField(hole)
  return (
    runSolve(hole, budget, field, COARSE_ANGLES, COARSE_POWERS) ??
    runSolve(hole, budget, field, FINE_ANGLES, FINE_POWERS)
  )
}

