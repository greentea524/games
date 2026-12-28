// Fat round letters, drawn as strokes so no font has to load. Each glyph is an
// SVG path on a grid ten high, with its width; round caps do the rest.
const O = 'M3.7 0 A3.7 5 0 1 0 3.71 0 Z'
const P = 'M0 10 V0 H3.2 A2.8 2.8 0 0 1 3.2 5.6 H0'
const GLYPHS: Record<string, readonly [width: number, path: string]> = {
  A: [7, 'M0.4 10 L3.5 0 L6.6 10 M1.6 6.8 H5.4'],
  B: [6, 'M0 0 V10 M0 0 H3.2 A2.4 2.4 0 0 1 3.2 4.8 H0 M3.2 4.8 A2.6 2.6 0 0 1 3.2 10 H0'],
  C: [6.4, 'M6.3 1.9 A3.7 5 0 1 0 6.3 8.1'],
  D: [6.5, 'M0 0 V10 H2 A4.5 5 0 0 0 2 0 Z'],
  E: [5.4, 'M5.2 0 H0 V10 H5.4 M0 5 H4.4'],
  F: [5.2, 'M5.2 0 H0 V10 M0 5 H4.2'],
  G: [6.8, 'M6.3 1.9 A3.7 5 0 1 0 6.6 7.6 V5.6 H4.2'],
  H: [6.2, 'M0 0 V10 M6.2 0 V10 M0 5 H6.2'],
  I: [0.4, 'M0.2 0 V10'],
  J: [4.4, 'M4.4 0 V7.4 A2.2 2.6 0 0 1 0 7.4'],
  K: [6, 'M0 0 V10 M5.6 0 L0 6 M2.2 4 L6 10'],
  L: [5, 'M0 0 V10 H5'],
  M: [8, 'M0 10 V0 L4 6 L8 0 V10'],
  N: [6.4, 'M0 10 V0 L6.4 10 V0'],
  O: [7.4, O],
  P: [6, P],
  Q: [7.4, `${O} M4.6 7.2 L7.2 10.4`],
  R: [6, `${P} M3 5.6 L6 10`],
  S: [5.8, 'M5.4 1.6 C4.6 -0.5 0.4 -0.6 0.4 2.5 C0.4 5.4 5.6 4.6 5.6 7.5 C5.6 10.6 0.9 10.5 0.1 8.3'],
  T: [6.4, 'M0 0 H6.4 M3.2 0 V10'],
  U: [6.4, 'M0 0 V6.8 A3.2 3.2 0 0 0 6.4 6.8 V0'],
  V: [6.6, 'M0 0 L3.3 10 L6.6 0'],
  W: [9.4, 'M0 0 L2.3 10 L4.7 2.6 L7.1 10 L9.4 0'],
  X: [6.2, 'M0 0 L6.2 10 M6.2 0 L0 10'],
  Y: [6.4, 'M0 0 L3.2 4.8 L6.4 0 M3.2 4.8 V10'],
  Z: [6, 'M0 0 H6 L0 10 H6'],
  0: [6, 'M3 0 A3 5 0 1 0 3.01 0 Z'],
  1: [2.4, 'M0 2 L2.3 0 V10'],
  2: [5.8, 'M0.2 2.6 C0.4 -1 5.6 -0.8 5.4 2.8 C5.2 5.4 1.6 7 0 10 H5.8'],
  3: [5.6, 'M0.4 1.4 C1.6 -0.6 5.2 -0.3 5.1 2.5 C5 4.4 3.4 4.8 2.2 4.8 C3.8 4.8 5.6 5.4 5.5 7.5 C5.4 10.6 1.2 10.8 0 8.6'],
  4: [6, 'M4.4 10 V0 L0 6.8 H6'],
  5: [5.6, 'M5.2 0 H1 L0.5 4.6 C2 3.6 5.6 3.8 5.6 7 C5.6 10.6 1.2 10.8 0 8.6'],
  6: [5.8, 'M5 0.4 C1.4 1.4 0 4.6 0.2 7.2 C0.5 10.9 5.8 10.9 5.8 7.2 C5.8 3.8 1.2 3.6 0.2 7'],
  7: [5.6, 'M0 0 H5.6 L1.8 10'],
  8: [5.8, 'M2.9 4.7 C0 4 -0.1 0 2.9 0 C5.9 0 5.8 4 2.9 4.7 C-0.7 5.5 -0.8 10 2.9 10 C6.6 10 6.5 5.5 2.9 4.7 Z'],
  9: [5.6, 'M0.8 9.6 C4.4 8.6 5.8 5.4 5.6 2.8 C5.3 -0.9 0 -0.9 0 2.8 C0 6.2 4.6 6.4 5.6 3'],
  ':': [0.6, 'M0.3 3.4 V3.5 M0.3 8.4 V8.5'],
  '.': [0.6, 'M0.3 9.8 V9.9'],
  ',': [0.8, 'M0.6 9.6 L0.2 11.2'],
  '!': [0.8, 'M0.4 0 V6.2 M0.4 9.8 V9.9'],
  '?': [5.4, 'M0.2 2.4 C0.6 -0.9 5.4 -0.8 5.2 2.6 C5.1 4.6 2.7 4.8 2.7 6.6 M2.7 9.8 V9.9'],
  "'": [0.6, 'M0.4 0 L0.2 2.2'],
  '-': [3.4, 'M0 5.4 H3.4'],
  '/': [4.4, 'M4.4 0 L0 10'],
  ' ': [3.2, ''],
}
interface Glyph {
  w: number
  path: Path2D
}
const paths = new Map<string, Glyph>()
function glyph(ch: string): Glyph {
  let g = paths.get(ch)
  if (!g) {
    const [w, d] = GLYPHS[ch] ?? GLYPHS['?']
    g = { w, path: new Path2D(d) }
    paths.set(ch, g)
  }
  return g
}

/** True if every letter of `text` has a drawing, and none would come out as `?`. */
export const canLetter = (text: string): boolean => [...text].every((ch) => ch in GLYPHS)

export function measure(text: string, size: number, spacing = 2.3): number {
  let w = 0
  for (const ch of text) w += (GLYPHS[ch] ?? GLYPHS['?'])[0] + spacing
  return ((w - spacing) * size) / 10
}

interface Nudge {
  x?: number
  y?: number
  turn?: number
}
export interface LetterOptions {
  align?: 'center' | 'left' | 'right'
  weight?: number
  fill?: string
  edge?: number
  ink?: string
  drop?: string
  dropBy?: number
  spacing?: number
  /** Part of a drawing, such as a label on a trunk, and not a thing to be read. */
  painted?: boolean
  each?: (i: number) => Nudge
}

/**
 * Every word lettered since it was last emptied, and where. There is no text
 * in the page to read, so this is what a check reads off the screen.
 */
export const lettered: { text: string; x: number; y: number; width: number; size: number }[] = []

/**
 * Letters `size` high with their top at `y`.
 *
 * `edge` is an ink outline's thickness in grid units, `drop` a second colour
 * standing under the letters, and `each(i)` moves one letter by itself.
 */
export function letter(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, o: LetterOptions = {}): number {
  const { align = 'center', weight = 1.9, fill = '#1d1b1a', edge = 0, ink = '#1d1b1a', drop, dropBy = 0.9, spacing = 2.3, painted, each } = o
  const s = size / 10
  const width = measure(text, size, spacing)
  const left = align === 'center' ? x - width / 2 : align === 'right' ? x - width : x
  const corner = painted ? null : c.getTransform().transformPoint(new DOMPoint(left, y))
  if (corner) lettered.push({ text, x: corner.x, y: corner.y, width: width * c.getTransform().a, size: size * c.getTransform().a })
  c.save()
  c.lineCap = c.lineJoin = 'round'
  const layer = (color: string, lineWidth: number, dy: number) => {
    let at = left
    let i = 0
    for (const ch of text) {
      const g = glyph(ch)
      const m = each?.(i) ?? {}
      c.save()
      c.translate(at + (g.w * s) / 2 + (m.x ?? 0), y + size / 2 + (m.y ?? 0) + dy * s)
      c.rotate(m.turn ?? 0)
      c.scale(s, s)
      c.translate(-g.w / 2, -5)
      c.strokeStyle = color
      c.lineWidth = lineWidth
      c.stroke(g.path)
      c.restore()
      at += (g.w + spacing) * s
      i++
    }
  }
  if (edge) {
    if (drop) layer(ink, weight + edge * 2, dropBy)
    layer(ink, weight + edge * 2, 0)
  }
  if (drop) {
    layer(drop, weight + 0.1, dropBy)
    layer(drop, weight + 0.1, dropBy / 2)
    if (edge) layer(ink, weight + edge * 0.9, 0)
  }
  layer(fill, weight, 0)
  c.restore()
  return width
}
