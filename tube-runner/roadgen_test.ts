// The rules of Deck Runner's generated road detail (#201).
//
//   npx tsx tube-runner/roadgen_test.ts
//
// The detail is decoration, so its first rule is that it cannot be read as a
// rule: a deck mark is darker than the deck, a wall detail is never brighter
// than the scenery, and a kerb stud is still below the deck. Its second rule
// is that it does not repeat with the course: the road is dealt from absolute
// distance, not from the 153.9 m period or the 76.8 m scenery pool.
//
// The test also plays the part of the player: it walks 3 km of road, including
// every demand of the opening track, and holds every mark clear of a gate, a
// pit and a fork. The control at the end deals the same road from a 77-cell
// loop, and the no-repeat check must see it as a repeat.
import { DECK_HALF, LANE_WIDTH, OPENING, createCourse } from './course'
import {
  DECK_CELL,
  DECK_DEMAND_CLEAR,
  DECK_MARK_LIMIT,
  DECK_TONE,
  KERB_CELL,
  KERB_TONE,
  LAMP_JITTER,
  LAMP_BASE,
  LANDMARK_BASE,
  LANDMARK_FIRST,
  LANDMARK_JITTER,
  ROAD_SEED,
  WALL_THETA_MAX,
  WALL_THETA_MIN,
  WALL_TONE,
  deckWearAt,
  kerbDetailAt,
  lampAt,
  landmarkAt,
  wallDetailAt,
  type DeckKind,
  type DeckMark,
  type WallDetail,
} from './roadgen'
import {
  DECK_LUMA,
  HAZARD_LUMA,
  KERB_LUMA,
  MARK_LUMA,
  PROP_LUMA,
  WALL_LUMA,
  luma,
  zoneDeck,
  zoneIndexAt,
  zoneKerb,
  zoneWall,
  ZONES,
} from './zones'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const course = createCourse(OPENING)

/**
 * The drawing layer's demand margin, sampled so a 1.6 m span cannot slip
 * between two reads.
 */
function nearDemand(s: number, margin: number): boolean {
  const step = margin / 2
  for (let d = -margin; d <= margin + 1e-9; d += step) {
    if (course.demandAt(s + d)) return true
  }
  return false
}

const axis = Math.sqrt(2.2 * 2.2 - DECK_HALF * DECK_HALF)
const wallRadius = 2.2 - 0.08

// --- the deck ---------------------------------------------------------------

{
  const cells = 1500
  const all: { cell: number; mark: DeckMark }[] = []
  for (let cell = 0; cell < cells; cell++) {
    const mark = deckWearAt(cell)
    if (mark) all.push({ cell, mark })
  }

  check(
    'the deck is worn in stretches rather than in even confetti',
    all.length / (cells * DECK_CELL) * 100 >= 10 && all.length / (cells * DECK_CELL) * 100 <= 45,
    `${(all.length / (cells * DECK_CELL) * 100).toFixed(1)} marks per 100 m`,
  )
  check(
    'every mark stays on the deck',
    all.every(({ mark }) => Math.abs(mark.x) + mark.width / 2 <= DECK_MARK_LIMIT + 1e-9),
    `${all.length} marks`,
  )
  check(
    'and none crosses a lane dash',
    all.every(({ mark }) => Math.abs(Math.abs(mark.x) - LANE_WIDTH / 2) >= mark.width / 2 + 0.06 - 1e-9),
  )
  check(
    'every mark keeps its own cell',
    all.every(({ cell, mark }) => mark.s >= cell * DECK_CELL && mark.s < (cell + 1) * DECK_CELL),
  )
  check(
    'and its length is a mark, not a lane',
    all.every(({ mark }) => mark.length >= 0.3 && mark.length <= 2.2),
  )

  const bright = Math.max(...Object.values(DECK_TONE))
  check('a deck mark is always darker than the deck', bright < 1, `brightest ${bright}`)
  check(
    'and darker than the lane markings and the hazard',
    bright * DECK_LUMA < MARK_LUMA && bright * DECK_LUMA < HAZARD_LUMA,
    `${(bright * DECK_LUMA).toFixed(2)} against mark ${MARK_LUMA} and hazard ${HAZARD_LUMA}`,
  )

  const kindsByZone = ZONES.map(() => new Set<DeckKind>())
  for (const { mark } of all) kindsByZone[zoneIndexAt(mark.s)].add(mark.kind)
  check(
    'every place wears its road its own way',
    kindsByZone.every((kinds) => kinds.size >= 2),
    kindsByZone.map((kinds) => [...kinds].join('+')).join(' | '),
  )

  const same = Array.from({ length: 120 }, (_, cell) => JSON.stringify(deckWearAt(cell + 900)))
  const again = Array.from({ length: 120 }, (_, cell) => JSON.stringify(deckWearAt(cell + 900)))
  check('the same seed deals the same road', same.every((value, i) => value === again[i]))

  let changed = 0
  for (let cell = 0; cell < 200; cell++) {
    if (JSON.stringify(deckWearAt(cell, 1)) !== JSON.stringify(deckWearAt(cell, 2))) changed++
  }
  check('a different seed deals a different road', changed > 100, `${changed}/200 cells changed`)

  // The margin is measured against the demand itself, not a copy of it. The
  // unblocked deal deliberately puts some marks in it, which is what the
  // blocked deal below has to remove.
  const clear = all.filter(({ mark }) => !nearDemand(mark.s, DECK_DEMAND_CLEAR))
  const near = all.filter(({ mark }) => nearDemand(mark.s, DECK_DEMAND_CLEAR))
  check(
    'the unblocked deal does put marks near demands, so the margin matters',
    clear.length > 0 && near.length > 20,
    `${clear.length} clear, ${near.length} inside the margin`,
  )

  const excluded: DeckMark[] = []
  for (let cell = 0; cell < cells; cell++) {
    const mark = deckWearAt(cell, ROAD_SEED, (s) => nearDemand(s, DECK_DEMAND_CLEAR))
    if (mark) excluded.push(mark)
  }
  check(
    'and the blocked deal leaves the demand clear',
    excluded.every((mark) => !nearDemand(mark.s, DECK_DEMAND_CLEAR)),
    `${excluded.length} of ${all.length} marks kept`,
  )
  check(
    'the demand blocks really remove road, not nothing',
    excluded.length < all.length - 20,
    `${all.length - excluded.length} cells removed`,
  )

  // 2 km is 1000 cells; two 154 m windows are 77 cells each.
  const signature = (cell: number, deal = deckWearAt) => {
    const mark = deal(cell, ROAD_SEED)
    return mark ? `${mark.kind}:${mark.x.toFixed(3)}:${mark.length.toFixed(3)}:${mark.yaw.toFixed(3)}` : '-'
  }
  const first = Array.from({ length: 77 }, (_, i) => signature(i))
  const second = Array.from({ length: 77 }, (_, i) => signature(i + 77))
  // A change to either window is the point; the loop control below proves the
  // comparison can see a repeat at all.
  const differs = first.filter((value, i) => value !== second[i]).length
  check(
    'the road does not deal the same 154 m twice',
    differs >= 40,
    `${differs}/77 cells differ; the rest are clean in both windows`,
  )

  // The control: the same deal keyed on a 77-cell loop is the old repetition,
  // and the check above must be able to see it.
  const loop = (cell: number, seed = ROAD_SEED) => deckWearAt(cell % 77, seed)
  const loopFirst = Array.from({ length: 77 }, (_, i) => signature(i, loop))
  const loopSecond = Array.from({ length: 77 }, (_, i) => signature(i + 77, loop))
  check(
    'and the no-repeat check would fail on a 154 m loop',
    loopFirst.every((value, i) => value === loopSecond[i]),
  )
}

// --- the wall -----------------------------------------------------------------

{
  const all: WallDetail[] = []
  for (let cell = 0; cell < 1000; cell++) {
    const detail = wallDetailAt(cell)
    if (detail) all.push(detail)
  }
  check(
    'the wall carries detail at a readable density',
    all.length > 250 && all.length < 800,
    `${all.length} details over 4 km`,
  )
  check(
    'every wall detail is above the runner and the camera',
    all.every((detail) => axis + Math.sin(detail.theta) * wallRadius > 1.8),
    `lowest ${Math.min(...all.map((d) => axis + Math.sin(d.theta) * wallRadius)).toFixed(2)} u`,
  )
  check(
    'and inside the tunnel wall',
    all.every((detail) => detail.theta >= WALL_THETA_MIN && detail.theta <= WALL_THETA_MAX),
  )
  check(
    'no wall detail outshines the scenery',
    Math.max(...Object.values(WALL_TONE)) * WALL_LUMA <= PROP_LUMA,
    `${(Math.max(...Object.values(WALL_TONE)) * WALL_LUMA).toFixed(2)} against ${PROP_LUMA}`,
  )
  check(
    'no wall detail is as bright as a hazard',
    Math.max(...Object.values(WALL_TONE)) * WALL_LUMA < HAZARD_LUMA,
  )
  check(
    'every wall detail is surface, not a span',
    all.every((detail) => detail.width <= 0.5 && detail.height <= 0.07 && detail.length <= 5),
  )

  const kinds = new Set(all.map((detail) => detail.kind))
  check('the wall has seams, plates, rivets and cable', kinds.size === 4, [...kinds].join(', '))
}

// --- the lamps ----------------------------------------------------------------

{
  let low = Infinity
  let high = 0
  for (let i = 0; i < 300; i++) {
    const gap = lampAt(i + 1).s - lampAt(i).s
    if (gap < low) low = gap
    if (gap > high) high = gap
  }
  check(
    'a lamp never comes closer than a beat or drifts out of sight',
    low >= 18 - 1e-9 && high <= 34 + 1e-9,
    `gaps ${low.toFixed(2)}–${high.toFixed(2)} m`,
  )
  const coursePeriod = 153.888
  check(
    'and its rhythm is not the course period',
    Math.abs(coursePeriod / LAMP_BASE - Math.round(coursePeriod / LAMP_BASE)) > 0.02 &&
      LAMP_BASE !== 76.8,
    `${LAMP_BASE} m ± ${LAMP_JITTER}`,
  )
  check(
    'every lamp is high on the wall and clear of the scenery rails',
    Array.from({ length: 300 }, (_, i) => lampAt(i)).every(
      (lamp) =>
        Math.min(Math.abs(lamp.theta - 1.0), Math.abs(lamp.theta - (Math.PI - 1.0))) >= 0.2 &&
        axis + Math.sin(lamp.theta) * wallRadius > 2.5,
    ),
  )
}

// --- the landmarks ------------------------------------------------------------

{
  const first = landmarkAt(0)
  check(
    'the first landmark is pinned to clear road',
    first.s === LANDMARK_FIRST && !nearDemand(first.s, 8),
    `${first.s} u`,
  )
  let low = Infinity
  let high = 0
  let above = Infinity
  const kinds = new Set<string>()
  for (let i = 0; i < 50; i++) {
    const landmark = landmarkAt(i)
    kinds.add(landmark.kind)
    above = Math.min(above, axis + Math.sin(landmark.theta) * wallRadius)
    if (i > 0) {
      const gap = landmark.s - landmarkAt(i - 1).s
      if (gap < low) low = gap
      if (gap > high) high = gap
    }
  }
  check(
    'every landmark is on the wall, not over the deck',
    above > 2.5,
    `lowest ${above.toFixed(2)} u`,
  )
  check(
    'and they stay rare enough to be a place',
    low >= LANDMARK_BASE - LANDMARK_JITTER * 2 && high <= LANDMARK_BASE + LANDMARK_JITTER * 2,
    `gaps ${low.toFixed(0)}–${high.toFixed(0)} m`,
  )
  check('all four pieces are dealt', kinds.size === 4, [...kinds].join(', '))
}

// --- the kerb -----------------------------------------------------------------

{
  let count = 0
  let low = Infinity
  let high = 0
  let ownCell = true
  for (let cell = 0; cell < 1000; cell++) {
    const stud = kerbDetailAt(cell)
    if (!stud) continue
    count++
    if (stud.s < cell * KERB_CELL || stud.s >= (cell + 1) * KERB_CELL) ownCell = false
    if (stud.width < low) low = stud.width
    if (stud.width > high) high = stud.width
  }
  check('every kerb stud keeps its own cell', ownCell)
  check('the kerb is studded, not solid', count > 350 && count < 750, `${count} over 3 km`)
  check(
    'a stud is brighter than the kerb but darker than the deck',
    KERB_TONE * KERB_LUMA > KERB_LUMA && KERB_TONE * KERB_LUMA < DECK_LUMA,
    `${(KERB_TONE * KERB_LUMA).toFixed(2)} between ${KERB_LUMA} and ${DECK_LUMA}`,
  )
  check('and small enough to be wear', high < 0.2 && low > 0.03, `${low.toFixed(2)}–${high.toFixed(2)} m`)
}

// --- the road's own order -----------------------------------------------------

{
  check(
    'the first place still wears the deck it shipped with',
    Math.abs(luma(zoneDeck(ZONES[0])) - DECK_LUMA) < 1e-9 &&
      Math.abs(luma(zoneKerb(ZONES[0])) - KERB_LUMA) < 1e-9,
  )
  check(
    'the wall is still the dark between the deck and the markings',
    WALL_LUMA < DECK_LUMA && Math.abs(luma(zoneWall(ZONES[0])) - WALL_LUMA) < 1e-9,
  )
}

console.log(ok ? '\nALL DECK RUNNER ROAD DETAIL CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
