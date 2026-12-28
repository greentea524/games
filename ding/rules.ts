// Ding!: the rules of a fight, and nothing else.
//
// No drawing, no sound, no clock of its own: `step(dt)` moves it on, `events`
// says what happened, and `rules_test.ts` plays it without a page. What each
// boss does is a table in `stages.ts`; this is what every fight has in common.
//
// The one rule: small things are rung back at the boss, big things are hopped
// away from. Everything lands on a beat, and the beat is worked out from the
// same clock the band plays to.
import { BACK_BEATS, DEFAULT_LEVEL, stageOf, type Bout, type Kind, type Level, type Pattern, type Phase, type StageId } from './stages'

export const LANES = 3
export const HEARTS = 3

/** Seconds a hop takes, and how far into it the bell counts as having moved. */
export const HOP = 0.16
const HOP_COUNTS = 0.05

/** A ring meets a small thing landing up to this much after it. How late one can be is the level's. */
export const RING_EARLY = 0.3
/** Within this of the beat it is a perfect ring, and hits twice as hard. */
export const PERFECT = 0.075
/** A ring that meets nothing leaves the bell dizzy, or mashing would win. */
export const DIZZY = 0.66
const RING_BUFFER = 0.12

const BIG_LATE = 0.05
/** From being rung back to hitting the boss. */
export const RETURN = 0.3

const INTRO_BEATS = 8
const CHANGE_BEATS = 8
const WARN_BEATS = 3
const FLIGHT_BEATS = 2
const SWEEP_BEATS = 1

/** Something the boss has thrown, or the boss itself on a slam or a sweep. */
export interface Thing {
  id: number
  kind: Kind
  /** Which of the three drawings of its kind it is. */
  look: number
  /** The spot it lands on, or -1 until it is thrown at the bell. */
  lane: number
  // All of these are times on the fight's clock.
  /** When its lamp lights, and when that goes out, if it is called at all. */
  called?: number
  kept?: number
  /** Which of its call it is, from 1. */
  turn?: number
  /**
   * The thing this was, before it was rung and the boss sent it back. Until it
   * has, nobody can know of this one, and `warn` and `thrown` are never.
   */
  was?: Thing
  /** When its mark shows on the floor. */
  warn: number
  thrown: number
  land: number
  leave: number
  back: number
  state: 'coming' | 'rung' | 'spent' | 'missed' | 'bonked' | 'landed'
  /** It has been thrown, and said so. */
  told: boolean
  said?: boolean
  thud?: boolean
  perfect?: boolean
  rungAt?: number
  hitAt?: number
  missedAt?: number
  gone?: number
}

type Happening =
  | { type: 'ring' | 'dizzy' | 'begin' | 'change' | 'won' | 'lost' }
  | { type: 'bump'; dir: number }
  | { type: 'hop' | 'shoved'; from: number; to: number }
  | { type: 'call' | 'throw' | 'rung' | 'thud' | 'hit' | 'hurt' | 'poof'; thing: Thing }
export type FightEvent = Happening & { time: number }

export interface Fight {
  stage: Bout
  time: number
  beat: number
  phase: number
  state: 'intro' | 'fight' | 'change' | 'won' | 'lost'
  /** When that state began. */
  since: number
  hearts: number
  hits: number
  /** Where the bell is, and where it has been told to go. */
  lane: number
  goal: number
  hop: { from: number; to: number; at: number } | null
  ring: { at: number; met: boolean } | null
  hurtAt: number
  things: Thing[]
  /** The slam the boss is out on, until it is home again. */
  slam: Thing | null
  events: FightEvent[]
  rings: number
  perfects: number
  timeOf(beat: number): number
  beatAt(time: number): number
  press(lane: number): void
  move(dir: number): void
  ringBell(): void
  step(dt: number): void
  dizzy(): boolean
  blocked(lane: number): boolean
}

/** After a slam the boss sits in the bell's way, then needs time to go home. */
const SLAM_SITS = 3.5
const SLAM_HOME = 1
const SLAM_LENGTH = 5

function dice(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The round it is in. */
export const roundOf = (f: Fight): Phase => f.stage.phases[f.phase]

export function createFight({ seed = 1, stage: id = 'trunk', level = DEFAULT_LEVEL }: { seed?: number; stage?: StageId; level?: Level } = {}): Fight {
  const stage = stageOf(id, level)
  const roll = dice(seed)
  let anchor = { time: 0, beat: 0 }
  let cursor = 0 // the beat the next pattern's first thing may land on
  let last = -1
  let opened = false
  let ids = 0
  let until = 0
  let buffered = -1
  let dizzyTold = true

  const f: Fight = {
    stage,
    time: 0,
    beat: 0,
    phase: 0,
    state: 'intro',
    since: 0,
    hearts: HEARTS,
    hits: stage.phases[0].hits,
    lane: 1,
    goal: 1,
    hop: null,
    ring: null,
    hurtAt: -9,
    things: [],
    slam: null,
    events: [],
    rings: 0,
    perfects: 0,
    timeOf,
    beatAt,
    press,
    move,
    ringBell,
    step,
    dizzy: () => !!f.ring && !f.ring.met && f.time > f.ring.at + RING_EARLY && f.time < f.ring.at + DIZZY,
    blocked,
  }
  until = timeOf(INTRO_BEATS)
  return f

  function timeOf(beat: number): number {
    return anchor.time + ((beat - anchor.beat) * 60) / roundOf(f).bpm
  }
  function beatAt(time: number): number {
    return anchor.beat + ((time - anchor.time) * roundOf(f).bpm) / 60
  }
  function tell(event: Happening) {
    f.events.push({ time: f.time, ...event })
  }
  function enter(state: Fight['state']) {
    f.state = state
    f.since = f.time
  }

  // ---- what the player does ----

  /** A tap on a spot: go there, or ring if that is where the bell is. */
  function press(lane: number) {
    if (lane === f.goal) ringBell()
    else aim(lane)
  }
  function move(dir: number) {
    aim(Math.max(0, Math.min(LANES - 1, f.goal + dir)))
  }
  function playing() {
    return f.state === 'intro' || f.state === 'fight' || f.state === 'change'
  }
  function aim(lane: number) {
    if (!playing()) return
    f.goal = lane
    if (!f.hop) setOff()
  }
  function blocked(lane: number): boolean {
    const at = f.slam
    return !!at && at.lane === lane && f.time >= at.land && f.time < at.leave
  }
  function setOff() {
    const from = f.lane
    if (f.goal === from) return
    const to = from + Math.sign(f.goal - from)
    if (blocked(to)) {
      f.goal = from
      tell({ type: 'bump', dir: to - from })
      return
    }
    f.hop = { from, to, at: f.time }
    tell({ type: 'hop', from, to })
  }
  function canRing() {
    return !f.ring || f.ring.met || f.time >= f.ring.at + DIZZY
  }
  function ringBell() {
    if (!playing()) return
    if (canRing()) {
      f.ring = { at: f.time, met: false }
      buffered = -1
      dizzyTold = false
      tell({ type: 'ring' })
    } else {
      buffered = f.time
    }
  }

  // ---- what happens ----

  function step(dt: number) {
    // Small steps, so a slow machine judges a ring as a fast one does.
    while (dt > 1e-9) {
      const d = Math.min(dt, 1 / 120)
      tick(d)
      dt -= d
    }
  }

  function tick(dt: number) {
    f.time += dt
    f.beat = beatAt(f.time)
    moveBell()
    if (buffered >= 0 && canRing()) {
      if (f.time - buffered <= RING_BUFFER) ringBell()
      buffered = -1
    }
    if (f.ring && !f.ring.met && !dizzyTold && f.time > f.ring.at + RING_EARLY) {
      dizzyTold = true
      tell({ type: 'dizzy' })
    }
    if ((f.state === 'intro' || f.state === 'change') && f.time >= until) {
      enter('fight')
      opened = false
      cursor = onBar(Math.ceil(f.beat) + WARN_BEATS)
      tell({ type: 'begin' })
    }
    if (f.state === 'fight') {
      deal()
      landings()
    }
    if (f.slam && f.time >= f.slam.back) f.slam = null
    f.things = f.things.filter((t) => t.gone === undefined || f.time < t.gone)
  }

  function moveBell() {
    if (!f.hop) return
    if (f.time >= f.hop.at + HOP_COUNTS) f.lane = f.hop.to
    if (f.time >= f.hop.at + HOP) {
      f.hop = null
      setOff()
    }
  }

  /** The first beat of the next bar, or this one if it is that. */
  function onBar(beat: number) {
    return Math.ceil(beat / stage.bar) * stage.bar
  }

  function deal() {
    const p = roundOf(f)
    while (cursor - f.beat <= WARN_BEATS + 0.5) {
      let pattern
      if (!opened) {
        pattern = p.opening
        opened = true
      } else {
        let i = Math.floor(roll() * p.patterns.length)
        if (i === last) i = (i + 1) % p.patterns.length
        last = i
        pattern = p.patterns[i]
      }
      lay(p, pattern)
    }
  }

  /** Puts one pattern down, from the beat at `cursor`. */
  function lay(p: Phase, pattern: Pattern) {
    const spots = [0, 1, 2]
    const a = roll() < 0.6 ? f.goal : Math.floor(roll() * LANES)
    spots.splice(a, 1)
    if (roll() < 0.5) spots.reverse()
    const near = pattern.some(([, , where]) => where === 'near') && roll() < 0.5 ? 2 : 0
    const named = { a, b: spots[0], c: spots[1], you: -1, near, far: 2 - near }

    // A slam is its own warning. Anything else in a round of calls is called.
    const call = pattern.some(([, kind]) => kind === 'slam') ? undefined : p.call
    const turns = [...new Set(pattern.map(([beat]) => beat))]
    const from = cursor
    if (call) cursor += turns.length * call.every + call.rest
    let end = 0
    const laid: { beat: number; t: Thing }[] = []
    for (const [beat, kind, where, again] of pattern) {
      const land = cursor + beat
      const air = kind === 'sweep' ? SWEEP_BEATS : (call?.flight ?? FLIGHT_BEATS)
      const flight = kind === 'small' && where === 'you' ? air - 0.2 : air
      const t: Thing = {
        id: ++ids,
        kind,
        look: ids % 3,
        lane: typeof where === 'number' ? where : named[where],
        warn: timeOf(land - WARN_BEATS),
        thrown: timeOf(land - flight),
        land: timeOf(land),
        leave: timeOf(land + SLAM_SITS),
        back: timeOf(land + SLAM_SITS + SLAM_HOME),
        state: 'coming',
        told: false,
      }
      if (call) {
        const nth = turns.indexOf(beat)
        const lit = from + nth * call.every
        t.turn = nth + 1
        t.called = timeOf(lit)
        t.kept = call.stay ? t.land : timeOf(lit + call.every * 0.9)
        t.warn = t.thrown
      }
      if (again) {
        t.was = laid.find((x) => x.beat === beat - BACK_BEATS && x.t.kind === 'small')?.t
        if (!t.was) throw new Error(`nothing is there to come back on beat ${beat}`)
        t.look = t.was.look
        t.warn = t.thrown = Infinity
      }
      laid.push({ beat, t })
      f.things.push(t)
      end = Math.max(end, beat, kind === 'slam' ? beat + SLAM_LENGTH : 0)
    }
    cursor = onBar(cursor + end + p.gap)
  }

  function landings() {
    for (const t of f.things) {
      if (f.state !== 'fight') return
      if (t.was && t.thrown === Infinity && t.was.state !== 'coming' && t.was.state !== 'rung') {
        // What it was got past the bell, and that is the end of it.
        t.state = 'spent'
        t.gone = f.time
      }
      if (t.called !== undefined && !t.said && f.time >= t.called) {
        t.said = true
        tell({ type: 'call', thing: t })
      }
      if (!t.told && f.time >= t.thrown) {
        t.told = true
        if (t.lane < 0) t.lane = f.lane
        if (t.kind === 'slam') f.slam = t
        tell({ type: 'throw', thing: t })
      }
      if (t.state === 'rung' && f.time >= (t.hitAt ?? 0)) {
        t.state = 'spent'
        t.gone = f.time
        hitBoss(t)
      }
      if (t.state !== 'coming' || f.time < t.land) continue
      if (t.kind === 'small') small(t)
      else if (f.time >= t.land + BIG_LATE) big(t)
      else if (!t.thud) {
        t.thud = true
        tell({ type: 'thud', thing: t })
      }
    }
  }

  function small(t: Thing) {
    const here = f.lane === t.lane
    const r = f.ring
    if (here && r && r.at >= t.land - RING_EARLY && r.at <= t.land + stage.late) {
      r.met = true
      t.state = 'rung'
      t.rungAt = f.time
      t.hitAt = f.time + RETURN
      t.perfect = Math.abs(r.at - t.land) <= PERFECT
      f.rings++
      if (t.perfect) f.perfects++
      tell({ type: 'rung', thing: t })
      return
    }
    if (f.time < t.land + stage.late) return
    t.state = 'missed'
    t.missedAt = f.time
    t.gone = f.time + 0.8
    if (here && hurt(t)) t.state = 'bonked'
  }

  function big(t: Thing) {
    t.state = 'landed'
    t.gone = t.kind === 'slam' ? t.back : f.time + 0.9
    if (f.lane !== t.lane) return
    hurt(t)
    if (t.kind === 'slam') {
      // The boss is sitting where the bell was.
      const to = t.lane === 1 ? (roll() < 0.5 ? 0 : 2) : 1
      f.lane = f.goal = to
      f.hop = null
      tell({ type: 'shoved', from: t.lane, to })
    }
  }

  function hurt(t: Thing): boolean {
    if (f.time < f.hurtAt + stage.safe) return false
    f.hearts--
    f.hurtAt = f.time
    f.ring = null
    tell({ type: 'hurt', thing: t })
    if (f.hearts <= 0) {
      enter('lost')
      tell({ type: 'lost' })
    }
    return true
  }

  function hitBoss(t: Thing) {
    f.hits = Math.max(0, f.hits - (t.perfect ? 2 : 1))
    tell({ type: 'hit', thing: t })
    if (f.hits > 0) {
      const again = f.things.find((o) => o.was === t)
      if (again) again.warn = again.thrown = f.time
      return
    }
    for (const o of f.things) {
      if (o.state === 'coming' && f.time >= o.thrown && o.kind !== 'slam' && o.kind !== 'sweep') tell({ type: 'poof', thing: o })
    }
    f.things = []
    f.slam = null
    if (f.phase === stage.phases.length - 1) {
      enter('won')
      tell({ type: 'won' })
      return
    }
    // The tempo changes here, so the count of beats carries on from here.
    anchor = { time: f.time, beat: f.beat }
    f.phase++
    f.hits = roundOf(f).hits
    // A breather is worth a heart, or one bad half minute decides the fight.
    f.hearts = Math.min(HEARTS, f.hearts + stage.mends)
    enter('change')
    until = timeOf(Math.ceil(f.beat) + CHANGE_BEATS)
    tell({ type: 'change' })
  }
}
