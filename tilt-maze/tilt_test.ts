// Tilt Maze's tunnelling defence (#112).
//
//   npx tsx tilt-maze/tilt_test.ts
//
// cannon-es is pure JS, so the simulation runs headless and this belongs in
// `qa:units` beside `pocket-dungeon/modifiers_test.ts` — no browser needed to
// check the thing most likely to be wrong.
//
// #112 warns about the shape of the mistake, and CLAUDE.md names it twice: a
// naive "the ball stays inside the walls" assertion passes against a ball that
// is barely moving, exactly as the fall-speed check once passed against a
// player standing still. So the speed here is *derived* rather than picked —
// `terminalSpeed()` is what the game can actually produce at full tilt — and
// the ball is launched at multiples of it.
//
// Two things about the fixture, both of which the first version got wrong and
// passed anyway:
//
//   - **One wall cell, with floor on both sides.** The first corridor ended
//     `##`, two cells thick, so a ball that tunnelled the first was stopped by
//     the second and the check reported a pass.
//   - **Gravity off.** With it on, a coarse step drops the ball through the
//     *floor* before it can reach the wall, so degrading the step "proved" a
//     failure that had nothing to do with walls. Removing gravity leaves
//     exactly one thing that can happen: the ball hits the wall or it does
//     not.

import {
  BALL_RADIUS,
  CELL,
  FIXED_STEP,
  GRAVITY,
  MAX_SPEED,
  MAX_TILT,
  SURFACES,
  THINNEST_WALL,
  cellAt,
  createSim,
  surfaceOf,
  terminalSpeed,
  type SimOptions,
} from './physics'
import { LEVELS, findCell, type Cell } from './levels'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

/**
 * A corridor with exactly one wall across it, and floor either side.
 *
 * Hand-built rather than taken from `LEVELS` so the geometry under test is one
 * wall at a known place, with somewhere to end up if the ball gets through.
 */
const CORRIDOR = ['#############', '#S.....#....#', '#############']
/** The same corridor glazed: no friction, and next to no damping (#198). */
const ICE_CORRIDOR = CORRIDOR.map((row) => row.replaceAll('.', 'i'))
const CORRIDOR_WIDTH = CORRIDOR[1].length
const WALL_COL = 7
const WALL_X = (WALL_COL - (CORRIDOR_WIDTH - 1) / 2) * CELL
/** Past this and the ball is unambiguously on the far side. */
const PAST_WALL = WALL_X + CELL / 2 + BALL_RADIUS

/**
 * Fires the ball at the wall and says whether it got through.
 *
 * With the speed cap off (#198). The cap would hold a ball fired at three
 * times terminal to terminal on the first step, and the wall would hold for a
 * reason that is not the timestep. The cap is checked on its own, below.
 */
function launch(speed: number, options: SimOptions = {}, corridor = CORRIDOR) {
  const sim = createSim(corridor, { speedCap: Infinity, ...options })
  // Gravity off — see the note at the top. The ball flies level down the
  // corridor and the only question left is the one being asked.
  sim.world.gravity.set(0, 0, 0)
  sim.ball.velocity.set(speed, 0, 0)

  let escaped = false
  let maxX = sim.ball.position.x
  for (let t = 0; t < 2; t += 1 / 60) {
    sim.step(1 / 60)
    maxX = Math.max(maxX, sim.ball.position.x)
    if (sim.ball.position.x > PAST_WALL) escaped = true
  }
  return { escaped, maxX }
}

// --- the numbers the defence is built on ----------------------------------

const terminal = terminalSpeed()
{
  check(
    'and it is a speed the game can actually produce',
    terminal > 5 && terminal < 100,
    `at full tilt (${MAX_TILT} rad) damping balances acceleration here`,
  )
  const perStep = terminal / (1 / FIXED_STEP)
  check(
    'one fixed step moves the ball far less than the thinnest wall',
    perStep < THINNEST_WALL / 3,
    `${perStep.toFixed(3)} units per step against a ${THINNEST_WALL} unit wall`,
  )
}

// --- the check #112 asks for ----------------------------------------------

{
  // Held at every speed the game can produce, and well beyond. The boundary
  // was measured rather than assumed: the ball is held at three times terminal
  // and goes through somewhere between three and three and a half, so this
  // asserts the range that is actually true instead of a rounder number that
  // is not.
  for (const multiple of [1, 2, 3]) {
    const result = launch(terminal * multiple)
    check(
      `a ball at ${multiple}x terminal speed does not pass through a wall`,
      !result.escaped,
      `${(terminal * multiple).toFixed(1)} u/s, reached x=${result.maxX.toFixed(2)}, wall's far face at ${PAST_WALL.toFixed(2)}`,
    )
  }
}

// --- and it can fail ------------------------------------------------------
//
// The checks above are only worth having if the timestep is what makes them
// pass. Degrading it until the ball does get through proves the defence is
// doing the work, rather than the wall being unreachable for some other
// reason. Run as part of the suite rather than by hand, because it costs
// milliseconds — CLAUDE.md's "make a check prove it can fail", automated.

{
  const degraded = launch(terminal * 2, { fixedStep: 1 / 30, maxSubsteps: 1 })
  check(
    'a ball does tunnel once the step is coarse enough',
    degraded.escaped,
    `at 1/30s steps with no substeps it reached x=${degraded.maxX.toFixed(2)}, past ${PAST_WALL.toFixed(2)}`,
  )
}

// --- ice (#198) ----------------------------------------------------------
//
// Ice has no friction, so the ball slides and takes all of g sin(tilt) where a
// rolling ball takes 5/7 of it, and it has next to no damping. Balanced the
// way `terminalSpeed()` balances the floor, that is far past the speed a wall
// is known to stop. So the ball is capped at the floor's terminal speed, and
// the walls are checked on ice as well as on the floor.

{
  // cannon applies damping as v *= (1 - d)^dt, a decay rate of -ln(1 - d).
  const slide = GRAVITY * Math.sin(MAX_TILT)
  const iceBalance = slide / -Math.log(1 - SURFACES.ice.damping)
  check(
    "ice's own balance is past anything a wall is known to stop, so the cap is needed",
    iceBalance > 3 * terminal,
    `${iceBalance.toFixed(0)} u/s on ice against walls held to ${(3 * terminal).toFixed(0)}`,
  )
  check('and the cap is the floor\'s terminal speed', MAX_SPEED === terminal, `${MAX_SPEED.toFixed(1)} u/s`)

  for (const multiple of [1, 2, 3]) {
    const result = launch(terminal * multiple, {}, ICE_CORRIDOR)
    check(
      `on ice, a ball at ${multiple}x terminal speed does not pass through a wall`,
      !result.escaped,
      `${(terminal * multiple).toFixed(1)} u/s, reached x=${result.maxX.toFixed(2)}`,
    )
  }
  const degraded = launch(terminal * 2, { fixedStep: 1 / 30, maxSubsteps: 1 }, ICE_CORRIDOR)
  check('and on ice too, a coarse step lets it through', degraded.escaped, `reached x=${degraded.maxX.toFixed(2)}`)

  // The cap at work: a hundred cells of ice, held at full lean.
  const sheet = ['#'.repeat(102), '#S' + 'i'.repeat(99) + '#', '#'.repeat(102)]
  const topSpeed = (options: SimOptions) => {
    const sim = createSim(sheet, options)
    let top = 0
    sim.setTilt(MAX_TILT, 0)
    for (let t = 0; t < 6; t += 1 / 60) {
      sim.step(1 / 60)
      top = Math.max(top, sim.ball.velocity.length())
    }
    return top
  }
  const capped = topSpeed({})
  const uncapped = topSpeed({ speedCap: Infinity })
  check(
    'held at full lean down a long sheet of ice, the ball never passes the cap',
    capped <= MAX_SPEED + 1e-6,
    `top speed ${capped.toFixed(2)} u/s`,
  )
  check(
    'control: without the cap, the same run does',
    uncapped > MAX_SPEED * 1.2,
    `top speed ${uncapped.toFixed(2)} u/s`,
  )
}

// --- what each surface does (#198) ----------------------------------------
//
// Measured on a strip of one surface, against the same run on the floor:
// a surface that was not wired up would measure the same as the floor, so
// each comparison is its own control.

{
  const strip = (c: string) => ['#'.repeat(64), '#S' + c.repeat(61) + '#', '#'.repeat(64)]
  /** How far a ball let go at 4 u/s travels before it is under 0.5 u/s. */
  const coast = (grid: string[]) => {
    const sim = createSim(grid)
    for (let i = 0; i < 30; i++) sim.step(1 / 60) // settle onto the floor
    const from = sim.ball.position.x
    sim.ball.velocity.set(4, 0, 0)
    for (let t = 0; t < 20 && sim.ball.velocity.length() > 0.5; t += 1 / 60) sim.step(1 / 60)
    return sim.ball.position.x - from
  }
  /** The speed after three seconds at full lean, from rest. */
  const lean = (grid: string[]) => {
    const sim = createSim(grid)
    for (let i = 0; i < 30; i++) sim.step(1 / 60)
    sim.setTilt(MAX_TILT, 0)
    for (let t = 0; t < 3; t += 1 / 60) sim.step(1 / 60)
    return sim.ball.velocity.length()
  }
  const floor = { coast: coast(strip('.')), lean: lean(strip('.')) }
  const ice = { coast: coast(strip('i')), lean: lean(strip('i')) }
  const snow = { coast: coast(strip('s')), lean: lean(strip('s')) }
  check(
    'let go on ice, the ball runs on far past where the floor stops it',
    ice.coast > floor.coast * 4,
    `${ice.coast.toFixed(1)} units against ${floor.coast.toFixed(1)}`,
  )
  check(
    'held at full lean, ice is quicker than the floor',
    ice.lean > floor.lean * 1.5,
    `${ice.lean.toFixed(1)} u/s after 3 s against ${floor.lean.toFixed(1)}`,
  )
  check(
    'let go on snow, the ball stops within two and a half cells',
    snow.coast < 2.5 * CELL && snow.coast < floor.coast / 2,
    `${snow.coast.toFixed(1)} units against the floor's ${floor.coast.toFixed(1)}`,
  )
  check(
    'held at full lean, snow is a crawl',
    snow.lean < floor.lean * 0.6,
    `${snow.lean.toFixed(1)} u/s after 3 s against ${floor.lean.toFixed(1)}`,
  )

  // The ticket's braking zone: a drift of three cells across an ice lane
  // stops a ball sliding at 4 u/s. The damping is the cell's, set after every
  // step, so it takes hold where the drift begins.
  const across = (band: string) => {
    const grid = ['#'.repeat(20), '#S.iiii' + band + 'iiiiiiiii#', '#'.repeat(20)]
    const sim = createSim(grid)
    for (let i = 0; i < 30; i++) sim.step(1 / 60)
    sim.ball.velocity.set(4, 0, 0)
    for (let t = 0; t < 6; t += 1 / 60) sim.step(1 / 60)
    const bandEnd = 9.5 - (grid[1].length - 1) / 2
    return { x: sim.ball.position.x, bandEnd }
  }
  const drift = across('sss')
  const bare = across('iii')
  check(
    'a drift of three cells across an ice lane stops a sliding ball',
    drift.x < drift.bandEnd,
    `came to rest at x=${drift.x.toFixed(2)}, the drift ends at ${drift.bandEnd.toFixed(2)}`,
  )
  check('control: without the drift it slides on through', bare.x > bare.bandEnd, `reached x=${bare.x.toFixed(2)}`)

  check(
    'every cell kind has the surface it should',
    surfaceOf('i') === 'ice' &&
      surfaceOf('s') === 'snow' &&
      (['.', 'S', 'G', '#', 'o'] as Cell[]).every((c) => surfaceOf(c) === 'floor') &&
      surfaceOf(null) === 'floor',
  )
}

// --- the boards themselves ------------------------------------------------

{
  for (const level of LEVELS) {
    const widths = new Set(level.grid.map((r) => r.length))
    const walled =
      /^#+$/.test(level.grid[0]) &&
      /^#+$/.test(level.grid[level.grid.length - 1]) &&
      level.grid.every((r) => r.startsWith('#') && r.endsWith('#'))
    const start = findCell(level.grid, 'S')
    const goal = findCell(level.grid, 'G')
    const count = (c: string) => level.grid.join('').split(c).length - 1
    check(
      `${level.name}: rectangular, walled, one start and one goal`,
      widths.size === 1 && walled && count('S') === 1 && count('G') === 1 && start !== null && goal !== null,
      `${level.grid[0].length}x${level.grid.length}`,
    )
  }

  // A cell the sim does not know is drawn as nothing and played as floor. A
  // capital I for ice would pass every other check here.
  const known = (grid: string[]) => grid.every((row) => /^[#.oSGis]+$/.test(row))
  const unknown = LEVELS.filter((l) => !known(l.grid)).map((l) => l.name)
  check('every cell on every board is one the game knows', unknown.length === 0, unknown.join(', ') || `${LEVELS.length} boards`)
  check('control: a capital I is not', !known(['#####', '#SIG#', '#####']))
}

// --- every board can actually be finished ---------------------------------
//
// A maze whose goal is walled off, or reachable only across a hole, is
// unplayable in a way that is easy to author and tedious to find by playing —
// especially since the physics makes "I could not do it" and "it cannot be
// done" feel identical.
//
// A flood fill over the cells the ball can occupy is not a claim that a board
// is *winnable* — the ball has momentum and the player has a lean, and neither
// is modelled here. It is the weaker claim that a route exists at all, which
// is the one that catches the authoring mistake.

{
  const reachable = (grid: string[]) => {
    const start = findCell(grid, 'S')!
    const goal = findCell(grid, 'G')!
    const open = (col: number, row: number) =>
      row >= 0 &&
      row < grid.length &&
      col >= 0 &&
      col < grid[row].length &&
      grid[row][col] !== '#' &&
      grid[row][col] !== 'o'

    const seen = new Set<string>([`${start.col},${start.row}`])
    const queue = [start]
    while (queue.length) {
      const { col, row } = queue.shift()!
      if (col === goal.col && row === goal.row) return true
      for (const [dc, dr] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nc = col + dc
        const nr = row + dr
        const key = `${nc},${nr}`
        if (!open(nc, nr) || seen.has(key)) continue
        seen.add(key)
        queue.push({ col: nc, row: nr })
      }
    }
    return false
  }

  for (const level of LEVELS) {
    check(`${level.name}: a route exists from start to goal`, reachable(level.grid))
  }

  // And the check discriminates: a board whose goal is sealed off fails it.
  // Without this, a flood fill with a bug that always returned true would pass
  // every board above and guard nothing.
  const sealed = ['#######', '#S...##', '#####G#', '#######']
  check('and a walled-off goal is rejected', !reachable(sealed), 'the check can say no')
}

// --- reading the board ----------------------------------------------------

{
  const grid = LEVELS[1].grid
  const start = findCell(grid, 'S')!
  const centre = (col: number, row: number) => ({
    x: (col - (grid[0].length - 1) / 2) * CELL,
    z: (row - (grid.length - 1) / 2) * CELL,
  })
  const at = centre(start.col, start.row)
  check('a cell centre maps back to its own cell', cellAt(at.x, at.z, grid) === 'S')
  // Half a cell either way still resolves to the same cell, which is what
  // makes the goal test forgiving enough to be reachable.
  check('and so does a point most of the way across it', cellAt(at.x + 0.4, at.z, grid) === 'S')
  check('a point off the board reads as nothing', cellAt(999, 999, grid) === null)
}

console.log(ok ? '\nALL TILT MAZE CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
