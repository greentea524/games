// The bell, and what is drawn over any fight: puffs, stars, hearts and cards.
// Characters are posed, not animated: `poses.ts` says where the hands are and how
// squashed the body is, twelve times a second. Each boss is in a file of its own.
import { BLUE, BLUE2, BRASS, BRASS2, CREAM, CREAM2, INK, LW, RED, RED2, TAU, WHITE, cel, eye, glove, hose, line, mouth, oval, shoe, smooth, wob, type Ctx, type Hand, type Lips, type Pose } from './ink'

export interface BellPose extends Pose {
  lips?: Lips
  /** How far down the hat is pressed: it is the bell's plunger. */
  hat?: number
}

// ---- the bell ----

const HAND: Hand = [0, 0, 0, 'fist', 0]

/** A desk bell in a bellhop's hat. The origin is the floor under it. */
export function bell(c: Ctx, p: BellPose): void {
  const { sx = 1, sy = 1, lean = 0, hat = 0, shake = 0, look = [0, 0], eyes = 'open', lips = 'smile', turn = 0 } = p
  const { left = HAND, right = HAND, footL = [-28, 0, 0], footR = [28, 0, 0] } = p
  const hip = -38 * sy
  hose(c, -24, hip - 4, footL[0], footL[1] - 14, 8)
  hose(c, 24, hip - 4, footR[0], footR[1] - 14, -8)
  shoe(c, footL[0], footL[1], footL[2], -1, RED, RED2)
  shoe(c, footR[0], footR[1], footR[2], 1, RED, RED2)

  c.save()
  c.translate(shake, hip)
  c.rotate(lean)
  c.scale(sx, sy)
  // The base it stands on.
  const base = smooth([[-78, -6], [-70, -17], [0, -21], [70, -17], [78, -6], [66, 7], [0, 13], [-66, 7]], 10)
  cel(c, base, BLUE, BLUE2, { by: [4, 8] })
  const dome = smooth([[-65, -13, 1], [-65, -46], [-47, -83], [0, -101], [47, -83], [65, -46], [65, -13, 1], [0, -5]], 20)
  cel(c, dome, BRASS, BRASS2, {
    by: [13, 9],
    inside: () => {
      c.fillStyle = 'rgba(207,42,55,.45)'
      c.beginPath()
      c.ellipse(-45, -30, 10, 7, 0, 0, TAU)
      c.ellipse(45, -30, 10, 7, 0, 0, TAU)
      c.fill()
    },
  })
  line(c, 'M-52 -52 Q-46 -76 -26 -86', 6, WHITE)
  line(c, 'M-55 -39 V-37', 6, WHITE)
  eye(c, -19, -55, 16, 24, { look, how: eyes, skin: BRASS, key: 1, turn })
  eye(c, 19, -55, 16, 24, { look, how: eyes, skin: BRASS, key: 2, turn: -turn })
  mouth(c, 0, -20, lips, 0.95)

  // The hat is the plunger: this is what gets hit.
  c.save()
  c.translate(3, -95 + hat)
  c.rotate(0.13)
  const cap = smooth([[-31, 1, 1], [-34, -31, 1], [0, -38], [34, -31, 1], [31, 1, 1], [0, 7]], 30)
  cel(c, cap, RED, RED2, {
    by: [8, 4],
    inside: () => {
      line(c, 'M-34 -7 Q0 0 34 -7', 9, BRASS)
      line(c, 'M-34 -12.5 Q0 -5.5 34 -12.5', 3)
    },
  })
  line(c, 'M-21 -25 L-19 -18', 5, 'rgba(255,250,234,.8)')
  cel(c, oval(0, -41, 9, 7, 33), BRASS, BRASS2, { by: [3, 3], width: 5 })
  c.restore()

  for (const [hand, side] of [[left, -1], [right, 1]] as const) {
    hose(c, side * 60, -40, hand[0], hand[1], hand[4])
    glove(c, hand[0], hand[1], hand[2], hand[3], 0.86, side)
  }
  c.restore()
}

// ---- puffs, stars and noise ----

export function star(c: Ctx, x: number, y: number, r: number, points = 9, turn = 0, color: string = BRASS, inner = 0.55): void {
  const p = new Path2D()
  for (let i = 0; i < points * 2; i++) {
    const a = turn + (i * Math.PI) / points
    const q = r * (i % 2 ? inner : 1 + wob(i + 600, 0.08))
    p[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * q, y + Math.sin(a) * q)
  }
  p.closePath()
  c.fillStyle = color
  c.fill(p)
  line(c, p, Math.min(LW, 2.5 + r * 0.07))
}

/** Smoke as a cartoon draws it: a heap of circles with one line round it. */
export function puff(c: Ctx, x: number, y: number, size: number, age: number, key = 0): void {
  const n = 6
  const r = size * (0.42 - age * 0.3)
  if (r <= 1) return
  for (const grow of [LW * 0.9, 0]) {
    c.fillStyle = grow ? INK : age < 0.15 ? WHITE : CREAM
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + key
      const d = size * (0.25 + age * 0.6)
      c.beginPath()
      c.arc(x + Math.cos(a) * d + wob(i + key, 2), y + Math.sin(a) * d * 0.5 - age * size * 0.35, r * (0.75 + (i % 3) * 0.2) + grow, 0, TAU)
      c.fill()
    }
  }
}

/** The sound of the bell, as arcs going out from it. */
export function waves(c: Ctx, x: number, y: number, age: number): void {
  for (let i = 0; i < 3; i++) {
    const r = 92 + age * 330 - i * 34
    if (r < 84) continue
    const a = Math.max(0, 1 - age * 2.2)
    c.save()
    c.globalAlpha *= a
    for (const side of [0, Math.PI]) {
      const p = new Path2D()
      p.arc(x, y, r, side - 0.6, side + 0.6)
      line(c, p, 13 - i * 2)
      line(c, p, 6 - i, CREAM)
    }
    const p = new Path2D()
    p.arc(x, y, r, -Math.PI / 2 - 0.45, -Math.PI / 2 + 0.45)
    line(c, p, 13 - i * 2)
    line(c, p, 6 - i, CREAM)
    c.restore()
  }
}

export function heart(c: Ctx, x: number, y: number, r: number, full: boolean): void {
  c.save()
  c.translate(x, y)
  c.scale(r / 20, r / 20)
  const p = new Path2D('M0 17 C-26 -1 -19 -20 -8 -18 C-3 -17 0 -12 0 -9 C0 -12 3 -17 8 -18 C19 -20 26 -1 0 17 Z')
  if (full) cel(c, p, RED, RED2, { by: [4, 4], width: 5 })
  else {
    c.fillStyle = 'rgba(29,27,26,.45)'
    c.fill(p)
    line(c, p, 5)
  }
  if (full) line(c, 'M-11 -9 Q-12 -4 -10 -1', 4, WHITE)
  c.restore()
}

/** A luggage tag, for anything that has to be read. */
export function tag(c: Ctx, x: number, y: number, w: number, h: number): void {
  const p = new Path2D()
  p.roundRect(x, y, w, h, 26)
  c.save()
  c.translate(8, 12)
  c.fillStyle = 'rgba(29,27,26,.4)'
  c.fill(p)
  c.restore()
  cel(c, p, CREAM, CREAM2, { by: [7, 9], width: LW })
  const q = new Path2D()
  q.roundRect(x + 14, y + 14, w - 28, h - 28, 16)
  line(c, q, 2.5, RED)
}

/** A padlock, for a room that is not open yet. */
export function padlock(c: Ctx, x: number, y: number, size: number, turn = 0): void {
  c.save()
  c.translate(x, y)
  c.rotate(turn)
  c.scale(size, size)
  const hoop = 'M-13 -8 V-20 A13 13 0 0 1 13 -20 V-8'
  line(c, hoop, 13)
  line(c, hoop, 5, CREAM2)
  const p = new Path2D()
  p.roundRect(-23, -10, 46, 36, 8)
  cel(c, p, BRASS, BRASS2, { by: [6, 6], width: 5.5 })
  line(c, 'M0 5 V13', 7)
  line(c, 'M0 3 V3.5', 11)
  c.restore()
}

export function shadow(c: Ctx, x: number, y: number, rx: number, a = 0.36): void {
  c.fillStyle = `rgba(24,20,18,${a})`
  c.beginPath()
  c.ellipse(x, y, rx, rx * 0.27, 0, 0, TAU)
  c.fill()
}

/** The bell with its feet at x, y, held still if the player wants less motion. */
export function standing(c: Ctx, x: number, y: number, size: number, pose: BellPose, calm: boolean): void {
  c.save()
  c.translate(x, y - (pose.jump ?? 0))
  c.scale(size, size)
  bell(c, calm ? { ...pose, shake: 0 } : pose)
  c.restore()
}
