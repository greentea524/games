// Tilt Maze's chapter colours (#198).
//
//   npx tsx tilt-maze/terrain_test.ts
//
// Holds `terrain.ts` to the three rules in its header: holes stay holes, the
// marble stays a marble, and ice, snow, floor and goal are told apart. Each
// rule's bar is taken from the Workshop as it shipped, which was played and
// read fine, and each has a control that must fail it.

import { TERRAINS, BALL, CAP_INSET, GOAL, WELL, contrast, covered, distance, dusting, luminance, wallTopSeen, type Terrain } from './terrain'
import { CHAPTERS } from './levels'

let ok = true
const check = (name: string, pass: boolean, note = '') => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ` — ${note}` : ''}`)
}

const workshop = TERRAINS.workshop
const themed = CHAPTERS.map((c) => [c.name, TERRAINS[c.theme]] as const)
const withSurfaces = themed.filter(([name]) => name !== 'Workshop')

/** Every colour a ball can stand on, in a chapter that has these surfaces. */
const standable = (t: Terrain, surfaces: boolean) => {
  const b = t.board
  const out: Record<string, number> = { floor: b.floor, floorAlt: b.floorAlt, goal: GOAL }
  if (surfaces) Object.assign(out, { [t.slick]: b.ice, [`${t.slick} alt`]: b.iceAlt, [t.drag]: b.snow, [`${t.drag} alt`]: b.snowAlt })
  return out
}

// --- the Workshop is as it shipped ----------------------------------------

check(
  'the Workshop board is the shipped board, colour for colour',
  workshop.board.floor === 0x53627a &&
    workshop.board.floorAlt === 0x45536a &&
    workshop.board.wall === 0x8496ae &&
    workshop.board.wallCap === null &&
    GOAL === 0x35d6a4 &&
    BALL === 0xffc94a &&
    WELL === 0x06080c,
)
check(
  'and so is its bench',
  workshop.bench.desk === '#261912' &&
    workshop.bench.housing === '#6d472c' &&
    workshop.bench.trim === 0x472d1b &&
    workshop.bench.metal === 0xc9a55b &&
    workshop.bench.pins === 0x8e99a6 &&
    workshop.background === 0x130e0b &&
    workshop.light === 0xfff7eb &&
    workshop.motes === null,
)

// --- a hole stays a hole --------------------------------------------------

const holeBar = Math.min(...Object.values(standable(workshop, false)).map((c) => contrast(c, WELL)))
for (const [name, t] of themed) {
  const surfaces = standable(t, name !== 'Workshop')
  const worst = Object.entries(surfaces).reduce((a, b) => (contrast(a[1], WELL) < contrast(b[1], WELL) ? a : b))
  check(
    `${name}: every surface stands out from a hole at least as well as the Workshop's darkest`,
    contrast(worst[1], WELL) >= holeBar - 1e-9,
    `worst is ${worst[0]} at ${contrast(worst[1], WELL).toFixed(1)}:1, the bar ${holeBar.toFixed(1)}:1`,
  )
}
check('control: a floor in the well\'s own dark does not', contrast(0x1a1d24, WELL) < holeBar)

// --- the marble stays a marble --------------------------------------------

// The goal is the surface the marble must be seen *on* to finish, and it has
// always been the nearest one to it.
const ballBar = distance(GOAL, BALL) * 0.8
for (const [name, t] of themed) {
  const surfaces = standable(t, name !== 'Workshop')
  const worst = Object.entries(surfaces).reduce((a, b) => (distance(a[1], BALL) < distance(b[1], BALL) ? a : b))
  check(
    `${name}: the marble is clear of everything it rolls on`,
    distance(worst[1], BALL) >= ballBar,
    `nearest is ${worst[0]} at ${distance(worst[1], BALL).toFixed(1)}, the bar ${ballBar.toFixed(1)}`,
  )
}
check('control: the golden tiles first asked for are not', distance(0xe0b24a, BALL) < ballBar, distance(0xe0b24a, BALL).toFixed(1))
check('control: nor is pale sand', distance(0xf2ead8, BALL) < ballBar, distance(0xf2ead8, BALL).toFixed(1))

// --- the surfaces are told apart ------------------------------------------

// The bar is twice the Workshop's checker, the step the eye already reads as
// "the same floor": two surfaces must differ by more than a floor differs
// from itself, with room to spare.
const checker = distance(workshop.board.floor, workshop.board.floorAlt)
const apart = checker * 2.5
for (const [name, t] of withSurfaces) {
  const b = t.board
  const kinds: Record<string, number> = { floor: b.floor, [t.slick]: b.ice, [t.drag]: b.snow, goal: GOAL }
  const names = Object.keys(kinds)
  const close: string[] = []
  let nearest = Infinity
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const d = distance(kinds[names[i]], kinds[names[j]])
      nearest = Math.min(nearest, d)
      if (d < apart) close.push(`${names[i]}/${names[j]} ${d.toFixed(1)}`)
    }
  }
  check(`${name}: floor, ${t.slick}, ${t.drag} and goal are told apart`, close.length === 0, close.join(', ') || `nearest pair ${nearest.toFixed(1)}, the bar ${apart.toFixed(1)}`)
  check(
    `${name}: each surface's own checker is a smaller step than any two surfaces`,
    [distance(b.floor, b.floorAlt), distance(b.ice, b.iceAlt), distance(b.snow, b.snowAlt)].every((d) => d > 1 && d < apart),
  )
}
check('control: the Workshop\'s two checker tones are not two surfaces', checker < apart)

// --- walls stand out from what they stand on ------------------------------

const wallBar = distance(workshop.board.wall, workshop.board.floor) * 0.8
for (const [name, t] of withSurfaces) {
  const b = t.board
  const near = Math.min(distance(b.wall, b.floor), distance(b.wall, b.ice), distance(b.wall, b.snow))
  check(`${name}: a wall is clear of every floor beside it`, near >= wallBar, `nearest ${near.toFixed(1)}, the bar ${wallBar.toFixed(1)}`)
}
// What a wall's top reads as from above is its stone and its cap mixed, and
// on a board that is mostly wall that is most of the picture. It must be told
// apart from every floor as a wall is.
for (const [name, t] of withSurfaces) {
  const b = t.board
  const top = wallTopSeen(b)
  const near = Math.min(distance(top, b.floor), distance(top, b.ice), distance(top, b.snow))
  check(`${name}: a wall's top, cap and all, is clear of every floor`, near >= wallBar, `nearest ${near.toFixed(1)}, the bar ${wallBar.toFixed(1)}`)
}
const share = covered(dusting())
check('the Alpine dusting covers some of a wall top and not most of it', share > 0.15 && share < 0.5, `${(share * 100).toFixed(0)}%`)
check(
  'control: solid snow caps, as first drawn, make a wall top read as a drift',
  distance(wallTopSeen({ ...TERRAINS.alpine.board, capPattern: 'solid' }), TERRAINS.alpine.board.snow) < wallBar,
)
check('caps stand in from open floor', CAP_INSET > 0.05 && CAP_INSET < 0.35, `${CAP_INSET} of a cell`)

// --- what the ticket asked each chapter for --------------------------------

check(
  'the Alpine bench has frosted marbles, a brass lantern and a silver compass, and snow',
  ['tray', 'lantern', 'compass'].every((p) => TERRAINS.alpine.props.includes(p as never)) &&
    TERRAINS.alpine.motes !== null &&
    // Frosted: pale, every one lighter than the Workshop's steel marble.
    TERRAINS.alpine.marbles.every((m) => luminance(m) > luminance(0xaab7c8) * 0.85),
)
check(
  'the Desert bench has its own props, and the Workshop its shipped ones',
  ['hourglass', 'jar'].every((p) => TERRAINS.desert.props.includes(p as never)) &&
    workshop.props.join() === 'tray,compass,ruler,weights,block',
)
const housings = themed.map(([, t]) => t.bench.housing)
check('the three housings are three materials', new Set(housings).size === 3, housings.join(', '))

console.log(ok ? '\nALL TILT MAZE TERRAIN CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
