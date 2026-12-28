// The hotel, stage by stage: what each boss does, and when, as tables.
//
// The one rule never changes: small things are rung back, big things are
// hopped away from. Each stage after the first adds one idea to it.
//
//   trunk        the rule
//   lift         a call: it says what is coming and where, in order, and then
//                sends it in that order. The floor shows a thing only as it
//                leaves, so the call is most of the warning there is.
//   chandelier   a sweep: it comes down on one spot after another, a beat
//                apart, so a player goes past it as it lifts.
//   bill         interest: what is rung back at it comes back, two beats
//                after it was rung. Small, it is rung again. If it has grown
//                big on the way, it is hopped away from.
//
// These tables are the fights on Hard. Easy is the same fights, eased: see
// `EASY`, under them.
//
// The hub reads the save and the save reads this, so nothing here may touch
// the page.

export type StageId = 'trunk' | 'lift' | 'chandelier' | 'bill'
/** How hard it hits. Easy is where a player starts. */
export type Level = 'easy' | 'hard'
export const LEVELS: readonly Level[] = ['easy', 'hard']
export const DEFAULT_LEVEL: Level = 'easy'
export type Kind = 'small' | 'big' | 'slam' | 'sweep'
/**
 * Which spot. 'a', 'b' and 'c' are dealt afresh for each pattern, 'a' most
 * often where the bell is. 'near' is one end of the floor and 'far' the other,
 * dealt too. 'you' is wherever the bell stands as it is thrown, and a number
 * is that spot.
 */
export type Where = 'a' | 'b' | 'c' | 'near' | 'far' | 'you' | number
/**
 * What lands, on which beat of its pattern, and where. One that is 'back' is
 * the small thing of `BACK_BEATS` before, sent again: it is on its way only if
 * that was rung, and from the moment that reaches the boss.
 */
export type Step = readonly [beat: number, kind: Kind, where: Where, again?: 'back']
/** From a thing being rung to the same thing landing again. */
export const BACK_BEATS = 2
export type Pattern = readonly Step[]

export interface Phase {
  bpm: number
  /** What it takes to end it. A perfect ring counts for two. */
  hits: number
  /** Beats between one pattern and the next, at the least. */
  gap: number
  opening: Pattern
  patterns: readonly Pattern[]
  /**
   * Every pattern but a slam is called first, one lamp every `every` beats,
   * and `rest` beats after the last one's turn is over the first thing lands.
   * What was called is only `flight` beats in the air, where anything else is
   * two. With `stay` a lamp is left lit until its thing has landed.
   */
  call?: { every: number; rest: number; flight: number; stay?: boolean }
}
export interface Stage {
  id: StageId
  /** Where it is, as the title and the hub say it. */
  place: string
  /** Beats to a bar. Patterns begin on the first of one. */
  bar: number
  phases: readonly Phase[]
  /** The hits to beat each round of it on Easy. */
  easy: readonly number[]
}
/** A stage as it is fought: its table, and how much it lets go by. */
export interface Bout extends Stage {
  level: Level
  /** A ring meets a small thing up to this many seconds after it landed. */
  late: number
  /** Hearts given back between one round and the next. */
  mends: number
  /** Seconds after a knock in which there cannot be another. */
  safe: number
}

const s = 'small'
const b = 'big'
const S = 'slam'
const w = 'sweep'

const TRUNK: Stage = {
  id: 'trunk',
  place: 'the lobby',
  // Four beats to its music, but it throws on any of them.
  bar: 1,
  easy: [6, 11, 15],
  phases: [
    {
      bpm: 108,
      hits: 11,
      gap: 4,
      opening: [[0, s, 'a'], [3, b, 'a'], [6, s, 'b']],
      patterns: [
        [[0, s, 'a']],
        [[0, s, 'a'], [2, s, 'a']],
        [[0, b, 'a'], [2, s, 'b']],
        [[0, b, 'a'], [2, s, 'a']],
        [[0, s, 'a'], [2, b, 'a']],
      ],
    },
    {
      bpm: 120,
      hits: 20,
      gap: 4,
      opening: [[0, b, 'a'], [0, b, 'b'], [2, s, 'c']],
      patterns: [
        [[0, b, 'a'], [0, b, 'b'], [1, s, 'c']],
        [[0, s, 'a'], [1, s, 'a']],
        [[0, s, 'a'], [0, b, 'b'], [2, s, 'b']],
        [[0, b, 'a'], [1, b, 'b'], [2, s, 'c']],
        [[0, s, 'a'], [2, s, 'b'], [4, s, 'c']],
      ],
    },
    {
      bpm: 132,
      hits: 28,
      gap: 3,
      opening: [[0, S, 'you'], [2, s, 'you'], [3, s, 'you']],
      patterns: [
        [[0, S, 'you'], [2, s, 'you'], [3, s, 'you']],
        [[0, s, 'a'], [1, s, 'a'], [2, s, 'a']],
        [[0, s, 0], [1, s, 1], [2, s, 2]],
        [[0, s, 2], [1, s, 1], [2, s, 0]],
        [[0, b, 'a'], [0, b, 'b'], [1, s, 'c'], [2, s, 'c']],
        [[0, b, 'a'], [0, b, 'b'], [2, b, 'a'], [2, b, 'c'], [3, s, 'b']],
      ],
    },
  ],
}

// A thing in the air for a beat and a half can be met without having seen its
// lamp, and then the call is decoration: a decent player who never looked won
// as often as one who did. At one beat they win a third less.
const LIFT: Stage = {
  id: 'lift',
  place: 'the lift hall',
  bar: 4,
  easy: [7, 13, 19],
  phases: [
    {
      // Two at a time, and the lamps stay lit: this is how it is learnt.
      bpm: 104,
      hits: 8,
      gap: 3,
      call: { every: 2, rest: 0, flight: 1.5, stay: true },
      opening: [[0, s, 'a'], [1, s, 'b']],
      patterns: [
        [[0, s, 'a'], [1, s, 'b']],
        [[0, b, 'a'], [1, s, 'a']],
        [[0, s, 'b'], [1, s, 'a']],
        [[0, s, 'a'], [1, b, 'a']],
        [[0, b, 'a'], [1, s, 'b']],
      ],
    },
    {
      // Three, and the lamps go out.
      bpm: 114,
      hits: 16,
      gap: 2,
      call: { every: 2, rest: 2, flight: 1 },
      opening: [[0, s, 'a'], [1, s, 'b'], [2, s, 'a']],
      patterns: [
        [[0, s, 'a'], [1, s, 'b'], [2, s, 'a']],
        [[0, s, 'b'], [1, s, 'a'], [2, s, 'c']],
        [[0, b, 'a'], [1, s, 'a'], [2, s, 'b']],
        [[0, s, 'a'], [1, b, 'a'], [2, s, 'b']],
        [[0, s, 'b'], [1, s, 'c'], [2, b, 'c']],
      ],
    },
    {
      // Four, called as fast as they come, and the cable is going.
      bpm: 124,
      hits: 22,
      gap: 3,
      call: { every: 1, rest: 2, flight: 1 },
      opening: [[0, S, 'you'], [2, s, 'you'], [3, s, 'you']],
      patterns: [
        [[0, S, 'you'], [2, s, 'you'], [3, s, 'you']],
        [[0, s, 'a'], [1, s, 'b'], [2, s, 'c'], [3, s, 'a']],
        [[0, s, 'b'], [1, s, 'b'], [2, s, 'a'], [3, s, 'a']],
        [[0, b, 'a'], [1, s, 'b'], [2, b, 'b'], [3, s, 'a']],
        [[0, s, 'a'], [1, b, 'a'], [2, s, 'c'], [3, s, 'b']],
      ],
    },
  ],
}

const CHANDELIER: Stage = {
  id: 'chandelier',
  place: 'the ballroom',
  bar: 3,
  easy: [5, 9, 13],
  phases: [
    {
      bpm: 120,
      hits: 11,
      gap: 3,
      opening: [[0, w, 'near'], [1, w, 1], [2, w, 'far'], [4, s, 'near']],
      patterns: [
        [[0, w, 'near'], [1, w, 1], [2, w, 'far'], [4, s, 'near']],
        [[0, s, 'a'], [2, s, 'a']],
        [[0, b, 'a'], [2, s, 'b']],
        [[0, w, 'near'], [1, w, 1], [2, w, 'far'], [3, s, 1]],
      ],
    },
    {
      bpm: 134,
      hits: 20,
      gap: 2,
      opening: [[0, w, 'near'], [1, w, 1], [2, w, 'far'], [3, s, 'near'], [4, s, 'near']],
      patterns: [
        [[0, w, 'near'], [1, w, 1], [2, w, 'far'], [3, s, 'near'], [4, s, 'near']],
        [[0, w, 'near'], [1, w, 1], [2, w, 'far'], [3, b, 'near'], [4, s, 1]],
        [[0, s, 'near'], [1, s, 1], [2, s, 'far']],
        [[0, b, 'a'], [0, b, 'b'], [1, s, 'c'], [2, s, 'c']],
      ],
    },
    {
      // The chain has come loose: it goes back on itself, and right across.
      bpm: 146,
      hits: 28,
      gap: 2,
      opening: [[0, w, 'near'], [1, w, 1], [2, w, 'far'], [3, w, 1], [4, w, 'near'], [6, s, 'far'], [7, s, 'far']],
      patterns: [
        [[0, w, 'near'], [1, w, 1], [2, w, 'far'], [3, w, 1], [4, w, 'near'], [6, s, 'far'], [7, s, 'far']],
        [[0, w, 'near'], [1, w, 1], [2, w, 'near'], [3, s, 'far'], [4, s, 'far']],
        [[0, w, 'near'], [1, w, 'far'], [2, w, 'near'], [3, s, 1], [4, s, 1]],
        [[0, s, 'a'], [1, s, 'a'], [2, s, 'a']],
        [[0, s, 'near'], [1, s, 1], [2, s, 'far']],
        [[0, b, 'a'], [0, b, 'b'], [1, s, 'c'], [2, s, 'c']],
      ],
    },
  ],
}

// It always comes back on the second beat after, so that a rally is a rhythm. A
// thing that lands between two of them is what makes that hard to keep.
const back = 'back'
const BILL: Stage = {
  id: 'bill',
  place: 'the checkout',
  bar: 4,
  easy: [7, 13, 17],
  phases: [
    {
      // It comes back the size it went.
      bpm: 112,
      hits: 14,
      gap: 2,
      opening: [[0, s, 'a'], [2, s, 'b', back]],
      patterns: [
        [[0, s, 'a'], [2, s, 'b', back]],
        [[0, s, 'a'], [2, s, 'a', back]],
        [[0, b, 'a'], [2, s, 'b'], [4, s, 'a', back]],
        [[0, s, 'a'], [2, b, 'a'], [3, s, 'b']],
        [[0, s, 'a'], [2, s, 'b', back], [4, s, 'a', back]],
      ],
    },
    {
      // And now with interest.
      bpm: 128,
      hits: 24,
      gap: 2,
      opening: [[0, s, 'a'], [2, b, 'a', back], [4, s, 'b']],
      patterns: [
        [[0, s, 'a'], [2, b, 'a', back], [4, s, 'b']],
        [[0, s, 'a'], [2, s, 'b', back], [4, b, 'b', back], [5, s, 'a']],
        [[0, s, 'a'], [2, s, 'b', back], [4, s, 'c', back]],
        [[0, b, 'a'], [0, b, 'b'], [1, s, 'c'], [3, b, 'c', back], [4, s, 'b']],
        [[0, s, 'a'], [1, s, 'a'], [2, s, 'b', back], [3, s, 'b', back]],
      ],
    },
    {
      // It folds itself into a dart, and two things are in the air at once.
      bpm: 138,
      hits: 34,
      gap: 2,
      opening: [[0, S, 'you'], [2, s, 'you'], [4, s, 'you', back]],
      patterns: [
        [[0, S, 'you'], [2, s, 'you'], [4, s, 'you', back]],
        [[0, s, 'a'], [1, s, 'a'], [2, s, 'b', back], [3, s, 'b', back]],
        [[0, s, 'a'], [1, s, 'b'], [2, s, 'b', back], [3, b, 'b', back], [4, s, 'a', back]],
        [[0, s, 'a'], [2, s, 'b', back], [4, s, 'c', back], [6, b, 'c', back]],
        [[0, b, 'a'], [0, b, 'b'], [1, s, 'c'], [2, s, 'c'], [3, b, 'c', back], [4, s, 'b', back]],
      ],
    },
  ],
}

/** In the order they are played. The next opens once this one's last round is reached. */
export const STAGES: readonly Stage[] = [TRUNK, LIFT, CHANDELIER, BILL]

/**
 * What Easy does to every fight. The patterns are the same, so what is learnt
 * on it is worth having on Hard. They come slower, by enough that its last
 * round goes at the pace of Hard's first. Each round takes fewer hits, a ring
 * can be later, a knock is longer in wearing off, and a round survived mends
 * the bell altogether.
 */
const EASY = { tempo: 0.82, late: 0.15, mends: 3, safe: 2.4 }
const HARD = { tempo: 1, late: 0.1, mends: 1, safe: 1.6 }

export function stageOf(id: StageId, level: Level): Bout {
  const stage = STAGES.find((s) => s.id === id) ?? TRUNK
  const easy = level === 'easy'
  const { tempo, late, mends, safe } = easy ? EASY : HARD
  const phases = stage.phases.map((p, i) => ({ ...p, bpm: Math.round(p.bpm * tempo), hits: easy ? stage.easy[i] : p.hits }))
  return { ...stage, phases, level, late, mends, safe }
}

/**
 * What a time to win a stage is a time *of*. A best set against a boss that
 * took fewer hits, or at another tempo, is not one that can be beaten now, so
 * the save keeps this beside it (#141).
 */
export function fightKey(phases: readonly Phase[]): string {
  return phases
    .map((p) => {
      const call = p.call ? `, called ${p.call.every} apart and ${p.call.flight} in the air` : ''
      return `${p.hits} hits at ${p.bpm}, ${p.gap} apart${call}`
    })
    .join('; ')
}
