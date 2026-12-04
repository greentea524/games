// Tube Runner's track-space rules, without a browser (#189).
//
//   npx tsx tube-runner/course_test.ts
//
// Milestones 1 to 4 are the split and the deck: distance, lateral movement, a
// speed curve keyed on distance, the jump's parabola, the lanes and the arch
// schedule. The bend's path and its gate are arithmetic too, and
// `bend_test.ts` holds those; what is checkable here is that the rules at the
// seam — the deck's edge, the lane boundaries, the rate, the hurdle and arch
// schedules — say what the generator will assume.
import {
  BEAT,
  DECK_HALF,
  EDGE_MARGIN,
  HURDLE_FIRST,
  HURDLE_HEIGHT,
  LANE_RATE,
  LANE_WIDTH,
  PERIOD,
  SPEED_CAP,
  archAt,
  clampToDeck,
  createPlayer,
  firstHurdleIndex,
  hurdleAt,
  hitsHurdle,
  laneAt,
  requestLane,
  speedAt,
  stepPlayer,
} from './course'

let ok = true
const check = (name: string, pass: boolean, note = '') => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ` — ${note}` : ''}`)
}

// ------------------------------------------------------------------ speed

check('the run opens at the base speed', speedAt(0) === 7, `${speedAt(0)}`)
check(
  'the ramp reaches the cap at the distance the old curve did',
  speedAt(192) === SPEED_CAP,
  `${speedAt(192)} at 192 u, cap ${SPEED_CAP}`,
)
check('and stays there', speedAt(5000) === SPEED_CAP, `${speedAt(5000)}`)
check('a negative distance cannot go below the base', speedAt(-40) === 7, `${speedAt(-40)}`)

let climbing = true
let previous = speedAt(0)
for (let s = 0; s <= 240; s += 3) {
  const v = speedAt(s)
  if (v < previous) climbing = false
  previous = v
}
check('and the curve never falls', climbing)

// ------------------------------------------------------------------- deck

const limit = DECK_HALF - EDGE_MARGIN
check('the deck clamps at its edge minus the body margin', clampToDeck(99) === limit, `${limit}`)
check('and at the same place on the other side', clampToDeck(-99) === -limit)
check('the middle is untouched', clampToDeck(0) === 0)
check('a point inside the deck is untouched', clampToDeck(0.9) === 0.9)

// ------------------------------------------------------------------- lanes

check('the middle is lane 0', laneAt(0) === 0)
check('just inside the boundary is still lane 0', laneAt(LANE_WIDTH * 0.49) === 0)
check(
  'just past it is lane 1',
  laneAt(LANE_WIDTH * 0.51) === 1,
  `${laneAt(LANE_WIDTH * 0.51)} at ${(LANE_WIDTH * 0.51).toFixed(2)}`,
)
check('a lane centre is its own lane', laneAt(-LANE_WIDTH) === -1)
check('and the deck edge is the outer lane', laneAt(-limit) === -1)

// A floor-based lane would call 0.61 the middle lane even though it is nearer
// the right one, which is the control for the two boundary checks above.
const floorLane = (x: number) => Math.floor(x / LANE_WIDTH)
check(
  'the boundary is halfway, not at the lane centre (control)',
  floorLane(LANE_WIDTH * 0.51) === 0,
  'a floor-based lane passes the old assertion and fails this one',
)

// ------------------------------------------------------------------ motion

{
  const p = createPlayer()
  stepPlayer(p, 7, 0.5)
  check('distance advances at the speed it is given', Math.abs(p.s - 3.5) < 1e-9, `${p.s}`)
  check('and no input leaves the runner where they were', p.x === 0 && p.lane === 0)
}
{
  const p = createPlayer()
  requestLane(p, 1)
  stepPlayer(p, 7, 0.1)
  check(
    'a lane tap walks at the rate the lane bound assumes',
    Math.abs(p.x - LANE_RATE * 0.1) < 1e-9,
    `${p.x.toFixed(3)} against ${(LANE_RATE * 0.1).toFixed(3)}`,
  )
  check('and is still the middle lane until halfway', p.lane === 0, `${p.lane} at ${p.x.toFixed(2)} u`)
}
{
  const p = createPlayer()
  requestLane(p, 1)
  for (let i = 0; i < 30; i++) stepPlayer(p, 7, 1 / 60)
  check('a lane tap arrives at the next lane centre', Math.abs(p.x - LANE_WIDTH) < 1e-9, `${p.x}`)
  check('and the lane follows the body', p.lane === 1, `${p.lane}`)
  requestLane(p, 1)
  for (let i = 0; i < 30; i++) stepPlayer(p, 7, 1 / 60)
  check(
    'a tap outward from the outer lane cannot leave the deck',
    Math.abs(p.x - LANE_WIDTH) < 1e-9,
    `${p.x} against the lane centre ${LANE_WIDTH}`,
  )
}
{
  const p = createPlayer()
  requestLane(p, -1)
  for (let i = 0; i < 30; i++) stepPlayer(p, 7, 1 / 60)
  requestLane(p, -1)
  for (let i = 0; i < 30; i++) stepPlayer(p, 7, 1 / 60)
  check('two taps reach the other outer lane', Math.abs(p.x + LANE_WIDTH) < 1e-9, `${p.x}`)
  check('in the other lane', p.lane === -1, `${p.lane}`)
  check('and the deck clamp is never needed', Math.abs(p.x) < limit, `${limit} available`)
}

// ------------------------------------------------------------------- jump

{
  const p = createPlayer()
  check('a run starts on the deck', p.y === 0 && !p.airborne)
  stepPlayer(p, 7, 1 / 60, true)
  check('a jump leaves the deck', p.airborne && p.y > 0, `${p.y.toFixed(3)} u`)

  let apex = p.y
  let frames = 1
  while (p.airborne && frames < 400) {
    stepPlayer(p, 7, 1 / 60)
    apex = Math.max(apex, p.y)
    frames++
  }
  check(
    'the apex is the 0.82 u DESIGN.md derives',
    Math.abs(apex - 0.817) < 0.02,
    `${apex.toFixed(3)} u`,
  )
  check(
    'and it lands within a frame of the 0.467 s it derives',
    Math.abs(frames / 60 - 0.467) < 0.02,
    `${(frames / 60).toFixed(3)} s sampled at 60 Hz`,
  )
  check('then lands back on the deck', !p.airborne && p.y === 0)
}
{
  const p = createPlayer()
  stepPlayer(p, 7, 1 / 60, true)
  const first = p.y
  stepPlayer(p, 7, 1 / 60, true)
  check(
    'a jump pressed again in the air does not extend the arc',
    p.airborne && p.y > first,
    `${first.toFixed(3)} -> ${p.y.toFixed(3)} u`,
  )
}

// --------------------------------------------------------------- the hurdle

check('the first hurdle is two seconds away at the opening speed', HURDLE_FIRST / speedAt(0) > 2, `${(HURDLE_FIRST / speedAt(0)).toFixed(2)} s`)
const closestHurdles = Math.min(...[1, 2, 3].map((i) => hurdleAt(i) - hurdleAt(i - 1)))
check(
  'and the closest pair is still more than a beat at the cap',
  closestHurdles / SPEED_CAP >= BEAT,
  `${(closestHurdles / SPEED_CAP).toFixed(2)} s against ${BEAT} s`,
)
check(
  'the hurdles repeat with the period',
  Math.abs(hurdleAt(2) - (hurdleAt(0) + PERIOD)) < 1e-9,
  `${hurdleAt(2).toFixed(2)} against ${(hurdleAt(0) + PERIOD).toFixed(2)}`,
)
check(
  'the arches repeat with the period too',
  Math.abs(archAt(2) - (archAt(0) + PERIOD)) < 1e-9,
  `${archAt(2).toFixed(2)} against ${(archAt(0) + PERIOD).toFixed(2)}`,
)
check('the pool begins at the first hurdle', firstHurdleIndex(0, 6) === 0)
check('and moves on once one is behind it', firstHurdleIndex(23, 6) === 1, `${firstHurdleIndex(23, 6)}`)
check(
  'and skips to the next period once the last hurdle is behind it',
  firstHurdleIndex(PERIOD + 20, 6) === 2,
  `${firstHurdleIndex(PERIOD + 20, 6)}`,
)

{
  const p = createPlayer()
  p.s = 15.7
  check('a runner on the deck inside the reach hits the hurdle', hitsHurdle(p, 16))
  p.y = HURDLE_HEIGHT
  check('and clears it with the feet level with its top', !hitsHurdle(p, 16), `${p.y} u`)
  p.y = 0
  p.s = 16.41
  check('and is clear just past the reach', !hitsHurdle(p, 16), `${p.s} u`)
}

console.log(ok ? '\nALL COURSE CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
