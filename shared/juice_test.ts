// The shapes `shared/juice.ts` hands the games.
//
//   npx tsx shared/juice_test.ts
//
// The games apply these to a sprite's scale, a camera's shake and an arcade
// world's pause, none of which run under `tsx`. What is checkable here is the
// arithmetic and — the part that matters — that every moving effect is off
// under `prefers-reduced-motion`, because that is a claim in a comment in five
// scenes and a comment is not a check.
//
// A squash that never returns to 1 leaves a toy permanently crouched. A squash
// that overshoots below its own depth reads as a glitch rather than a landing.
// A hit-stop of a second is a stall, not impact. None of those throw, and all
// of them are visible only in play, which is the class of defect this file is
// for.
import { JUICE, hitStopMs, shakeFor, squashAt } from './juice'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

// --- hit-stop ---------------------------------------------------------------

check(
  'a hit holds the world still when no preference is set',
  hitStopMs(false) === JUICE.hitStopMs && hitStopMs(false) > 0,
  `${hitStopMs(false)} ms`,
)
check('and not at all under reduced motion', hitStopMs(true) === 0, `${hitStopMs(true)} ms`)
check(
  'the hold is long enough to feel and short enough not to stall',
  JUICE.hitStopMs >= 40 && JUICE.hitStopMs <= 120,
  `${JUICE.hitStopMs} ms, which is ${(JUICE.hitStopMs / 1000) * 60} frames at 60 fps`,
)

// --- shake ------------------------------------------------------------------

{
  const hit = shakeFor('hit', false)
  const hard = shakeFor('hard', false)
  check(
    'each impact has its configured shake',
    hit.duration === JUICE.shakeHit.duration && hit.intensity === JUICE.shakeHit.intensity &&
      hard.duration === JUICE.shakeHard.duration && hard.intensity === JUICE.shakeHard.intensity,
    `hit ${hit.duration}ms/${hit.intensity}, hard ${hard.duration}ms/${hard.intensity}`,
  )
  check(
    'a hit on the player shakes harder than a hit the player lands',
    hard.intensity > hit.intensity && hard.duration > hit.duration,
    `${hard.intensity} > ${hit.intensity}`,
  )
  // Both, not just the first: a shake added later with the other kind must not
  // be the one that forgets.
  const offHit = shakeFor('hit', true)
  const offHard = shakeFor('hard', true)
  check(
    'and both are no-ops under reduced motion',
    offHit.duration === 0 && offHit.intensity === 0 && offHard.duration === 0 && offHard.intensity === 0,
    `${offHit.duration}ms, ${offHard.duration}ms`,
  )
  check(
    'the shake stays on the screen rather than in it',
    hit.intensity > 0 && hard.intensity <= 0.02,
    `${hard.intensity} of the camera`,
  )
}

// --- squash -----------------------------------------------------------------

const close = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) < eps

check(
  'a squash is at rest before the landing and after the window',
  squashAt(-1, false) === 1 && squashAt(-1e6, false) === 1 && squashAt(JUICE.squashMs, false) === 1 &&
    squashAt(JUICE.squashMs * 10, false) === 1,
)
check('and at its deepest halfway through', close(squashAt(JUICE.squashMs / 2, false), 1 - JUICE.squashDepth),
  `${squashAt(JUICE.squashMs / 2, false).toFixed(4)}`)
check('the first frame is already moving', squashAt(0, false) === 1 && squashAt(1, false) < 1,
  `${squashAt(1, false).toFixed(4)} a millisecond in`)

{
  // A sweep, because a shape that is right at both ends can still leave the
  // range in the middle, and a sprite that inverts reads as a bug.
  let lowest = 1
  let highest = 1
  let previous = 1
  let rose = false
  for (let ms = 0; ms <= JUICE.squashMs; ms += 1) {
    const s = squashAt(ms, false)
    lowest = Math.min(lowest, s)
    highest = Math.max(highest, s)
    if (s > previous + 1e-12) rose = true
    previous = s
  }
  check(
    'and it compresses and comes back, never outside its own depth',
    close(lowest, 1 - JUICE.squashDepth, 1e-3) && highest === 1 && rose,
    `range ${lowest.toFixed(4)}..${highest}, then back up`,
  )
}

check('the squash window is short enough to be a landing and not a pose',
  JUICE.squashMs > 0 && JUICE.squashMs < 250, `${JUICE.squashMs} ms`)

check(
  'under reduced motion nothing squashes, at any point in the window',
  [0, 1, JUICE.squashMs / 2, JUICE.squashMs - 1, JUICE.squashMs, JUICE.squashMs * 2]
    .every((ms) => squashAt(ms, true) === 1),
)

check(
  'a caller may size its own window, as a heavier body would',
  close(squashAt(100, false, 200, 0.4), 1 - 0.4 * Math.sin(Math.PI * 0.5)) &&
    squashAt(200, false, 200, 0.4) === 1,
)

// --- flash ------------------------------------------------------------------

check(
  'a flash is short enough to read as a hit and not a state',
  JUICE.flashMs > 0 && JUICE.flashMs <= 150,
  `${JUICE.flashMs} ms`,
)

// --- the landing threshold --------------------------------------------------

check(
  'a walk-off does not count as a landing',
  // Nothing in this game walks downward anywhere near this fast; the slowest
  // fall that should squash is a real drop.
  JUICE.landSpeed >= 100,
  `${JUICE.landSpeed} px/s`,
)

console.log(ok ? '\nALL JUICE CHECKS PASS' : '\nJUICE CHECKS FAILED')
process.exit(ok ? 0 : 1)
