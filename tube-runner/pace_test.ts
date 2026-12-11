// The road's pace after a crash (#189), without a browser.
//
//   npx tsx tube-runner/pace_test.ts
//
// The course's own spacing checks live in `course_test.ts`. This file holds
// the two curves to their shape and checks the one new way a crash can reach
// a demand: the skid moves the runner on before the get-up, so it must stay
// short of the next one.
import { ALT, BEAT, OPENING, SPEED_CAP, createCourse, speedAt, timeToDistance } from './course'
import { CRASH_STOP_TIME, RELAUNCH_TIME, relaunchShare, skidShare } from './pace'

let ok = true
const check = (name: string, pass: boolean, note = '') => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ` — ${note}` : ''}`)
}

/** ∫₀^time fn(t) dt, by the midpoint rule. */
const integral = (fn: (t: number) => number, time: number): number => {
  let sum = 0
  const steps = 10000
  for (let i = 0; i < steps; i++) sum += fn(((i + 0.5) * time) / steps)
  return (sum * time) / steps
}

// ------------------------------------------------------------------ the stop

check('the skid starts at the speed of the hit', skidShare(0) === 1)
check('and has stopped by the end of its time', skidShare(CRASH_STOP_TIME) === 0, `${CRASH_STOP_TIME} s`)
let falling = true
let last = skidShare(0)
for (let t = 0; t <= CRASH_STOP_TIME; t += CRASH_STOP_TIME / 20) {
  const now = skidShare(t)
  if (now > last + 1e-12) falling = false
  last = now
}
check('and only ever falls', falling, `${skidShare(CRASH_STOP_TIME / 2).toFixed(2)} at half time`)

// The distance a skid covers is the share's integral: a third of the stop
// time, in units of the pace.
const skidDistanceAtOne = integral(skidShare, CRASH_STOP_TIME)
check(
  'the stop covers a third of its time as distance',
  Math.abs(skidDistanceAtOne - CRASH_STOP_TIME / 3) < 1e-6,
  `${skidDistanceAtOne.toFixed(4)} u per u/s of pace`,
)

// ------------------------------------------------------------- the build up

check('the build starts at nothing', relaunchShare(0) === 0)
check('and reaches the course pace at its end', relaunchShare(RELAUNCH_TIME) === 1, `${RELAUNCH_TIME} s`)
let rising = true
last = relaunchShare(0)
for (let t = 0; t <= RELAUNCH_TIME; t += RELAUNCH_TIME / 20) {
  const now = relaunchShare(t)
  if (now < last - 1e-12) rising = false
  last = now
}
check('and only ever rises', rising, `${relaunchShare(RELAUNCH_TIME / 2).toFixed(2)} at half time`)
check(
  'and covers two thirds of its time as distance',
  Math.abs(integral(relaunchShare, RELAUNCH_TIME) - (2 * RELAUNCH_TIME) / 3) < 1e-6,
  `${integral(relaunchShare, RELAUNCH_TIME).toFixed(4)} u per u/s of pace`,
)

// ------------------------------------------------------- the next demand
//
// A crash skids the runner forward while the road stops, then builds back to
// the course pace. The course puts the next demand at least a beat away, and
// the skid is at most a third of the stop time at the pace of the hit; this
// checks that the one does not reach the other on every sampled death of both
// tracks. The pace of the hit is `speedAt(at)`, which is an upper bound: a
// crash during the build after an earlier one starts slower.

/** Seconds to cover `gap` from `from` with a share of the course pace. */
const timeToCover = (gap: number, from: number, share = relaunchShare): number => {
  let covered = 0
  let t = 0
  const step = 0.001
  while (covered < gap && t < 30) {
    covered += speedAt(from + covered) * share(t) * step
    t += step
  }
  return t
}

for (const [name, track] of [
  ['opening', OPENING],
  ['alternate', ALT],
] as const) {
  const course = createCourse(track)
  /** The first demand whose start is beyond `from`, or null. */
  const nextDemandAfter = (from: number): number | null => {
    for (let p = from + 0.05; p <= from + 80; p += 0.05) {
      const span = course.demandAt(p)
      if (span && span.start > from + 1e-9) return span.start
    }
    return null
  }
  let worst = { margin: Infinity, skid: 0, clear: 0, at: 0 }
  let bad = ''
  let leastBuild = Infinity
  let shortest = { gap: 0, from: 0, atPace: Infinity }
  let quick = ''
  for (let at = 0; at <= 2 * course.period; at += 0.25) {
    if (!course.demandAt(at)) continue
    const past = course.respawnAt(at)
    const next = nextDemandAfter(past)
    if (next === null) continue
    const skid = speedAt(at) * skidDistanceAtOne
    const toNext = next - at
    const margin = toNext - skid
    if (margin < worst.margin) worst = { margin, skid, clear: toNext, at }
    if (!bad && margin <= 0) {
      bad = `at ${at.toFixed(2)} u the skid is ${skid.toFixed(2)} u and the next demand ${toNext.toFixed(2)} u on`
    }
    // The time from the placement to the next demand, with the build back. It
    // is at least the time at the course pace, which the course already holds
    // to a beat.
    const gap = next - past
    const atPace = timeToDistance(next) - timeToDistance(past)
    const built = timeToCover(gap, past)
    leastBuild = Math.min(leastBuild, built)
    if (atPace < shortest.atPace) shortest = { gap, from: past, atPace }
    if (!quick && built < BEAT - 1e-6) {
      quick = `at ${at.toFixed(2)} u: ${built.toFixed(2)} s to ${next.toFixed(1)} u`
    }
    if (!quick && built < atPace - 1e-9) {
      quick = `at ${at.toFixed(2)} u: ${built.toFixed(2)} s with the build, ${atPace.toFixed(2)} s at the pace`
    }
  }
  check(
    `${name}: a crash's skid stays short of the next demand`,
    !bad,
    bad ||
      `closest at ${worst.at.toFixed(1)} u: ${worst.skid.toFixed(2)} u skid, ` +
        `${worst.clear.toFixed(2)} u to the demand, ${worst.margin.toFixed(2)} u clear`,
  )
  check(
    `${name}: and the build back keeps a beat to the next demand`,
    !quick,
    quick || `${leastBuild.toFixed(2)} s at the least, against ${BEAT} s`,
  )
  // A control: a build twice the course pace would cover the tightest gap in
  // under the time at the pace, so the measure above can fail.
  check(
    `control: a build faster than the course would shorten ${name}'s tightest gap`,
    timeToCover(shortest.gap, shortest.from, () => 2) < shortest.atPace,
    `${shortest.gap.toFixed(2)} u: ${timeToCover(shortest.gap, shortest.from, () => 2).toFixed(2)} s against ` +
      `${shortest.atPace.toFixed(2)} s`,
  )
}

// A control: a beat at the cap is 11.2 u, and a stop four times longer would
// overrun it. Without that, the check above would pass for a road that never
// checked the stop at all.
{
  const beat = SPEED_CAP * 0.8
  const now = SPEED_CAP * skidDistanceAtOne
  const longer = SPEED_CAP * integral(() => 1, CRASH_STOP_TIME * 4)
  check(
    'control: a four-times longer stop would overrun a beat of road',
    now < beat && longer > beat,
    `${now.toFixed(2)} u now, ${longer.toFixed(2)} u if the stop was longer, beat ${beat.toFixed(1)} u`,
  )
}

console.log(ok ? '\nALL PACE CHECKS PASS' : '\nFailures above')
process.exit(ok ? 0 : 1)
