// Impact feedback: hit-stop, shake, squash and a damage flash.
//
//   import { JUICE, hitStopMs, shakeFor, squashAt } from '../../shared/juice'
//
// The games were complete and correct before this, and correct is not the same
// as felt. A hit that is resolved on the same frame it is dealt, a landing
// that is a velocity change and nothing else, and a death that is a scene
// change read as a spreadsheet. Four small effects are what make them read as
// events: the world holds still for a moment (hit-stop), the camera jolts
// (shake), the body compresses (squash), and the thing that was hit lights up
// (flash).
//
// ## The line, drawn as `shared/motion.ts` draws it
//
// Three of the four are motion: a shake, a squash and a hit-stop all move the
// picture in a way the player did not ask for. So they are read through
// `prefersReducedMotion()` and are zero under it. A flash is colour, and it
// changes nothing about where anything is on the screen, so it always plays —
// turning it off would remove the only remaining sign that something landed.
//
// Nothing here carries information. A hazard's telegraph is not a shake; a
// moving platform is not a squash. That is why suppressing all of this costs
// a player nothing they need to make a decision, which is the same test
// `shared/motion.ts` sets for everything it gates.
//
// ## Pure numbers, no Phaser
//
// Phaser touches `window` as it loads, so nothing that imports it can run
// under `tsx`. These are the shapes the games apply, kept here so
// `shared/juice_test.ts` can check them without a browser.

/** The effects' timings and sizes, in one place so the five games agree. */
export const JUICE = {
  /**
   * How long the world holds still on a hit, ms.
   *
   * Long enough to read as impact at 60 frames (four frames), short enough
   * that a player who is holding a direction does not feel the game stall.
   */
  hitStopMs: 70,
  /** How long a landing's squash lasts, ms. */
  squashMs: 130,
  /**
   * How far a squash compresses, as a fraction of full height.
   *
   * A fifth, not a half: these are 24-pixel characters, and a deep squash
   * turns a toy into a puddle while losing the silhouette the artwork was
   * drawn to have.
   */
  squashDepth: 0.22,
  /** How long a damage flash stays on the sprite, ms. */
  flashMs: 90,
  /**
   * Downward speed, px/s, below which a landing is a step rather than an
   * impact. Walking off a kerb should not squash anything.
   */
  landSpeed: 120,
  /** A hit that lands: an enemy taking a blow, a crate docking. */
  shakeHit: { duration: 110, intensity: 0.006 },
  /** A hit that lands on the player: a harness, a fall, a spike. */
  shakeHard: { duration: 190, intensity: 0.011 },
} as const

/** Which of the two shakes an event calls for. */
export type Impact = 'hit' | 'hard'

/**
 * Frames to hold the world still for, in ms. Zero under reduced motion.
 *
 * The games pause their arcade world for this, not their scene clock: a paused
 * scene clock would also pause the delayed call that releases it.
 */
export function hitStopMs(reduced: boolean): number {
  return reduced ? 0 : JUICE.hitStopMs
}

/**
 * The camera shake for an impact, or a no-op under reduced motion.
 *
 * Returned rather than applied so the caller's Phaser camera stays out of this
 * module; a duration of 0 means "do not shake at all", which is also what
 * Phaser's own `shake(0, 0)` would be, but says it at the call site.
 */
export function shakeFor(impact: Impact, reduced: boolean): { duration: number; intensity: number } {
  const base = impact === 'hard' ? JUICE.shakeHard : JUICE.shakeHit
  return reduced ? { duration: 0, intensity: 0 } : { duration: base.duration, intensity: base.intensity }
}

/**
 * Vertical scale `sinceMs` after a landing: 1 at rest, dipped and back.
 *
 * A sine half-wave rather than a decay: a squash has to *return*, or the toy
 * stays crouched until the next landing. The window is closed at both ends, so
 * a caller that keeps adding frames gets 1 before and after and never a value
 * outside [1 - depth, 1].
 */
export function squashAt(
  sinceMs: number,
  reduced: boolean,
  ms: number = JUICE.squashMs,
  depth: number = JUICE.squashDepth,
): number {
  if (reduced || ms <= 0 || sinceMs < 0 || sinceMs >= ms) return 1
  return 1 - depth * Math.sin(Math.PI * (sinceMs / ms))
}
