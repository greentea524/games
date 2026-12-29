// How anything with an ink line round it is drawn: the palette, the line that
// boils, flat colour with one shade, and the limbs and faces every character is
// put together from.
//
// Every character carries some cream. Red and blue are the same brightness, so
// cream faces and gloves are what can be read against the painted rooms.

export type Ctx = CanvasRenderingContext2D
/** A third entry of 1 makes a corner; without it the curve runs through. */
export type Point = readonly [x: number, y: number, corner?: 1]
export type XY = readonly [x: number, y: number]
export type HandShape = 'open' | 'fist' | 'point' | 'flat'
export type Eyes = 'open' | 'shut' | 'x' | 'dizzy'
export type Lips = 'smile' | 'sad' | 'grit' | 'o' | 'shout'
/** Where a hand is, which way its fingers go, and how far the arm bows. */
export type Hand = readonly [x: number, y: number, turn: number, shape: HandShape, bend: number]
export type Foot = readonly [x: number, y: number, turn: number]

/** How a character is held for one drawing. Whatever is left out is at rest. */
export interface Pose {
  sx?: number
  sy?: number
  lean?: number
  shake?: number
  jump?: number
  look?: XY
  eyes?: Eyes
  /** How far round the dizzy eyes have gone. */
  turn?: number
  left?: Hand
  right?: Hand
  footL?: Foot
  footR?: Foot
}
export const INK = '#1d1b1a'
export const CREAM = '#f8e9c4'
export const CREAM2 = '#dcc08c'
export const WHITE = '#fffaea'
export const RED = '#cf2a37'
export const RED2 = '#8f1b2a'
export const BLUE = '#34659f'
export const BLUE2 = '#22456f'
export const BRASS = '#f0b83f'
export const BRASS2 = '#bd7f24'
export const MAROON = '#4d1522'
export const LW = 6.5

// The line boils: every drawing is inked again, a little differently.
let drawing = 0
let still = false
export function newDrawing(n: number, isStill: boolean): void {
  drawing = isStill ? 0 : n % 997
  still = isStill
}
export function wob(key: number, by = 1.2): number {
  if (still) return 0
  const x = Math.sin(key * 127.1 + drawing * 311.7) * 43758.5453
  return (x - Math.floor(x) - 0.5) * 2 * by
}

export const TAU = Math.PI * 2

/** A closed curve through points. */
export function smooth(pts: readonly Point[], key: number, by?: number): Path2D {
  const q = pts.map(([x, y, sharp], i): Point => [x + wob(key + i * 1.7, by), y + wob(key + i * 2.3 + 50, by), sharp])
  const n = q.length
  const at = (i: number) => q[(i + n) % n]
  const p = new Path2D()
  p.moveTo(q[0][0], q[0][1])
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
    const k1 = b[2] ? 0 : 1 / 6
    const k2 = c[2] ? 0 : 1 / 6
    p.bezierCurveTo(b[0] + (c[0] - a[0]) * k1, b[1] + (c[1] - a[1]) * k1, c[0] - (d[0] - b[0]) * k2, c[1] - (d[1] - b[1]) * k2, c[0], c[1])
  }
  p.closePath()
  return p
}
export function oval(x: number, y: number, rx: number, ry: number, key = 0, turn = 0): Path2D {
  const p = new Path2D()
  p.ellipse(x + wob(key, 0.7), y + wob(key + 9, 0.7), Math.max(0.1, rx + wob(key + 3, 0.8)), Math.max(0.1, ry + wob(key + 5, 0.8)), turn, 0, TAU)
  return p
}
export function line(c: Ctx, d: string | Path2D, width: number, color: string = INK): void {
  c.strokeStyle = color
  c.lineWidth = width
  c.lineCap = c.lineJoin = 'round'
  c.stroke(typeof d === 'string' ? new Path2D(d) : d)
}
/** Flat colour with its shade as a crescent on the side away from the lamp. */
interface CelOptions {
  by?: XY
  width?: number
  inside?: () => void
}
export function cel(c: Ctx, path: Path2D, color: string, shade: string, { by = [12, 12], width = LW, inside }: CelOptions = {}): void {
  c.fillStyle = shade
  c.fill(path)
  c.save()
  c.clip(path)
  c.save()
  c.translate(-by[0], -by[1])
  c.fillStyle = color
  c.fill(path)
  c.restore()
  inside?.()
  c.restore()
  if (width) line(c, path, width)
}

// ---- limbs ----

/** A rubber hose: no elbow, just a curve that bows by `bend`. */
export function hose(c: Ctx, x0: number, y0: number, x1: number, y1: number, bend: number, width = 13): void {
  const dx = x1 - x0
  const dy = y1 - y0
  const len = Math.hypot(dx, dy) || 1
  const mx = (x0 + x1) / 2 - (dy / len) * bend
  const my = (y0 + y1) / 2 + (dx / len) * bend
  const p = new Path2D()
  p.moveTo(x0, y0)
  p.quadraticCurveTo(mx + wob(x0, 1), my + wob(y1, 1), x1, y1)
  line(c, p, width)
  c.save()
  c.translate(-width * 0.16, -width * 0.16)
  c.globalAlpha *= 0.4
  line(c, p, width * 0.17, CREAM)
  c.restore()
}

/** A glove with its wrist at x, y and its fingers along `turn`. Cream, unless it is given a colour and its shade. */
type Stroke = readonly [x0: number, y0: number, x1: number, y1: number]
const FINGERS: Record<HandShape, readonly Stroke[]> = {
  open: [[24, -8, 46, -20], [28, 0, 53, -1], [24, 8, 46, 17]],
  fist: [[24, -8, 31, -8], [26, 1, 34, 1], [24, 9, 30, 9]],
  point: [[26, -7, 56, -10], [26, 2, 33, 2], [24, 10, 29, 10]],
  flat: [[24, -7, 50, -8], [26, 1, 54, 0], [24, 8, 50, 8]],
}
export function glove(c: Ctx, x: number, y: number, turn: number, shape: HandShape, size = 1, flip = 1, [color, shade]: readonly [string, string] = [CREAM, CREAM2]): void {
  c.save()
  c.translate(x, y)
  c.rotate(turn)
  c.scale(size, size * flip)
  const stroke = (pts: Stroke, w: number, extra: number) => {
    const p = new Path2D()
    p.moveTo(pts[0], pts[1])
    p.lineTo(pts[2] + wob(pts[2], 0.8), pts[3] + wob(pts[3], 0.8))
    line(c, p, w + extra, extra ? INK : color)
  }
  const thumb: Stroke = shape === 'fist' ? [16, -12, 27, -17] : [14, -10, 20, -28]
  for (const extra of [LW * 1.7, 0]) {
    c.fillStyle = extra ? INK : color
    c.beginPath()
    c.arc(21, 0, 15 + extra / 2, 0, TAU)
    c.fill()
    stroke(thumb, 12, extra)
    for (const f of FINGERS[shape]) stroke(f, 11.5, extra)
  }
  for (const y0 of [-6, 0, 6]) line(c, `M10 ${y0} L18 ${y0}`, 2)
  cel(c, oval(2, 0, 7, 15, 31), color, shade, { by: [2, 4], width: LW * 0.8 })
  c.restore()
}

export function shoe(c: Ctx, x: number, y: number, turn: number, flip: number, color: string, shade: string): void {
  c.save()
  c.translate(x, y)
  c.rotate(turn)
  c.scale(flip, 1)
  const p = smooth([[-15, 0, 1], [-17, -15], [-8, -25], [8, -22], [27, -19], [41, -8], [38, 0, 1]], 71, 0.8)
  cel(c, p, color, shade, { by: [2, 6], width: LW * 0.9 })
  line(c, 'M-14 -1 H37', 5)
  line(c, 'M20 -14 Q28 -14 31 -9', 3, 'rgba(255,250,234,.75)')
  c.restore()
}

// ---- faces ----

interface EyeOptions {
  /** The colour of the lid, which is the face's. */
  skin: string
  look?: XY
  how?: Eyes
  lid?: number
  slant?: number
  white?: string
  key?: number
  turn?: number
}
export function eye(c: Ctx, x: number, y: number, rx: number, ry: number, o: EyeOptions): void {
  const { look = [0, 0], how = 'open', lid = 0, slant = 0, skin, white = WHITE, key = 0, turn = 0 } = o
  if (how === 'shut') {
    line(c, `M${x - rx} ${y} Q${x} ${y + ry * 0.7} ${x + rx} ${y}`, 5)
    return
  }
  const p = oval(x, y, rx, ry, 200 + key)
  c.fillStyle = white
  c.fill(p)
  c.save()
  c.clip(p)
  if (how === 'x') {
    const r = rx * 0.55
    line(c, `M${x - r} ${y - r} L${x + r} ${y + r} M${x + r} ${y - r} L${x - r} ${y + r}`, 6)
  } else if (how === 'dizzy') {
    const s = new Path2D()
    for (let a = 0; a < 15; a += 0.4) s[a ? 'lineTo' : 'moveTo'](x + Math.cos(a + turn) * a * rx * 0.062, y + Math.sin(a + turn) * a * ry * 0.062)
    line(c, s, 3.4)
  } else {
    // Pie-cut: the glint is a slice taken out of the pupil.
    const px = x + look[0] * rx * 0.42
    const py = y + look[1] * ry * 0.4
    const pr = rx * 0.6
    const pry = ry * 0.6
    c.fillStyle = INK
    c.beginPath()
    c.ellipse(px, py, pr, pry, 0, 0, TAU)
    c.fill()
    c.fillStyle = white
    c.beginPath()
    c.moveTo(px, py)
    c.ellipse(px, py, pr * 1.15, pry * 1.15, 0, -1.35, -0.45)
    c.closePath()
    c.fill()
  }
  if (lid > 0) {
    c.fillStyle = skin
    c.beginPath()
    const top = y - ry - 4
    const cut = y - ry + lid * ry * 1.7
    c.moveTo(x - rx - 5, top)
    c.lineTo(x + rx + 5, top)
    c.lineTo(x + rx + 5, cut + slant * rx)
    c.lineTo(x - rx - 5, cut - slant * rx)
    c.closePath()
    c.fill()
    line(c, `M${x - rx - 5} ${cut - slant * rx} L${x + rx + 5} ${cut + slant * rx}`, 4.5)
  }
  c.restore()
  line(c, p, LW * 0.78)
}

/** The cross pair of eyes on anything big, so that big always says big. */
export function scowl(c: Ctx, y: number, skin: string, key: number, size = 1): void {
  for (const side of [-1, 1]) eye(c, side * 31 * size, y, 22 * size, 27 * size, { look: [0, 0.7], lid: 0.42, slant: side * -0.5, skin, key: key + side })
}

export function mouth(c: Ctx, x: number, y: number, how: Lips, s = 1): void {
  c.save()
  c.translate(x, y)
  c.scale(s, s)
  if (how === 'smile') line(c, 'M-17 -5 Q0 13 17 -5 M-21 -8 L-14 -3 M21 -8 L14 -3', 4.6)
  else if (how === 'sad') line(c, 'M-14 6 Q0 -8 14 6', 4.6)
  else if (how === 'grit') {
    const p = new Path2D()
    p.roundRect(-20, -8, 40, 17, 7)
    c.fillStyle = WHITE
    c.fill(p)
    line(c, 'M-20 0 H20 M-8 -8 V9 M6 -8 V9', 2.6)
    line(c, p, 4.6)
  } else {
    const p = how === 'o' ? oval(0, 1, 9, 12, 77) : smooth([[-23, -11, 1], [0, -7], [23, -11, 1], [15, 11], [0, 18], [-15, 11]], 78, 0.6)
    c.fillStyle = MAROON
    c.fill(p)
    c.save()
    c.clip(p)
    c.fillStyle = RED
    c.beginPath()
    c.ellipse(0, 17, 14, 10, 0, 0, TAU)
    c.fill()
    c.restore()
    line(c, p, 4.6)
  }
  c.restore()
}
