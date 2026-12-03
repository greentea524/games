/**
 * Framing tests for Potion Sort (#190).
 *
 *   npx tsx potion-sort/framing_test.ts
 */
import {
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

console.log(failed ? `\n${failed} FAILED\n` : '\nALL POTION SORT FRAMING CHECKS PASS\n')
process.exit(failed ? 1 : 0)
