// Deck Runner's ten stages (#251), played rather than searched.
//
//   npx tsx tube-runner/stages_test.ts
//
// A stage is a table of what to ask for, and a table can be wrong in ways that
// reading it does not show: a pair too close to answer, coins nobody can
// reach, a stage 6 no harder than stage 1. So a pilot plays every one through
// `createCourse` and `stepPlayer`, a frame at a time, and crashes on the same
// collision tests the game uses.
//
// The pilot reads one demand at a time. It goes home to the middle when a
// demand is behind it, and answers the next one `REACTION` later, which is the
// turn-around DESIGN.md keeps out of every bound. The late pilot is the same
// one half a second slower at both. Neither looks further ahead than the
// demand after the one it is answering, so what defeats the late one is the
// road's spacing and not a choice the pilot was written to get wrong.
import { createHash } from 'node:crypto'
import { LIVES } from './constants'
import {
  AIR_TIME,
  ALT,
  BEAT,
  BEND_GATE_LENGTH,
  COIN_LANE,
  COIN_LEAD,
  LANE_WIDTH,
  OPENING,
  REACTION,
  SLIDE_DUCK,
  SLIDE_TIME,
  SPEED_CAP,
  coinsCrossed,
  createCourse,
  createPlayer,
  hitsObstacle,
  requestLane,
  runsBetween,
  speedAt,
  stepPlayer,
  timeToDistance,
  type Course,
  type Lane,
  type Obstacle,
  type ObstacleKind,
  type Track,
} from './course'
import { CRASH_STOP_TIME, relaunchShare } from './pace'
import {
  STAGES,
  STAGE_LENGTH,
  CLEAR_POINTS,
  COIN_POINTS,
  LIFE_POINTS,
  MOST_WORTH,
  STAR_COIN_SHARE,
  STREAK_STEPS,
  breakStreak,
  campaignScore,
  coinWorth,
  createStreak,
  isFinished,
  runStreak,
  stageCoinTotal,
  stageCourse,
  stageScore,
  stageStars,
  stageTrack,
  zoneOn,
  type Stage,
  type StageRun,
} from './stages'
import { ZONES, ZONE_LENGTH, zoneIndexAt, zoneTransitionAt } from './zones'

let ok = true
const check = (name: string, pass: boolean, note = '') => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ` — ${note}` : ''}`)
}

// ---------------------------------------------------------------- demands

type DemandKind = ObstacleKind | 'gate' | 'fork'

interface Demand {
  kind: DemandKind
  /** The point the spacing rule is measured between, as `bend_test.ts` does. */
  s: number
  start: number
  end: number
  /** The lanes that answer it. A hurdle, arch or pit takes a verb instead. */
  lanes: readonly Lane[]
}

const EVERY_LANE: readonly Lane[] = [-1, 0, 1]
/** Half an obstacle's span in `s`; `course.ts` keeps its own copy private. */
const OBSTACLE_REACH = 0.8

/** Every demand of a course before `limit`, in the order a run meets them. */
function demandsOf(course: Course, limit = course.finish): Demand[] {
  const out: Demand[] = []
  for (let i = 0; i < course.obstacleCount; i++) {
    const { s, kind, lane } = course.obstacleAt(i)
    if (s >= limit) break
    const lanes = kind === 'barrel' ? EVERY_LANE.filter((l) => l !== lane) : EVERY_LANE
    out.push({ kind, s, start: s - OBSTACLE_REACH, end: s + OBSTACLE_REACH, lanes })
  }
  for (let i = 0; course.chunkFrom(i).start < limit; i++) {
    const ref = course.chunkFrom(i)
    const fork = course.forkAt(ref)
    const s = ref.start
    if (fork) out.push({ kind: 'fork', s, start: s, end: fork.exit, lanes: [fork.open] })
    else if (course.gateAt(ref)) {
      const lanes = EVERY_LANE.filter((l) => l !== ref.spec.outside)
      out.push({ kind: 'gate', s, start: s, end: s + BEND_GATE_LENGTH, lanes })
    }
  }
  return out.sort((a, b) => a.s - b.s)
}

/** Whether a runner who stands in the middle and does nothing survives it. */
const isFree = (d: Demand) =>
  (d.kind === 'gate' || d.kind === 'barrel' || d.kind === 'fork') && d.lanes.includes(0)

/** How many of a stage's demands cost the player something. */
const asks = (course: Course) => demandsOf(course).filter((d) => !isFree(d)).length

// --------------------------------------------------------------- the pilot

interface Played {
  cleared: boolean
  crashes: string[]
  livesLeft: number
  coins: number
  /** What the coins were worth, on the game's own streak. */
  coinPoints: number
  bestWorth: number
  seconds: number
}

/** How far off its centre a jump or a slide is begun, in seconds. */
const LEAD: Partial<Record<DemandKind, number>> = {
  hurdle: AIR_TIME / 2,
  pit: AIR_TIME / 2,
  arch: (SLIDE_DUCK + SLIDE_TIME) / 2,
}

/** Why the runner has crashed, by the game's own tests in the game's order. */
function hitAt(course: Course, player: ReturnType<typeof createPlayer>): string | null {
  for (let i = course.firstObstacleIndex(player.s, 6); i < course.obstacleCount; i++) {
    const obstacle = course.obstacleAt(i)
    if (obstacle.s > player.s + 6) break
    if (hitsObstacle(player, obstacle)) return obstacle.kind
  }
  if (course.hitsGate(player)) return 'gate'
  return course.hitsFork(player)
}

/**
 * Plays a course to its finish or to the last life.
 *
 * `late` is how much longer than `REACTION` the pilot takes. `lives` is the
 * game's three unless a check wants to count every crash there is. `trip` is a
 * demand the pilot is made to crash in, however well it answers it.
 */
function play(course: Course, dt: number, late = 0, lives = LIVES, trip = -1): Played {
  const demands = demandsOf(course)
  const crashes: string[] = []
  const taken = new Set<number>()
  let player = createPlayer()
  let time = 0
  /** When the last demand was behind the pilot, and which one is next. */
  let freeAt = 0
  let next = 0
  let launchAge = Infinity
  const streak = createStreak()
  let tripped = false
  const result = (cleared: boolean): Played => ({
    cleared,
    crashes,
    livesLeft: lives - crashes.length,
    coins: taken.size,
    coinPoints: streak.coinPoints,
    bestWorth: streak.bestWorth,
    seconds: time,
  })

  while (time < 600) {
    const demand = demands[next]
    const pace = speedAt(player.s) * relaunchShare(launchAge)
    let jump = false
    let slide = false
    let want: Lane = player.goal
    // Home is a habit, so only lateness delays it. An answer has to be read.
    if (time >= freeAt + late) want = 0
    if (demand && time >= freeAt + REACTION + late) {
      if (!demand.lanes.includes(want)) {
        // The nearest lane that answers it, and of two as near, the one that
        // also answers the demand after.
        const after = demands[next + 1]
        const cost = (lane: Lane) =>
          Math.abs(lane - player.goal) + (after && !after.lanes.includes(lane) ? 0.5 : 0)
        want = [...demand.lanes].sort((a, b) => cost(a) - cost(b))[0]
      }
      const lead = LEAD[demand.kind]
      // The frame whose centre is nearest the moment wanted.
      if (lead !== undefined && pace > 0 && (demand.s - player.s) / pace <= lead + dt / 2) {
        slide = demand.kind === 'arch'
        jump = !slide
      }
    }
    // One tap a frame, as a thumb does it.
    if (want !== player.goal) requestLane(player, want > player.goal ? 1 : -1)

    const before = player.s
    stepPlayer(player, pace, dt, jump && !player.airborne, slide)
    time += dt
    launchAge += dt
    const crossed = runsBetween(course, before, player.s).flatMap((run) =>
      coinsCrossed(run.coins, before, player.s, player.lane, taken),
    )
    for (const coin of crossed) taken.add(coin.s)
    runStreak(streak, course, before, player.s, crossed)
    if (isFinished(course, player.s)) return result(true)

    let hit = hitAt(course, player)
    if (!hit && !tripped && demands[trip] && player.s >= demands[trip].start) {
      tripped = true
      hit = `tripped at ${demands[trip].kind}`
    }
    if (hit) {
      breakStreak(streak)
      crashes.push(`${hit} at ${player.s.toFixed(0)}`)
      if (crashes.length >= lives) return result(false)
      // The game's own answer: skid, get up just past it in the same lane, and
      // build the pace back.
      const s = course.respawnAt(player.s + (pace * CRASH_STOP_TIME) / 3)
      const lane = player.lane
      player = { ...createPlayer(), s, x: lane * LANE_WIDTH, lane, goal: lane }
      launchAge = 0
      freeAt = time
      while (next < demands.length && demands[next].start < s) next++
    } else if (demand && player.s >= demand.end) {
      freeAt = time
      next++
    }
  }
  throw new Error('the pilot never reached the finish')
}

const RATES = [60, 20] as const
/** Enough lives to count every crash in a stage. */
const UNCOUNTED = 99
/** How much later than `REACTION` the late pilot is. */
const LATE = 0.5

const courses = STAGES.map(stageCourse)

if (process.argv.includes('--table')) {
  for (const [i, course] of courses.entries()) {
    const line = [`stage ${i + 1}`.padEnd(9), `asks ${asks(course)}`, `coins ${stageCoinTotal(course)}`]
    for (const rate of RATES) {
      const good = play(course, 1 / rate)
      const slow = play(course, 1 / rate, LATE, UNCOUNTED)
      line.push(
        `| ${rate}: ${good.crashes.length} crashes, ${good.coins} coins, ${good.seconds.toFixed(1)} s; late ${slow.crashes.length} (${slow.crashes.join(', ')})`,
      )
    }
    console.log(line.join(' '))
  }
  process.exit(0)
}

// -------------------------------------------------------------- the tables

console.log('the ten stages')

check(
  'ten stages: the five zones on the opening track, then on the alternate',
  STAGES.map((s) => `${s.number}${s.track[0]}${s.zone}`).join(' ') ===
    '1o0 2o1 3o2 4o3 5o4 6a0 7a1 8a2 9a3 10a4' && ZONES.length === 5,
  STAGES.map((s) => `${s.number} ${ZONES[s.zone].name}`).join(', '),
)
{
  // A slot or a fork past the finish is dropped without a word, so a table
  // that names one would read as harder than it plays.
  const lost = STAGES.flatMap((stage, i) => {
    const slots = stage.periods.flatMap((p) => p.slots).filter(Boolean).length
    const forks = stage.periods.flatMap((p) => p.forks).length
    const found = demandsOf(courses[i])
    const drawn = found.filter((d) => d.kind === 'fork').length
    return courses[i].obstacleCount === slots && drawn === forks
      ? []
      : [`stage ${stage.number}: ${courses[i].obstacleCount}/${slots} slots, ${drawn}/${forks} forks`]
  })
  check('every slot and fork a table names is on its course', lost.length === 0, lost.join('; '))
}
{
  const endless = createCourse(OPENING)
  const first = (course: Course) =>
    demandsOf(course, course.period)
      .map((d) => `${d.kind}${d.s.toFixed(1)}`)
      .join(' ')
  const tutorials = courses.filter((course) => first(course) === first(endless)).length
  check(
    'only stage 1 opens with the tutorial period, and it has no fork',
    first(courses[0]) === first(endless) &&
      tutorials === 1 &&
      demandsOf(courses[0]).every((d) => d.kind !== 'fork'),
    first(courses[0]),
  )
}
{
  /** Barrels that leave the bend after them already answered. */
  const unpaired = (course: Course) =>
    demandsOf(course).flatMap((d, i, list) => {
      const bend = list[i + 1]
      if (d.kind !== 'barrel' || !bend) return []
      const blocked = EVERY_LANE.find((lane) => !d.lanes.includes(lane))
      return blocked === (bend.kind === 'fork' ? bend.lanes[0] : 0) ? [] : [d.s.toFixed(0)]
    })
  const loose = courses.slice(5).flatMap((course, i) =>
    unpaired(course).map((s) => `stage ${i + 6}: ${s}`),
  )
  check(
    'from stage 6 a barrel blocks the lane its bend wants: the open branch, or the middle',
    loose.length === 0,
    loose.join('; '),
  )
  const early = courses.slice(0, 5).flatMap(unpaired).length
  check('control: the barrels before that go by turn', early > 0, `${early} not paired`)
}
check(
  'a stage is about 40 s',
  Math.abs(timeToDistance(STAGE_LENGTH) - 40) < 3,
  `${STAGE_LENGTH} u in ${timeToDistance(STAGE_LENGTH).toFixed(1)} s`,
)

// -------------------------------------------------------------- no stage

console.log('without a stage')

/**
 * The course as it was before it could take a stage, ten periods of it.
 *
 * Taken from the code on `main` before #251 touched it. A copy worked out
 * from today's `createCourse` would agree with itself whatever it became.
 */
const SHIPPED: Record<string, readonly [Track, string, string, string]> = {
  opening: [OPENING, 'e7606de82a82debd', 'd22d52a2831b75b3', 'fc3ceeb282dcdc31'],
  alternate: [ALT, 'a3c2fd8c6ae5ad55', '21f5ddf40b56cf98', '121d6cab75dcf95f'],
}

function fingerprints(course: Course): [string, string, string] {
  const r = (n: number) => Number(n.toFixed(6))
  const sha = (v: unknown) =>
    createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16)
  const obstacles = Array.from({ length: 40 }, (_, i) => {
    const o = course.obstacleAt(i)
    return [o.index, r(o.s), o.kind, o.lane]
  })
  const chunks = Array.from({ length: 10 * course.layout.length }, (_, i) => i)
  const coins = chunks.map((i) => {
    const run = course.coinRunAt(i)
    const { prev, next } = run
    const spans = [prev.start, prev.end, next.start, next.end].map(r)
    return [run.index, ...spans, run.nextKind, run.nextLane, run.coins.map((c) => [r(c.s), c.lane])]
  })
  const forks = chunks.map((i) => {
    const f = course.forkAt(course.chunkFrom(i))
    return f ? [i, r(f.entry), r(f.exit), r(f.wall), f.open, f.closed] : null
  })
  return [sha(obstacles), sha(coins), sha(forks)]
}

for (const [name, [track, ...shipped]] of Object.entries(SHIPPED)) {
  const now = fingerprints(createCourse(track))
  const moved = ['obstacles', 'coins', 'forks'].filter((_, i) => now[i] !== shipped[i])
  check(
    `${name}: ten periods of obstacles, coins and forks are what shipped`,
    moved.length === 0,
    moved.length ? `changed: ${moved.join(', ')}` : now.join(' '),
  )
}
check(
  'and it has no finish and no last obstacle',
  createCourse(OPENING).finish === Infinity && createCourse(OPENING).obstacleCount === Infinity,
)

// --------------------------------------------------------------- the beat

console.log('the beat')

/** Every pair of demands closer than `BEAT` at the cap, or too near an exit. */
function tooClose(course: Course): string[] {
  const list = demandsOf(course)
  return list.slice(1).flatMap((d, i) => {
    const before = list[i]
    // A fork is a demand for its whole bend, so the beat is from its exit.
    const from = before.kind === 'fork' ? before.end : before.s
    const gap = (d.s - from) / SPEED_CAP
    return gap >= BEAT ? [] : [`${before.kind} ${before.s.toFixed(1)} -> ${d.kind} ${gap.toFixed(2)} s`]
  })
}

{
  const close = courses.flatMap((course, i) => tooClose(course).map((note) => `stage ${i + 1}: ${note}`))
  const pairs = courses.reduce((n, course) => n + demandsOf(course).length - 1, 0)
  check(
    'every pair of demands in every stage is a beat apart at the cap',
    close.length === 0,
    close.join('; ') || `${pairs} pairs, ${BEAT} s each`,
  )
  const half = (BEAT / 2) * SPEED_CAP
  const squeezed = tooClose(
    createCourse({ layout: OPENING.layout, obstacleOffsets: [30 - half, 50, 86, 127] }, STAGES[0]),
  )
  check(
    'control: a stage with two demands half a beat apart is caught',
    squeezed.length > 0,
    squeezed[0] ?? 'nothing found',
  )
}

// ------------------------------------------------------------- the pilots

console.log('played')

/** Why a stage is not good enough for a player with no lateness, or ''. */
function pilotFails(course: Course): string {
  const total = stageCoinTotal(course)
  for (const rate of RATES) {
    const run = play(course, 1 / rate)
    if (run.crashes.length > 0) {
      return `${run.cleared ? 'crashed' : 'lost'} at ${rate} fps: ${run.crashes.join(', ')}`
    }
    if (run.coins < STAR_COIN_SHARE * total) return `${run.coins}/${total} coins at ${rate} fps`
    if (stageStars(run, total) !== 3) return `not three stars at ${rate} fps`
  }
  return ''
}

for (const [i, course] of courses.entries()) {
  const failed = pilotFails(course)
  const coins = RATES.map((rate) => play(course, 1 / rate).coins).join(' and ')
  check(
    `stage ${i + 1} can be cleared with no crash and three stars, at 60 and 20 fps`,
    failed === '',
    failed || `${coins} of ${stageCoinTotal(course)} coins`,
  )
}

/** The same stage with a barrel in all three lanes wherever it had anything. */
function sealed(course: Course): Course {
  const walls: Obstacle[] = []
  for (let i = 0; i < course.obstacleCount; i++) {
    for (const lane of EVERY_LANE) {
      walls.push({ index: walls.length, s: course.obstacleAt(i).s, kind: 'barrel', lane })
    }
  }
  return {
    ...course,
    obstacleCount: walls.length,
    obstacleAt: (index) => walls[index],
    firstObstacleIndex: (s, behind = 0) => {
      const at = walls.findIndex((wall) => wall.s >= s - behind)
      return at < 0 ? walls.length : at
    },
  }
}
{
  const runs = RATES.map((rate) => play(sealed(courses[0]), 1 / rate))
  check(
    'control: a sealed stage 1 defeats the pilot',
    runs.every((run) => !run.cleared && run.livesLeft === 0),
    runs.map((run) => run.crashes.join(', ')).join(' | '),
  )
}

// ----------------------------------------------------- later is harder

/** Why the second five stages do not ask more than the first five, or ''. */
function notHarder(list: readonly Course[]): string {
  const cost = list.map(asks)
  const drop = cost.findIndex((n, i) => i > 0 && n < cost[i - 1])
  if (drop > 0) return `stage ${drop + 1} asks ${cost[drop]}, stage ${drop} asked ${cost[drop - 1]}`
  if (Math.min(...cost.slice(5)) <= Math.max(...cost.slice(0, 5))) return `asks ${cost.join(' ')}`
  for (const rate of RATES) {
    const lost = list.map((course) => !play(course, 1 / rate, LATE).cleared)
    if (lost.slice(0, 5).some(Boolean)) return `a late pilot loses ${lost.indexOf(true) + 1} at ${rate} fps`
    if (!lost.slice(5).every(Boolean)) {
      return `a late pilot clears ${lost.indexOf(false, 5) + 1} at ${rate} fps`
    }
  }
  const coins = list.map(stageCoinTotal)
  if (Math.max(...coins.slice(5)) >= Math.min(...coins.slice(0, 5))) return `coins ${coins.join(' ')}`
  return ''
}

{
  const failed = notHarder(courses)
  check(
    `later stages ask more, and a pilot ${LATE} s late clears 1 to 5 and loses 6 to 10`,
    failed === '',
    failed || `asks ${courses.map(asks).join(' ')}; coins ${courses.map(stageCoinTotal).join(' ')}`,
  )
  const { periods, barrels, coinMax } = STAGES[0]
  const soft: Stage = { ...STAGES[5], periods, barrels, coinMax }
  const softened = courses.map((course, i) => (i === 5 ? stageCourse(soft) : course))
  check(
    "control: a stage 6 with stage 1's schedule is caught",
    notHarder(softened) !== '',
    notHarder(softened),
  )
  // The count alone would catch that one. The pilot has to as well, or it is
  // only decoration beside it.
  check(
    'control: and the late pilot clears it',
    RATES.every((rate) => play(stageCourse(soft), 1 / rate, LATE).cleared),
  )
}

// ------------------------------------------------------------- the finish

console.log('the finish')

/** The first thing that ends a run standing in any lane over a stretch. */
function killedIn(course: Course, from: number, to: number): string {
  for (const lane of EVERY_LANE) {
    for (let s = from; s < to; s += 0.1) {
      const player = { ...createPlayer(), s, x: lane * LANE_WIDTH, lane, goal: lane }
      const hit = hitAt(course, player)
      if (hit) return `${hit} at ${s.toFixed(1)} in lane ${lane}`
    }
  }
  return ''
}
{
  const far = STAGE_LENGTH + 2 * courses[0].period
  const killed = courses.map((course) => killedIn(course, STAGE_LENGTH, far)).find(Boolean) ?? ''
  check('nothing past the line can end a run, in any lane', killed === '', killed || `to ${far.toFixed(0)} u`)
  const endless = killedIn(createCourse(OPENING), STAGE_LENGTH, far)
  check('control: the endless course can, over the same stretch', endless !== '', endless)
}
{
  const bad = courses.flatMap((course, i) => {
    const list = demandsOf(course)
    const last = list[list.length - 1]
    // A crash on the last demand must not put the runner over the line: that
    // would clear the stage by failing it.
    const over = list.find((d) => course.respawnAt((d.start + d.end) / 2) >= course.finish)
    const straight = course.chunkAt(course.finish).spec.kind === 'straight'
    return straight && !over && last.end < course.finish
      ? []
      : [`stage ${i + 1}: ${straight ? '' : 'in a bend '}${over ? `${over.kind} ${over.s.toFixed(0)} respawns past it` : ''}`]
  })
  check('the line is on clear straight road, and no crash carries a runner over it', bad.length === 0, bad.join('; '))
}
check(
  'a run is finished at the line and not before, and never on the endless course',
  !isFinished(courses[0], STAGE_LENGTH - 0.01) &&
    isFinished(courses[0], STAGE_LENGTH) &&
    !isFinished(createCourse(OPENING), 1e9),
)
{
  let threw = false
  try {
    courses[0].obstacleAt(courses[0].obstacleCount)
  } catch {
    threw = true
  }
  check('asking for an obstacle past the last one is an error', threw, `${courses[0].obstacleCount} in stage 1`)
}
{
  const bad = courses.flatMap((course, i) => {
    const list = demandsOf(course)
    const chunks = course.chunkAt(course.finish).index
    return Array.from({ length: chunks + 2 }, (_, c) => course.coinRunAt(c).coins)
      .flat()
      .flatMap((coin) => {
        const inside = list.some((d) => coin.s >= d.start && coin.s <= d.end)
        const after = list.find((d) => d.start > coin.s)
        const lead = after ? timeToDistance(after.start) - timeToDistance(coin.s) : Infinity
        const good = !inside && lead >= COIN_LEAD - 1e-6 && coin.s < course.finish
        return good && coin.lane === COIN_LANE ? [] : [`stage ${i + 1}: ${coin.s.toFixed(1)}`]
      })
  })
  check('every coin is short of the line, clear of demands, with the lead they need', bad.length === 0, bad.join('; '))
}

{
  // The totals fall from stage to stage whether or not the cap is applied,
  // because more forks leave fewer windows. So the cap is read off the runs.
  const longest = (course: Course) =>
    Math.max(
      ...Array.from({ length: course.chunkAt(course.finish).index + 1 }, (_, i) =>
        course.coinRunAt(i).coins.length,
      ),
    )
  const got = courses.map(longest)
  check(
    "no run holds more coins than its stage allows, and some hold as many",
    got.every((n, i) => n === STAGES[i].coinMax),
    got.join(' '),
  )
}

// --------------------------------------------------------------- the zone

console.log('the zone')

check(
  'a stage is drawn in its own zone from its first metre past its finish',
  STAGES.every((stage) =>
    [0, 1, 250, ZONE_LENGTH - 1, STAGE_LENGTH, STAGE_LENGTH + 40].every((s) => {
      const place = zoneOn(stage, s)
      return place.index === stage.zone && place.blend === 0
    }),
  ),
)
check(
  'and without one the zones go by distance, as they did',
  [0, 485, 500, 1240, 2499].every((s) => {
    const place = zoneOn(null, s)
    return place.index === zoneIndexAt(s) && place.blend === zoneTransitionAt(s)
  }),
)

// --------------------------------------------------------------- the score

console.log('the score')

// Worked out by hand, against a stage of 40 coins: 32 of them is 80%.
// The coins are at x1 here; the streak has its own checks below.
const SCORED: readonly [string, number, number, boolean, number, number][] = [
  // what, coins, lives left, cleared, score, stars
  ['no crash and every coin', 40, 3, true, 1650, 3],
  ['no crash and just 80% of the coins', 32, 3, true, 1570, 3],
  ['no crash and one coin short of it', 31, 3, true, 1560, 2],
  ['one crash and every coin', 40, 2, true, 1400, 2],
  ['one crash and no coins', 0, 2, true, 1000, 2],
  ['two crashes and every coin', 40, 1, true, 1150, 1],
  ['not cleared, with every coin', 40, 0, false, 0, 0],
  ['given up with lives in hand', 25, 3, false, 0, 0],
]
for (const [what, coins, livesLeft, cleared, score, stars] of SCORED) {
  const run = { coins, coinPoints: 10 * coins, livesLeft, cleared }
  check(
    `${what}: ${score} and ${stars} star${stars === 1 ? '' : 's'}`,
    stageScore(run) === score && stageStars(run, 40) === stars,
    `${stageScore(run)}, ${stageStars(run, 40)}`,
  )
}
{
  const wrong = Array.from({ length: 40 }, (_, i) => 5 * (i + 1)).filter((total) => {
    const run = (coins: number) => stageStars({ coins, livesLeft: LIVES, cleared: true }, total)
    return run((total / 5) * 4) !== 3 || run((total / 5) * 4 - 1) !== 2
  })
  check('exactly 80% is enough whatever the total', wrong.length === 0, wrong.join(' ') || '5 to 200 coins')
}
check(
  "the campaign's score is each stage's best added up, and a stage unplayed adds nothing",
  campaignScore([1650, 1400, null, undefined, 1000]) === 4050 && campaignScore([]) === 0,
  `${campaignScore([1650, 1400, null, undefined, 1000])}`,
)

// -------------------------------------------------------------- the streak

console.log('the streak')

check(
  'a coin is worth x1, then x2 from 8 demands and x3 from 16',
  [0, 7, 8, 15, 16, 26].map(coinWorth).join(' ') === '1 1 2 2 3 3' && MOST_WORTH === 3,
  [0, 7, 8, 15, 16, 26].map(coinWorth).join(' '),
)
{
  // Counted against the list this file draws up for itself, a step at a time.
  const wrong = courses.flatMap((course, i) => {
    const list = demandsOf(course)
    return [0.02, 0.23, 1.17].flatMap((step) => {
      let passed = 0
      for (let s = 0; s < course.finish; s += step) {
        passed += course.demandsPassed(s, Math.min(s + step, course.finish))
      }
      return passed === list.length ? [] : [`stage ${i + 1}: ${passed} of ${list.length} at ${step} u`]
    })
  })
  check('every demand of a stage is passed once, whatever the frame', wrong.length === 0, wrong.join('; '))
}
{
  // The coins stand between demands, so one long frame can hold both sides of
  // a step. Cut fine or taken whole, they must come to the same points.
  const course = courses[0]
  const coins = runsBetween(course, 0, course.finish).flatMap((run) => [...run.coins])
  const total = (step: number) => {
    const streak = createStreak()
    for (let s = 0; s < course.finish; s += step) {
      const to = Math.min(s + step, course.finish)
      runStreak(streak, course, s, to, coins.filter((coin) => coin.s > s && coin.s <= to))
    }
    return streak.coinPoints
  }
  const got = [0.02, 1.17, course.finish].map(total)
  check(
    'and a coin is worth the streak where it stood, not where the frame ended',
    new Set(got).size === 1 && got[0] > COIN_POINTS * coins.length,
    `${got.join(', ')} for ${coins.length} coins`,
  )
}
{
  const streak = createStreak()
  runStreak(streak, courses[0], 0, 400)
  const before = coinWorth(streak.count)
  breakStreak(streak)
  runStreak(streak, courses[0], 400, 420)
  check(
    'a crash puts it back to x1, and the best it reached is kept',
    before === 3 && coinWorth(streak.count) === 1 && streak.bestWorth === 3,
    `x${before}, then x${coinWorth(streak.count)}, best x${streak.bestWorth}`,
  )
}

/** The score as it was before #257, when every coin was worth 10. */
const oldScore = ({ coins, livesLeft, cleared }: StageRun) =>
  cleared ? CLEAR_POINTS + COIN_POINTS * coins + LIFE_POINTS * livesLeft : 0
const perfect = courses.map((course) => play(course, 1 / 60))
{
  const other = courses.map((course) => play(course, 1 / 20))
  const short = perfect.flatMap((run, i) =>
    run.bestWorth === MOST_WORTH && run.coinPoints === other[i].coinPoints
      ? []
      : [`stage ${i + 1}: x${run.bestWorth}, ${run.coinPoints} and ${other[i].coinPoints}`],
  )
  check(
    'a perfect run of every stage reaches x3, and is worth the same at 60 and 20 fps',
    short.length === 0,
    short.join('; ') || perfect.map((run) => run.coinPoints).join(' '),
  )
}
{
  // The same run with one crash in it, at each demand of each stage in turn.
  const runs = courses.flatMap((course, i) =>
    demandsOf(course).map((d, at) => ({
      stage: i + 1,
      at,
      left: demandsOf(course).length - at,
      s: d.s,
      run: play(course, 1 / 60, 0, LIVES, at),
    })),
  )
  const lossOf = ({ stage, run }: (typeof runs)[number]) =>
    stageScore(perfect[stage - 1]) - stageScore(run)
  check(
    'control: each of them crashed once and was cleared',
    runs.every(({ run }) => run.cleared && run.crashes.length === 1),
    `${runs.length} runs`,
  )
  // Before the first step there is no streak to lose, and after the last coin
  // there is nothing left to take on it. Between them a crash costs both.
  const cheap = runs.filter((r) => r.at >= STREAK_STEPS[0] && r.left > 3 && lossOf(r) <= LIFE_POINTS)
  check(
    'a crash on a streak costs more than its life',
    cheap.length === 0,
    cheap.map((r) => `stage ${r.stage} at ${r.s.toFixed(0)}: ${lossOf(r)}`).join('; ') ||
      `${Math.min(...runs.filter((r) => r.at >= STREAK_STEPS[0] && r.left > 3).map(lossOf))} at the least`,
  )
  check('and never less than its life, wherever it comes', runs.every((r) => lossOf(r) >= LIFE_POINTS))
  const all = [
    ...runs.map(({ run }) => run),
    ...courses.flatMap((course) => RATES.map((rate) => play(course, 1 / rate, LATE))),
    ...perfect,
  ]
  const under = all.filter((run) => stageScore(run) < oldScore(run))
  check(
    'no run scores less than the rule before the streak gave it, so an old best can be beaten',
    under.length === 0 && all.some((run) => stageScore(run) > oldScore(run)),
    `${under.length} of ${all.length} runs`,
  )
  const least = courses.map((_, i) => stageScore(perfect[i]) - oldScore(perfect[i]))
  check('and a perfect one beats the old perfect on every stage', Math.min(...least) > 0, least.join(' '))
}
{
  const { coins } = perfect[0]
  const rich: StageRun = { coins: coins / 4, coinPoints: 10 * COIN_POINTS * coins, livesLeft: LIVES, cleared: true }
  check(
    'a star counts the coins and not their points',
    stageStars(rich, coins) === 2 && stageStars({ ...rich, coins, coinPoints: 0 }, coins) === 3,
    `${stageStars(rich, coins)} for a quarter of them`,
  )
}
{
  const most = perfect.map(stageScore)
  check(
    'and every score there can be is a whole number',
    most.every(Number.isInteger) && Number.isInteger(campaignScore(most)),
    `a perfect campaign is ${campaignScore(most)}: ${most.join(' ')}`,
  )
}
check(
  'every stage names a track the game has',
  STAGES.every((stage) => stageTrack(stage).id === stage.track),
)

console.log(ok ? '\nALL STAGE CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
