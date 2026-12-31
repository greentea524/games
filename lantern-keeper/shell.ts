// Where the screen and the controls go, at any shape of screen (#221).
//
// YouTube Playables must play at every aspect ratio; its examples run from
// 9:32 to 32:9. The shell was laid out for an upright phone: the picture took
// what was left after a fixed 250 or 380 pixels, and the controls followed in
// a column under it. On a phone turned on its side the pad and buttons fell
// off the bottom of the screen, at 32:9 they were off it, and at 9:32 the A
// button was cut off at the right.
//
// So the shell is placed by this function, and `main.ts` puts each element
// where it says. There are three arrangements:
//
// - stacked: the title, the picture, then the pad and buttons in a row, and
//   SELECT and START under them. An upright phone, as before.
// - narrow: the same, with the buttons on a row of their own under the pad,
//   for a screen too narrow for the two side by side.
// - side: the picture in the middle, the pad and SELECT on the left, the
//   buttons and START on the right. A phone on its side, or a wide window.
//
// Each is tried and the one that shows the bigger picture is used. The
// picture is a whole number of device pixels to the game's pixel wherever
// one fits, so pixel art stays crisp; only a screen too small for even one
// falls back to a fraction. What is left over is letterbox.
//
// No DOM here: `shell_test.ts` checks the same boxes the page is given.

export const GAME_W = 240
export const GAME_H = 216

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export type Arrangement = 'stacked' | 'narrow' | 'side' | 'portal'

export interface ShellLayoutOptions {
  /**
   * Desktop web-portal mode (itch.io / CrazyGames on fine-pointer mouse +
   * keyboard): hides the virtual gamepad so the crisp pixel-art canvas fills
   * the iframe (`480x432` at `800x450`, `720x648` at `1280x720`).
   */
  hideControls?: boolean
}

export interface ShellLayout {
  arrangement: Arrangement
  /** CSS pixels to the game's pixel. */
  scale: number
  /** The picture is a whole number of device pixels to the game's pixel. */
  whole: boolean
  /** The width of the frame round the picture. */
  bezel: number
  /** The picture, inside the frame. */
  picture: Box
  /** The frame's outer edge. */
  frame: Box
  /** The way back and the game's name. */
  bar: Box
  /**
   * Whether the name fits in the bar beside the way back. At 9:32 it does
   * not, and the game shows its own name on its title.
   */
  title: boolean
  pad: Box
  b: Box
  a: Box
  select: Box
  start: Box
}

/** Margin round the whole shell. */
const MARGIN = 10
/** Between one part and the next. */
const GAP = 10
const BAR_H = 20
/**
 * The name is 14 letters of Press Start 2P at 11 pixels with 2 between, and
 * is centred between two sides as wide as the way back, which is about 60.
 */
export const TITLE_W = 14 * 13
export const BACK_W = 60
const titleFits = (bar: Box) => bar.w >= TITLE_W + 2 * BACK_W
/**
 * The pad and an A or B button. A smaller pad and buttons and a thinner frame
 * for a small screen were tried, and changed nothing: these fit every view
 * from 9:32 to 32:9 that `shell_test.ts` holds, so there is one size.
 */
export const PAD = 150
export const BUTTON = 52
/** B sits lower than A, as on the shell's rotated row. */
const BUTTON_DROP = 18
const BUTTON_GAP = 16
/**
 * SELECT or START: the pill and the word under it. The pill is turned 20
 * degrees, which takes its corners 8 above and beside where it stands, so
 * the box has room for them (`shell.css` pads its top by as much).
 */
const SYS_W = 56
const SYS_H = 40
const SYS_GAP = 22
export const BEZEL = 15
const PORTAL_MARGIN = 4
const PORTAL_BEZEL = 4
const PORTAL_BAR_H = 26
/** Minimum horizontal letterbox per side to float corner buttons beside the frame. */
const PORTAL_SIDE_GUTTER = 120

const pairW = (button: number) => button * 2 + BUTTON_GAP
const pairH = (button: number) => button + BUTTON_DROP
const sysRowW = SYS_W * 2 + SYS_GAP

interface Fit {
  scale: number
  whole: boolean
}

/**
 * The largest picture that fits `w` by `h` CSS pixels: a whole number of
 * device pixels to the game's pixel if even one fits, otherwise the fraction
 * that fills the space.
 */
export function fitPicture(w: number, h: number, dpr: number): Fit {
  const k = Math.floor(Math.min((w * dpr) / GAME_W, (h * dpr) / GAME_H))
  if (k >= 1) return { scale: k / dpr, whole: true }
  // Never nothing: a zero-sized view (YouTube loads a Playable hidden first)
  // still gets a picture, which the next resize replaces.
  return { scale: Math.max(0.05, Math.min(w / GAME_W, h / GAME_H)), whole: false }
}

/** `v` on the device-pixel grid. */
const snap = (v: number, dpr: number) => Math.round(v * dpr) / dpr

interface Sizes {
  pad: number
  button: number
  bezel: number
}

const SIZES: Sizes = { pad: PAD, button: BUTTON, bezel: BEZEL }

function stacked(w: number, h: number, dpr: number, s: Sizes, narrow: boolean): ShellLayout {
  const row = narrow ? s.pad : Math.max(s.pad, pairH(s.button))
  const controlsH = narrow ? s.pad + GAP + pairH(s.button) + GAP + SYS_H : row + GAP + SYS_H
  const areaW = w - 2 * MARGIN
  const areaH = h - 2 * MARGIN - BAR_H - GAP - GAP - controlsH
  const fit = fitPicture(areaW - 2 * s.bezel, areaH - 2 * s.bezel, dpr)
  const pw = GAME_W * fit.scale
  const ph = GAME_H * fit.scale
  const frameW = pw + 2 * s.bezel
  const frameH = ph + 2 * s.bezel
  // The column is centred on the screen, top to bottom.
  const total = BAR_H + GAP + frameH + GAP + controlsH
  const top = Math.max(MARGIN, (h - total) / 2)
  const px = snap((w - pw) / 2, dpr)
  const py = snap(top + BAR_H + GAP + s.bezel, dpr)
  const picture = { x: px, y: py, w: pw, h: ph }
  const frame = { x: px - s.bezel, y: py - s.bezel, w: frameW, h: frameH }
  const bar = { x: MARGIN, y: top, w: w - 2 * MARGIN, h: BAR_H }
  const below = frame.y + frame.h + GAP
  let pad: Box, b: Box, a: Box, sysY: number
  if (narrow) {
    pad = { x: (w - s.pad) / 2, y: below, w: s.pad, h: s.pad }
    const pairX = (w - pairW(s.button)) / 2
    const pairY = below + s.pad + GAP
    b = { x: pairX, y: pairY + BUTTON_DROP, w: s.button, h: s.button }
    a = { x: pairX + s.button + BUTTON_GAP, y: pairY, w: s.button, h: s.button }
    sysY = pairY + pairH(s.button) + GAP
  } else {
    // The pad and the buttons share the row, a third of the slack outside
    // each and a third between, as `justify-content: space-around` had it.
    const slack = Math.max(0, Math.min(w - 2 * MARGIN, 400) - s.pad - pairW(s.button))
    const left = (w - Math.min(w - 2 * MARGIN, 400)) / 2 + slack / 3
    pad = { x: left, y: below + (row - s.pad) / 2, w: s.pad, h: s.pad }
    const pairX = left + s.pad + slack / 3
    const pairY = below + (row - pairH(s.button)) / 2
    b = { x: pairX, y: pairY + BUTTON_DROP, w: s.button, h: s.button }
    a = { x: pairX + s.button + BUTTON_GAP, y: pairY, w: s.button, h: s.button }
    sysY = below + row + GAP
  }
  const sysX = (w - sysRowW) / 2
  const select = { x: sysX, y: sysY, w: SYS_W, h: SYS_H }
  const start = { x: sysX + SYS_W + SYS_GAP, y: sysY, w: SYS_W, h: SYS_H }
  return { arrangement: narrow ? 'narrow' : 'stacked', ...fit, bezel: s.bezel, picture, frame, bar, title: titleFits(bar), pad, b, a, select, start }
}

function side(w: number, h: number, dpr: number, s: Sizes): ShellLayout {
  const column = Math.max(s.pad, pairW(s.button), SYS_W)
  const areaW = w - 2 * MARGIN - 2 * (column + GAP)
  const areaH = h - 2 * MARGIN - BAR_H - GAP
  const fit = fitPicture(areaW - 2 * s.bezel, areaH - 2 * s.bezel, dpr)
  const pw = GAME_W * fit.scale
  const ph = GAME_H * fit.scale
  const frameW = pw + 2 * s.bezel
  const frameH = ph + 2 * s.bezel
  // The row is centred across the screen, and the picture down the space
  // under the title.
  const total = column + GAP + frameW + GAP + column
  const left = Math.max(MARGIN, (w - total) / 2)
  const top = MARGIN + BAR_H + GAP
  const px = snap(left + column + GAP + s.bezel, dpr)
  const py = snap(top + Math.max(0, (areaH - frameH) / 2) + s.bezel, dpr)
  const picture = { x: px, y: py, w: pw, h: ph }
  const frame = { x: px - s.bezel, y: py - s.bezel, w: frameW, h: frameH }
  const bar = { x: MARGIN, y: MARGIN, w: w - 2 * MARGIN, h: BAR_H }
  // Each column is centred down the same space as the picture.
  const leftH = s.pad + GAP + SYS_H
  const rightH = pairH(s.button) + GAP + SYS_H
  const leftTop = top + Math.max(0, (areaH - leftH) / 2)
  const rightTop = top + Math.max(0, (areaH - rightH) / 2)
  const rightX = frame.x + frame.w + GAP
  const pad = { x: left + (column - s.pad) / 2, y: leftTop, w: s.pad, h: s.pad }
  const select = { x: left + (column - SYS_W) / 2, y: leftTop + s.pad + GAP, w: SYS_W, h: SYS_H }
  const pairX = rightX + (column - pairW(s.button)) / 2
  const b = { x: pairX, y: rightTop + BUTTON_DROP, w: s.button, h: s.button }
  const a = { x: pairX + s.button + BUTTON_GAP, y: rightTop, w: s.button, h: s.button }
  const start = { x: rightX + (column - SYS_W) / 2, y: rightTop + pairH(s.button) + GAP, w: SYS_W, h: SYS_H }
  return { arrangement: 'side', ...fit, bezel: s.bezel, picture, frame, bar, title: titleFits(bar), pad, b, a, select, start }
}

function portal(w: number, h: number, dpr: number): ShellLayout {
  const bezel = PORTAL_BEZEL
  const margin = PORTAL_MARGIN
  // Try full-height first: when wide letterbox gutters sit on the sides
  // (800x450, 960x600, 1280x720, 1920x1080), compact controls float in the
  // top-right gutter without stealing vertical pixels from the canvas.
  const fullFit = fitPicture(w - 2 * (margin + bezel), h - 2 * (margin + bezel), dpr)
  const fullFrameW = GAME_W * fullFit.scale + 2 * bezel
  const gutter = (w - fullFrameW) / 2
  const floatBar = gutter >= PORTAL_SIDE_GUTTER

  const topReserve = floatBar ? 0 : PORTAL_BAR_H + margin
  const fit = floatBar
    ? fullFit
    : fitPicture(w - 2 * (margin + bezel), h - 2 * (margin + bezel) - topReserve, dpr)
  const pw = GAME_W * fit.scale
  const ph = GAME_H * fit.scale
  const frameW = pw + 2 * bezel
  const frameH = ph + 2 * bezel
  const availTop = margin + topReserve
  const availH = Math.max(0, h - availTop - margin)
  const px = snap((w - pw) / 2, dpr)
  const py = snap(availTop + Math.max(0, (availH - frameH) / 2) + bezel, dpr)
  const picture = { x: px, y: py, w: pw, h: ph }
  const frame = { x: px - bezel, y: py - bezel, w: frameW, h: frameH }
  const bar = { x: margin + 4, y: margin + 2, w: Math.max(0, w - 2 * (margin + 4)), h: PORTAL_BAR_H }
  const zero = { x: 0, y: 0, w: 0, h: 0 }
  return {
    arrangement: 'portal',
    ...fit,
    bezel,
    picture,
    frame,
    bar,
    title: !floatBar && bar.w >= TITLE_W + 2 * 110,
    pad: zero,
    b: zero,
    a: zero,
    select: zero,
    start: zero,
  }
}

/** The shell for a view of `w` by `h` CSS pixels at `dpr` device pixels each. */
export function shellLayout(w: number, h: number, dpr: number, opts?: ShellLayoutOptions): ShellLayout {
  const ratio = Math.max(1, Math.min(Number.isFinite(dpr) ? dpr : 1, 4))
  const vw = Math.max(0, w || 0)
  const vh = Math.max(0, h || 0)
  if (opts?.hideControls) return portal(vw, vh, ratio)
  const s = SIZES
  const rowFits = vw - 2 * MARGIN >= s.pad + GAP + pairW(s.button)
  const upright = stacked(vw, vh, ratio, s, !rowFits)
  const across = side(vw, vh, ratio, s)
  // The bigger picture wins; on a tie, the shape of the screen decides.
  if (across.scale > upright.scale) return across
  if (upright.scale > across.scale) return upright
  return vw > vh ? across : upright
}

/** Every box a player needs to see or press, by name, for the checks. */
export const parts = (l: ShellLayout): [string, Box][] => [
  ['the frame', l.frame],
  ['the title bar', l.bar],
  ['the pad', l.pad],
  ['B', l.b],
  ['A', l.a],
  ['SELECT', l.select],
  ['START', l.start],
]
