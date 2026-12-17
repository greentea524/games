// Lantern Keeper's shell at every shape of screen (#221).
//
//   npx tsx lantern-keeper/shell_test.ts
//
// Playables must play at every aspect ratio, 9:32 to 32:9 in YouTube's
// examples, centred with a letterbox, crisp, and from a view of no size at
// all. Every box a player needs must be on the screen and clear of the
// others, and the picture a whole number of device pixels to the game's
// pixel wherever one fits.
import { BACK_W, BEZEL, GAME_H, GAME_W, TITLE_W, parts, shellLayout, type Box, type ShellLayout } from './shell'

/** A finger's target: the pad's arms and each button at least 44 across. */
const PAD_MIN = 3 * 44
const BUTTON_MIN = 44

let failed = 0
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failed++
}
const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const inside = (a: Box, w: number, h: number) => a.x >= 0 && a.y >= 0 && a.x + a.w <= w + 1e-9 && a.y + a.h <= h + 1e-9
const isWhole = (v: number) => Math.abs(v - Math.round(v)) < 1e-6

/** The first thing wrong with a layout, or null. */
function fault(l: ShellLayout, w: number, h: number, dpr: number): string | null {
  const named = parts(l)
  for (const [name, box] of named) if (!inside(box, w, h)) return `${name} leaves the screen`
  for (let i = 0; i < named.length; i++)
    for (let j = i + 1; j < named.length; j++)
      // The title bar spans the top; only the frame and controls must keep off it.
      if (overlap(named[i][1], named[j][1])) return `${named[i][0]} is over ${named[j][0]}`
  if (l.pad.w < PAD_MIN) return `the pad is ${l.pad.w} across`
  if (Math.min(l.a.w, l.b.w) < BUTTON_MIN) return `a button is ${Math.min(l.a.w, l.b.w)} across`
  if (l.title && l.bar.w < TITLE_W + 2 * BACK_W) return `the name is shown in a bar ${l.bar.w} wide`
  if (l.whole) {
    if (!isWhole(l.scale * dpr)) return `the picture is ${l.scale * dpr} device pixels to the game's`
    if (!isWhole(l.picture.x * dpr) || !isWhole(l.picture.y * dpr)) return `the picture starts between device pixels, at ${l.picture.x * dpr},${l.picture.y * dpr}`
  }
  return null
}

// --- the five shapes the ticket names, on a phone and on a desktop
const NAMED: [number, number, string][] = [
  [390, 844, 'stacked'],
  [844, 390, 'side'],
  [700, 700, 'stacked'],
  [225, 800, 'narrow'],
  [1600, 450, 'side'],
]
for (const [w, h, expected] of NAMED) {
  for (const dpr of [1, 3]) {
    const l = shellLayout(w, h, dpr)
    const f = fault(l, w, h, dpr)
    check(`${w}x${h} at ${dpr}x: everything on the screen and apart`, f === null, f ?? `${l.arrangement}, picture ${l.picture.w}x${l.picture.h}`)
    // At 225 wide on a 1x screen, one device pixel to the game's pixel is
    // 240 and does not fit inside the margins and the frame: there the
    // fraction is the right answer, and it must still be a fraction.
    const room = Math.min((w - 2 * 10 - 2 * BEZEL) / GAME_W, (h - 2 * 10 - 2 * BEZEL) / GAME_H) * dpr
    const wanted = room >= 1
    check(
      `${w}x${h} at ${dpr}x: ${expected}, ${wanted ? 'at a whole number of device pixels' : 'at a fraction, as a whole pixel cannot fit'}`,
      l.arrangement === expected && l.whole === wanted,
      `${l.arrangement}, ${(l.scale * dpr).toFixed(2)} device pixels to the game's`,
    )
  }
}

// --- every shape from 9:32 to 32:9, down to a small phone
// The smallest view the shell is for: 320 on the short side, and the two
// extremes YouTube names at the sizes the ticket measured them. Below that
// the frame and controls are larger than the screen; it must still not fail.
let tried = 0
let first: string | null = null
const shapes = new Set<string>()
for (const dpr of [1, 1.25, 2, 3]) {
  for (let w = 220; w <= 2600; w += 15) {
    for (let h = 220; h <= 1600; h += 15) {
      const ratio = w / h
      if (ratio < 9 / 32 || ratio > 32 / 9) continue
      const extreme = (Math.abs(ratio - 9 / 32) < 0.02 && w >= 225) || (Math.abs(ratio - 32 / 9) < 0.05 && h >= 450)
      if (Math.min(w, h) < 320 && !extreme) continue
      tried++
      const l = shellLayout(w, h, dpr)
      shapes.add(l.arrangement)
      const f = fault(l, w, h, dpr)
      if (f && !first) first = `${w}x${h} at ${dpr}x: ${f}`
    }
  }
}
check('every shape from 9:32 to 32:9: everything on the screen and apart', first === null, first ?? `${tried} views`)
check('and all three arrangements are used', shapes.size === 3, [...shapes].join(', '))

// --- whole device pixels, wherever one fits
{
  let worst: string | null = null
  for (const dpr of [1, 1.5, 2, 2.625, 3]) {
    for (const [w, h] of [[360, 640], [412, 915], [1280, 720], [1920, 1080], [2560, 1440], [768, 1024]] as const) {
      const l = shellLayout(w, h, dpr)
      if (!l.whole && !worst) worst = `${w}x${h} at ${dpr}x`
    }
  }
  check('common screens get a whole number of device pixels to the game pixel', worst === null, worst ?? 'all')
}

// --- letterbox: the picture is centred in the space left
for (const [w, h] of [[390, 844], [1600, 450], [700, 700]] as const) {
  const l = shellLayout(w, h, 2)
  const leftSpace = l.arrangement === 'side' ? l.pad.x : l.frame.x
  const rightSpace = l.arrangement === 'side' ? w - (l.a.x + l.a.w) : w - (l.frame.x + l.frame.w)
  check(`${w}x${h}: centred across, with the rest as letterbox`, Math.abs(leftSpace - rightSpace) <= 26, `${leftSpace.toFixed(0)} left, ${rightSpace.toFixed(0)} right`)
}

// --- a view of no size, as YouTube first loads a Playable
for (const [w, h, dpr] of [[0, 0, 1], [0, 0, NaN], [1, 1, 3], [-5, 10, 0]] as const) {
  let l: ShellLayout | string
  try {
    l = shellLayout(w, h, dpr)
  } catch (e) {
    l = String(e)
  }
  const finite = typeof l === 'object' && Object.values(l).every((v) => typeof v !== 'number' || Number.isFinite(v)) && l.scale > 0
  check(`a ${w}x${h} view at ${dpr}x lays out without failing`, finite, typeof l === 'object' ? `scale ${l.scale}` : l)
}

// --- the name is shown where it fits, and only there
check('the name is shown on an upright phone', shellLayout(390, 844, 3).title)
check('and not at 9:32, where it was cut off', !shellLayout(225, 800, 3).title)

// --- the picture is the game's shape
{
  const l = shellLayout(844, 390, 3)
  check('the picture keeps the game\'s shape', Math.abs(l.picture.w / l.picture.h - GAME_W / GAME_H) < 1e-9)
}

// --- control: the old shell, which this replaced
//
// The picture took the screen less a fixed 250 (desktop) or 380 (phone), and
// the rest followed in a column at the sizes `shared/shell.css` gives them:
// 20 of padding, the title and its 15, the frame and its 20, the row of pad
// and buttons with 10 round it and 15 under, and SELECT and START 25 lower.
// The row is 400 at most, and the pad, the gap and the rotated buttons need
// 290 of it. These are the failures the audit photographed.
function oldShell(w: number, h: number, dpr: number, desktop: boolean): string | null {
  const zoom = Math.max(1, Math.min(Math.floor(((w - 40) * dpr) / GAME_W), Math.floor(((h - (desktop ? 250 : 380)) * dpr) / GAME_H))) / dpr
  const top = desktop ? 10 : 20
  const frameH = GAME_H * zoom + 30
  const rowTop = top + 14 + (desktop ? 5 : 15) + frameH + (desktop ? 10 : 20)
  const rowBottom = rowTop + 170
  const sysBottom = desktop ? rowBottom : rowBottom + 15 + 25 + 32
  if (Math.max(rowBottom, sysBottom) > h) return `the controls end at ${Math.max(rowBottom, sysBottom).toFixed(0)}, past ${h}`
  if (Math.min(w - 20, 400) < 290) return `the row needs 290 and has ${w - 20}`
  return null
}
for (const [w, h, desktop] of [[844, 390, false], [1600, 450, true], [225, 800, false]] as const) {
  const f = oldShell(w, h, desktop ? 1 : 3, desktop)
  check(`and the check can fail: the old shell at ${w}x${h}`, f !== null, f ?? 'it fitted')
}
check('and the old shell fitted an upright phone, as the audit found', oldShell(390, 844, 3, false) === null)

console.log(failed ? `\n${failed} FAILED` : '\nALL SHELL CHECKS PASS')
process.exit(failed ? 1 : 0)
