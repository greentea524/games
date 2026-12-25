// Checks on Tilt Maze's framing (#186). Run with `npx tsx tilt-maze/framing_test.ts`.
//
// Every board, at every screen shape here, has to fit whole, at every lean,
// clear of the HUD; and not be framed further back than it needs. The old
// rule, the board's longest side times 1.15, is the control: it must fail on
// a phone held upright.

import { LEVELS } from './levels'
import { fitDistance, fits, reachableCorners } from './framing'

let failed = 0
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failed++
}

console.log('\n### tilt maze framing ###\n')

const SCREENS: [string, number, number][] = [
  ['phone upright', 390, 844],
  ['phone on its side', 844, 390],
  ['small phone', 360, 640],
  ['tablet', 768, 1024],
  ['desktop', 1280, 800],
]

for (const [name, w, h] of SCREENS) {
  const loose: string[] = []
  const tight: string[] = []
  for (const level of LEVELS) {
    const cols = level.grid[0].length
    const rows = level.grid.length
    const d = fitDistance(cols, rows, w, h)
    const corners = reachableCorners(cols, rows)
    if (!fits(corners, d, w, h)) loose.push(level.name)
    // And no further than it need be: a little nearer and something is off.
    if (fits(corners, d * 0.97, w, h)) tight.push(level.name)
  }
  check(`${name} (${w}×${h}): every board fits whole, at every lean, clear of the HUD`, loose.length === 0, loose.join(', ') || `${LEVELS.length} boards`)
  check(`${name}: and none is framed further back than it needs`, tight.length === 0, tight.join(', ') || 'all as near as they can be')
}

console.log(failed ? `\n${failed} FAILED\n` : '\nALL FRAMING CHECKS PASS\n')
process.exit(failed ? 1 : 0)
