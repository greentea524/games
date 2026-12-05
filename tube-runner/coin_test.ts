// Tube Runner's coin bounds (#189), without a browser.
//
//   npx tsx tube-runner/coin_test.ts
//
// A coin run is the clear window between two demands, in the middle lane, and
// every bound here has a staged control that must fail it. The last section
// reads `game.ts`: the score's independence, the collection order and the fixed
// pool are not reachable from course space, and a source check is the honest
// way to hold them (as `shared/stage3d_test.ts` does for the lights).
import { readFileSync } from 'node:fs'
import {
  ALT,
  BEND_GATE_LENGTH,
  COIN_GAP,
  COIN_LEAD,
  COIN_LANE,
  COIN_MAX,
  COIN_SPACING,
  OBSTACLE_FIRST,
  OPENING,
  coinAngle,
  coinsCrossed,
  createCourse,
  runsBetween,
  timeToDistance,
  type Coin,
  type CoinRun,
  type Course,
} from './course'

let ok = true
const check = (name: string, pass: boolean, note = '') => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ` — ${note}` : ''}`)
}

/** `course.ts` keeps the obstacle span's reach private; this is its value. */
const DEMAND_REACH = 0.8

function demandSpans(course: Course, from: number, to: number) {
  const spans: { start: number; end: number }[] = []
  for (let i = course.firstObstacleIndex(Math.max(0, from - 1)); ; i++) {
    const obstacle = course.obstacleAt(i)
    if (obstacle.s > to) break
    spans.push({ start: obstacle.s - DEMAND_REACH, end: obstacle.s + DEMAND_REACH })
  }
  const first = course.chunkAt(Math.max(0, from)).index
  const last = course.chunkAt(to).index
  for (let i = first; i <= last; i++) {
    const ref = course.chunkFrom(i)
    if (ref.spec.kind !== 'bend') continue
    const fork = course.forkAt(ref)
    spans.push({
      start: ref.start,
      end: ref.start + (fork ? ref.spec.length : BEND_GATE_LENGTH),
    })
  }
  return spans.sort((a, b) => a.start - b.start)
}

function runsOf(course: Course, periods: number): CoinRun[] {
  const runs: CoinRun[] = []
  for (let i = 0; i < periods * course.layout.length; i++) {
    const run = course.coinRunAt(i)
    if (run.coins.length > 0) runs.push(run)
  }
  return runs
}

/** The first demand a coin sits inside, or an empty string. */
function insideDemand(course: Course, run: CoinRun): string {
  for (const coin of run.coins) {
    const span = demandSpans(course, coin.s - 2, coin.s + 2).find(
      (s) => coin.s > s.start + 1e-9 && coin.s < s.end - 1e-9,
    )
    if (span) {
      return `${coin.s.toFixed(2)} u inside ${span.start.toFixed(1)}-${span.end.toFixed(1)}`
    }
  }
  return ''
}

/** Why the next demand forbids the middle lane, or an empty string. */
function bannedNext(run: CoinRun): string {
  if (run.nextKind === 'fork') return 'before a fork'
  if (run.nextKind === 'barrel' && run.nextLane === COIN_LANE) return 'before a middle barrel'
  return ''
}

function inLead(run: CoinRun): number {
  return timeToDistance(run.coins[0].s) - timeToDistance(run.prev.end)
}

function outLead(run: CoinRun): number {
  return timeToDistance(run.next.start) - timeToDistance(run.coins[run.coins.length - 1].s)
}

function shape(run: CoinRun): string {
  if (run.coins.length < 1 || run.coins.length > COIN_MAX) return `${run.coins.length} coins`
  for (let i = 0; i < run.coins.length; i++) {
    if (run.coins[i].lane !== COIN_LANE) return `lane ${run.coins[i].lane}`
    if (i > 0 && Math.abs(run.coins[i].s - run.coins[i - 1].s - COIN_SPACING) > 1e-9) {
      return `${(run.coins[i].s - run.coins[i - 1].s).toFixed(3)} u spacing`
    }
  }
  return ''
}

const shifted = (run: CoinRun, coins: Coin[]): CoinRun => ({ ...run, coins })

const beforeFirst = (coins: readonly Coin[]) =>
  coins.some((coin) => coin.s <= OBSTACLE_FIRST + DEMAND_REACH)

console.log('coins')

for (const [name, track] of [
  ['opening', OPENING],
  ['alternate', ALT],
] as const) {
  const course = createCourse(track)
  const runs = runsOf(course, 3)
  const count = runs.reduce((n, run) => n + run.coins.length, 0)
  check(
    `${name}: has coin runs`,
    runs.length > 0,
    `${runs.length} runs, ${count} coins over 3 periods`,
  )

  const inside = runs.map((run) => insideDemand(course, run)).find(Boolean) ?? ''
  check(`${name}: no coin sits inside a demand`, !inside, inside || `${count} coins clear`)

  let forks = 0
  let middleBarrels = 0
  let leaked = ''
  for (let i = 0; i < course.layout.length * 3; i++) {
    const run = course.coinRunAt(i)
    if (bannedNext(run) && run.coins.length > 0) {
      leaked ||= `chunk ${i} ${bannedNext(run)} still has ${run.coins.length} coins`
    }
    if (run.nextKind === 'fork') forks++
    if (run.nextKind === 'barrel' && run.nextLane === COIN_LANE) middleBarrels++
  }
  check(
    `${name}: no run sits where the middle lane is forbidden`,
    !leaked,
    leaked || `${forks} forks and ${middleBarrels} middle barrels refused`,
  )
  check(
    `${name}: and both kinds of forbidden window were met`,
    forks > 0 && middleBarrels > 0,
    `${forks} forks, ${middleBarrels} middle barrels`,
  )

  const worstIn = Math.min(...runs.map(inLead))
  const worstOut = Math.min(...runs.map(outLead))
  check(
    `${name}: every run leaves the inbound gap`,
    worstIn >= COIN_GAP - 1e-6,
    `${worstIn.toFixed(3)} s at the tightest, need ${COIN_GAP.toFixed(3)}`,
  )
  check(
    `${name}: and the outbound lead before the next demand`,
    worstOut >= COIN_LEAD - 1e-6,
    `${worstOut.toFixed(3)} s at the tightest, need ${COIN_LEAD.toFixed(3)}`,
  )

  const broken = runs.map(shape).find(Boolean) ?? ''
  check(
    `${name}: every run is 1-${COIN_MAX} middle-lane coins, ${COIN_SPACING} u apart`,
    !broken,
    broken || `${count} coins`,
  )
}

// ------------------------------------------------------------- the controls
//
// Each one stages the defect the bound above exists to catch. The real course
// must pass; the staged run must fail the same predicate.

const control = createCourse(OPENING)
const sample = runsOf(control, 1)[0]

check(
  'control: a coin on the first hurdle is inside a demand',
  insideDemand(control, shifted(sample, [{ s: OBSTACLE_FIRST, lane: COIN_LANE }])).length > 0,
)
check(
  'control: coins before a fork break the lane rule',
  bannedNext({ ...sample, nextKind: 'fork' }).length > 0,
)
check(
  'control: coins before a middle barrel break it',
  bannedNext({ ...sample, nextKind: 'barrel', nextLane: 0 }).length > 0,
)
check(
  'control: a coin 2 u before the next demand breaks the outbound lead',
  outLead(shifted(sample, [{ s: sample.next.start - 2, lane: COIN_LANE }])) < COIN_LEAD,
)
check(
  'control: a coin on the previous demand breaks the inbound gap',
  inLead(shifted(sample, [{ s: sample.prev.end + 0.01, lane: COIN_LANE }])) < COIN_GAP,
)
check(
  'control: four coins break the shape',
  shape(
    shifted(
      sample,
      [0, 1, 2, 3].map((i) => ({ s: 100 + i * COIN_SPACING, lane: COIN_LANE })),
    ),
  ).length > 0,
)
check(
  'control: 0.6 u spacing breaks it',
  shape(
    shifted(sample, [
      { s: 100, lane: COIN_LANE },
      { s: 100.6, lane: COIN_LANE },
    ]),
  ).length > 0,
)
check(
  'control: an outer-lane coin breaks it',
  shape(shifted(sample, [{ s: 100, lane: 1 }])).length > 0,
)

// The opening straight is not a window: there is no demand before it, so no
// coins can hang off one.
check('there is no window before the first demand', control.coinRunAt(-1).coins.length === 0)
const first = runsOf(control, 1)[0]
check(
  'and the first coin run starts after the first demand',
  !beforeFirst(first.coins),
  `${first.coins[0].s.toFixed(2)} u, first demand ends at ${(OBSTACLE_FIRST + DEMAND_REACH).toFixed(1)}`,
)
check('control: a coin at 10 u is before the first demand', beforeFirst([{ s: 10, lane: 0 }]))

// ------------------------------------------------------------- crossing
//
// The pickup is a crossing of `s`, not a radius, because a respawn can put the
// runner down beside a coin it skipped.

const staged: Coin[] = [10, 11.2, 12.4].map((s) => ({ s, lane: COIN_LANE }))
check('a step takes the coin it crosses', coinsCrossed(staged, 9.9, 10.1, COIN_LANE).length === 1)
check('a long frame takes all three', coinsCrossed(staged, 9.9, 12.5, COIN_LANE).length === 3)
check(
  'a taken coin is not taken again',
  coinsCrossed(staged, 9.9, 12.5, COIN_LANE, new Set([11.2])).length === 2,
)
check('another lane takes none', coinsCrossed(staged, 9.9, 12.5, 1).length === 0)
check('a step that does not move takes none', coinsCrossed(staged, 12, 12, COIN_LANE).length === 0)
check('a step backwards takes none', coinsCrossed(staged, 12.5, 9.9, COIN_LANE).length === 0)

const proximity = (coins: Coin[], at: number, reach = 0.4) =>
  coins.filter((coin) => Math.abs(coin.s - at) < reach)
const nearStart: Coin[] = [{ s: 9.65, lane: COIN_LANE }]
check(
  'control: proximity misses a coin near the start of a long step',
  proximity(nearStart, 10.1).length === 0 &&
    coinsCrossed(nearStart, 9.6, 10.6, COIN_LANE).length === 1,
)
const besideRespawn: Coin[] = [{ s: 110.3, lane: COIN_LANE }]
check(
  'control: proximity would take a coin beside a respawn',
  proximity(besideRespawn, 110).length === 1 &&
    coinsCrossed(besideRespawn, 110, 110, COIN_LANE).length === 0,
)

// A whole run at a middle lane, stepped at the two frame lengths the game can
// see (0.7 u at 20 fps and the cap, 2.4 u for a long frame), must take every
// coin exactly once: this is the chunk-boundary walk, not just the filter.

function sweep(course: Course, step: number, limit: number) {
  const taken = new Set<number>()
  let doubled = 0
  for (let s = 0; s < limit; s += step) {
    for (const run of runsBetween(course, s, Math.min(s + step, limit))) {
      for (const coin of coinsCrossed(run.coins, s, Math.min(s + step, limit), COIN_LANE, taken)) {
        if (taken.has(coin.s)) doubled++
        taken.add(coin.s)
      }
    }
  }
  const expected = runsOf(course, 3)
    .flatMap((run) => run.coins)
    .filter((coin) => coin.s <= limit)
  return { taken, doubled, missed: expected.filter((coin) => !taken.has(coin.s)), expected: expected.length }
}

for (const [name, track] of [
  ['opening', OPENING],
  ['alternate', ALT],
] as const) {
  const course = createCourse(track)
  const limit = 3 * course.period
  for (const step of [0.7, 2.4]) {
    const result = sweep(course, step, limit)
    check(
      `${name}: a middle-lane sweep at ${step} u steps takes every coin once`,
      result.missed.length === 0 && result.doubled === 0 && result.taken.size === result.expected,
      `${result.taken.size}/${result.expected} coins, ${result.missed.length} missed, ${result.doubled} doubled`,
    )
  }
  const again = sweep(createCourse(track), 0.7, limit)
  check(
    `${name}: the sweep is not vacuous`,
    again.expected > 0 && again.taken.size === again.expected,
    `${again.expected} coins on the way`,
  )
}

// ---------------------------------------------------------------- the spin

const still = coinAngle(0, true, 0.7)
check('the reduced-motion coin stands still', coinAngle(1000, true, 0.7) === still)
check(
  'and at three-quarters face, not edge-on',
  Math.abs(Math.cos(still)) > 0.5,
  `cos ${Math.cos(still).toFixed(2)}`,
)
check('by default it turns', coinAngle(0, false, 0) !== coinAngle(1, false, 0))
check(
  'control: an edge-on still coin fails the visible test',
  Math.abs(Math.cos(Math.PI / 2)) < 0.5,
)

// ------------------------------------------------------------ game wiring
//
// A comment mentions the defect as often as the code does — the stage3d check
// learned that — so the source is stripped before it is read.

function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\s\/\/.*$/gm, '')
}

const source = stripComments(readFileSync(new URL('./game.ts', import.meta.url), 'utf8'))

function scoreTouchesCoins(src: string): string {
  for (const line of src.split('\n')) {
    // `recordRun` banks the track, the distance and the haul side by side at
    // the end of a run; that is the save boundary, not a score calculation.
    // Its three arguments are held apart by the checks below instead.
    const score = /\b(furthest|skipped)\b/.test(line)
    const haul = /\bcoins\b/.test(line)
    if (score && haul && !/\brecordRun\(/.test(line)) {
      return line.trim()
    }
  }
  return ''
}

check('the score never touches the coins', !scoreTouchesCoins(source), scoreTouchesCoins(source))
check('control: a score line that takes coins is caught', scoreTouchesCoins('furthest += coins') !== '')
check(
  'control: the record call is not a score line',
  scoreTouchesCoins("recordRun('opening', furthest, coins)") === '',
)
check(
  'the record is still the distance',
  /recordRun\([^,]+,\s*furthest\s*,/.test(source),
  source.match(/recordRun\([^)]*\)/)?.[0] ?? 'no recordRun call',
)
check(
  'and saves the haul beside it',
  /recordRun\([^,]+,\s*furthest\s*,\s*coins\s*\)/.test(source),
  source.match(/recordRun\([^)]*\)/)?.[0] ?? 'no recordRun call',
)
check(
  'control: a record that passes coins as the distance is caught',
  !/recordRun\([^,]+,\s*furthest\s*,/.test("recordRun('opening', coins, furthest)"),
)
check(
  'control: a record without the haul is caught',
  !/recordRun\([^,]+,\s*furthest\s*,\s*coins\s*\)/.test(
    "recordRun('opening', furthest, 0)",
  ),
)

function collectionBeforeCrash(src: string): boolean {
  const collect = src.indexOf('collectCoins(before')
  const crash = src.indexOf('if (hit) crash(hit)')
  return collect >= 0 && crash >= 0 && collect < crash
}

check('the frame collects before it crashes and respawns', collectionBeforeCrash(source))
check(
  'control: collecting after the crash is caught',
  !collectionBeforeCrash('if (hit) crash(hit)\ncollectCoins(before, s, lane)'),
)

function respawnCreditsCoins(src: string): boolean {
  const start = src.indexOf('function respawn(')
  if (start < 0) return true
  const end = src.indexOf('\n  function ', start + 1)
  return /\b(coins|takenCoins)\b/.test(src.slice(start, end < 0 ? src.length : end))
}

check('a life never credits a coin', !respawnCreditsCoins(source))
check(
  'control: a respawn that credits coins is caught',
  respawnCreditsCoins('function respawn() { coins++ }'),
)

function placeCoinsAllocates(src: string): boolean {
  const start = src.indexOf('function placeCoins(')
  if (start < 0) return true
  const end = src.indexOf('\n  function ', start + 1)
  return /\bnew\s+THREE\./.test(src.slice(start, end < 0 ? src.length : end))
}

check(
  'the pool is fixed and placement allocates nothing',
  /const COIN_POOL = \d+/.test(source) && !placeCoinsAllocates(source),
)
check(
  'control: a per-frame mesh is caught',
  placeCoinsAllocates('function placeCoins() { new THREE.Mesh() }'),
)

const hudSource = stripComments(readFileSync(new URL('./hud.ts', import.meta.url), 'utf8'))
check('the HUD reads the run coin count', /game\.coins\(\)/.test(hudSource))
check('control: a HUD without the count is caught', !/game\.coins\(\)/.test('score.textContent = "0"'))

if (!ok) process.exit(1)
