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
// and downstairs, where the staff are:
//
//   laundry      a line: things ride in along it overhead, so what is coming
//                can be read a long way off, and drop at their spots.
//   switchboard  crossed lines: a cord is plugged in at a spot, and may be
//                pulled out and put in at another. The last one counts.
//   boiler       a hot floor: steam comes up through a spot and shuts it, so
//                there is less room to hop in.
//   firebell     a rhythm: it clangs one, and then throws in the same. The
//                lift asks where, and this asks when.
//
// These tables are the fights on Hard. Easy is the same fights, eased: see
// `EASY`, under them.
//
// The hub reads the save and the save reads this, so nothing here may touch
// the page.

export type StageId = 'trunk' | 'lift' | 'chandelier' | 'bill' | 'laundry' | 'switchboard' | 'boiler' | 'firebell'
/** How hard it hits. Easy is where a player starts. */
export type Level = 'easy' | 'hard'
export const LEVELS: readonly Level[] = ['easy', 'hard']
export const DEFAULT_LEVEL: Level = 'easy'
export type Kind = 'small' | 'big' | 'slam' | 'sweep' | 'steam'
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
 * that was rung, and from the moment that reaches the boss. One with a `first`
 * is plugged in there to begin with. Steam has the beats that it lasts.
 */
export type Step = readonly [beat: number, kind: Kind, where: Where, how?: 'back' | { first: Where } | number]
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
   * two. With `stay` a lamp is left lit until its thing has landed. With
   * `echo` the lamps are lit in the rhythm the things land in, a bar before.
   */
  call?: { every: number; rest: number; flight: number; stay?: boolean; echo?: boolean }
  /**
   * What it throws rides in along a line, from the left if `way` is 1. The mark
   * under it shows `mark` beats before it lands.
   */
  line?: { way: 1 | -1; mark: number }
  /** Beats before a thing lands that its cord is plugged in, is moved if it is going to be, and sends it. */
  cords?: { plug: number; swap: number; flight: number }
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
const v = 'steam'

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

// ---- downstairs ----

/** Beats a thing on the line is falling for, and how many it takes from one spot to the next. */
export const FALLS = 1
export const SPOT_BEATS = 2
/** How far before the first spot it comes onto the line, in spots. */
export const RUN_UP = 0.9

// Two things on the line are in the same place if one lands two beats after the
// other and a spot further along. `line` in rules.ts keeps one pattern clear of
// the last; within a pattern it is for the table to, and rules_test.ts looks.
const LAUNDRY: Stage = {
  id: 'laundry',
  place: 'the laundry',
  bar: 1,
  easy: [7, 13, 18],
  phases: [
    {
      bpm: 106,
      hits: 11,
      gap: 3,
      line: { way: 1, mark: 3 },
      opening: [[0, s, 1], [3, b, 1], [6, s, 'near']],
      patterns: [
        [[0, s, 'a'], [2, s, 'a']],
        [[0, s, 'a'], [1, s, 'b']],
        [[0, b, 'a'], [1, s, 'b']],
        [[0, b, 'a'], [2, s, 'a']],
        [[0, s, 'a'], [2, b, 'a']],
      ],
    },
    {
      // Pulled the other way, and there is more on it.
      bpm: 118,
      hits: 20,
      gap: 3,
      line: { way: -1, mark: 2.5 },
      opening: [[0, s, 'near'], [1, s, 1], [2, s, 'far']],
      patterns: [
        [[0, s, 'near'], [1, s, 1], [2, s, 'far']],
        [[0, s, 'far'], [1, s, 1], [2, s, 'near']],
        [[0, b, 'a'], [0, b, 'b'], [1, s, 'c']],
        [[0, s, 'a'], [1, b, 'a'], [3, s, 'a']],
        [[0, b, 'a'], [1, s, 'a']],
      ],
    },
    {
      // And then it gets up there itself.
      bpm: 130,
      hits: 28,
      gap: 3,
      line: { way: 1, mark: 2 },
      opening: [[0, S, 'you'], [2, s, 'you'], [3, s, 'you']],
      patterns: [
        [[0, S, 'you'], [2, s, 'you'], [3, s, 'you']],
        [[0, s, 'a'], [1, b, 'a'], [2, s, 'a']],
        [[0, s, 'near'], [1, s, 1], [2, s, 'far']],
        [[0, s, 'far'], [1, s, 1], [2, s, 'near']],
        [[0, b, 1], [0, b, 'far'], [1, s, 'near'], [2, s, 'near']],
        [[0, b, 'near'], [0, b, 'far'], [1, s, 1], [3, s, 1]],
      ],
    },
  ],
}

// It has to be thrown late, or there is no need to look at the cords. And the
// last swap has to be early, or it is a cheat.
const SWITCHBOARD: Stage = {
  id: 'switchboard',
  place: 'the phone room',
  bar: 1,
  easy: [6, 11, 16],
  phases: [
    {
      bpm: 108,
      hits: 10,
      gap: 3,
      cords: { plug: 4, swap: 2.5, flight: 1.25 },
      opening: [[0, s, 'a'], [4, s, 'b', { first: 'a' }]],
      patterns: [
        [[0, s, 'b', { first: 'a' }]],
        [[0, s, 'a', { first: 'b' }], [2, s, 'a']],
        [[0, b, 'a'], [2, s, 'b']],
        [[0, b, 'b', { first: 'a' }], [2, s, 'a']],
        [[0, s, 'a'], [2, b, 'a', { first: 'b' }]],
      ],
    },
    {
      // Two at a time, and now and then they change places.
      bpm: 120,
      hits: 18,
      gap: 3,
      cords: { plug: 4, swap: 2.25, flight: 1 },
      opening: [[0, s, 'a', { first: 'b' }], [0, b, 'b', { first: 'a' }], [2, s, 'a']],
      patterns: [
        [[0, s, 'a', { first: 'b' }], [0, b, 'b', { first: 'a' }], [2, s, 'a']],
        [[0, s, 'b', { first: 'a' }], [2, s, 'a', { first: 'b' }]],
        [[0, b, 'a'], [1, s, 'b', { first: 'c' }]],
        [[0, b, 'a', { first: 'b' }], [1, s, 'b']],
        [[0, s, 'a'], [1, s, 'a'], [3, b, 'a', { first: 'b' }]],
      ],
    },
    {
      bpm: 130,
      hits: 26,
      gap: 3,
      cords: { plug: 4, swap: 2, flight: 1 },
      opening: [[0, S, 'you'], [2, s, 'you'], [3, s, 'you']],
      patterns: [
        [[0, S, 'you'], [2, s, 'you'], [3, s, 'you']],
        [[0, s, 'a', { first: 'b' }], [0, b, 'b', { first: 'a' }], [1, s, 'a']],
        [[0, b, 'a'], [0, b, 'b', { first: 'c' }], [1, s, 'c'], [2, s, 'c']],
        [[0, s, 'b', { first: 'a' }], [1, s, 'b', { first: 'c' }], [2, s, 'b']],
        [[0, b, 'a', { first: 'c' }], [1, s, 'b', { first: 'a' }], [2, s, 'a', { first: 'b' }]],
      ],
    },
  ],
}

// With the middle shut there is no crossing the floor, so nothing big may land
// until it opens. With an end shut there are two spots, side by side.
const BOILER: Stage = {
  id: 'boiler',
  place: 'the boiler room',
  bar: 1,
  easy: [6, 11, 15],
  phases: [
    {
      bpm: 106,
      hits: 10,
      gap: 3,
      opening: [[0, v, 'near', 4], [1, s, 1], [3, s, 'far']],
      patterns: [
        [[0, v, 'near', 4], [1, s, 1], [3, s, 'far']],
        [[0, v, 'far', 4], [1, b, 1], [3, s, 1]],
        [[0, v, 1, 3], [1, s, 'near'], [2, s, 'near']],
        [[0, s, 'a'], [2, s, 'a']],
        [[0, b, 'a'], [2, s, 'b']],
      ],
    },
    {
      bpm: 118,
      hits: 20,
      gap: 3,
      opening: [[0, v, 'near', 5], [0, v, 'far', 5], [1, s, 1], [2, s, 1], [4, s, 1]],
      patterns: [
        [[0, v, 'near', 5], [0, v, 'far', 5], [1, s, 1], [2, s, 1], [4, s, 1]],
        [[0, v, 'near', 5], [1, b, 1], [2, b, 'far'], [3, s, 1], [4, s, 1]],
        [[0, v, 1, 3], [1, s, 'near'], [2, s, 'near']],
        [[0, v, 'far', 4], [1, s, 1], [2, b, 1], [3, s, 'near']],
        [[0, s, 'near'], [1, s, 1], [2, s, 'far']],
      ],
    },
    {
      // Its lid has blown, and is not finished yet.
      bpm: 130,
      hits: 28,
      gap: 2,
      opening: [[0, w, 'near'], [1, w, 1], [2, w, 'far'], [3, s, 'near'], [4, s, 'near']],
      patterns: [
        [[0, w, 'near'], [1, w, 1], [2, w, 'far'], [3, s, 'near'], [4, s, 'near']],
        [[0, v, 'near', 6], [1, w, 'far'], [2, w, 1], [3, w, 'far'], [4, s, 1], [5, s, 1]],
        [[0, v, 'near', 5], [0, v, 'far', 5], [1, s, 1], [2, s, 1], [3, s, 1]],
        [[0, v, 1, 4], [1, s, 'near'], [2, s, 'near'], [3, s, 'near']],
        [[0, v, 'far', 5], [1, b, 1], [2, s, 1], [3, b, 'near'], [4, s, 'near']],
      ],
    },
  ],
}

// Where is easy: the lamps stay lit. When is only in the rhythm, because a thing
// is in the air for less time than it takes most people to see it.
const FIREBELL: Stage = {
  id: 'firebell',
  place: 'the fire door',
  bar: 4,
  easy: [8, 14, 19],
  phases: [
    {
      // On the beat, to begin with.
      bpm: 104,
      hits: 14,
      gap: 1,
      call: { echo: true, every: 1, rest: 0, flight: 0.75, stay: true },
      opening: [[0, s, 'a'], [1, s, 'a'], [3, s, 'a']],
      patterns: [
        [[0, s, 'a'], [1, s, 'a'], [3, s, 'a']],
        [[0, s, 'a'], [2, s, 'b'], [3, s, 'b']],
        [[0, b, 'a'], [1, s, 'b'], [3, s, 'b']],
        [[0, b, 'a'], [2, s, 'b'], [3, s, 'b']],
        [[0, s, 'a'], [2, b, 'a']],
      ],
    },
    {
      // Then off it.
      bpm: 120,
      hits: 25,
      gap: 1,
      call: { echo: true, every: 1, rest: 0, flight: 0.6, stay: true },
      opening: [[0, s, 'a'], [0.5, s, 'a'], [2, s, 'a']],
      patterns: [
        [[0, s, 'a'], [0.5, s, 'a'], [2, s, 'a']],
        [[0, s, 'a'], [1.5, s, 'b'], [3, s, 'b']],
        [[0, b, 'a'], [1.5, s, 'b'], [2.5, s, 'b']],
        [[0, s, 'a'], [1.5, b, 'a'], [3, s, 'b']],
        [[0, b, 'a'], [1.5, s, 'b'], [2, s, 'b'], [3, b, 'b']],
      ],
    },
    {
      bpm: 126,
      hits: 34,
      gap: 1,
      call: { echo: true, every: 1, rest: 0, flight: 0.6, stay: true },
      opening: [[0, S, 'you'], [2, s, 'you'], [3, s, 'you']],
      patterns: [
        [[0, S, 'you'], [2, s, 'you'], [3, s, 'you']],
        [[0, s, 'a'], [0.5, s, 'a'], [1.5, s, 'a'], [3, s, 'a']],
        [[0, b, 'a'], [1.5, s, 'b'], [2, s, 'b'], [3, s, 'b']],
        [[0, b, 'a'], [1, s, 'b'], [1.5, s, 'b'], [3, b, 'b']],
        [[0, s, 'a'], [1.5, b, 'a'], [2.5, s, 'b'], [3, s, 'b']],
      ],
    },
  ],
}

/** In the order they are played. The next opens once this one's last round is reached. */
export const STAGES: readonly Stage[] = [TRUNK, LIFT, CHANDELIER, BILL, LAUNDRY, SWITCHBOARD, BOILER, FIREBELL]
/** They are on two floors, four to each, and the title has one of those at a time. */
export const A_FLOOR = 4
export const FLOORS = ['upstairs', 'downstairs'] as const
export const floorOf = (i: number): number => Math.floor(i / A_FLOOR)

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
      const { call, line, cords } = p
      const about = [
        call && (call.echo ? `, clanged and ${call.flight} in the air` : `, called ${call.every} apart and ${call.flight} in the air`),
        line && `, marked ${line.mark} ahead`,
        cords && `, plugged in ${cords.plug} ahead, moved ${cords.swap} and sent ${cords.flight}`,
      ]
      return `${p.hits} hits at ${p.bpm}, ${p.gap} apart${about.map((x) => x ?? '').join('')}`
    })
    .join('; ')
}
