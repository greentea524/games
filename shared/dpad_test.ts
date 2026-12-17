// The d-pad's directions (#219).
//
//   npx tsx shared/dpad_test.ts
//
// Four games read a four-way pad, and Lantern Keeper asks for diagonals so a
// mouse, one pointer, can hold a direction and jump. The four-way pad must
// answer exactly as it did, and the diagonal must not reach so far toward an
// arm that a thumb meaning "run" jumps.
import { DIAGONAL_HALF_ANGLE, directionAt, directionsAt, type DpadDirection } from './dpad'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const pad = { left: 0, top: 0, width: 150, height: 150 }
/** A point at a polar angle from the middle, as a fraction of the half-size. */
const at = (deg: number, r: number) => {
  const rad = (deg * Math.PI) / 180
  return { x: 75 + Math.cos(rad) * r * 75, y: 75 - Math.sin(rad) * r * 75 }
}
const same = (a: DpadDirection[], b: DpadDirection[]) => a.length === b.length && a.every((d) => b.includes(d))

// Off, the pad answers as directionAt does, everywhere on and around it.
let differs = 0
for (let x = -60; x <= 210; x += 3) {
  for (let y = -60; y <= 210; y += 3) {
    const one = directionAt(x, y, pad)
    if (!same(directionsAt(x, y, pad, false), one ? [one] : [])) differs++
  }
}
check('without diagonals the pad is the four-way pad it was', differs === 0, `${differs} points differ`)

// On, the middle of each corner square is both arrows.
const corners: [number, number, DpadDirection[]][] = [
  [125, 25, ['ArrowRight', 'ArrowUp']],
  [25, 25, ['ArrowLeft', 'ArrowUp']],
  [125, 125, ['ArrowRight', 'ArrowDown']],
  [25, 125, ['ArrowLeft', 'ArrowDown']],
]
check(
  'the middle of each corner square is both arrows',
  corners.every(([x, y, want]) => same(directionsAt(x, y, pad, true), want)),
)

// A thumb on an arm drifts. Up to 30 degrees off the arm, anywhere along
// it, it is still one arrow; past the line it is two.
let drifted = 0
for (let r = 0.4; r <= 1.3; r += 0.05) {
  for (let deg = 0; deg < 360; deg += 90) {
    for (const off of [-29, -20, -10, 0, 10, 20, 29]) {
      const p = at(deg + off, r)
      if (directionsAt(p.x, p.y, pad, true).length !== 1) drifted++
    }
  }
}
check('a thumb up to 30 degrees off an arm presses one arrow', drifted === 0, `${drifted} points pressed two`)
check('the diagonal is 15 degrees either side of the corner', DIAGONAL_HALF_ANGLE === 15)

// The neutral square stays neutral, diagonals or not.
check('the middle is neutral', directionsAt(75, 75, pad, true).length === 0 && directionsAt(80, 70, pad, true).length === 0)

// Control: the whole corner cell as a diagonal would take a drifting thumb.
const wide = (x: number, y: number): number => {
  const nx = (x - 75) / 75
  const ny = (y - 75) / 75
  return Math.abs(nx) >= 1 / 3 && Math.abs(ny) >= 1 / 3 ? 2 : 1
}
const p25 = at(25, 0.9)
check('control: a diagonal as wide as the corner cell takes a thumb 25 degrees up', wide(p25.x, p25.y) === 2)

console.log(ok ? '\nALL PASSED' : '\nFAILURES')
process.exit(ok ? 0 : 1)
