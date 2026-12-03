/**
 * Framing tests for Potion Sort (#190).
 *
 *   npx tsx potion-sort/framing_test.ts
 */
import {
  FLASK_SPACING_X,
  fitDistance,
  fits,
  layoutFlasks,
  lookAtTarget,
  project,
} from './framing'

let failed = 0
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failed++
}

console.log('\n### potion sort framing ###\n')

const COUNTS = [5, 6, 7, 8, 9, 10, 11]
const SCREENS: Array<[string, number, number]> = [
  ['phone upright', 390, 844],
  ['phone landscape', 844, 390],
  ['small phone', 360, 640],
  ['tablet', 768, 1024],
  ['desktop', 1280, 800],
]

for (const [label, w, h] of SCREENS) {
  const loose: number[] = []
  const tight: number[] = []
  for (const count of COUNTS) {
    const d = fitDistance(count, w, h)
    if (!fits(count, d, w, h)) loose.push(count)
    if (fits(count, d * 0.97, w, h)) tight.push(count)
  }
  check(
    `${label} (${w}×${h}): all flask counts (5–11) fit inside HUD margins`,
    loose.length === 0,
    loose.length ? `failed counts: ${loose.join(', ')}` : `${COUNTS.length} counts`,
  )
  check(
    `${label}: and none is framed further back than needed`,
    tight.length === 0,
    tight.length ? `too loose: ${tight.join(', ')}` : 'tight fit',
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
    for (const count of [6, 7, 8, 9, 10, 11]) {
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

console.log(failed ? `\n${failed} FAILED\n` : '\nALL POTION SORT FRAMING CHECKS PASS\n')
process.exit(failed ? 1 : 0)
