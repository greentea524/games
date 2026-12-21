// Minigolf's holes are actually completable (#113).
//
//   npx tsx minigolf/course_test.ts
//
// `rest_test.ts` checks the detector. This checks the *course*, and it exists
// because every hole defect this game has had was invisible to everything
// else: the geometry rendered correctly, the build passed, the contrast suite
// passed, and the ball could not reach the cup.
//
// Three shipped in one file. A ramp long enough to reach the plateau's height
// before it reached the plateau's edge, leaving the plateau's side face as an
// unmarked wall part-way up the climb. Side rails half a metre tall guarding a
// green raised a metre, so the raised green had no edge. And a boundary wall
// laid across the mouth of the leg the tee shot travels down. None of them is
// a *physics* bug — the simulation was faithfully reporting a ball hitting a
// wall that was really there.
//
// What no other check could see is the only thing that matters about a hole:
// whether a player can finish it. So this one plays them.
import { CUP_RADIUS } from './physics'
import { COURSES, HOLES, MAX_SLOPE, RISE_HEIGHT, rampRun, type Box, type Ground, type Hole } from './holes'

/** Every hole on every course (#197), each named with its course. */
const ALL = COURSES.flatMap((c) => c.holes.map((hole) => ({ course: c.name, hole })))

import { solve } from './solve'

const FULL = process.env.FULL === '1'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

// --- every authored hole can be finished ----------------------------------

for (const { course, hole } of ALL) {
  const budget = hole.par + 3
  const strokes = solve(hole, budget)
  check(
    `${course} ${hole.name}: can be holed`,
    strokes !== null,
    strokes
      ? `${strokes.length} strokes, par ${hole.par}`
      : `not holed in ${budget} strokes`,
  )
}

// --- and the check can tell when one cannot -------------------------------
//
// Both controls are the real defects, put back. A check that only ever sees
// working holes has never been shown to notice a broken one, and this repo has
// shipped checks that passed for the wrong reason.

{
  // The junction defect, exactly as it shipped: the plateau's near edge sits
  // short of where the ramp crests, so the ramp is still below plateau height
  // when it arrives — and the plateau's side face stands proud of the ramp
  // surface as a step the climbing ball hits head-on.
  //
  // The step is only `short * tan(slope)` tall — under 15 cm on a course whose
  // ball has a 16 cm radius — which is precisely why it survived review. It
  // does not look like a wall. It behaves like one.
  const run = rampRun(RISE_HEIGHT, MAX_SLOPE)
  const c = Math.cos(MAX_SLOPE)
  const s = Math.sin(MAX_SLOPE)
  const short = 0.6
  const footZ = 1.4 * c
  const footY = -1.4 * s
  const stepped: Hole = {
    name: 'Rise (plateau short of the crest)',
    par: 3,
    tee: { x: 0, z: 3.6 },
    cup: { x: 0, y: RISE_HEIGHT, z: -6.3 },
    boxes: [
      { x: 0, y: -0.2, z: 2.5, w: 4, h: 0.4, d: 5, surface: 'green' },
      // The ramp itself is correct — it crests at exactly `-run`.
      {
        x: 0,
        y: (footY + RISE_HEIGHT) / 2 - 0.2 * c,
        z: (footZ - run) / 2 - 0.2 * s,
        w: 4,
        h: 0.4,
        d: 1.4 + Math.hypot(run, RISE_HEIGHT),
        tiltX: MAX_SLOPE,
        surface: 'green',
      },
      // The plateau is the part that is wrong, by `short` units of z.
      {
        x: 0,
        y: RISE_HEIGHT - 0.2,
        z: -run + short - 2,
        w: 4,
        h: 0.4,
        d: 4,
        surface: 'green',
      },
      { x: -2.2, y: 0.75, z: -1.55, w: 0.4, h: 1.5, d: 13.9, surface: 'wall' },
      { x: 2.2, y: 0.75, z: -1.55, w: 0.4, h: 1.5, d: 13.9, surface: 'wall' },
      { x: 0, y: 0.25, z: 5.2, w: 4.8, h: 0.5, d: 0.4, surface: 'wall' },
      {
        x: 0,
        y: RISE_HEIGHT + 0.25,
        z: -run + short - 4.2,
        w: 4.8,
        h: 0.5,
        d: 0.4,
        surface: 'wall',
      },
    ],
  }
  check(
    'a plateau that starts short of the crest is caught',
    solve(stepped, 6) === null,
    `a ${(short * Math.tan(MAX_SLOPE)).toFixed(3)}-unit step across the climb`,
  )
}

{
  // A wall across the leg the tee shot travels down — the Elbow defect,
  // reduced to its simplest form on the straight hole.
  const sealed: Hole = {
    ...HOLES[0],
    name: 'Opener (walled off)',
    boxes: [...HOLES[0].boxes, { x: 0, y: 0.25, z: 0, w: 4.8, h: 0.5, d: 0.4, surface: 'wall' }],
  }
  check(
    'a wall laid across the fairway is caught',
    solve(sealed, 5) === null,
    'the cup is unreachable',
  )
}

{
  // One per hole #141 added, as #141 asked: wall off the route and the solver
  // has to say so. A new hole the solver finishes has only been shown to be
  // finishable; this shows the solver would have noticed if it were not.
  const hole = (name: string) => ALL.find((h) => h.hole.name === name)!.hole
  const sealed = (name: string, ...walls: Box[]): Hole => ({
    ...hole(name),
    name: `${name} (sealed)`,
    boxes: [...hole(name).boxes, ...walls],
  })
  const across = (x: number, z: number, w: number, d: number, y = 0): Box => ({
    x, y: y + 0.25, z, w, h: 0.5, d, surface: 'wall',
  })
  // Representative multi-lane sealed-route control (alongside the stepped-ramp
  // and flat-fairway-wall controls above). Pass FULL=1 to also re-verify every
  // individual hole sealed off.
  const cases: [Hole, string][] = [
    [sealed('Split', across(-1.25, 1.5, 0.9, 0.4), across(1.6, 1.5, 3.2, 0.4)), 'both lanes closed'],
  ]
  if (FULL) {
    cases.push(
      [sealed('Gate', across(0.6, 0, 1, 0.4)), 'the gate closed'],
      [sealed('Bank', across(2.25, 0, 1.5, 0.4)), 'the gap past the baffle closed'],
      [sealed('Drop', across(0, -2, 4, 0.4)), 'a wall across the lower green'],
      [sealed('Shelf', across(-2, 0.3, 2, 0.4)), 'the foot of the ramp closed'],
      [sealed('Summit', across(0, -4, 0.4, 4)), 'the cross leg cut'],
      [sealed('Rink', across(0, 1, 4, 0.4)), 'a wall across the lane and the ice'],
      [sealed('Snowbank', across(-4, 0, 4, 0.4)), 'the long leg cut'],
      [sealed('Glacier', across(-1.5, 2.8, 1, 0.4), across(1.75, 2.8, 2.5, 0.4)), 'the bridge and the lane closed'],
      [sealed('Switchback', across(0, -3, 0.4, 4, 0.6)), 'the middle tier cut'],
      [sealed('Blizzard Pass', across(0, -0.5, 4, 0.4)), 'the drift walled across'],
      [sealed('Summit Frost', across(0, -4, 0.4, 4)), 'the iced leg cut'],
      [sealed('Mesa', across(0, 0, 4, 0.4)), 'a wall across the fairway'],
      [sealed('Dune', across(4, -1, 4, 0.4)), 'the long leg cut'],
      [sealed('Arroyo', across(0, -3, 4, 0.4)), 'a wall across the wash'],
      [sealed('Oasis', across(0, 0.7, 8, 0.4)), 'a wall across the arena'],
      [sealed('Canyon', across(2.25, 0, 1.5, 0.4)), 'the gap past the baffle closed'],
      [sealed('Sunset Ridge', across(-2, 0.3, 2, 0.4)), 'the foot of the ramp closed'],
    )
  }
  for (const [h, how] of cases) {
    check(`${h.name} is caught`, solve(h, h.par + 3) === null, how)
  }

  // And the one hole whose design is a claim about routes: `Split` says
  // neither lane is wrong. Close either one and it must still be holed by the
  // other — otherwise "two lanes" is one lane and a wall.
  for (const [lane, wall] of [
    ['east', across(-1.25, 1.5, 0.9, 0.4)],
    ['west', across(1.6, 1.5, 3.2, 0.4)],
  ] as const) {
    const other = lane === 'east' ? 'west gate' : 'east lane'
    const h = sealed('Split', wall)
    const strokes = solve(h, h.par + 3)
    check(
      `Split with its ${other} closed is still holed`,
      strokes !== null,
      strokes ? `${strokes.length} strokes by the ${lane} lane` : `the ${lane} lane is not a route`,
    )
  }

  // `Glacier` makes the same claim: the ice bridge and the snow lane are both
  // ways across. Close either and the other must still carry the ball.
  for (const [route, wall] of [
    ['bridge', across(1.75, 2.8, 2.5, 0.4)],
    ['lane', across(-1.5, 2.8, 1, 0.4)],
  ] as const) {
    const h = sealed('Glacier', wall)
    const strokes = solve(h, h.par + 3)
    check(
      `Glacier with only its ${route} open is still holed`,
      strokes !== null,
      strokes ? `${strokes.length} strokes by the ${route}` : `the ${route} is not a route`,
    )
  }
}

// --- every rail is taller than the green it edges --------------------------
//
// The solver cannot catch this one. A green with no edge does not block any
// line to the cup, it just lets a ball that drifts wide fall off the course —
// and the solver discards those candidates and plays a different stroke. So
// this is checked geometrically: a wall whose footprint touches a green must
// top out above that green's surface, or it is not a wall from up there.
//
// `Rise` shipped with 0.5-unit rails alongside a green raised a full unit.

/** Do two boxes overlap in plan, allowing for edges that merely touch? */
function abut(a: Box, b: Box): boolean {
  const slack = 0.05
  return (
    Math.abs(a.x - b.x) <= (a.w + b.w) / 2 + slack &&
    Math.abs(a.z - b.z) <= (a.d + b.d) / 2 + slack
  )
}

/** Rails that stop below a green they run alongside, as `wall -> green` pairs. */
function shortRails(hole: Hole): string[] {
  const out: string[] = []
  for (const w of hole.boxes) {
    if (w.surface !== 'wall') continue
    for (const g of hole.boxes) {
      // Ramps are skipped: their surface height varies along their length, so
      // "the green's top" is not one number. Every ramp in this course runs
      // between two flat greens that are checked.
      if (g.surface !== 'green' || g.tiltX || g.tiltZ) continue
      if (!abut(w, g)) continue
      const railTop = w.y + w.h / 2
      const greenTop = g.y + g.h / 2
      if (railTop <= greenTop + 1e-6) {
        out.push(`rail topping at ${railTop.toFixed(2)} beside a green at ${greenTop.toFixed(2)}`)
      }
    }
  }
  return out
}

for (const { course, hole } of ALL) {
  const short = shortRails(hole)
  check(`${course} ${hole.name}: every rail clears the green it edges`, short.length === 0, short[0])
}

{
  // Every rail flattened to the default height and dropped to the lower green,
  // which is how `Rise` shipped: correct alongside the tee, and no edge at all
  // once the course climbs away from it.
  // By name, not index: #141 put holes in front of it, and `HOLES[2]` quietly
  // became the Elbow — a flat hole, so the control would have tested nothing.
  const rise = HOLES.find((h) => h.name === 'Rise')!
  const lowRails: Hole = {
    ...rise,
    name: 'Rise (short rails)',
    boxes: rise.boxes.map((b) => (b.surface === 'wall' ? { ...b, y: 0.25, h: 0.5 } : b)),
  }
  check(
    'a rail that stops below its green is caught',
    shortRails(lowRails).length > 0,
    `${shortRails(lowRails).length} found`,
  )
}

// --- the cup is on the surface the ball arrives on -------------------------

for (const { course, hole } of ALL) {
  const beneath = hole.boxes.filter(
    (b) =>
      b.surface === 'green' &&
      !b.tiltX &&
      !b.tiltZ &&
      Math.abs(hole.cup.x - b.x) <= b.w / 2 - CUP_RADIUS &&
      Math.abs(hole.cup.z - b.z) <= b.d / 2 - CUP_RADIUS &&
      Math.abs(hole.cup.y - (b.y + b.h / 2)) < 1e-6,
  )
  check(`${course} ${hole.name}: the cup sits on a flat green`, beneath.length > 0)
  // Of turf (#197). The cup's lining and collar are drawn for turf, and a
  // cup in a drift would be a cup nobody could putt at.
  check(`${course} ${hole.name}: and the green is turf`, beneath.length > 0 && beneath.every((b) => (b.ground ?? 'turf') === 'turf'))
}

// --- ice, snow and sand lie flat (#197) -------------------------------------
//
// A ground changes the ball's resistance, and the at-rest detector's window is
// derived from how fast a ball gathers speed on the gentlest *turf* ramp. A
// drift on a slope would slow a ball the detector expects to be speeding up;
// ice on one would send it down faster than any rail was built for. So every
// ground but turf is flat, and this says so of every box on every course.

/** Greens of another ground that are tilted, as names. */
function tiltedGrounds(hole: Hole): string[] {
  return hole.boxes
    .filter((b) => b.surface === 'green' && (b.ground ?? 'turf') !== 'turf' && (b.tiltX || b.tiltZ))
    .map((b) => `${b.ground} tilted at ${(b.tiltX ?? b.tiltZ ?? 0).toFixed(2)}`)
}
for (const { course, hole } of ALL) {
  const tilted = tiltedGrounds(hole)
  check(`${course} ${hole.name}: its ice, snow and sand lie flat`, tilted.length === 0, tilted[0])
}
{
  const rise = HOLES.find((h) => h.name === 'Rise')!
  const icy: Hole = { ...rise, boxes: rise.boxes.map((b) => (b.tiltX ? { ...b, ground: 'ice' as Ground } : b)) }
  check('an iced ramp is caught', tiltedGrounds(icy).length > 0, tiltedGrounds(icy)[0])
}

// --- each new course uses what it is about (#197) ---------------------------

{
  const grounds = (id: string) => new Set(COURSES.find((c) => c.id === id)!.holes.flatMap((h) => h.boxes.map((b) => b.ground ?? 'turf')))
  check('the Parkland is all turf, as it shipped', [...grounds('parkland')].join() === 'turf')
  check('the Alpine course has ice and snow', grounds('alpine').has('ice') && grounds('alpine').has('snow'))
  check('the Desert has sand', grounds('desert').has('sand'))
  const names = ALL.map((h) => h.hole.name)
  check('no two holes on any course share a name', new Set(names).size === names.length, `${names.length} holes`)
}

console.log(ok ? '\nALL MINIGOLF COURSE CHECKS PASS' : '\nMINIGOLF COURSE CHECKS FAILED')
process.exit(ok ? 0 : 1)
