// Ding!'s fights, played without a page.
//
//   npx tsx ding/rules_test.ts        every stage, on Easy and on Hard
//   npx tsx ding/rules_test.ts 2/16   the second of sixteen shares, as qa/units/run.mjs runs them
//
// The question is whether a fight is fair, so it is played rather than
// searched: a perfect player must never be hurt, a decent one must usually
// win in a minute or two, and one who ignores the rule must lose.
import { createHash } from 'node:crypto'
import { player as expert } from '../qa/ding-player.mjs'
import { createFight, HEARTS, RING_EARLY, type Fight, type Thing } from './rules'
import { BACK_BEATS, LEVELS, SPOT_BEATS, STAGES, stageOf, type Level, type StageId } from './stages'

let failed = 0
function check(name: string, pass: boolean, note = '') {
  if (!pass) failed++
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ` — ${note}` : ''}`)
}

type Act = (f: Fight) => void
/** A player is dealt afresh for each fight, from the fight's own seed. */
type Player = (seed: number) => Act

function dice(seed: number): () => number {
  let a = seed * 7919 + 13
  return () => {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0
    return a / 4294967296
  }
}
/** A bell curve, for how far off the beat a hand is. */
const bell = (r: () => number) => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r())

const { stand } = expert() as { stand(f: Fight, seen: Thing[]): number }

interface Hands {
  /** How long a thing is in sight before it is acted on. */
  slow?: number
  /** How far off the beat a ring falls, and how far ahead of it they aim. */
  spread?: number
  early?: number
  /** How often a thing is simply not noticed, and how often a call is forgotten. */
  slips?: number
  forgets?: number
  /** They take a thing that is rung back to be gone for good. */
  trusts?: boolean
  /** They never see a cord moved, never listen to a rhythm, or never notice steam before it is up. */
  fixed?: boolean
  deaf?: boolean
  steamed?: boolean
}
function reader({ slow = 0, spread = 0, early = 0, slips = 0, forgets = 0, trusts = false, fixed = false, deaf = false, steamed = false }: Hands = {}): Player {
  return (seed) => {
    const r = dice(seed)
    const plan = new Map<number, { off: number; slip: boolean; forgot: boolean; rang?: boolean }>()
    const mind = (t: Thing) => {
      let m = plan.get(t.id)
      if (!m) {
        m = { off: bell(r) * spread - early, slip: r() < slips, forgot: false }
        // Asked only of what is called, so the trunk's players are the ones it was tuned with.
        if (t.called !== undefined) m.forgot = r() < forgets
        plan.set(t.id, m)
      }
      return m
    }
    /** When it is known about: from its lamp, or from its mark if that was forgotten. */
    const knownAt = (t: Thing) =>
      steamed && t.kind === 'steam' ? t.land : (t.called === undefined || deaf || (mind(t).forgot && (t.kept ?? 0) < t.land) ? t.warn : t.called) + slow
    /** Where they take it to be going: a cord that has been moved is noticed as late as anything else. */
    const asSeen = (f: Fight) => (t: Thing): Thing => (t.first !== undefined && (fixed || f.time < (t.swap ?? 0) + slow) ? { ...t, lane: t.first } : t)
    return (f) => {
      const seen = f.things
        .filter((t) => t.state === 'coming' && t.lane >= 0 && f.time <= t.land + (t.kind === 'small' ? f.stage.late : 0.05) && f.time >= knownAt(t) && !mind(t).slip && !(trusts && t.was))
        .map(asSeen(f))
        .sort((x, y) => x.land - y.land)
      const to = stand(f, seen)
      if (to !== f.goal) f.press(to)
      const t = seen.find((x) => x.kind === 'small' && x.lane === f.goal)
      if (t && !mind(t).rang && f.time >= t.land + mind(t).off) {
        mind(t).rang = true
        f.ringBell()
      }
    }
  }
}
const idle: Player = () => () => {}
const masher: Player = () => (f) => f.ringBell()
const dodger: Player = () => (f) => {
  const seen = f.things.filter((t) => t.state === 'coming' && t.lane >= 0 && t.kind !== 'small' && f.time >= (t.called ?? t.warn) && f.time <= t.land + 0.05)
  const to = stand(f, seen.sort((x, y) => x.land - y.land))
  if (to !== f.goal) f.press(to)
}
// Hops well and rings without looking, which is the lazy way to win if any is.
const mashingDodger: Player = (seed) => {
  const go = dodger(seed)
  return (f) => {
    go(f)
    f.ringBell()
  }
}
// Never moves, and rings well at whatever comes to it.
const stander: Player = (seed) => {
  const act = reader()(seed)
  return (f) => {
    const { press } = f
    f.press = () => {}
    act(f)
    f.press = press
  }
}

function play(player: Player, stage: StageId, level: Level, seed: number, fps = 60, limit = 400): Fight {
  const f = createFight({ seed, stage, level })
  const act = player(seed)
  while (f.state !== 'won' && f.state !== 'lost' && f.time < limit) {
    act(f)
    f.step(1 / fps)
    f.events.length = 0
  }
  return f
}
function many(player: Player, stage: StageId, level: Level, n = 150, fps = 60) {
  const runs = Array.from({ length: n }, (_, i) => play(player, stage, level, i + 1, fps))
  const won = runs.filter((f) => f.state === 'won')
  const mean = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / Math.max(1, xs.length)
  return {
    runs,
    won: won.length / n,
    time: mean(won.map((f) => f.time)),
    hearts: mean(won.map((f) => f.hearts)),
    phase: mean(runs.map((f) => f.phase + 1)),
    // The next stage opens to whoever has seen this one's last round.
    last: runs.filter((f) => f.phase === f.stage.phases.length - 1).length / n,
  }
}
const pct = (x: number) => `${Math.round(x * 100)}%`
const line = (m: ReturnType<typeof many>) => `won ${pct(m.won)}, ${m.time.toFixed(0)} s, ${m.hearts.toFixed(1)} hearts, ${pct(m.last)} saw the last round`

const DECENT: Hands = { slow: 0.3, spread: 0.07, early: 0.05, slips: 0.02, forgets: 0.06 }
const BEGINNER: Hands = { slow: 0.55, spread: 0.12, early: 0.08, slips: 0.07, forgets: 0.2 }

// Dealt out like cards, so however many shares it is split into, every fight is
// in one of them. It was a share to a stage once, and a fourth stage was in none.
const FIGHTS = LEVELS.flatMap((level) => STAGES.map(({ id }) => ({ id, level })))
const [share, shares] = (process.argv[2] ?? '1/1').split('/').map(Number)
const mine = FIGHTS.filter((_, i) => i % shares === share - 1)
/** What is only one stage's is asked of the fight as it was first made. */
const asked = (id: StageId) => mine.some((x) => x.id === id && x.level === 'hard')

for (const { id, level } of mine) {
  const { phases } = stageOf(id, level)
  console.log(`\n${id}, ${level}`)
  for (const fps of [240, 60, 20]) {
    const m = many(reader(), id, level, fps === 60 ? 100 : 20, fps)
    check(`a perfect player is never hurt at ${fps} frames a second`, m.runs.every((f) => f.state === 'won' && f.hearts === HEARTS), line(m))
  }
  const decent = many(reader(DECENT), id, level)
  const beginner = many(reader(BEGINNER), id, level)
  check('a won fight is a minute or two', decent.time > 50 && decent.time < 120, `${decent.time.toFixed(0)} s`)
  if (level === 'easy') {
    check('a decent player nearly always wins', decent.won >= 0.95, line(decent))
    check('a beginner wins more than not, and nearly always sees the last round', beginner.won >= 0.6 && beginner.last >= 0.85, line(beginner))
    check('and is not simply let through', beginner.won < 0.98 && beginner.hearts < 2.8, `${beginner.hearts.toFixed(1)} hearts`)
  } else {
    check('a decent player usually wins', decent.won >= 0.7, line(decent))
    check('and not usually without a scratch', decent.hearts < 2.8, `${decent.hearts.toFixed(1)} hearts`)
    check('a beginner gets to the last round, often enough to open the next stage', beginner.last >= 0.2, line(beginner))
    check('and does not simply win', beginner.won < 0.45, pct(beginner.won))
  }
  for (const [name, player] of Object.entries({ idle, masher, dodger, mashingDodger, stander })) {
    const m = many(player, id, level, 60)
    check(`${name} does not win`, m.won < 0.05, line(m))
  }
  // Or a fight could stop getting anywhere.
  for (const [i, p] of phases.entries()) {
    check(`round ${i + 1}: every pattern has something to ring`, [p.opening, ...p.patterns].every((q) => q.some(([, k]) => k === 'small')))
  }
}

console.log('\nand what is only one stage\'s')

/** Every thing a stage deals, over a few fights played well, as it is first dealt. */
function dealt(stage: StageId): { t: Thing; round: number }[] {
  const all: { t: Thing; round: number }[] = []
  for (let seed = 1; seed <= 12; seed++) {
    const f = createFight({ seed, stage, level: 'hard' })
    const act = reader()(seed)
    const met = new Set<number>()
    while (f.state !== 'won' && f.state !== 'lost') {
      act(f)
      f.step(1 / 60)
      f.events.length = 0
      for (const t of f.things) if (!met.has(t.id)) all.push((met.add(t.id), { t, round: f.phase }))
    }
  }
  return all
}
if (asked('lift')) {
  // The lift's lamps have to be worth looking at. The same hands, never looking.
  const looks = many(reader(DECENT), 'lift', 'hard')
  const never = many(reader({ ...DECENT, forgets: 1 }), 'lift', 'hard')
  check('a player who never looks at the lamps does a good deal worse', never.won < looks.won - 0.2, `${pct(looks.won)} against ${pct(never.won)}`)

  const called = dealt('lift').filter(({ t }) => t.called !== undefined)
  const inOrder = called.every(({ t }, i) => {
    const before = called[i - 1]?.t
    return !before || t.id < before.id || (t.called! > before.called! && t.land > before.land)
  })
  check('things land in the order they are called', called.length > 200 && inOrder, `${called.length} called`)
  check('and never before the whole call is over', called.every(({ t }) => t.land - t.called! > 0.9), `${Math.min(...called.map(({ t }) => t.land - t.called!)).toFixed(2)} s from lamp to landing, at the least`)
  check('in the first round a lamp stays lit until its thing has landed', called.filter((x) => x.round === 0).every(({ t }) => t.kept === t.land))
  check('and after it the lamps go out first', called.filter((x) => x.round > 0).every(({ t }) => t.kept! < t.thrown))
}

if (asked('chandelier')) {
  const { bar } = STAGES[2]
  const f = createFight({ stage: 'chandelier', seed: 5, level: 'hard' })
  const act = reader()(5)
  let off = 0
  let sweeps = 0
  const met = new Set<number>()
  while (f.state !== 'won') {
    act(f)
    f.step(1 / 60)
    f.events.length = 0
    let first = true
    for (const t of f.things) {
      if (met.has(t.id)) continue
      met.add(t.id)
      if (t.kind === 'sweep') sweeps++
      // Patterns are dealt whole, and each begins on the first beat of a bar.
      if (first && Math.abs(f.beatAt(t.land) / bar - Math.round(f.beatAt(t.land) / bar)) > 1e-6) off++
      first = false
    }
  }
  check('the chandelier begins every pattern on the first beat of a waltz bar', off === 0 && sweeps > 10, `${sweeps} dips, ${off} patterns off the bar`)
}

if (asked('laundry')) {
  // On the line nothing may be on top of anything else, or it cannot be read.
  let nearest = Infinity
  let rode = 0
  let seen = Infinity
  for (const level of LEVELS) {
    for (let seed = 1; seed <= 30; seed++) {
      const f = createFight({ seed, stage: 'laundry', level })
      const act = reader()(seed)
      const met = new Set<number>()
      while (f.state !== 'won') {
        act(f)
        f.step(1 / 30)
        f.events.length = 0
        const on = f.things.filter((t) => t.drop !== undefined && t.told && t.state === 'coming' && f.time < t.drop)
        for (const t of on) if (!met.has(t.id)) [rode, seen] = [rode + 1, Math.min(seen, met.add(t.id) && t.land - t.thrown)]
        const { way } = f.stage.phases[f.phase].line!
        const at = on.map((t) => t.lane - way * ((t.drop! - f.time) * f.stage.phases[f.phase].bpm) / 60 / SPOT_BEATS).sort((x, y) => x - y)
        for (let i = 1; i < at.length; i++) nearest = Math.min(nearest, at[i] - at[i - 1])
      }
    }
  }
  check('nothing on the line is on top of anything else', rode > 1000 && nearest > 0.4, `${nearest.toFixed(2)} of the way between two spots at the nearest, of ${rode}`)
  check('and all of it is in sight well before it lands', seen > 1.2, `${seen.toFixed(2)} s at the least`)
}

if (asked('switchboard')) {
  // The cords have to be worth watching to the end. The same hands, going by the first plug.
  const watches = many(reader(DECENT), 'switchboard', 'hard')
  const fixed = many(reader({ ...DECENT, fixed: true }), 'switchboard', 'hard')
  check('a player who goes by where a cord was first does a good deal worse', fixed.won < watches.won - 0.3, `${pct(watches.won)} against ${pct(fixed.won)}`)
  const all = dealt('switchboard')
  const moved = all.filter(({ t }) => t.swap !== undefined)
  check('a good many cords are moved, and a good many are not', moved.length > all.length * 0.25 && moved.length < all.length * 0.75, `${moved.length} of ${all.length}`)
  check('always to another spot', moved.every(({ t }) => t.to !== t.first))
  const late = Math.min(...moved.map(({ t }) => t.land - t.swap!))
  check('and never too late to see and to answer', late > 0.9 && moved.every(({ t }) => t.swap! < t.thrown), `${late.toFixed(2)} s at the least`)
}

if (asked('boiler')) {
  // And steam has to be worth the warning. The same hands, seeing it when it is up.
  const warned = many(reader(DECENT), 'boiler', 'hard')
  const steamed = many(reader({ ...DECENT, steamed: true }), 'boiler', 'hard')
  check('a player who does not look for steam does a good deal worse', steamed.won < warned.won - 0.2, `${pct(warned.won)} against ${pct(steamed.won)}`)
  // Wherever the bell is, there is a way out from under what is about to land.
  let boxed = 0
  let looked = 0
  for (const level of LEVELS) {
    for (let seed = 1; seed <= 30; seed++) {
      const f = createFight({ seed, stage: 'boiler', level })
      const act = reader()(seed)
      while (f.state !== 'won') {
        act(f)
        f.step(1 / 60)
        const falls = f.events.flatMap((e) => (e.type === 'thud' ? [e.thing] : []))
        f.events.length = 0
        for (const { land } of falls) {
          looked++
          const under = f.things.filter((t) => t.kind !== 'small' && Math.abs(t.land - land) < 0.01).map((t) => t.lane)
          const shut = (lane: number) => f.things.some((t) => t.kind === 'steam' && t.lane === lane && t.land < land - 0.01 && t.leave > land - 0.3)
          const out = under.every((from) => shut(from) || [0, 1, 2].some((to) => !under.includes(to) && !shut(to) && (Math.abs(to - from) === 1 || !shut(1))))
          if (!out) boxed++
        }
      }
    }
  }
  check('nobody is boxed in by steam under something big', looked > 1000 && boxed === 0, `${boxed} of ${looked}`)
}

if (asked('firebell')) {
  // The rhythm has to be worth listening to. The same hands, going by eye.
  const hears = many(reader(DECENT), 'firebell', 'hard')
  const deaf = many(reader({ ...DECENT, deaf: true }), 'firebell', 'hard')
  check('a player who never listens does a good deal worse', deaf.won < hears.won - 0.3, `${pct(hears.won)} against ${pct(deaf.won)}`)
  const { phases, bar } = stageOf('firebell', 'hard')
  const called = dealt('firebell').filter(({ t }) => t.called !== undefined)
  const late = called.map(({ t, round }) => ((t.land - t.called!) * phases[round].bpm) / 60)
  check('everything lands a bar after its clang, to the beat', called.length > 200 && late.every((x) => Math.abs(x - bar) < 1e-6), `${called.length} of them`)
}

if (asked('bill')) {
  // Interest has to be worth looking out for. The same hands, never expecting it.
  const watches = many(reader(DECENT), 'bill', 'hard')
  const trusting = many(reader({ ...DECENT, trusts: true }), 'bill', 'hard')
  check('a player who does not look for what comes back does a good deal worse', trusting.won < watches.won - 0.3, `${pct(watches.won)} against ${pct(trusting.won)}`)

  // By a clumsy player as well as a good one, or nothing would be missed.
  let sent = 0
  let grown = 0
  let kept = 0
  let early = 0
  let offBeat = 0
  let least = Infinity
  const others = new Set<string>()
  for (const hands of [{}, BEGINNER]) {
    for (let seed = 1; seed <= 30; seed++) {
      const f = createFight({ seed, stage: 'bill', level: 'hard' })
      const act = reader(hands)(seed)
      const met = new Set<Thing>()
      while (f.state !== 'won' && f.state !== 'lost') {
        act(f)
        f.step(1 / 60)
        f.events.length = 0
        const inAir = f.things.filter((t) => t.was && t.told && t.state === 'coming').length
        if (inAir > 1) others.add('two at once')
        for (const t of f.things) {
          if (!t.was || met.has(t)) continue
          if (!t.told) {
            // Nothing a player can see says that it is coming.
            if (t.state === 'coming' && t.was.hitAt === undefined && f.time >= t.warn) early++
            if (t.state === 'spent') met.add(t)
            continue
          }
          met.add(t)
          sent++
          if (t.kind === 'big') grown++
          if (t.was.hitAt === undefined) kept++
          if (Math.abs(f.beatAt(t.land) - f.beatAt(t.was.land) - BACK_BEATS) > 1e-6 || t.look !== t.was.look) offBeat++
          least = Math.min(least, t.land - t.warn)
        }
      }
    }
  }
  check('what is rung comes back two beats after it was', sent > 500 && offBeat === 0, `${sent} came back, ${grown} of them grown`)
  check('some of it big', grown > sent * 0.2 && grown < sent * 0.6)
  check('nothing comes back that was not rung, or shows before it has been', kept === 0 && early === 0, `${kept} and ${early}`)
  check('and there is time to see which it is', least > 0.45, `${least.toFixed(2)} s at the least`)
  check('two are in the air at once by the end', others.has('two at once'))
}

// The trunk is the fight that was here before the others, and a best set
// against it still stands. These are its events, digested by the code as it
// was then, for a player who is not one of those above.
const TRUNK_AS_IT_WAS = [
  'lost 63.77 0 183 4bab89d59a3062c0',
  'lost 68.22 0 210 4933a67ec9ab4e7b',
  'lost 61.48 0 169 2c18d80013ad54b0',
  'lost 61.23 0 177 7afdb85fb02e6165',
  'won 64.68 1 201 b2357ce73a4b846a',
  'won 68.25 1 208 d5406931906627c6',
  'lost 56.38 0 146 35c25dcdf7e42234',
  'lost 53.33 0 141 f31aa5c05e7cd034',
]
function digest(seed: number): string {
  const f = createFight({ seed, level: 'hard' })
  const h = createHash('sha256')
  let n = 0
  while (f.state !== 'won' && f.state !== 'lost' && f.time < 200) {
    const next = f.things.filter((t) => t.state === 'coming' && t.lane >= 0 && f.time >= t.warn).sort((a, b) => a.land - b.land)[0]
    if (next?.kind === 'small') {
      if (next.lane !== f.goal) f.press(next.lane)
      else if (f.time >= next.land - 0.02 && f.time < next.land) f.ringBell()
    } else if (next && next.lane === f.goal) f.move(f.goal === 2 ? -1 : 1)
    f.step(1 / 60)
    for (const e of f.events) {
      n++
      h.update(`${e.type} ${e.time.toFixed(4)} ${'thing' in e ? `${e.thing.id} ${e.thing.kind} ${e.thing.look} ${e.thing.lane} ${e.thing.land.toFixed(4)}` : ''};`)
    }
    f.events.length = 0
  }
  return `${f.state} ${f.time.toFixed(2)} ${f.hearts} ${n} ${h.digest('hex').slice(0, 16)}`
}
if (asked('trunk')) {
  const now = TRUNK_AS_IT_WAS.map((_, i) => digest(i + 1))
  check('the trunk fights as it always has', now.join() === TRUNK_AS_IT_WAS.join(), `${now.filter((x, i) => x === TRUNK_AS_IT_WAS[i]).length} of ${now.length} fights the same`)

  // A ring is judged by when it was pressed: the same early press must fail just
  // outside the window and meet just inside it.
  for (const [early, meets] of [[RING_EARLY - 0.02, true], [RING_EARLY + 0.03, false]] as const) {
    const f = createFight({ seed: 3, level: 'hard' })
    let pressed = false
    while (f.rings === 0 && f.hearts === HEARTS && f.time < 30) {
      const t = f.things.find((x) => x.kind === 'small')
      if (t && t.lane !== f.goal) f.press(t.lane)
      if (t && !pressed && f.time >= t.land - early) {
        pressed = true
        f.ringBell()
      }
      f.step(1 / 240)
    }
    check(`a ring ${early.toFixed(2)} s early ${meets ? 'meets it' : 'does not'}`, (f.rings === 1) === meets)
  }
}

console.log(failed ? '\nFAILURES ABOVE' : '\nall passed')
process.exit(failed ? 1 : 0)
