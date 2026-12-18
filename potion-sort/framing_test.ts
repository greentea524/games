/**
 * Framing tests for Potion Sort (#190, #199, #239).
 *
 *   npx tsx potion-sort/framing_test.ts
 */
import {
  FLASK_SPACING_X,
  clearFor,
  fitDistance,
  fits,
  layoutFlasks,
  lookAtTarget,
  project,
} from './framing'
import { MAX_EXTRA_FLASKS } from './puzzle'

let failed = 0
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failed++
}

console.log('\n### potion sort framing ###\n')

/**
 * Five to twelve flasks: the fewest any level starts with, up to nine colors
 * and two empty flasks plus the one + Flask adds (#199).
 */
const MAX_FLASKS = 11 + MAX_EXTRA_FLASKS
const COUNTS = [5, 6, 7, 8, 9, 10, 11, 12]
const SCREENS: Array<[string, number, number]> = [
  ['phone upright', 390, 844],
  ['phone landscape', 844, 390],
  ['small phone', 360, 640],
  ['tablet', 768, 1024],
  ['desktop', 1280, 800],
]

/**
 * YouTube Playables' examples run from 9:32 to 32:9 (#239). They are framed
 * like the rest, but held out of the tap-pitch rule below: at 225 wide, twelve
 * flasks leave 29 px between neighbours, which no top bar changes.
 */
const EXTREMES: Array<[string, number, number]> = [
  ['9:32 strip', 225, 800],
  ['32:9 strip', 1600, 450],
  ['square', 700, 700],
]

for (const [label, w, h] of [...SCREENS, ...EXTREMES]) {
  const loose: number[] = []
  const tight: number[] = []
  for (const count of COUNTS) {
    const d = fitDistance(count, w, h)
    if (!fits(count, d, w, h)) loose.push(count)
    if (fits(count, d * 0.97, w, h)) tight.push(count)
  }
  check(
    `${label} (${w}×${h}): all flask counts (5–${MAX_FLASKS}) fit inside HUD margins`,
    loose.length === 0,
    loose.length ? `failed counts: ${loose.join(', ')}` : `${COUNTS.length} counts`,
  )
  check(
    `${label}: and none is framed further back than needed`,
    tight.length === 0,
    tight.length ? `too loose: ${tight.join(', ')}` : 'tight fit',
  )
}

/**
 * The narrowest gap between the centres of two neighbouring flasks in a row,
 * in CSS pixels, with the camera fitted to the screen. This is the width a
 * finger has to pick one flask and not the next.
 */
function tapPitch(count: number, w: number, h: number): number {
  const aspect = w / h
  const d = fitDistance(count, w, h)
  const target = lookAtTarget(count, aspect)
  const slots = layoutFlasks(count, aspect)
  let pitch = Infinity
  for (const a of slots) {
    const b = slots.find((s) => s.row === a.row && s.col === a.col + 1)
    if (!b) continue
    const pa = project({ x: a.x, y: a.y + 1, z: a.z }, d, aspect, target)
    const pb = project({ x: b.x, y: b.y + 1, z: b.z }, d, aspect, target)
    pitch = Math.min(pitch, (Math.abs(pb.x - pa.x) / 2) * w)
  }
  return pitch
}

/** The smallest touch target the platform guidelines recommend, in CSS px. */
const MIN_TAP = 44

{
  const wide = SCREENS.flatMap(([label, w, h]) =>
    COUNTS.filter((count) => {
      const slots = layoutFlasks(count, w / h)
      return Math.max(...[0, 1].map((r) => slots.filter((s) => s.row === r).length)) > 6
    }).map((count) => `${label} ${count}`),
  )
  check(
    `no row is more than six flasks wide, up to ${MAX_FLASKS} flasks`,
    wide.length === 0,
    wide.length ? wide.join(', ') : `${SCREENS.length} screens`,
  )

  const pitches = SCREENS.map(([label, w, h]) => ({ label, px: tapPitch(MAX_FLASKS, w, h) }))
  check(
    `${MAX_FLASKS} flasks leave at least ${MIN_TAP} px between neighbours on every screen`,
    pitches.every((p) => p.px >= MIN_TAP),
    pitches.map((p) => `${p.label} ${p.px.toFixed(0)}`).join(', '),
  )

  // Control: fourteen flasks, rows of seven, are too tight on the small phone.
  const crowded = tapPitch(14, 360, 640)
  check(
    `control: rows of seven fall under ${MIN_TAP} px on a 360×640 phone`,
    crowded < MIN_TAP,
    `${crowded.toFixed(1)} px`,
  )
}

{
  // Control: a fixed distance of 7 crops wider racks on portrait phone.
  const cropped = COUNTS.filter((c) => !fits(c, 7, 390, 844))
  check(
    'control: a naive fixed distance crops flasks on portrait phone',
    cropped.length > 0,
    `${cropped.length} of ${COUNTS.length} counts cropped (${cropped.join(', ')})`,
  )
}

{
  const target = lookAtTarget(8, 1)
  const center = project(target, 15, 1, target)
  const slots = layoutFlasks(8, 1)
  check(
    'lookAt target projects to screen center and two-row layout centers horizontally',
    Math.abs(center.x) < 1e-9 &&
      Math.abs(center.y) < 1e-9 &&
      Math.abs(slots.reduce((s, slot) => s + slot.x, 0)) < 1e-9,
  )
}

{
  // Back-row flasks sit inside the horizontal gaps of the front row on both
  // portrait and landscape viewports.
  const minOffsetFor = (
    rows: { back: number[]; front: number[] },
  ): number => {
    let minDx = Infinity
    for (const bx of rows.back) {
      for (const fx of rows.front) {
        minDx = Math.min(minDx, Math.abs(bx - fx))
      }
    }
    return minDx
  }

  let worstGap = Infinity
  for (const aspect of [390 / 844, 1280 / 800]) {
    for (const count of COUNTS.filter((c) => c >= 6)) {
      const slots = layoutFlasks(count, aspect)
      const back = slots.filter((s) => s.row === 0).map((s) => s.x)
      const front = slots.filter((s) => s.row === 1).map((s) => s.x)
      if (front.length > 0) {
        worstGap = Math.min(worstGap, minOffsetFor({ back, front }))
      }
    }
  }
  check(
    'two-row back flasks align in front-row horizontal gaps (>= 0.49 slot pitch)',
    worstGap >= FLASK_SPACING_X * 0.49,
    `min horizontal offset ${worstGap.toFixed(3)} vs half-pitch ${(FLASK_SPACING_X * 0.5).toFixed(3)}`,
  )

  // Control: an unstaggered equal-row 8-flask layout lines back directly behind front.
  const unstaggered = {
    back: [0, 1, 2, 3].map((c) => (c - 1.5) * FLASK_SPACING_X),
    front: [0, 1, 2, 3].map((c) => (c - 1.5) * FLASK_SPACING_X),
  }
  check(
    'control: unstaggered equal rows have zero horizontal gap offset',
    minOffsetFor(unstaggered) === 0,
  )
}

/**
 * The top margin follows the stylesheet's rows (#239). Below 360px every row
 * holds one control or two, and the mode toggle ends at 174px; the margin is
 * that plus 8. It never shrinks as the screen narrows.
 */
check(
  'below 360px the top margin clears the fourth row',
  clearFor(225).top === 182 && clearFor(359).top === 182,
  `${clearFor(225).top}`,
)
let grows = ''
for (let w = 200; w < 1600; w++) {
  if (clearFor(w + 1).top > clearFor(w).top) grows = `${w} to ${w + 1}`
}
check('the top margin never grows as the screen widens', grows === '', grows || 'monotonic')

/** The insets add to the margin on their side, so the flasks clear a notch. */
const notch = { top: 47, right: 0, bottom: 34, left: 0 }
const upright = clearFor(390, notch)
check(
  'an upright notch and home bar add to the top and bottom margins',
  upright.top === clearFor(390).top + 47 && upright.bottom === clearFor(390).bottom + 34,
  `top ${upright.top}, bottom ${upright.bottom}`,
)
const sideways = { top: 0, right: 0, bottom: 21, left: 47 }
check(
  'a notch on one side widens both side margins',
  clearFor(844, sideways).side === clearFor(844).side + 47,
  `side ${clearFor(844, sideways).side}`,
)
const crowded: number[] = []
for (const count of COUNTS) {
  const clear = clearFor(844, sideways)
  if (!fits(count, fitDistance(count, 844, 390, clear), 844, 390, clear)) crowded.push(count)
}
check(
  'every flask count still fits a phone on its side, with its notch',
  crowded.length === 0,
  crowded.length ? `failed counts: ${crowded.join(', ')}` : `${COUNTS.length} counts`,
)
console.log(failed ? `\n${failed} FAILED\n` : '\nALL POTION SORT FRAMING CHECKS PASS\n')
process.exit(failed ? 1 : 0)
