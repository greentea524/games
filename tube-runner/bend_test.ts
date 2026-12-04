// Tube Runner's bend bound (#189, milestone 3).
//
//   npx tsx tube-runner/bend_test.ts
//
// DESIGN.md bound 4: a bend's gate is visible and reachable. The gate is the
// outside lane, walled for the bend's first 3 u, so it asks for the inside two
// lanes at the entry. That is one more lane demand (bound 2), and it also has
// to be *seen*: its face must look back down the approach, not round the
// corner, and the lane move has to fit in the distance from the previous
// demand.
//
// This file builds the course's period, checks the path itself (continuity,
// the repeated period, the outer wall's offset), then walks every bend's gate
// through every speed from 7 to 14. The control is DESIGN.md's: a 60 degree
// bend with the gate 3 u after the entry, which must fail both the face and
// the distance. A gate that a lane change cannot reach, or that the bend
// turns away from the player, is the defect this file exists for.
import {
  BEAT,
  requestLane,
  BENDS,
  BEND_GATE_LENGTH,
  BEND_RADIUS,
  LANE_RATE,
  LANE_TIME,
  LAYOUT,
  LANE_WIDTH,
  OBSTACLES_PER_PERIOD,
  PERIOD,
  REACTION,
  SPEED_CAP,
  chunkAt,
  createPlayer,
  forkAt,
  gateBlocks,
  hitsGate,
  laneAt,
  obstacleAt,
  poseAt,
  stepPlayer,
  type ObstacleKind,
} from './course'

let ok = true
const check = (name: string, pass: boolean, note = '') => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ` — ${note}` : ''}`)
}

/** Signed angle in (-pi, pi]. */
function normalise(angle: number): number {
  let a = angle % (Math.PI * 2)
  if (a > Math.PI) a -= Math.PI * 2
  if (a <= -Math.PI) a += Math.PI * 2
  return a
}

const DEG = Math.PI / 180
const SPEEDS: number[] = []
for (let v = 7; v <= 14 + 1e-9; v += 0.5) SPEEDS.push(Number(v.toFixed(2)))

/** How far off the approach a gate's face may be turned. */
const FACE_LIMIT = 10 * DEG

// ------------------------------------------------------------------- path

const bends = BENDS
const straights = LAYOUT.filter((c) => c.kind === 'straight')
check(
  'the period is four straights and the four bend variants',
  bends.length === 4 && straights.length === 4,
  `${straights.map((c) => c.length).join('/')} u straights, ` +
    `${bends.map((c) => `${c.side < 0 ? 'L' : 'R'}${Math.round(c.angle / DEG)}`).join(' ')}`,
)
check(
  '30 and 45 degrees, both ways',
  new Set(bends.map((c) => `${c.side}:${Math.round(c.angle / DEG)}`)).size === 4,
)

const end = poseAt(PERIOD)
check(
  'the period turns cancel: it ends at the heading it began',
  Math.abs(normalise(end.heading)) < 1e-9,
  `${(end.heading / DEG).toFixed(9)} deg`,
)
check(
  'so the next period is the same shape, displaced',
  (() => {
    for (const s of [0, 7.3, 41.2, 92.6, PERIOD - 0.01]) {
      const a = poseAt(s)
      const b = poseAt(s + PERIOD)
      if (Math.abs(b.x - a.x - end.x) > 1e-9) return false
      if (Math.abs(b.z - a.z - end.z) > 1e-9) return false
      if (Math.abs(normalise(b.heading - a.heading)) > 1e-9) return false
    }
    return true
  })(),
  `period ${PERIOD.toFixed(2)} u, offset ${end.x.toFixed(2)}/${end.z.toFixed(2)}`,
)

{
  let continuous = true
  let worst = 0
  let at = 0
  for (const chunk of LAYOUT) {
    const before = poseAt(chunk.start - 1e-7)
    const after = poseAt(chunk.start + 1e-7)
    const gap = Math.hypot(after.x - before.x, after.z - before.z)
    if (gap > worst) {
      worst = gap
      at = chunk.start
    }
    if (gap > 1e-5 || Math.abs(normalise(after.heading - before.heading)) > 1e-6) continuous = false
  }
  check(
    'the path is continuous at every chunk boundary',
    continuous,
    `largest step ${worst.toExponential(1)} u at ${at.toFixed(2)}`,
  )
}

/**
 * The outer wall's sideways offset after a bend.
 *
 * DESIGN.md's reason the 45 cannot hide its own gate: at R = 16 it moves the
 * outside wall 4.7 u, less than the sightline from a beat away. A 60 would
 * move it 8.0 u, which is the control.
 */
const outerOffset = (degrees: number) => BEND_RADIUS * (1 - Math.cos(degrees * DEG))
check(
  'a 45 degree bend at R 16 offsets its outer wall the 4.7 u DESIGN.md cites',
  Math.abs(outerOffset(45) - 4.7) < 0.05,
  `${outerOffset(45).toFixed(2)} u`,
)
check(
  'where the 60 degree control offsets it by 8.0, enough to hide what is past it',
  outerOffset(60) > outerOffset(45) + 3,
  `${outerOffset(60).toFixed(2)} u against ${outerOffset(45).toFixed(2)}`,
)

// -------------------------------------------------------------- the gates

interface Demand {
  s: number
  kind: ObstacleKind | 'gate' | 'fork'
}

/** Every demand of two periods: the obstacles and the four gates. */
function demands(): Demand[] {
  const out: Demand[] = []
  for (let i = 0; obstacleAt(i).s < 2 * PERIOD; i++) out.push({ s: obstacleAt(i).s, kind: obstacleAt(i).kind })
  for (let cycle = 0; cycle <= 1; cycle++) {
    for (const bend of bends) {
      const s = bend.start + cycle * PERIOD
      out.push({ s, kind: forkAt(chunkAt(s)) ? 'fork' : 'gate' })
    }
  }
  out.sort((a, b) => a.s - b.s)
  const unique: Demand[] = []
  for (const d of out) if (!unique.length || Math.abs(d.s - unique[unique.length - 1].s) > 1e-6) unique.push(d)
  return unique
}

const schedule = demands()

check(
  'every gate is preceded by a hazard, never by another gate',
  bends.every((bend) => {
    const before = schedule.filter((d) => d.s < bend.start - 1e-9).pop()
    return before !== undefined && before.kind !== 'gate'
  }),
  schedule
    .map((d) => `${d.kind[0]}${d.s.toFixed(0)}`)
    .slice(0, 9)
    .join(' '),
)

{
  let closest = Infinity
  let pair = ''
  for (let i = 1; i < schedule.length; i++) {
    const gap = schedule[i].s - schedule[i - 1].s
    if (gap < closest) {
      closest = gap
      pair = `${schedule[i - 1].kind} ${schedule[i - 1].s.toFixed(2)} -> ${schedule[i].kind} ${schedule[i].s.toFixed(2)}`
    }
  }
  check(
    'the closest two demands are still a beat apart at the cap (bound 2)',
    closest / SPEED_CAP >= BEAT,
    `${closest.toFixed(2)} u = ${(closest / SPEED_CAP).toFixed(2)} s, ${pair}`,
  )
}

{
  let closest = Infinity
  let pair = ''
  for (const bend of bends) {
    const exit = bend.start + bend.length
    const next = schedule.find((d) => d.s > exit + 1e-9)
    if (!next) continue
    const gap = next.s - exit
    if (gap < closest) {
      closest = gap
      pair = `${Math.round(bend.angle / DEG)} deg exit ${exit.toFixed(2)} -> ${next.kind} ${next.s.toFixed(2)}`
    }
  }
  check(
    'the first demand after a bend is a beat past its exit (bound 6)',
    closest / SPEED_CAP >= BEAT,
    `${closest.toFixed(2)} u = ${(closest / SPEED_CAP).toFixed(2)} s, ${pair}`,
  )
}

{
  let clear = true
  const detail: string[] = []
  for (let i = 0; obstacleAt(i).s < 2 * PERIOD; i++) {
    const obstacle = obstacleAt(i)
    const ref = chunkAt(obstacle.s)
    const fromStart = obstacle.s - ref.start
    const fromEnd = ref.start + ref.spec.length - obstacle.s
    if (ref.spec.kind !== 'straight' || fromStart < 1 || fromEnd < 1) {
      clear = false
      detail.push(`${obstacle.kind} ${obstacle.s.toFixed(1)} on ${ref.spec.kind}`)
    }
  }
  check(
    'every obstacle stands on a straight, clear of the bends',
    clear,
    detail.join(', ') || `all ${OBSTACLES_PER_PERIOD * 2}`,
  )
}

check(
  'two periods hold all four obstacle kinds',
  new Set(schedule.filter((d) => d.kind !== 'gate' && d.kind !== 'fork').map((d) => d.kind)).size === 4,
  [...new Set(schedule.filter((d) => d.kind !== 'gate' && d.kind !== 'fork').map((d) => d.kind))].join(
    ' ',
  ),
)
check(
  'the second period forks its first bend instead of gating it',
  schedule.some((d) => d.kind === 'fork' && Math.abs(d.s - (bends[0].start + PERIOD)) < 1e-9),
  schedule
    .filter((d) => d.kind === 'fork')
    .map((d) => d.s.toFixed(1))
    .join(' '),
)

// ------------------------------------------------------- bound 4: the gate

interface BendResult {
  label: string
  faceOff: number
  margin: number
  lead: number
}

const results: BendResult[] = []
for (const bend of bends) {
  const gateS = bend.start
  const before = schedule.filter((d) => d.s < gateS - 1e-9).pop()
  if (!before) throw new Error('a gate with no previous demand')
  const lead = gateS - before.s
  // The gate's face looks back along the path at its entry; the approach is
  // the direction of travel at the previous demand. They agree exactly when
  // the gate begins where the straight does.
  const faceOff = Math.abs(normalise(poseAt(gateS).heading - poseAt(before.s).heading))
  const margin = Math.min(
    ...SPEEDS.map((v) => lead / v - (LANE_TIME + REACTION)),
  )
  results.push({
    label: `${bend.side < 0 ? 'left' : 'right'} ${Math.round(bend.angle / DEG)} at ${gateS.toFixed(1)}`,
    faceOff,
    margin,
    lead,
  })
}

const worstFace = results.reduce((a, b) => (b.faceOff > a.faceOff ? b : a))
check(
  'every gate faces the approach it is seen from',
  worstFace.faceOff <= FACE_LIMIT,
  `worst ${(worstFace.faceOff / DEG).toFixed(2)} deg (${worstFace.label}) against ${(FACE_LIMIT / DEG).toFixed(0)}`,
)

const tightest = results.reduce((a, b) => (b.margin < a.margin ? b : a))
check(
  'and the lane move to the inside fits in the distance to its entry',
  tightest.margin >= 0,
  `tightest ${tightest.label}: ${tightest.lead.toFixed(2)} u, ` +
    `${(tightest.lead / SPEED_CAP).toFixed(2)} s at 14 against ` +
    `${(LANE_TIME + REACTION).toFixed(2)} s`,
)

check(
  'a gate walls the outside lane and leaves the inside two open',
  bends.every((bend) => {
    const outside = bend.outside
    const middle = gateBlocks(bend, 0)
    const inside = gateBlocks(bend, (-outside) as -1 | 1)
    return gateBlocks(bend, outside) && !middle && !inside
  }),
  bends.map((b) => `${b.side < 0 ? 'L' : 'R'}:${b.outside}`).join(' '),
)

// ------------------------------------------------------------- the control

// DESIGN.md's control: a 60 degree bend with its gate 3 u after the entry.
// The gate is already round the corner (10.7 degrees off the approach) and
// the player is only 3 u from it, which no speed can cross in a lane's time.
const controlFace = 3 / BEND_RADIUS
const controlMargin = Math.min(...SPEEDS.map((v) => 3 / v - (LANE_TIME + REACTION)))
check(
  'control: a 60 degree bend with the gate 3 u after entry no longer faces the approach',
  controlFace > FACE_LIMIT,
  `${(controlFace / DEG).toFixed(2)} deg against ${(FACE_LIMIT / DEG).toFixed(0)}`,
)
check(
  'and the same gate is too close to reach from the entry at every speed',
  controlMargin < 0,
  `tightest ${(3 / SPEED_CAP).toFixed(2)} s at 14 against ${(LANE_TIME + REACTION).toFixed(2)} s`,
)

// ------------------------------------------------------------- the play-out

const firstBend = bends[0]
const gateS = firstBend.start

/** Runs a fixed lateral offset from four units before the gate, to `until`. */
function throughGate(laneX: number, until = gateS + 5, speed = 7): boolean {
  const p = createPlayer()
  p.s = gateS - 4
  p.x = laneX
  p.goal = laneAt(laneX)
  p.lane = p.goal
  let hit = false
  for (let i = 0; i < 600 && p.s < until; i++) {
    stepPlayer(p, speed, 1 / 60)
    if (hitsGate(p)) hit = true
  }
  return hit
}

const outsideX = firstBend.outside * LANE_WIDTH
check(
  'a run in the bend\'s outside lane hits the gate',
  throughGate(outsideX),
  `${firstBend.outside < 0 ? 'left' : 'right'} ${outsideX} u at the ${firstBend.start.toFixed(0)} u bend`,
)
check(
  'the middle lane takes it',
  !throughGate(0),
  'the player who never steers is one of the inside two lanes',
)
check(
  'and so does the inside lane',
  !throughGate(-outsideX),
  `${-outsideX} u`,
)
check(
  'the straight-course control: the same offset on a straight is not a gate',
  (() => {
    const p = createPlayer()
    p.s = 8
    p.x = LANE_WIDTH
    p.goal = 1
    p.lane = 1
    // Stops before the first bend: the control is a straight, not a shortcut
    // past the gate.
    for (let i = 0; i < 240 && p.s < 28; i++) {
      stepPlayer(p, 7, 1 / 60)
      if (hitsGate(p)) return false
    }
    return true
  })(),
  'a straight has no outside wall',
)
check(
  'once the 3 u of wall is behind the player the outside lane is open again',
  (() => {
    const p = createPlayer()
    p.s = gateS + BEND_GATE_LENGTH + 0.1
    p.x = outsideX
    p.lane = firstBend.outside
    return !hitsGate(p)
  })(),
  `${BEND_GATE_LENGTH} u of wall`,
)
{
  const laneBoundary = LANE_WIDTH / 2
  const at = (x: number) => {
    const p = createPlayer()
    p.s = gateS + 0.2
    p.x = x
    p.lane = laneAt(x)
    return hitsGate(p)
  }
  check(
    'the gate is a lane, and the boundary is halfway: 0.61 hits, 0.59 does not',
    at(laneBoundary + 0.01) && !at(laneBoundary - 0.01),
    `lane ${laneAt(laneBoundary + 0.01)} against ${laneAt(laneBoundary - 0.01)}`,
  )
  check(
    'at the outer lane centre, which is a lane the player can reach',
    at(LANE_WIDTH),
    `${LANE_WIDTH} u`,
  )
}

// The lane rate the bound uses is the one `stepPlayer` gives: a check that a
// full lane really takes LANE_TIME, so the distances above mean what they say.
{
  const p = createPlayer()
  requestLane(p, 1)
  let frames = 0
  while (p.x < LANE_WIDTH - 1e-9 && frames < 240) {
    stepPlayer(p, 0, 1 / 60)
    frames++
  }
  check(
    'a lane really takes the LANE_TIME the bounds use',
    Math.abs(frames / 60 - LANE_TIME) < 1 / 60 + 1e-9,
    `${(frames / 60).toFixed(3)} s for ${LANE_WIDTH} u at ${LANE_RATE} u/s`,
  )
}

console.log(ok ? '\nALL BEND CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
