// How the hotel's rooms are painted: once for each size of screen, and then only
// copied.
//
// It is watercolour to the characters' ink: no black line anywhere, colours
// pulled toward grey, and pale behind the boss so its outline can be read. It
// is painted at half the screen's resolution, which is all the softness needs.
import type { View } from './scene'

function dice(seed: number): () => number {
  let a = seed
  return () => {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0
    return a / 4294967296
  }
}

export type Points = readonly (readonly [x: number, y: number])[]
export type Easel = ReturnType<typeof easel>

/** A canvas in the world's own units, and the brushes for it. */
export function easel(view: View) {
  const { w, h, s, bossY, half } = view
  const res = 0.62
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w * res))
  canvas.height = Math.max(1, Math.round(h * res))
  const c = canvas.getContext('2d', { willReadFrequently: true })
  if (!c) throw new Error('this browser gives no 2D canvas')
  c.scale(res * s, res * s)
  c.translate(half, 0)
  c.lineJoin = c.lineCap = 'round'
  const r = dice(4711)

  /** A wash: a few thin coats that never quite line up, and a darker rim. */
  const wash = (pts: Points, color: string, alpha = 0.85, loose = 4) => {
    for (let k = 0; k < 3; k++) {
      c.globalAlpha = 1 - Math.pow(1 - alpha, 1 / 3)
      c.fillStyle = color
      c.beginPath()
      pts.forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo'](x + (r() - 0.5) * loose * 2, y + (r() - 0.5) * loose * 2))
      c.closePath()
      c.fill()
    }
    c.globalAlpha = 0.16
    c.strokeStyle = '#2b2a26'
    c.lineWidth = 3.5
    c.stroke()
    c.globalAlpha = 1
  }
  const box = (x: number, y: number, bw: number, bh: number, color: string, alpha?: number, loose?: number) =>
    wash([[x, y], [x + bw, y], [x + bw, y + bh], [x, y + bh]], color, alpha, loose)
  const ring = (x: number, y: number, rx: number, ry: number, from = 0, to = Math.PI * 2, n = 40): Points =>
    Array.from({ length: n + 1 }, (_, i): [number, number] => {
      const a = from + ((to - from) * i) / n
      return [x + Math.cos(a) * rx, y + Math.sin(a) * ry]
    })

  /** A pool of light, `rx` by `ry` with its middle at x, y. */
  const glow = (x: number, y: number, rx: number, ry: number, from: string, to: string) => {
    const g = c.createRadialGradient(0, 0, rx * 0.05, 0, 0, rx)
    g.addColorStop(0, from)
    g.addColorStop(1, to)
    c.save()
    c.translate(x, y)
    c.scale(1, ry / rx)
    c.fillStyle = g
    c.fillRect(-rx, -rx, rx * 2, rx * 2)
    c.restore()
  }
  return { canvas, c, r, wash, box, ring, glow, view, hz: bossY - 66 /* where the wall meets the floor */ }
}

/** The spots: brass set into the floor, and smaller where four share it. */
export function inlay({ wash, ring, view: { spots, bellY } }: Easel): void {
  const k = Math.min(1, ((spots[1] - spots[0]) * 0.46) / 122)
  for (const x of spots) {
    wash(ring(x, bellY, 122 * k, 35 * k), '#3f4744', 0.5, 2)
    wash(ring(x, bellY, 111 * k, 31 * k), '#c3a15a', 0.72, 2)
    wash(ring(x, bellY, 94 * k, 26 * k), '#6b6b58', 0.85, 2)
    const pts = Array.from({ length: 16 }, (_, i): [number, number] => {
      const a = (i * Math.PI) / 8
      const q = i % 2 ? 0.34 : i % 4 ? 0.7 : 1
      return [x + Math.cos(a) * 88 * q * k, bellY + Math.sin(a) * 24 * q * k]
    })
    wash(pts, '#d5b66c', 0.7, 1)
  }
}

/** The paint itself: where it pooled, and the paper under it. */
export function dry({ canvas, c, r, view: { half, bottom } }: Easel): HTMLCanvasElement {
  for (let i = 0; i < 46; i++) {
    const x = (r() - 0.5) * half * 2
    const y = r() * bottom
    const q = 70 + r() * 230
    const g = c.createRadialGradient(x, y, q * 0.2, x, y, q)
    const tone = r() < 0.5 ? '32,46,50' : '236,214,160'
    g.addColorStop(0, `rgba(${tone},.08)`)
    g.addColorStop(0.7, `rgba(${tone},.07)`)
    g.addColorStop(1, `rgba(${tone},0)`)
    c.fillStyle = g
    c.fillRect(x - q, y - q, q * 2, q * 2)
  }
  // Paper: each speck of it takes the paint a little differently.
  const image = c.getImageData(0, 0, canvas.width, canvas.height)
  const d = image.data
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() + r() - 1) * 15
    d[i] += n
    d[i + 1] += n
    d[i + 2] += n
  }
  c.putImageData(image, 0, 0)
  return canvas
}
