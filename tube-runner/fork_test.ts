// Tube Runner's fork bound (#189, milestone 6).
//
//   npx tsx tube-runner/fork_test.ts
//
// DESIGN.md bound 9: one bend per period is a fork. The middle lane is a gap,
// so the deck splits into the two outer branches: the outside branch is open,
// the inside one dead-ends at a wall just before the bend's exit. The entry is
// the bend's start, the gate's old demand, so the fork asks for a lane at the
// same beat the gate did; the wall is a consequence inside the wrong branch,
// not a second demand on the right one. Both branches are a full lane wide,
// and the wrong one is fatal rather than silent: a player who takes it is
// stopped by the wall, and the wall-less fork is the control that runs them
// through. A check that passes with that control is not testing the wall.
import {
  BENDS,
  FORK_WALL_INSET,
  FORK_WALL_REACH,
  LANE_WIDTH,
  PERIOD,
  chunkAt,
  createPlayer,
  forkAt,
  forkBendIndex,
  hitsFork,
  hitsGate,
  stepPlayer,
  type Fork,
  type Lane,
} from './course'

let ok = true
const check = (name: string, pass: boolean, note = '') => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ` — ${note}` : ''}`)
}

const SPEEDS = [7, 8, 9, 10, 11, 12, 13, 14]
const RATES = [240, 60, 20]

/** A runner standing in a lane at a distance, for the pure collision checks. */
function at(lane: Lane, s: number) {
  const p = createPlayer()
  p.s = s
  p.x = lane * LANE_WIDTH
  p.goal = lane
  p.lane = lane
  return p
}

// ---------------------------------------------------------------- schedule

check('the tutorial period has no fork', forkBendIndex(0) === -1)
check(
  'the four periods after it fork each bend once',
  [1, 2, 3, 4].map(forkBendIndex).join(',') === '0,1,2,3',
  [1, 2, 3, 4].map(forkBendIndex).join(' '),
)
check(
  'and the rotation repeats after four',
  forkBendIndex(5) === 0 && forkBendIndex(6) === 1,
  `${forkBendIndex(5)}, ${forkBendIndex(6)}`,
)

const fork = forkAt(chunkAt(BENDS[0].start + PERIOD))
if (!fork) throw new Error('the second period did not fork its first bend')

check(
  'and the next bend is still a normal gate',
  forkAt(chunkAt(BENDS[1].start + PERIOD + 1e-6)) === null,
)

const openings = [1, 2, 3, 4].map((cycle) => {
  const bend = BENDS[forkBendIndex(cycle)]
  // A hair inside the bend: the exact boundary can land on the straight by
  // floating point, which is a property of `chunkAt`, not of the fork.
  const f = forkAt(chunkAt(bend.start + cycle * PERIOD + 1e-6))
  return f ? f.open : 99
})
check(
  'each period opens the outside of the bend it forks',
  openings.join(',') === [1, 2, 3, 4].map((c) => BENDS[forkBendIndex(c)].outside).join(','),
  openings.join(' '),
)

// --------------------------------------------------------------- geometry

check(
  'the fork entry is the bend start and the exit its end',
  fork.entry === fork.bend.start &&
    Math.abs(fork.exit - (fork.bend.start + fork.bend.spec.length)) < 1e-9,
  `${fork.entry.toFixed(2)} -> ${fork.exit.toFixed(2)} u`,
)
check(
  'the wall stands in the inside branch just before the exit',
  Math.abs(fork.wall - (fork.exit - FORK_WALL_INSET)) < 1e-9 &&
    fork.wall > fork.entry &&
    fork.wall < fork.exit,
  `${fork.wall.toFixed(2)} u, ${FORK_WALL_INSET} u before the exit`,
)
check(
  'the two branches are the outer lanes and the gap is the middle',
  fork.open !== 0 && fork.closed === -fork.open && Math.abs(fork.open - fork.closed) === 2,
  `open ${fork.open}, closed ${fork.closed}, gap 0`,
)

// ------------------------------------------------------------ the one hit

check(
  'the inside branch is safe until its wall',
  hitsFork(at(fork.closed, fork.wall - FORK_WALL_REACH - 0.01), fork) === null,
  `${(fork.wall - FORK_WALL_REACH).toFixed(2)} u`,
)
check(
  'and the fork no longer applies once the bend is behind the runner',
  hitsFork(at(0, fork.exit + 0.01), fork) === null,
  `${(fork.exit + 0.01).toFixed(2)} u`,
)

// A jump or a slide is not an answer: the wall is a lane rule, as the gate's
// is. The gap is the space between the branches, not a pit, and is fatal at
// any height too.
{
  const jumped = at(fork.closed, fork.wall)
  jumped.y = 0.8
  jumped.airborne = true
  check('a jump does not clear the wall', hitsFork(jumped, fork) === 'fork', 'lane rule, y ignored')

  const slid = at(fork.closed, fork.wall)
  slid.slideTime = 0.3
  check('and a slide does not', hitsFork(slid, fork) === 'fork', 'standing or low, same lane')

  const overGap = at(0, fork.entry + 0.01)
  overGap.y = 0.8
  check('the gap is not a jumpable pit', hitsFork(overGap, fork) === 'gap', 'y ignored')
}

// --------------------------------------------------------- the branch fatal

interface Run {
  hit: ReturnType<typeof hitsFork>
  at: number
}

/** Steps a runner in one lane from the fork's entry to one unit past its exit. */
function through(lane: Lane, f: Fork, speed: number, dt: number): Run {
  const p = at(lane, f.entry + 0.01)
  let frame = 0
  while (p.s <= f.exit + 1 && frame < 200000) {
    stepPlayer(p, speed, dt)
    const hit = hitsFork(p, f)
    if (hit) return { hit, at: p.s }
    frame++
  }
  return { hit: null, at: p.s }
}

{
  let fatal = true
  let open = true
  let gap = true
  let closedAt = 0
  for (const hz of RATES) {
    for (const speed of SPEEDS) {
      const closed = through(fork.closed, fork, speed, 1 / hz)
      if (closed.hit !== 'fork') fatal = false
      closedAt = Math.max(closedAt, Math.abs(closed.at - fork.wall))
      if (through(fork.open, fork, speed, 1 / hz).hit !== null) open = false
      if (through(0, fork, speed, 1 / hz).hit !== 'gap') gap = false
    }
  }
  check(
    'the inside branch is fatal at every rate and speed',
    fatal,
    `worst hit ${closedAt.toFixed(2)} u from the wall over ${RATES.length * SPEEDS.length} runs`,
  )
  check(
    'the outside branch is open at every rate and speed',
    open,
    `${RATES.length * SPEEDS.length} runs`,
  )
  check(
    'and the middle gap is fatal at every rate and speed',
    gap,
    `${RATES.length * SPEEDS.length} runs`,
  )
}

// DESIGN.md's control: remove the wall and the dead branch runs through. The
// fatal check above is the one that must go red; this control must go green.
{
  const noWall: Fork = { ...fork, wall: Number.POSITIVE_INFINITY }
  const silent = through(fork.closed, noWall, 14, 1 / 60)
  check(
    'control: without the wall the dead branch runs through silently',
    silent.hit === null,
    `the runner passed ${(silent.at - fork.entry).toFixed(1)} u of the inside branch`,
  )
}

// A fork is not a gate: it opens the outside lane the normal gate walls.
{
  check(
    'the fork opens the outside branch the gate would have walled',
    !hitsGate(at(fork.open, fork.entry + 0.01)),
    `outside lane ${fork.open}`,
  )
}

console.log(ok ? '\nALL FORK CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
