// Tube Runner's track-space rules, without a browser (#189).
//
//   npx tsx tube-runner/course_test.ts
//
// Milestones 1 to 5 are the split and the deck: distance, lateral movement, a
// speed curve keyed on distance, the jump's parabola, the lanes, the pit, the
// barrel and the escalating obstacle schedule. The bend's path and its gate
// are arithmetic too, and `bend_test.ts` holds those; what is checkable here
// is that the rules at the seam — the deck's edge, the lane boundaries, the
// rate, and the obstacle schedule — say what the generator will assume.
import {
  ALT,
  BARREL_HEIGHT,
  BARREL_REACH,
  BEAT,
  BENDS,
  DECK_HALF,
  EDGE_MARGIN,
  FIRST_HAZARD_LEAD,
  GRAVITY,
  REACTION,
  RESPAWN_LEAD,
  HURDLE_HEIGHT,
  JUMP_V0,
  LANE_RATE,
  LANE_WIDTH,
  OBSTACLE_FIRST,
  RESPAWN_GAP,
  OBSTACLES_PER_PERIOD,
  OPENING,
  PERIOD,
  PIT_DEPTH,
  PIT_REACH,
  SPEED_CAP,
  BEND_GATE_LENGTH,
  clampToDeck,
  createCourse,
  createPlayer,
  distanceAtTime,
  firstObstacleIndex,
  hitsBarrel,
  hitsHurdle,
  hitsPit,
  laneAt,
  obstacleAt,
  pitWindow,
  requestLane,
  speedAt,
  stepPlayer,
  timeToDistance,
  type Course,
  type Track,
} from './course'

let ok = true
const check = (name: string, pass: boolean, note = '') => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ` — ${note}` : ''}`)
}

// ------------------------------------------------------------------ speed

check('the run opens at the base speed', speedAt(0) === 7, `${speedAt(0)}`)
check(
  'the ramp reaches the cap at the distance the old curve did',
  speedAt(192) === SPEED_CAP,
  `${speedAt(192)} at 192 u, cap ${SPEED_CAP}`,
)
check('and stays there', speedAt(5000) === SPEED_CAP, `${speedAt(5000)}`)
check('a negative distance cannot go below the base', speedAt(-40) === 7, `${speedAt(-40)}`)

let climbing = true
let previous = speedAt(0)
for (let s = 0; s <= 240; s += 3) {
  const v = speedAt(s)
  if (v < previous) climbing = false
  previous = v
}
check('and the curve never falls', climbing)

// ------------------------------------------------------------------- deck

const limit = DECK_HALF - EDGE_MARGIN
check('the deck clamps at its edge minus the body margin', clampToDeck(99) === limit, `${limit}`)
check('and at the same place on the other side', clampToDeck(-99) === -limit)
check('the middle is untouched', clampToDeck(0) === 0)
check('a point inside the deck is untouched', clampToDeck(0.9) === 0.9)

// ------------------------------------------------------------------- lanes

check('the middle is lane 0', laneAt(0) === 0)
check('just inside the boundary is still lane 0', laneAt(LANE_WIDTH * 0.49) === 0)
check(
  'just past it is lane 1',
  laneAt(LANE_WIDTH * 0.51) === 1,
  `${laneAt(LANE_WIDTH * 0.51)} at ${(LANE_WIDTH * 0.51).toFixed(2)}`,
)
check('a lane centre is its own lane', laneAt(-LANE_WIDTH) === -1)
check('and the deck edge is the outer lane', laneAt(-limit) === -1)

// A floor-based lane would call 0.61 the middle lane even though it is nearer
// the right one, which is the control for the two boundary checks above.
const floorLane = (x: number) => Math.floor(x / LANE_WIDTH)
check(
  'the boundary is halfway, not at the lane centre (control)',
  floorLane(LANE_WIDTH * 0.51) === 0,
  'a floor-based lane passes the old assertion and fails this one',
)

// ----------------------------------------------------------------- tracks

{
  const opening = createCourse(OPENING)
  const alt = createCourse(ALT)

  check(
    'the alternate keeps the opening period',
    Math.abs(alt.period - opening.period) < 1e-9,
    `${alt.period.toFixed(3)} u`,
  )
  const altAngles = alt.bends.map((bend) => Math.round((bend.angle * 180) / Math.PI))
  const openingAngles = opening.bends.map((bend) => Math.round((bend.angle * 180) / Math.PI))
  const altStraights = alt.layout.filter((chunk) => chunk.kind === 'straight').map((chunk) => chunk.length)
  const openingStraights = opening.layout
    .filter((chunk) => chunk.kind === 'straight')
    .map((chunk) => chunk.length)
  check(
    'the alternate changes the bend order, not just the sides',
    altAngles.join(',') === '45,30,45,30' && openingAngles.join(',') === '30,30,45,45',
    `${altAngles.join('/')} against the opening's ${openingAngles.join('/')}`,
  )
  check(
    'and the straight lengths change with it',
    altStraights.join(',') === '30,26,26,30' && openingStraights.join(',') === '30,26,30,26',
    `${altStraights.join('/')} against the opening's ${openingStraights.join('/')}`,
  )

  const gateRunner = createPlayer()
  gateRunner.s = alt.bends[0].start + 0.01
  gateRunner.lane = alt.bends[0].outside
  check(
    'the alternate opens with a 45 degree left sweep, walling the right lane',
    alt.bends[0].outside === 1 && alt.bends[0].angle > opening.bends[0].angle && alt.hitsGate(gateRunner),
    `outside lane ${alt.bends[0].outside} at ${alt.bends[0].start.toFixed(1)} u`,
  )
  gateRunner.lane = -1
  check('and the inside lane is clear there', !alt.hitsGate(gateRunner), 'lane -1')

  const openingFork = opening.forkAt(
    opening.chunkAt(opening.bends[0].start + opening.period + 1e-6),
  )
  const altFork = alt.forkAt(alt.chunkAt(alt.bends[0].start + alt.period + 1e-6))
  check(
    'the first fork still opens the right branch',
    openingFork?.open === 1 && altFork?.open === 1,
    `${openingFork?.open} against ${altFork?.open}`,
  )
  // Both presets now open with a 30 u straight, because a first hazard two
  // seconds in needs the room before its gate. The alternate's variety is the
  // sharper bend order and the two 26s after it, not an earlier fork.
  check(
    "the first fork arrives where the opening's does",
    Boolean(openingFork && altFork && Math.abs(openingFork.entry - altFork.entry) < 1e-9),
    `${altFork?.entry.toFixed(3)} u against ${openingFork?.entry.toFixed(3)} u`,
  )

  const demands = (course: ReturnType<typeof createCourse>) => {
    const out: { s: number; kind: string }[] = []
    for (let i = 0; course.obstacleAt(i).s < 2 * course.period; i++) {
      const obstacle = course.obstacleAt(i)
      out.push({ s: obstacle.s, kind: obstacle.kind })
    }
    for (let cycle = 0; cycle <= 1; cycle++) {
      for (const bend of course.bends) {
        const s = bend.start + cycle * course.period
        out.push({ s, kind: course.forkAt(course.chunkAt(s)) ? 'fork' : 'gate' })
      }
    }
    out.sort((a, b) => a.s - b.s)
    return out.filter((demand, i) => i === 0 || Math.abs(demand.s - out[i - 1].s) > 1e-6)
  }

  /** Every track preset must pass these, not only the one being edited. */
  const inspectPreset = (track: Track) => {
    const course = createCourse(track)
    const straightCount = course.layout.filter((chunk) => chunk.kind === 'straight').length
    const placements = track.obstacleOffsets.map((offset) => {
      const ref = course.chunkAt(offset)
      const clearance = Math.min(offset - ref.start, ref.start + ref.spec.length - offset)
      return {
        offset,
        kind: ref.spec.kind,
        clear:
          ref.spec.kind === 'straight' &&
          offset >= 0 &&
          offset < course.period &&
          clearance >= 1,
        index: ref.index,
      }
    })
    const used = new Set(placements.filter((placement) => placement.clear).map((p) => p.index))
    const slotsOk =
      track.obstacleOffsets.length === straightCount &&
      placements.every((placement) => placement.clear) &&
      used.size === straightCount

    const list = demands(course)
    let closest = Infinity
    let closestPair = ''
    for (let i = 1; i < list.length; i++) {
      const gap = list[i].s - list[i - 1].s
      if (gap < closest) {
        closest = gap
        closestPair = `${list[i - 1].kind} ${list[i - 1].s.toFixed(1)} -> ${list[i].kind} ${list[i].s.toFixed(1)}`
      }
    }

    const exits = course.bends.map((bend) => {
      const exit = bend.start + bend.length
      const next = list.find((demand) => demand.s > exit + 1e-9)
      return { exit, gap: next ? next.s - exit : -Infinity, next }
    })
    const tightest = exits.reduce((a, b) => (b.gap < a.gap ? b : a))

    // The lead-in is a time, so it is the ramp's integral to the first slot,
    // not the slot's distance over the opening speed.
    const firstOffset = Math.min(...track.obstacleOffsets)
    const lead = timeToDistance(firstOffset)
    const firstGate =
      course.bends.find((bend) => bend.start > firstOffset)?.start ??
      course.bends[0].start + course.period

    return {
      slotsOk,
      slotNote: placements
        .map((placement) => `${placement.offset}:${placement.kind}${placement.clear ? '' : '!'}`)
        .join(' '),
      closest,
      closestPair,
      exitsOk: exits.every((entry) => entry.gap / SPEED_CAP >= BEAT),
      exitNote:
        `${(tightest.gap / SPEED_CAP).toFixed(2)} s at ${tightest.exit.toFixed(1)} u` +
        ` before ${tightest.next?.kind ?? 'nothing'}`,
      firstOffset,
      lead,
      leadOk: lead >= FIRST_HAZARD_LEAD,
      firstPair: firstGate - firstOffset,
    }
  }

  const checkPreset = (name: string, track: Track) => {
    const report = inspectPreset(track)
    check(
      `${name}: one obstacle slot per straight, clear of both ends`,
      report.slotsOk,
      report.slotNote,
    )
    check(
      `${name}: closest two demands keep a beat`,
      report.closest / SPEED_CAP >= BEAT,
      `${report.closest.toFixed(2)} u = ${(report.closest / SPEED_CAP).toFixed(2)} s, ${report.closestPair}`,
    )
    check(
      `${name}: every bend exit keeps a beat before the next demand`,
      report.exitsOk,
      report.exitNote,
    )
    check(
      `${name}: the first hazard arrives ${FIRST_HAZARD_LEAD} s in`,
      report.leadOk,
      `${report.firstOffset} u = ${report.lead.toFixed(2)} s at the ramp`,
    )
    return report
  }

  checkPreset('opening', OPENING)
  const altReport = checkPreset('alternate', ALT)
  check(
    "the alternate's first gate is not its tightest pair",
    altReport.firstPair > altReport.closest + 1e-9,
    `${altReport.firstPair.toFixed(2)} u = ${(altReport.firstPair / SPEED_CAP).toFixed(2)} s` +
      ` to the gate, against its tightest ${altReport.closest.toFixed(2)} u`,
  )

  // The invariant has to reject a bad track, or it is only decoration.
  const onBend = inspectPreset({ layout: OPENING.layout, obstacleOffsets: [16, 30, 86, 127] })
  check(
    'the preset invariant rejects a slot on a bend (control)',
    !onBend.slotsOk &&
      onBend.slotNote.includes('30:bend!') &&
      onBend.closest / SPEED_CAP >= BEAT,
    `${onBend.slotNote}; gaps still pass`,
  )
  const tooClose = inspectPreset({ layout: OPENING.layout, obstacleOffsets: [25, 50, 86, 127] })
  check(
    'and rejects a slot too close to the gate (control)',
    tooClose.slotsOk &&
      Math.abs(tooClose.closest - 5) < 1e-9 &&
      tooClose.closestPair === 'hurdle 25.0 -> gate 30.0',
    `${tooClose.closest.toFixed(2)} u, ${tooClose.closestPair}`,
  )
  const tooSoon = inspectPreset({ layout: OPENING.layout, obstacleOffsets: [12, 50, 86, 127] })
  check(
    'and rejects a first hazard under two seconds out (control)',
    tooSoon.slotsOk && !tooSoon.leadOk,
    `${tooSoon.firstOffset} u = ${tooSoon.lead.toFixed(2)} s, placement still passes`,
  )
}

// ------------------------------------------------------------------ motion

{
  const p = createPlayer()
  stepPlayer(p, 7, 0.5)
  check('distance advances at the speed it is given', Math.abs(p.s - 3.5) < 1e-9, `${p.s}`)
  check('and no input leaves the runner where they were', p.x === 0 && p.lane === 0)
}
{
  const p = createPlayer()
  requestLane(p, 1)
  stepPlayer(p, 7, 0.1)
  check(
    'a lane tap walks at the rate the lane bound assumes',
    Math.abs(p.x - LANE_RATE * 0.1) < 1e-9,
    `${p.x.toFixed(3)} against ${(LANE_RATE * 0.1).toFixed(3)}`,
  )
  check('and is still the middle lane until halfway', p.lane === 0, `${p.lane} at ${p.x.toFixed(2)} u`)
}
{
  const p = createPlayer()
  requestLane(p, 1)
  for (let i = 0; i < 30; i++) stepPlayer(p, 7, 1 / 60)
  check('a lane tap arrives at the next lane centre', Math.abs(p.x - LANE_WIDTH) < 1e-9, `${p.x}`)
  check('and the lane follows the body', p.lane === 1, `${p.lane}`)
  requestLane(p, 1)
  for (let i = 0; i < 30; i++) stepPlayer(p, 7, 1 / 60)
  check(
    'a tap outward from the outer lane cannot leave the deck',
    Math.abs(p.x - LANE_WIDTH) < 1e-9,
    `${p.x} against the lane centre ${LANE_WIDTH}`,
  )
}
{
  const p = createPlayer()
  requestLane(p, -1)
  for (let i = 0; i < 30; i++) stepPlayer(p, 7, 1 / 60)
  requestLane(p, -1)
  for (let i = 0; i < 30; i++) stepPlayer(p, 7, 1 / 60)
  check('two taps reach the other outer lane', Math.abs(p.x + LANE_WIDTH) < 1e-9, `${p.x}`)
  check('in the other lane', p.lane === -1, `${p.lane}`)
  check('and the deck clamp is never needed', Math.abs(p.x) < limit, `${limit} available`)
}

// ------------------------------------------------------------------- jump

{
  const p = createPlayer()
  check('a run starts on the deck', p.y === 0 && !p.airborne)
  stepPlayer(p, 7, 1 / 60, true)
  check('a jump leaves the deck', p.airborne && p.y > 0, `${p.y.toFixed(3)} u`)

  let apex = p.y
  let frames = 1
  while (p.airborne && frames < 400) {
    stepPlayer(p, 7, 1 / 60)
    apex = Math.max(apex, p.y)
    frames++
  }
  check(
    'the apex is the 0.82 u DESIGN.md derives',
    Math.abs(apex - 0.817) < 0.02,
    `${apex.toFixed(3)} u`,
  )
  check(
    'and it lands within a frame of the 0.467 s it derives',
    Math.abs(frames / 60 - 0.467) < 0.02,
    `${(frames / 60).toFixed(3)} s sampled at 60 Hz`,
  )
  check('then lands back on the deck', !p.airborne && p.y === 0)
}
{
  const p = createPlayer()
  stepPlayer(p, 7, 1 / 60, true)
  const first = p.y
  stepPlayer(p, 7, 1 / 60, true)
  check(
    'a jump pressed again in the air does not extend the arc',
    p.airborne && p.y > first,
    `${first.toFixed(3)} -> ${p.y.toFixed(3)} u`,
  )
}

// -------------------------------------------------------------- the mix

const schedule = Array.from({ length: OBSTACLES_PER_PERIOD * 4 }, (_, i) => obstacleAt(i))
const kinds = (from: number, count: number) =>
  schedule
    .slice(from, from + count)
    .map((o) => o.kind)
    .join(',')

check(
  'the opening hazard is two seconds in, by the ramp\'s own clock',
  timeToDistance(OBSTACLE_FIRST) > 2,
  `${timeToDistance(OBSTACLE_FIRST).toFixed(2)} s at ${OBSTACLE_FIRST} u`,
)
check(
  "the opening period is milestone 4's tutorial: two hurdles, an arch, a barrel",
  kinds(0, 4) === 'hurdle,hurdle,arch,barrel',
  kinds(0, 4),
)
check('the next period adds the pit', kinds(4, 4) === 'pit,hurdle,arch,barrel', kinds(4, 4))
check(
  'and every later period holds all four kinds',
  [2, 3].every((cycle) => new Set(schedule.slice(cycle * 4, cycle * 4 + 4).map((o) => o.kind)).size === 4),
  [2, 3].map((c) => kinds(c * 4, 4)).join(' | '),
)
check(
  'the obstacle slots repeat with the period',
  schedule.every((o, i) => {
    const next = obstacleAt(i + OBSTACLES_PER_PERIOD)
    return Math.abs(next.s - (o.s + PERIOD)) < 1e-9
  }),
  `${obstacleAt(OBSTACLES_PER_PERIOD).s.toFixed(2)} against ${(OBSTACLE_FIRST + PERIOD).toFixed(2)}`,
)
check(
  'and the mix repeats every three periods after the first',
  [4, 5, 6, 7].every(
    (i) => obstacleAt(i).kind === obstacleAt(i + 3 * OBSTACLES_PER_PERIOD).kind,
  ),
  [4, 5, 6, 7]
    .map((i) => `${obstacleAt(i).kind}=${obstacleAt(i + 3 * OBSTACLES_PER_PERIOD).kind}`)
    .join(' '),
)

{
  let closest = Infinity
  let pair = ''
  for (let i = 1; i < schedule.length; i++) {
    const gap = schedule[i].s - schedule[i - 1].s
    if (gap < closest) {
      closest = gap
      pair = `${schedule[i - 1].kind} ${schedule[i - 1].s.toFixed(2)} -> ${schedule[i].kind} ${schedule[i].s.toFixed(2)}`
    }
  }
  check(
    'the closest two obstacles are still a beat apart at the cap (bound 2)',
    closest / SPEED_CAP >= BEAT,
    `${closest.toFixed(2)} u = ${(closest / SPEED_CAP).toFixed(2)} s, ${pair}`,
  )
}

{
  let closest = Infinity
  let pair = ''
  for (const obstacle of schedule) {
    const cycle = Math.floor(obstacle.s / PERIOD)
    const gate = Math.min(
      ...BENDS.map((bend) => bend.start + cycle * PERIOD).filter((s) => s > obstacle.s),
    )
    const gap = gate - obstacle.s
    if (gap < closest) {
      closest = gap
      pair = `${obstacle.kind} ${obstacle.s.toFixed(2)} -> gate ${gate.toFixed(2)}`
    }
  }
  check(
    'and the gate after every obstacle is a beat past it',
    closest / SPEED_CAP >= BEAT,
    `${closest.toFixed(2)} u = ${(closest / SPEED_CAP).toFixed(2)} s, ${pair}`,
  )
}

const barrels = schedule.filter((o) => o.kind === 'barrel')
check(
  'the first barrel blocks the middle lane, so the first one is felt',
  barrels[0]?.lane === 0,
  `lane ${barrels[0]?.lane}`,
)
check(
  'and the barrels rotate through all three lanes',
  new Set(barrels.slice(0, 3).map((o) => o.lane)).size === 3,
  barrels.slice(0, 3).map((o) => o.lane).join(' '),
)
check(
  'no three obstacles in a row share a kind, so three of each pool is enough',
  schedule.every(
    (o, i) => i < 2 || o.kind !== schedule[i - 1].kind || o.kind !== schedule[i - 2].kind,
  ),
  schedule
    .slice(0, 8)
    .map((o) => o.kind)
    .join(','),
)
check('the pool begins at the first obstacle', firstObstacleIndex(0, 6) === 0)
check('and moves on once one is behind it', firstObstacleIndex(23, 6) === 1, `${firstObstacleIndex(23, 6)}`)
check(
  'and skips to the next period once the last is behind it',
  firstObstacleIndex(PERIOD + 20, 6) === OBSTACLES_PER_PERIOD,
  `${firstObstacleIndex(PERIOD + 20, 6)}`,
)

// ------------------------------------------------------------- the hurdle

{
  const p = createPlayer()
  p.s = 15.7
  check('a runner on the deck inside the reach hits the hurdle', hitsHurdle(p, 16))
  p.y = HURDLE_HEIGHT
  check('and clears it with the feet level with its top', !hitsHurdle(p, 16), `${p.y} u`)
  p.y = 0
  p.s = 16.41
  check('and is clear just past the reach', !hitsHurdle(p, 16), `${p.s} u`)
}

// --------------------------------------------------------------- the pit

{
  const p = createPlayer()
  p.s = 16
  check('a runner on the deck over a pit falls', hitsPit(p, 16))
  p.y = 0.1
  check('and any height above the deck clears it', !hitsPit(p, 16), `${p.y} u`)
  p.y = 0
  p.s = 16 + PIT_REACH + 0.01
  check('the far lip is past the reach', !hitsPit(p, 16), `${p.s.toFixed(2)} u`)

  const speeds = [7, 8, 9, 10, 11, 12, 13, 14]
  // `map(pitWindow)` would pass each index as the pit depth; the lambda is
  // the check, not a style choice.
  check(
    'the pit leaves a take-off window of at least 150 ms at every speed',
    speeds.every((v) => pitWindow(v) >= 0.15),
    `${Math.min(...speeds.map((v) => pitWindow(v))).toFixed(3)} s narrowest`,
  )
  check(
    'the window is the 267 ms at 7 u/s and 367 ms at the cap the arithmetic gives',
    Math.abs(pitWindow(7) - 0.267) < 0.002 && Math.abs(pitWindow(14) - 0.367) < 0.002,
    `${pitWindow(7).toFixed(3)} / ${pitWindow(14).toFixed(3)} s`,
  )
  check(
    'bound-7 control: a 3.2 u pit fails the window at 7 u/s',
    pitWindow(7, 3.2) < 0.15,
    `${(pitWindow(7, 3.2) * 1000).toFixed(0)} ms, against ${PIT_DEPTH} u in the course`,
  )
}

// ------------------------------------------------------------ the barrel

{
  const p = createPlayer()
  p.s = 16
  check('a barrel stops the runner in its lane', hitsBarrel(p, 16, 0))
  p.lane = 1
  check('and the next lane is clear', !hitsBarrel(p, 16, 0))
  p.lane = 0
  p.y = 0.8
  const apex = (JUMP_V0 * JUMP_V0) / (2 * GRAVITY)
  check(
    'jumping does not clear it: the barrel is taller than the apex plus the body',
    hitsBarrel(p, 16, 0) && BARREL_HEIGHT > apex + 0.5,
    `${BARREL_HEIGHT} u barrel against a ${apex.toFixed(2)} u apex and a 0.5 u body`,
  )
  p.y = 0
  p.s = 16 - BARREL_REACH - 0.01
  check('the near lip is outside the reach', !hitsBarrel(p, 16, 0), `${p.s.toFixed(2)} u`)
}

// -------------------------------------------------------------- the respawn
//
// A life puts the runner back in front of the demand that killed them, with
// `RESPAWN_LEAD` seconds of clear road. Both halves are checkable without a
// browser: where the point lands for every crash distance in two periods, and
// that a naive placement fails the same checks.

{
  check(
    'the ramp clock runs both ways',
    [0, 1, 8, 50, 191.9, 192, 300, 1200].every(
      (d) => Math.abs(distanceAtTime(timeToDistance(d)) - d) < 1e-6,
    ),
    'distanceAtTime(timeToDistance(d)) = d to a millionth',
  )
  check(
    'a respawn gets the beat plus the turn-around',
    Math.abs(RESPAWN_LEAD - (BEAT + REACTION)) < 1e-9 && RESPAWN_LEAD > BEAT,
    `${RESPAWN_LEAD} s, against a ${BEAT} s beat`,
  )

  /**
   * Every demand a respawn has to stay clear of.
   *
   * Read from the course's own schedule, not from the placement code: an
   * obstacle's body, a bend's gate for its first three units, and a fork for
   * the whole bend it splits — the middle lane is a hole the length of it.
   */
  const demandsIn = (course: Course, from: number, to: number) => {
    const spans: { start: number; end: number }[] = []
    for (let i = Math.max(0, course.firstObstacleIndex(from) - 1); i < 400; i++) {
      const obstacle = course.obstacleAt(i)
      if (obstacle.s > to) break
      if (obstacle.s >= from - 1) {
        spans.push({ start: obstacle.s - 0.8, end: obstacle.s + 0.8 })
      }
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

  for (const [name, track] of [
    ['opening', OPENING],
    ['alternate', ALT],
  ] as const) {
    const course = createCourse(track)
    let worst = Infinity
    let points = 0
    let misplaced = ''
    let short = ''

    for (let at = 0; at <= 2 * course.period; at += 0.25) {
      const p = course.respawnAt(at)
      const spans = demandsIn(course, Math.max(0, p - 1), p + 60)
      const inside = spans.find((span) => p > span.start + 1e-9 && p < span.end - 1e-9)
      const next = spans.find((span) => span.start >= p - 1e-9)
      const lead = next ? timeToDistance(next.start) - timeToDistance(p) : Infinity
      points++
      if (lead < worst) worst = lead
      if (!misplaced && (p < 0 || p > at + 1e-9 || inside)) {
        misplaced = `at ${at.toFixed(2)} u came back to ${p.toFixed(2)} u${
          inside ? `, inside ${inside.start.toFixed(1)}-${inside.end.toFixed(1)} u` : ''
        }`
      }
      if (!short && lead < RESPAWN_LEAD - 1e-6) {
        short = `at ${at.toFixed(2)} u: ${lead.toFixed(2)} s to ${next?.start.toFixed(1)} u`
      }
    }

    check(
      `${name}: every crash point comes back behind it and clear of every demand`,
      !misplaced,
      misplaced || `${points} crash points across two periods`,
    )
    check(
      `${name}: and with the respawn's lead of clear road`,
      !short,
      short || `${worst.toFixed(2)} s at the tightest, against ${RESPAWN_LEAD} s`,
    )
  }

  // A second death at the same demand comes back *past* it. Without that, a
  // player who does not read one hazard spends all three lives on it, which
  // is the loop this check exists to catch.
  for (const [name, track] of [
    ['opening', OPENING],
    ['alternate', ALT],
  ] as const) {
    const course = createCourse(track)
    let behind = ''
    let short = ''
    let seen = 0
    for (let at = 0; at <= 2 * course.period; at += 0.25) {
      const killer = course.demandAt(at)
      if (!killer) continue
      seen++
      const past = course.respawnAt(at, 'past')
      const spans = demandsIn(course, Math.max(0, past - 1), past + 60)
      const next = spans.find((span) => span.start >= past - 1e-9)
      const lead = next ? timeToDistance(next.start) - timeToDistance(past) : Infinity
      const skipped = spans.filter((span) => span.start > killer.end && span.end < past).length
      // Just past it, and never more than one demand on: the bend a fork sits
      // in is long enough that its exit is closer than a beat to the next
      // demand, which is the one case that has to skip.
      const far = skipped === 0 && past > killer.end + RESPAWN_GAP + 1e-9
      if (!behind && (past <= killer.end + 1e-9 || skipped > 1 || far)) {
        behind =
          `at ${at.toFixed(2)} u came back to ${past.toFixed(2)} u from ` +
          `${killer.start.toFixed(1)}-${killer.end.toFixed(1)} u, ${skipped} demands skipped`
      }
      if (!short && lead < BEAT - 1e-6) {
        short = `at ${at.toFixed(2)} u: ${lead.toFixed(2)} s to ${next?.start.toFixed(1)} u`
      }
    }
    check(
      `${name}: a second death at one demand comes back just past it`,
      !behind,
      behind || `${seen} deaths at a demand, none left in front of the killer`,
    )
    check(
      `${name}: and leaves at least a beat before the next demand`,
      !short,
      short || `${BEAT} s of clear road at the tightest`,
    )
  }

  // The demand that killed you is the one you meet again, not one you skip.
  const openingCourse = createCourse(OPENING)
  check(
    'the first hurdle is answered again, not passed',
    openingCourse.respawnAt(OBSTACLE_FIRST) < OBSTACLE_FIRST,
    `${openingCourse.respawnAt(OBSTACLE_FIRST).toFixed(2)} u against ${OBSTACLE_FIRST} u`,
  )
  check(
    'so is the first gate',
    openingCourse.respawnAt(BENDS[0].start + 0.5) < BENDS[0].start,
    `${openingCourse.respawnAt(BENDS[0].start + 0.5).toFixed(2)} u against ${BENDS[0].start} u`,
  )
  const forkEntry = openingCourse.period + BENDS[0].start
  check(
    'and a crash inside a fork comes back before its entry, not into the gap',
    openingCourse.respawnAt(forkEntry + 5) < forkEntry,
    `${openingCourse.respawnAt(forkEntry + 5).toFixed(2)} u against the entry at ${forkEntry.toFixed(2)} u`,
  )

  // Controls: placements a first draft would write, and the checks above fail
  // them. A fixed distance back is short of the lead at the first hurdle, and
  // two units back from inside a fork lands in the split.
  check(
    'control: the retry stays in front of the hurdle the past placement leaves behind',
    openingCourse.respawnAt(OBSTACLE_FIRST) < OBSTACLE_FIRST &&
      openingCourse.respawnAt(OBSTACLE_FIRST, 'past') > OBSTACLE_FIRST + 0.8,
    `${openingCourse.respawnAt(OBSTACLE_FIRST).toFixed(2)} u retry against ` +
      `${openingCourse.respawnAt(OBSTACLE_FIRST, 'past').toFixed(2)} u past`,
  )
  check(
    'control: a fixed 2 u back is short of the lead at the first hurdle',
    timeToDistance(OBSTACLE_FIRST) - timeToDistance(OBSTACLE_FIRST - 2) < RESPAWN_LEAD,
    `${(timeToDistance(OBSTACLE_FIRST) - timeToDistance(OBSTACLE_FIRST - 2)).toFixed(2)} s`,
  )
  check(
    'control: and 2 u back from inside a fork lands in the split',
    demandsIn(openingCourse, forkEntry + 3, forkEntry + 8).some(
      (span) => forkEntry + 3 > span.start && forkEntry + 3 < span.end,
    ),
    `${(forkEntry + 3).toFixed(2)} u, fork ${forkEntry.toFixed(2)}-${(forkEntry + BENDS[0].length).toFixed(2)} u`,
  )
}

console.log(ok ? '\nALL COURSE CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
