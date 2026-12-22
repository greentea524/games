// Deck Runner's ten stages and their score (#251), with no three.js.
//
// The endless course never ends and stops getting harder: the speed caps at
// 192 u and the obstacle mixes repeat. A stage is one zone with a finish line,
// and the ten of them are the game's end. This file is only the rules. What a
// stage asks for is a `StagePlan`, which `createCourse` plays in place of the
// endless mix, so a stage runs under the same slots, bends, speeds and bounds.
//
// ## Harder by what is asked, not by speed
//
// Every bound in DESIGN.md is derived for 7 to 14 u/s, so the speed curve does
// not change from stage to stage. Four things do:
//
// - how many of the straights hold an obstacle;
// - how many bends fork. A gate lets the middle lane through, so a runner who
//   goes home to the middle answers it by doing nothing. A fork takes the
//   middle away, and always costs a move;
// - where a barrel stands. From stage 6 it is paired with the bend after it
//   (`StagePlan.barrels`), so clearing it does not also answer the bend;
// - how many coins there are to take on the way.
//
// Stages 6 to 10 run the alternate track. After its second, third and fourth
// obstacles the next bend is 0.84 to 0.91 s away at the cap, against 0.94 s
// and up on the opening track. That is what makes its forks the harder ones,
// and `stages_test.ts` measures it with a pilot who is half a second late.
import { LIVES } from './constants'
import {
  TRACKS,
  createCourse,
  type Coin,
  type Course,
  type NamedTrack,
  type ObstacleKind,
  type PeriodPlan,
  type StagePlan,
  type TrackId,
} from './course'
import { zoneIndexAt, zoneTransitionAt } from './zones'

export interface Stage extends StagePlan {
  /** 1 to 10, as the player reads it. */
  number: number
  /** The layout it runs on. */
  track: TrackId
  /** Which of `ZONES` it is drawn in, from its first metre to its last. */
  zone: number
}

/**
 * Where every stage ends.
 *
 * About 42 s: 19 s to reach the cap and the rest at it. The number is 510
 * rather than a zone's 500 because of what is there. At 500 the alternate
 * track is still inside a bend. At 510 both tracks have left it, and the next
 * obstacle's slot has not come up, so the line is on clear straight road.
 */
export const STAGE_LENGTH = 510

const H: ObstacleKind = 'hurdle'
const A: ObstacleKind = 'arch'
const P: ObstacleKind = 'pit'
const B: ObstacleKind = 'barrel'
/** A straight with nothing on it. */
const o = null

const period = (slots: readonly (ObstacleKind | null)[], ...forks: number[]): PeriodPlan => ({
  slots,
  forks,
})

/**
 * What each stage asks for: four periods, the last cut off after its first
 * slot and first bend by the finish.
 *
 * Stage 1 opens with the endless course's tutorial period, and has no fork.
 * Stage 2 brings the fork in, once the gate has been learned. On the opening
 * track a fork's exit is 0.77 s from the next slot after bends 0 and 2, and
 * more after 1 and 3, so the first forks are on 1 and 3.
 */
const PERIODS: readonly (readonly PeriodPlan[])[] = [
  [period([H, H, A, B]), period([P, o, A, B]), period([H, o, P, o]), period([A, o, o, o])],
  [period([H, o, A, B]), period([P, o, H, A], 1), period([B, A, o, H], 3), period([P, o, o, o])],
  [period([P, o, A, H]), period([H, B, o, A], 3), period([A, P, H, B], 1), period([H, o, o, o])],
  [period([A, H, P, o]), period([B, P, A, H], 1), period([H, A, B, P], 2), period([A, o, o, o])],
  [period([H, P, A, B]), period([P, H, A, B], 1), period([B, P, A, H], 0, 3), period([P, o, o, o])],
  [period([H, A, P, B], 3), period([P, H, A, H], 1, 2), period([A, P, H, B], 1, 2), period([P, o, o, o])],
  [period([P, B, H, A], 2), period([A, H, P, B], 1, 2), period([H, A, P, A], 1, 2), period([H, o, o, o])],
  [period([A, P, B, H], 1, 3), period([H, B, A, P], 1, 2), period([B, A, H, P], 1, 2, 3), period([A, o, o, o])],
  [period([P, H, A, B], 1, 2), period([A, P, H, B], 0, 1, 2), period([H, B, A, P], 1, 2, 3), period([P, o, o, o], 0)],
  [period([B, P, H, A], 1, 2, 3), period([P, B, H, A], 0, 1, 2), period([A, H, P, B], 0, 1, 2, 3), period([H, o, o, o], 0)],
]

/** The most coins a run holds, by stage. */
const COINS: readonly number[] = [3, 3, 3, 3, 2, 2, 2, 2, 1, 1]

/** Ten stages: the five zones on the opening track, then on the alternate. */
export const STAGES: readonly Stage[] = PERIODS.map((periods, i) => ({
  number: i + 1,
  track: i < 5 ? 'opening' : 'alt',
  zone: i % 5,
  length: STAGE_LENGTH,
  periods,
  barrels: i < 5 ? 'turn' : 'paired',
  coinMax: COINS[i],
}))

/** The layout a stage runs on. */
export function stageTrack(stage: Stage): NamedTrack {
  const track = TRACKS.find((t) => t.id === stage.track)
  if (!track) throw new Error(`stage ${stage.number} names no track: ${stage.track}`)
  return track
}

/** The course a stage plays. */
export function stageCourse(stage: Stage): Course {
  return createCourse(stageTrack(stage), stage)
}

/** Whether a run has reached the finish. Never true with no stage. */
export function isFinished(course: Course, s: number): boolean {
  return s >= course.finish
}

/** Every coin a stage holds, which is what its third star is counted against. */
export function stageCoinTotal(course: Course): number {
  if (!Number.isFinite(course.finish)) throw new Error('an endless course has no coin total')
  let total = 0
  const last = course.chunkAt(course.finish).index
  for (let index = 0; index <= last; index++) total += course.coinRunAt(index).coins.length
  return total
}

/**
 * The zone to draw at `s`, and how far into the crossfade to the next one.
 *
 * A stage is one place from its first metre to past its finish. With no stage
 * the zones go by distance, as they always have. `course.ts` knows nothing of
 * zones, so this is here and not on the course.
 */
export function zoneOn(stage: Stage | null, s: number): { index: number; blend: number } {
  if (stage) return { index: stage.zone, blend: 0 }
  return { index: zoneIndexAt(s), blend: zoneTransitionAt(s) }
}

// -------------------------------------------------------------------- score

export const CLEAR_POINTS = 500
export const COIN_POINTS = 10
export const LIFE_POINTS = 250
/** The share of a stage's coins its third star asks for. */
export const STAR_COIN_SHARE = 0.8

/**
 * The streak a coin's worth goes up at (#257): x2 from the first, x3 from the
 * second.
 *
 * A streak is the demands passed since the run began or since the last crash,
 * a gate that asks nothing of the middle lane included. A stage holds 23 to 26.
 * At 20 the second step left a perfect run of stage 2 its last 3 demands, and 8
 * of its 66 coins, to enjoy it over. At 16 it is the last third of a stage, and
 * a runner who crashes early can still get back to it.
 */
export const STREAK_STEPS: readonly number[] = [8, 16]

/** The most a coin can be worth, against one taken with no streak. */
export const MOST_WORTH = STREAK_STEPS.length + 1

/** What a coin taken on a streak of `count` is multiplied by. */
export function coinWorth(count: number): number {
  return 1 + STREAK_STEPS.filter((step) => count >= step).length
}

/** A run's streak, and what its coins have come to. */
export interface Streak {
  /** Demands passed since the last crash. */
  count: number
  /** The points every coin so far was worth as it was taken. */
  coinPoints: number
  /** The most a coin has been worth in this run. */
  bestWorth: number
}

export const createStreak = (): Streak => ({ count: 0, coinPoints: 0, bestWorth: 1 })

/**
 * Runs a streak along a step from `from` to `to`, in which `coins` were taken.
 *
 * Each coin is worth what the streak was *where it stood*, and not where the
 * frame ended, so a slow frame that passes a demand and takes the coins after it
 * scores as two quick ones do.
 */
export function runStreak(
  streak: Streak,
  course: Course,
  from: number,
  to: number,
  coins: readonly Coin[] = [],
): void {
  let at = from
  const advance = (s: number) => {
    streak.count += course.demandsPassed(at, s)
    streak.bestWorth = Math.max(streak.bestWorth, coinWorth(streak.count))
    at = Math.max(at, s)
  }
  for (const coin of [...coins].sort((a, b) => a.s - b.s)) {
    advance(coin.s)
    streak.coinPoints += COIN_POINTS * coinWorth(streak.count)
  }
  advance(to)
}

/** A crash: the count goes, and what the coins were worth stays. */
export function breakStreak(streak: Streak): void {
  streak.count = 0
}

/** How a stage went, once it is over. */
export interface StageRun {
  /** Coins taken, which is what the stars count. */
  coins: number
  /** What they were worth, which is what the score counts. */
  coinPoints: number
  /** Lives in hand at the finish, the one being played included. */
  livesLeft: number
  cleared: boolean
}

/**
 * A stage's score. One that was not cleared scores nothing, coins included,
 * so failing late in a rich stage never beats finishing a poor one.
 */
export function stageScore({ coinPoints, livesLeft, cleared }: Omit<StageRun, 'coins'>): number {
  if (!cleared) return 0
  return CLEAR_POINTS + coinPoints + LIFE_POINTS * livesLeft
}

/**
 * One star for clearing, two with at most one crash, and three with no crash
 * and at least `STAR_COIN_SHARE` of the stage's `coinTotal`. Coins and not
 * their points, so a star asks what it did before there was a streak.
 */
export function stageStars(run: Omit<StageRun, 'coinPoints'>, coinTotal: number): 0 | 1 | 2 | 3 {
  if (!run.cleared) return 0
  const crashes = LIVES - run.livesLeft
  if (crashes === 0 && run.coins >= STAR_COIN_SHARE * coinTotal) return 3
  return crashes <= 1 ? 2 : 1
}

/**
 * The campaign's score: each stage's best, added up.
 *
 * The one number the Playables build sends (#243). A stage with no best yet
 * adds nothing.
 */
export function campaignScore(bests: readonly (number | null | undefined)[]): number {
  return bests.reduce<number>((sum, best) => sum + (best ?? 0), 0)
}
