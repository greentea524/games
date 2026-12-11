// The road's pace after a crash (#189).
//
// The course sets the pace by distance (`course.ts`'s `speedAt`). A crash is
// the one time the road is not driven by the course at all: it skids to a stop
// over `CRASH_STOP_TIME`, holds while the runner gets up, then builds back to
// the course pace over `RELAUNCH_TIME`. The speedometer reads this, not the
// course pace, so the number is the road's real motion.
//
// The curves are here rather than in `game.ts` so the checks can measure the
// crash's timing without a browser. They are shares of a pace, not speeds: the
// caller multiplies by the pace it has.

/** Seconds the road takes to skid from the crash pace to a stop. */
export const CRASH_STOP_TIME = 0.22

/** Seconds the road takes to build back to the course pace once upright. */
export const RELAUNCH_TIME = 0.8

/**
 * The share of the crash pace left `age` seconds into the pose.
 *
 * Squared, so the road sheds most of its speed at once and creeps the last
 * few centimetres, which is what a body sliding to rest does. Its integral
 * over the stop is a third of `CRASH_STOP_TIME`.
 */
export function skidShare(age: number): number {
  if (age <= 0) return 1
  if (age >= CRASH_STOP_TIME) return 0
  const left = 1 - age / CRASH_STOP_TIME
  return left * left
}

/**
 * The share of the course pace at `age` seconds after the get-up ends.
 *
 * The mirror of the skid: it starts at nothing and reaches the course pace
 * over `RELAUNCH_TIME`, quickly at first and easing in at the end. Its
 * integral over the build is two thirds of `RELAUNCH_TIME`.
 */
export function relaunchShare(age: number): number {
  if (age <= 0) return 0
  if (age >= RELAUNCH_TIME) return 1
  const t = age / RELAUNCH_TIME
  return 1 - (1 - t) * (1 - t)
}
