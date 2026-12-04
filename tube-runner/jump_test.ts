// Tube Runner's jump bound (#189, milestone 2).
//
//   npx tsx tube-runner/jump_test.ts
//
// DESIGN.md bound 1: a jump clears a hurdle at every speed the deck reaches.
// The feet are above the hurdle for `(2 / g) * sqrt(v0^2 - 2 g h)`, and the
// hurdle is under the body for `(HURDLE_DEPTH + RUNNER_DEPTH) / v`; the window
// of take-off times that clear is the difference.
//
// This file measures that window arithmetically at every speed from 7 to 14,
// and then plays it through `stepPlayer` at 240, 60 and 12 Hz: the same take-
// off frames are run past a real hurdle, the runner must clear it and land.
//
// The control is the bound's own counter-example — `JUMP_V0` 5.5, the
// apex-0.50 jump DESIGN.md says must fail at 7 u/s. If the window check passes
// with that take-off speed, it is not testing the bound. The control is
// arithmetical on purpose: at 12 Hz the coarse sampling of a 90 ms window can
// straddle the hurdle and "clear" it by luck, which is a property of the test
// grid, not of the jump, and exactly why the bound is derived in seconds.
import {
  ARCH_DEPTH,
  BODY_HEIGHT,
  GRAVITY,
  HURDLE_DEPTH,
  PIT_DEPTH,
  RUNNER_DEPTH,
  SLIDE_HEIGHT,
  SLIDE_TIME,
  bodyHeight,
  clearanceWindow,
  createPlayer,
  hitsArch,
  hitsHurdle,
  hitsPit,
  pitWindow,
  slideWindow,
  stepPlayer,
} from './course'

let ok = true
const check = (name: string, pass: boolean, note = '') => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ` — ${note}` : ''}`)
}

const MIN_WINDOW = 0.15
const SPEEDS: number[] = []
for (let v = 7; v <= 14 + 1e-9; v += 0.5) SPEEDS.push(Number(v.toFixed(2)))

// -------------------------------------------------------------- the bound

const windows = SPEEDS.map((v) => ({ v, window: clearanceWindow(v) }))
const narrowest = windows.reduce((a, b) => (b.window < a.window ? b : a))
check(
  'every speed from 7 to 14 leaves a take-off window of at least 150 ms',
  narrowest.window >= MIN_WINDOW,
  `narrowest ${narrowest.window.toFixed(3)} s at ${narrowest.v} u/s`,
)
check(
  'the window is the 239 ms DESIGN.md derives at the opening speed',
  Math.abs(clearanceWindow(7) - 0.239) < 0.002,
  `${clearanceWindow(7).toFixed(3)} s`,
)
check(
  'and the 296 ms it derives at the cap',
  Math.abs(clearanceWindow(14) - 0.296) < 0.002,
  `${clearanceWindow(14).toFixed(3)} s`,
)
check(
  'the hurdle is under the body for the 114 ms it derives at 7 u/s',
  Math.abs((HURDLE_DEPTH + RUNNER_DEPTH) / 7 - 0.114) < 0.002,
  `${(((HURDLE_DEPTH + RUNNER_DEPTH) / 7) * 1000).toFixed(1)} ms`,
)

// -------------------------------------------------------------- the control

const controlWindow = clearanceWindow(7, 5.5)
const controlApex = (5.5 * 5.5) / (2 * GRAVITY)
check(
  'bound-1 control: a 5.5 u/s take-off (apex 0.50) fails the 150 ms bound at 7 u/s',
  controlWindow < MIN_WINDOW,
  `${(controlWindow * 1000).toFixed(1)} ms against ${(MIN_WINDOW * 1000).toFixed(0)} ms, ` +
    `apex ${controlApex.toFixed(2)} u`,
)
check(
  'which is the control DESIGN.md specifies, not a stricter one',
  Math.abs(controlWindow - 0.089) < 0.002,
  `${controlWindow.toFixed(3)} s`,
)

// ------------------------------------------------------------- the play-out

interface Clearing {
  /** Take-off frames that clear, times the step: the window at this rate. */
  window: number
  /** The runner lands again in every clearing run. */
  landed: boolean
}

/**
 * Scans the take-off frame over a real hurdle.
 *
 * The run starts on the deck, takes off on exactly one frame, and is stepped
 * through `stepPlayer` until eight units past the hurdle — far enough for a
 * late take-off at the cap to land. A frame that overlaps the bar with the
 * feet below it is a hit. A "clearing" frame reaches the far side without a
 * hit and ends on the deck; one that ends in the air is not a clearance, and
 * fails the landing assertion rather than quietly shrinking the window.
 */
function clearing(speed: number, dt: number, hurdleS: number): Clearing {
  const last = Math.ceil((hurdleS + 1) / (speed * dt))
  let frames = 0
  let landed = true
  for (let takeoff = 0; takeoff <= last; takeoff++) {
    const p = createPlayer()
    let hit = false
    let frame = 0
    while (p.s < hurdleS + 8 && frame < 200000) {
      stepPlayer(p, speed, dt, frame === takeoff)
      if (hitsHurdle(p, hurdleS)) hit = true
      frame++
    }
    if (hit) continue
    if (p.airborne || p.y !== 0) {
      landed = false
      continue
    }
    frames++
  }
  return { window: frames * dt, landed }
}

// The hurdle phases matter: at 12 Hz a hurdle can fall between two frames, and
// a bound that only holds for one alignment is not a bound. Three hurdles in
// the schedule cover three phases at every speed.
const SCHEDULE = [16, 34, 52]
const RATES = [240, 60, 12]

for (const hz of RATES) {
  const dt = 1 / hz
  let window = Infinity
  let at = { speed: 0, hurdle: 0 }
  let allLanded = true
  let anyClear = true
  for (const speed of [7, 8, 9, 10, 11, 12, 13, 14]) {
    for (const hurdle of SCHEDULE) {
      const run = clearing(speed, dt, hurdle)
      if (!run.landed) allLanded = false
      if (run.window <= 0) anyClear = false
      if (run.window < window) {
        window = run.window
        at = { speed, hurdle }
      }
    }
  }
  check(
    `played at ${hz} Hz, every speed clears and lands`,
    anyClear && allLanded && window >= MIN_WINDOW,
    `narrowest ${window.toFixed(3)} s at ${at.speed} u/s, hurdle ${at.hurdle}`,
  )
}

// A jump taken on the bar rather than before it must hit: the window is a
// window, not a gift.
{
  const speed = 7
  const dt = 1 / 60
  const hurdle = 16
  const p = createPlayer()
  const takeoff = Math.ceil(hurdle / (speed * dt))
  let frame = 0
  let hit = false
  while (p.s < hurdle + 4) {
    stepPlayer(p, speed, dt, frame === takeoff)
    if (hitsHurdle(p, hurdle)) hit = true
    frame++
  }
  check(
    'a jump taken on the bar rather than before it hits',
    hit,
    `take-off at ${(takeoff * dt * speed).toFixed(2)} u, hurdle ${hurdle}`,
  )
}

// ------------------------------------------------------------------- the pit
//
// DESIGN.md bound 7: the jump clears a 1.2 u pit at every speed. The pit is
// the deck missing, so the feet only have to be off it; the take-off window is
// the airtime less the time the body spends over the gap: 267 ms at 7 u/s and
// 367 ms at the cap. The play-out uses the rates the game can actually step —
// 240, 60 and the loop's 20 Hz floor.
const pitWindows = SPEEDS.map((v) => ({ v, window: pitWindow(v) }))
const narrowestPit = pitWindows.reduce((a, b) => (b.window < a.window ? b : a))
check(
  'every speed from 7 to 14 leaves a pit jump window of at least 150 ms',
  narrowestPit.window >= MIN_WINDOW,
  `narrowest ${narrowestPit.window.toFixed(3)} s at ${narrowestPit.v} u/s`,
)
check(
  'the pit window is the 267 ms at the opening speed and 367 ms at the cap',
  Math.abs(pitWindow(7) - 0.267) < 0.002 && Math.abs(pitWindow(14) - 0.367) < 0.002,
  `${pitWindow(7).toFixed(3)} / ${pitWindow(14).toFixed(3)} s`,
)

const pitControl = pitWindow(7, 3.2)
check(
  'bound-7 control: a 3.2 u pit fails the 150 ms window at 7 u/s',
  pitControl < MIN_WINDOW,
  `${(pitControl * 1000).toFixed(1)} ms against ${(MIN_WINDOW * 1000).toFixed(0)} ms, ` +
    `the course's pit is ${PIT_DEPTH} u`,
)

interface PitClearing {
  /** Take-off frames that clear, times the step: the window at this rate. */
  window: number
  /** The runner lands again in every clearing run. */
  landed: boolean
}

function clearingPit(speed: number, dt: number, pitS: number): PitClearing {
  const last = Math.ceil((pitS + 1) / (speed * dt))
  let frames = 0
  let landed = true
  for (let takeoff = 0; takeoff <= last; takeoff++) {
    const p = createPlayer()
    let hit = false
    let frame = 0
    while (p.s < pitS + 8 && frame < 200000) {
      stepPlayer(p, speed, dt, frame === takeoff)
      if (hitsPit(p, pitS)) hit = true
      frame++
    }
    if (hit) continue
    if (p.airborne || p.y !== 0) {
      landed = false
      continue
    }
    frames++
  }
  return { window: frames * dt, landed }
}

for (const hz of [240, 60, 20]) {
  const dt = 1 / hz
  let window = Infinity
  let at = { speed: 0, pit: 0 }
  let allLanded = true
  for (const speed of [7, 8, 9, 10, 11, 12, 13, 14]) {
    for (const pit of SCHEDULE) {
      const run = clearingPit(speed, dt, pit)
      if (!run.landed) allLanded = false
      if (run.window < window) {
        window = run.window
        at = { speed, pit }
      }
    }
  }
  check(
    `played at ${hz} Hz, every speed clears the pit and lands`,
    allLanded && window >= MIN_WINDOW,
    `narrowest ${window.toFixed(3)} s at ${at.speed} u/s, pit ${at.pit}`,
  )
}

{
  const p = createPlayer()
  p.s = 16
  check('a runner at the pit with their feet down falls in', hitsPit(p, 16))
  p.y = 0.05
  check('and a jump taken over it clears', !hitsPit(p, 16), `${p.y} u`)
}

// ----------------------------------------------------------------- the slide

/**
 * DESIGN.md bound 5: a slide clears an arch at every speed the deck reaches.
 *
 * The body is 0.25 u tall for the last 0.35 s of the 0.45 s slide (the first
 * 0.1 s is the duck), and the 0.6 u arch is under it for 0.114 s at 7 u/s.
 * The window of slide-start times that clear is the difference: 0.236 s at
 * the opening speed and 0.293 s at the cap.
 *
 * The play-out steps the real slide through `stepPlayer`, once at each of
 * 240, 60 and 20 Hz. 20 is the slowest rate the game itself can step: the
 * loop clamps a long frame to 0.05 s, so a 12 Hz frame never reaches the
 * rules. The control is arithmetic, as the jump's is — a 0.2 s slide is too
 * short at 7 u/s however finely it is sampled.
 */
const slideWindows = SPEEDS.map((v) => ({ v, window: slideWindow(v) }))
const narrowestSlide = slideWindows.reduce((a, b) => (b.window < a.window ? b : a))
check(
  'every speed from 7 to 14 leaves a slide window of at least 150 ms',
  narrowestSlide.window >= MIN_WINDOW,
  `narrowest ${narrowestSlide.window.toFixed(3)} s at ${narrowestSlide.v} u/s`,
)
check(
  'the arch is under the body for the 114 ms DESIGN.md derives at 7 u/s',
  Math.abs((ARCH_DEPTH + RUNNER_DEPTH) / 7 - 0.114) < 0.002,
  `${(((ARCH_DEPTH + RUNNER_DEPTH) / 7) * 1000).toFixed(1)} ms`,
)
check(
  'the slide window is the 236 ms it derives at the opening speed',
  Math.abs(slideWindow(7) - 0.236) < 0.002,
  `${slideWindow(7).toFixed(3)} s`,
)
check(
  'and the 293 ms it derives at the cap',
  Math.abs(slideWindow(14) - 0.293) < 0.002,
  `${slideWindow(14).toFixed(3)} s`,
)
check(
  'the body ducks for 0.1 s before it is low enough',
  bodyHeight({ ...createPlayer(), slideTime: 0.05 }) === BODY_HEIGHT &&
    bodyHeight({ ...createPlayer(), slideTime: SLIDE_TIME / 2 }) === SLIDE_HEIGHT,
  `0.05 s -> ${BODY_HEIGHT}, ${SLIDE_TIME / 2} s -> ${SLIDE_HEIGHT}`,
)

const slideControl = slideWindow(7, 0.2)
check(
  'bound-5 control: a 0.2 s slide fails the 150 ms bound at 7 u/s',
  slideControl < MIN_WINDOW,
  `${(slideControl * 1000).toFixed(1)} ms against ${(MIN_WINDOW * 1000).toFixed(0)} ms`,
)
check(
  'which is the control DESIGN.md specifies, not a stricter one',
  Math.abs(slideControl + 0.014) < 0.002,
  `${slideControl.toFixed(3)} s`,
)

interface SlideClearing {
  /** Start frames that clear, times the step: the window at this rate. */
  window: number
  /** The slide has ended in every clearing run. */
  ended: boolean
}

function clearingSlide(speed: number, dt: number, archS: number): SlideClearing {
  const last = Math.ceil((archS + 1) / (speed * dt))
  let frames = 0
  let ended = true
  for (let start = 0; start <= last; start++) {
    const p = createPlayer()
    let hit = false
    let frame = 0
    while (p.s < archS + 8 && frame < 200000) {
      stepPlayer(p, speed, dt, false, frame === start)
      if (hitsArch(p, archS)) hit = true
      frame++
    }
    if (hit) continue
    if (p.slideTime >= 0) {
      ended = false
      continue
    }
    frames++
  }
  return { window: frames * dt, ended }
}

const SLIDE_RATES = [240, 60, 20]
for (const hz of SLIDE_RATES) {
  const dt = 1 / hz
  let window = Infinity
  let at = { speed: 0, arch: 0 }
  let allEnded = true
  for (const speed of [7, 8, 9, 10, 11, 12, 13, 14]) {
    for (const arch of SCHEDULE) {
      const run = clearingSlide(speed, dt, arch)
      if (!run.ended) allEnded = false
      if (run.window < window) {
        window = run.window
        at = { speed, arch }
      }
    }
  }
  check(
    `played at ${hz} Hz, every speed slides under the arch and stands again`,
    allEnded && window >= MIN_WINDOW,
    `narrowest ${window.toFixed(3)} s at ${at.speed} u/s, arch ${at.arch}`,
  )
}

{
  const p = createPlayer()
  p.s = 16
  check('a slide that has not ducked yet hits the arch', hitsArch(p, 16), `standing, ${p.slideTime}`)
  p.slideTime = SLIDE_TIME / 2
  check('and the same body, low, clears it', !hitsArch(p, 16), 'body 0.25 u')
  p.slideTime = -1
  p.y = 0.8
  check('a jump into the arch hits: the beam reaches above the apex', hitsArch(p, 16), 'feet 0.8 u')
}

console.log(ok ? '\nALL JUMP CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
