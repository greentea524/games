// Stage four's boss: the bill for all of it. It is a sheet of paper in a
// clerk's eyeshade, and it bats back whatever is rung at it, now and then with
// interest. The big things it throws are what the other three rooms have cost.
import { CHANDELIER } from './chandelier'
import { BLUE, BLUE2, BRASS, BRASS2, CREAM, CREAM2, INK, LW, RED, RED2, WHITE, cel, eye, glove, hose, line, mouth, oval, shoe, smooth, type Ctx, type Hand, type Point, type XY } from './ink'
import { letter } from './lettering'
import { LIFT } from './lift'
import { cues, knocked, temper, type BossPose } from './poses'
import { bellAt, clamp, ease, held, lob, mix, pairOf, settle, type Act, type Scene } from './scene'
import { TRUNK } from './trunk'

const PAPER = WHITE
const PAPER2 = '#d3c39c'
const WOOD = '#9a5a34'
const WOOD2 = '#5f3420'

interface BillPose extends BossPose {
  /** Folded into a dart, with its nose this far round from straight down. */
  dart?: number
  /** Stamped, and that is that. */
  paid?: boolean
}

// ---- the bill ----

/** What it is for, a line more each round. */
const ITEMS = [['1 CASE', '4.50'], ['1 BATH', '9.75'], ['1 CEILING', '36.20'], ['INTEREST', '1000']] as const

/** Ruled in blue, with a red margin, as any sheet of the hotel's paper is. */
function ruled(c: Ctx, top: number, bottom: number, half: number): void {
  for (let y = bottom; y > top; y -= 23) line(c, `M${-half} ${y} H${half}`, 2, 'rgba(52,101,159,.32)')
}

/** The face goes with it, flat or folded: `y` is its nose. */
function face(c: Ctx, y: number, size: number, { look = [0, 0], eyes = 'open', angry = 0.3, turn = 0, phase = 0, open = 0 }: BillPose): void {
  c.save()
  c.translate(0, y)
  c.scale(size, size)
  const white = phase === 2 ? '#ffe79a' : WHITE
  const lid = eyes === 'open' ? 0.12 + angry * 0.26 : 0
  eye(c, -37, -34, 27, 37, { look, how: eyes, lid, slant: 0.1 + angry * 0.42, skin: PAPER, white, key: 31, turn })
  eye(c, 37, -34, 27, 37, { look, how: eyes, lid, slant: -0.1 - angry * 0.42, skin: PAPER, white, key: 32, turn: -turn })
  // A monocle, which it has never once needed.
  const glass = oval(38, -34, 36, 44, 33)
  line(c, glass, 11)
  line(c, glass, 5, BRASS)
  line(c, 'M72 -24 Q98 20 84 74', 3.4)

  if (open > 0.3) mouth(c, 0, 40 + open * 14, 'shout', 1.1 + open * 0.75)
  else mouth(c, 0, 38, angry > 0.8 ? 'grit' : angry > 0.4 ? 'sad' : 'smile', 1.1)
  cel(c, oval(0, 0, 15, 11, 34), '#e79a84', '#b5614f', { by: [3, 3], width: 5 })
  // Waxed, and up at the ends.
  const lift = open * 6
  for (const side of [-1, 1]) {
    const half = smooth([[0, 9 - lift, 1], [side * 26, 4 - lift], [side * 54, 14 - lift], [side * 84, -8 - lift, 1], [side * 74, 24 - lift], [side * 38, 32 - lift], [0, 19 - lift, 1]], 35 + side)
    c.fillStyle = INK
    c.fill(half)
    line(c, half, 3)
    line(c, `M${side * 20} ${11 - lift} Q${side * 42} ${10 - lift} ${side * 62} ${15 - lift}`, 3, 'rgba(255,250,234,.45)')
  }

  // The eyeshade, pulled down further the crosser it is.
  c.translate(0, -82 + angry * 12)
  c.rotate(-0.04)
  const peak = smooth([[-104, -4, 1], [104, -4, 1], [132, 22], [70, 33], [0, 37], [-70, 33], [-132, 22]], 38)
  c.fillStyle = 'rgba(38,120,74,.86)'
  c.fill(peak)
  line(c, 'M-104 16 Q-60 24 -26 26', 6, 'rgba(255,250,234,.5)')
  line(c, peak, LW)
  const band = smooth([[-112, -22, 1], [112, -22, 1], [114, -1, 1], [0, 6], [-114, -1, 1]], 39)
  cel(c, band, '#3a4a40', INK, { by: [6, 5] })
  c.restore()
}

/** The end of a quill of an arm, with a garter to keep its cuff out of the ink. */
function arm(c: Ctx, x: number, y: number, hand: Hand): void {
  hose(c, x, y, hand[0], hand[1], hand[4], 16)
  // A third of the way along the same curve.
  const [dx, dy] = [hand[0] - x, hand[1] - y]
  const long = Math.hypot(dx, dy) || 1
  const mid: XY = [x + dx / 2 - (dy / long) * hand[4], y + dy / 2 + (dx / long) * hand[4]]
  const on = (u: number): XY => [(1 - u) ** 2 * x + 2 * u * (1 - u) * mid[0] + u * u * hand[0], (1 - u) ** 2 * y + 2 * u * (1 - u) * mid[1] + u * u * hand[1]]
  const [a, b] = [on(0.3), on(0.42)]
  const garter = `M${a[0]} ${a[1]} L${b[0]} ${b[1]}`
  c.lineCap = 'butt'
  line(c, garter, 25)
  line(c, garter, 15, RED)
}

/** A rubber stamp, held by its handle: it is what it bats with. */
function stamper(c: Ctx, [x, y, turn]: Hand): void {
  c.save()
  c.translate(x, y)
  c.rotate(turn)
  line(c, 'M6 0 H64', 23)
  line(c, 'M6 0 H64', 11, WOOD)
  const base = new Path2D()
  base.roundRect(58, -42, 24, 84, 8)
  cel(c, base, WOOD, WOOD2, { by: [6, 8] })
  const pad = new Path2D()
  pad.roundRect(82, -45, 14, 90, 5)
  cel(c, pad, RED, RED2, { by: [3, 6], width: 5.5 })
  c.restore()
}

const TOP = -338

function bill(c: Ctx, p: BillPose): void {
  const { sx = 1, sy = 1, lean = 0, awake = 1, phase = 0, shake = 0, paid } = p
  const { left = [-168, -120, 2.5, 'open', 34], right = [158, -196, -1.1, 'fist', -40], footL = [-46, 0, 0], footR = [46, 0, 0] } = p
  const up = awake > 0.3
  const hip = -44 * awake

  // It has got longer: the rest of it is on the floor behind.
  if (phase >= 1) {
    const far = 128 + phase * 46
    const tail = new Path2D(`M34 -58 Q58 -14 104 -12 H${far} q34 -2 32 -30 q-4 -24 -28 -20 q-18 5 -12 21`)
    line(c, tail, 32)
    line(c, tail, 20, PAPER2)
  }
  if (up) {
    hose(c, -42, hip, footL[0], footL[1] - 14, 9, 14)
    hose(c, 42, hip, footR[0], footR[1] - 14, -9, 14)
    shoe(c, footL[0], footL[1], footL[2], -1.2, '#474048', INK)
    shoe(c, footR[0], footR[1], footR[2], 1.2, '#474048', INK)
  }

  c.save()
  c.translate(shake, hip)
  c.rotate(lean)
  c.scale(sx, sy)
  if (up) {
    arm(c, -98, -150, left)
    arm(c, 98, -150, right)
  }
  // One sheet, not quite flat, and torn off along the bottom.
  const torn = Array.from({ length: 9 }, (_, i): Point => [104 - i * 26, i % 2 ? -12 : 3, 1])
  const sheet = smooth([[-108, TOP + 4, 1], [108, TOP + 4, 1], [115, -236], [101, -112], ...torn, [-115, -112], [-101, -236]], 1000)
  cel(c, sheet, PAPER, PAPER2, {
    by: [14, 9],
    inside: () => {
      ruled(c, TOP, -18, 130)
      line(c, 'M-94 -350 Q-86 -236 -100 -112 L-90 8', 2.5, 'rgba(207,42,55,.6)')
      if (phase === 2) {
        const g = c.createLinearGradient(0, TOP, 0, -150)
        g.addColorStop(0, 'rgba(207,42,55,.95)')
        g.addColorStop(1, 'rgba(207,42,55,0)')
        c.fillStyle = g
        c.fillRect(-130, TOP - 4, 260, 200)
      }
      ITEMS.slice(0, 2 + phase).forEach(([what, much], i) => {
        const y = -136 + i * 20
        letter(c, what, -84, y, 13, { align: 'left', weight: 1.9, painted: true })
        letter(c, much, 86, y, 13, { align: 'right', weight: 1.9, painted: true })
      })
      letter(c, 'TOTAL', -84, -40, 18, { align: 'left', weight: 2.3, fill: RED, painted: true })
      letter(c, ['14.25', '50.45', 'OUCH!'][phase], 86, -40, 18, { align: 'right', weight: 2.3, fill: RED, painted: true })
      line(c, 'M-90 -46 H90', 3, RED)
    },
  })
  // The top of it will not lie flat.
  const roll = new Path2D()
  roll.roundRect(-121, TOP - 18, 242, 34, 17)
  cel(c, roll, PAPER, PAPER2, { by: [4, 9] })
  for (const side of [-1, 1]) line(c, `M${side * 96} ${TOP + 5} q${side * 16} 4 ${side * 15} -8 q${side * -4} -8 ${side * -11} -2`, 3.4)
  if (phase >= 1) {
    // Mended, with what was in the drawer.
    c.save()
    c.translate(-58, TOP + 4)
    c.rotate(-0.5)
    const strip = new Path2D()
    strip.roundRect(-27, -9, 54, 18, 5)
    cel(c, strip, '#e0b98a', '#b98d5e', { by: [3, 4], width: 4 })
    line(c, 'M-7 -8 V8 M7 -8 V8', 2.4, 'rgba(29,27,26,.6)')
    c.restore()
  }
  if (up) {
    face(c, -200, 1, p)
    if (paid) {
      c.save()
      c.translate(4, -112)
      c.rotate(-0.24)
      const box = new Path2D()
      box.roundRect(-98, -42, 196, 84, 12)
      line(c, box, 17, PAPER)
      line(c, box, 9, RED)
      letter(c, 'PAID', 0, -25, 50, { weight: 4.4, fill: PAPER, painted: true })
      letter(c, 'PAID', 0, -25, 50, { weight: 2.7, fill: RED, painted: true })
      c.restore()
    }
    if (right[3] === 'fist') stamper(c, right)
    glove(c, left[0], left[1], left[2], left[3], 1.12, -1)
    glove(c, right[0], right[1], right[2], right[3], 1.12, 1)
  }
  c.restore()
}

/** Where a dart turns, and how high above its nose that is. */
const PIVOT = 150

/** The same sheet, folded along its middle, with its nose at 0, 0. */
function dart(c: Ctx, p: BillPose): void {
  c.save()
  c.translate(p.shake ?? 0, -PIVOT)
  c.rotate(p.dart ?? 0)
  c.scale(p.sx ?? 1, p.sy ?? 1)
  c.translate(0, PIVOT)
  if (p.left) {
    const side = Math.sign(p.left[0])
    arm(c, side * 60, -190, p.left)
    glove(c, p.left[0], p.left[1], p.left[2], p.left[3], 1.12, side)
  }
  const keel = smooth([[0, 0, 1], [-34, -250, 1], [0, -316, 1], [34, -250, 1]], 1010)
  cel(c, keel, PAPER2, '#a8976f', { by: [6, 6] })
  for (const side of [-1, 1]) {
    const wing = smooth([[0, 0, 1], [side * 132, -274, 1], [side * 20, -262, 1]], 1012 + side, 0.9)
    cel(c, wing, PAPER, PAPER2, {
      by: [side * 9, 10],
      inside: () => {
        for (let i = 1; i < 6; i++) line(c, `M0 ${-i * 8} L${side * (20 + i * 19)} -300`, 2, 'rgba(52,101,159,.32)')
        line(c, `M${side * 4} 0 L${side * 124} -290`, 5, 'rgba(207,42,55,.6)')
      },
    })
  }
  face(c, -168, 0.66, { ...p, open: 0 })
  c.restore()
}

// ---- what it throws, and what that comes back as ----

function scowl(c: Ctx, y: number, skin: string, key: number): void {
  eye(c, -31, y, 22, 27, { look: [0, 0.7], lid: 0.42, slant: 0.5, skin, key })
  eye(c, 31, y, 22, 27, { look: [0, 0.7], lid: 0.42, slant: -0.5, skin, key: key + 1 })
}

function small(c: Ctx, look: number, spin = 0): void {
  c.save()
  c.rotate(spin)
  if (look === 0) {
    // The small change.
    cel(c, oval(0, 0, 37, 36, 1100), BRASS, BRASS2, { by: [6, 7] })
    line(c, oval(0, 0, 27, 26, 1102), 3, 'rgba(29,27,26,.55)')
    letter(c, '5', 0, -15, 30, { weight: 2.6, painted: true })
    line(c, 'M-24 -18 Q-18 -26 -9 -29', 5, WHITE)
  } else if (look === 1) {
    // A bottle of ink, with the cork in, for now.
    const cork = new Path2D()
    cork.roundRect(-12, -44, 24, 20, 5)
    cel(c, cork, '#c98f55', '#8a5a30', { by: [3, 4], width: 5 })
    cel(c, smooth([[-15, -26, 1], [15, -26, 1], [17, -12], [36, 2], [35, 34, 1], [0, 38], [-35, 34, 1], [-36, 2], [-17, -12]], 1110), BLUE, BLUE2, { by: [8, 7] })
    const label = new Path2D()
    label.roundRect(-22, 5, 44, 20, 4)
    c.fillStyle = CREAM
    c.fill(label)
    line(c, label, 3.6)
    line(c, 'M-13 15 q5 -8 9 0 t9 0 t9 0', 3)
    line(c, 'M-26 4 Q-24 -3 -16 -7', 5, WHITE)
  } else {
    // A reminder.
    const env = smooth([[-43, -28, 1], [43, -28, 1], [42, 28, 1], [-42, 28, 1]], 1120)
    cel(c, env, CREAM, CREAM2, { by: [6, 7] })
    line(c, 'M-42 -27 L0 6 L42 -27 M-41 27 L-12 -2 M41 27 L12 -2', 4)
    cel(c, oval(0, 3, 11, 11, 1124), RED, RED2, { by: [3, 3], width: 4.5 })
  }
  c.restore()
}

/** The very same three, with the interest on them. */
function grown(c: Ctx, look: number, spin = 0): void {
  c.save()
  c.rotate(spin)
  if (look === 0) {
    cel(c, oval(0, -14, 112, 92, 1130), BRASS, BRASS2, {
      by: [16, 15],
      inside: () => {
        for (let i = 0; i < 26; i++) {
          const a = (i / 26) * Math.PI * 2
          line(c, `M${Math.cos(a) * 101} ${-14 + Math.sin(a) * 82} L${Math.cos(a) * 118} ${-14 + Math.sin(a) * 97}`, 4, 'rgba(29,27,26,.5)')
        }
      },
    })
    line(c, oval(0, -14, 94, 75, 1132), 4, 'rgba(29,27,26,.55)')
    line(c, 'M-78 -52 Q-62 -78 -34 -86', 9, WHITE)
    scowl(c, -28, BRASS, 81)
    mouth(c, 0, 26, 'grit', 1.7)
  } else if (look === 1) {
    const cork = new Path2D()
    cork.roundRect(-32, -116, 64, 40, 9)
    cel(c, cork, '#c98f55', '#8a5a30', { by: [7, 8] })
    cel(c, smooth([[-42, -80, 1], [42, -80, 1], [46, -58], [108, -30], [112, 70, 1], [0, 78], [-112, 70, 1], [-108, -30], [-46, -58]], 1140), BLUE, BLUE2, { by: [17, 14] })
    const label = new Path2D()
    label.roundRect(-82, -40, 164, 98, 12)
    cel(c, label, CREAM, CREAM2, { by: [8, 8] })
    scowl(c, -10, CREAM, 83)
    mouth(c, 0, 38, 'grit', 1.5)
    line(c, 'M-94 -14 Q-90 -30 -62 -44', 8, WHITE)
  } else {
    const env = smooth([[-120, -84, 1], [120, -84, 1], [117, 72, 1], [-117, 72, 1]], 1150)
    cel(c, env, CREAM, CREAM2, {
      by: [15, 14],
      inside: () => {
        for (let i = -6; i <= 6; i++) for (const y of [-84, 62]) line(c, `M${i * 40 - 8} ${y + 12} L${i * 40 + 8} ${y}`, 13, i % 2 ? BLUE : RED)
      },
    })
    line(c, 'M-116 -66 L0 16 L116 -66', 6)
    scowl(c, -28, CREAM, 85)
    mouth(c, 0, 38, 'grit', 1.7)
  }
  c.restore()
}

/** One from each of the other rooms, and all three charged for. */
const DAMAGES = [TRUNK, LIFT, CHANDELIER]

/** A length of the till's roll. */
function shred(c: Ctx, look: number): void {
  const strip = smooth([[-15, -42, 1], [15, -44, 1], [20, -12], [11, 16], [17, 44, 1], [4, 36, 1], [-12, 46, 1], [-20, 16], [-11, -12]], 1160)
  cel(c, strip, PAPER, PAPER2, { by: [5, 5], width: 5 })
  for (const y of [-28, -14, 0]) line(c, `M-8 ${y} H8`, 3, look % 2 ? RED : BLUE)
}

// ---- how it goes about it ----

/** When it is stamped, once it is beaten. */
const STAMPED = 0.55
/** How much of a dive is over when it has turned over and lets go. */
const TURNS = 0.6
/** The side of a spot it reaches out on, stuck there: over the rest of the floor. */
const inward = (lane: number) => (lane === 2 ? -1 : 1)

function billPose(scene: Scene): BillPose {
  const { fight: f, boss, calm } = scene
  const { time, spb, nod: b, next, due, age, toward } = cues(scene)
  const bx = bellAt(scene).x
  const p: BillPose = {
    phase: f.phase,
    angry: [0.1, 0.55, 1][f.phase],
    look: [clamp((bx - boss.x) / 260, -1, 1), 0.7],
    sx: 1 - b * 0.02,
    sy: 1 + b * 0.03,
    // One hand on its hip and the stamp up at its shoulder.
    left: [-142, -84 + b * 5, 0.7, 'fist', 52],
    right: [160, -196 + b * 9, -1.05, 'fist', -40],
  }
  const pose = (more: BillPose) => Object.assign(p, more)
  if (f.state === 'intro' && f.beat < 4) {
    const a = held(time - boss.landedAt)
    const k = boss.thudded ? 0.12 * Math.exp(-a * 7) * Math.cos(a * 19) : 0
    return pose({ awake: 0, sy: 1 + k, sx: 1 - k * 0.5, shake: f.beat > 3.3 ? Math.sin(f.beat * 40) * 4 : 0 })
  }
  if (f.state === 'intro' && f.beat < 5.5) {
    const a = held(((f.beat - 4) * 60) / f.stage.phases[0].bpm)
    const k = 0.26 * Math.exp(-a * 6) * Math.cos(a * 15)
    return pose({ sy: 1 + k, sx: 1 - k * 0.6, open: clamp(1 - a * 0.45), angry: 0.6, look: [0, 0], left: [-186, -250, -2.5, 'open', 30], right: [180, -262, -0.8, 'fist', -30] })
  }
  if (f.state === 'won') {
    const a = held(time - f.since)
    if (a < STAMPED) return pose({ angry: 0, open: 0.7, look: [0, -1], shake: Math.sin(a * 60) * 6, sy: 1.05, sx: 0.96, left: [-176, -286, -2.1, 'open', 30], right: [176, -286, -1.04, 'open', -30] })
    // Settled. There is nothing left of it but paper.
    const k = 0.42 * Math.exp(-(a - STAMPED) * 6) * Math.cos((a - STAMPED) * 17)
    const sag = clamp((a - STAMPED - 0.5) * 1.1)
    return pose({
      paid: true, eyes: 'x', angry: 0, sy: 1 - k - sag * 0.36, sx: 1 + k * 0.4 + sag * 0.14, lean: Math.sin(a * 7) * 0.09 * (1 - sag) + sag * 0.05,
      left: [-168, -60 + sag * 30, 2.4, 'open', 34], right: [168, -60 + sag * 30, 0.7, 'open', -34],
    })
  }
  const mood = temper(scene)
  // It is not to be parted from its stamp.
  if (mood) return pose({ ...mood, right: mood.right && [mood.right[0], mood.right[1], mood.right[2], 'fist', mood.right[4]] })

  const last = boss.threw
  const slam = f.slam
  if (slam && time < slam.leave) {
    const u = clamp((time - slam.thrown) / (slam.land - slam.thrown))
    const way = slam.lane === 1 ? 1 : Math.sign(slam.lane - 1)
    pose({ angry: 1, sx: 1, sy: 1, look: [0, 1], left: undefined })
    // Up on its tail, over at the top, and straight down.
    if (u < 1) return pose({ dart: way * 2.5 * (1 - ease(clamp((u - 0.3) / (TURNS - 0.3)))) })
    const a = held(time - slam.land)
    const spit = last && age < 0.35 && last !== slam ? Math.exp(-age * 7) : 0
    const side = inward(slam.lane)
    return knocked(scene, pose({
      dart: (calm ? 0 : Math.sin(a * 26) * 0.2 * Math.exp(-a * 2.6)) + 0.05,
      eyes: a < 0.5 ? 'dizzy' : 'open', turn: a * 9, look: [clamp((bx - boss.x) / 200, -1, 1), 0.4], shake: slam.leave - time < 0.25 ? Math.sin(time * 70) * 5 : 0,
      sy: 1 + spit * 0.12, left: [side * (126 + spit * 20), -238 - spit * 44, side > 0 ? -0.9 : -2.24, 'open', side * -26],
    }))
  }
  if (slam) return pose({ sy: 1.1, sx: 0.94, left: [-170, -190, -2.4, 'open', 22], right: [168, -210, -0.8, 'fist', -22] })

  if (last?.was && age < 0.42) {
    // Batted, straight off its face: up at the shoulder, and through.
    const k = Math.exp(-age * 7)
    const way = toward(last) || 1
    const swung = age > 0.05
    return pose({
      eyes: age < 0.14 ? 'shut' : 'open', open: last.kind === 'big' ? clamp(1 - age * 1.6) : 0.4 * k, look: [way, 0.8], angry: Math.max(0.6, p.angry ?? 0),
      lean: way * 0.16 * k, sy: 1 - 0.1 * k, sx: 1 + 0.09 * k, shake: Math.sin(age * 60) * 7 * k,
      left: [-172, -170, -2.7, 'open', 26],
      right: swung ? [way > 0 ? 186 : 60, -74, way > 0 ? 0.95 : 2.2, 'fist', way > 0 ? -20 : 46] : [96, -262, -2.5, 'fist', -52],
    })
  }
  if (next && due < spb * 1.5 && next.kind === 'big') {
    // Up it goes, for everybody to see what it cost.
    const k = ease(clamp(1 - due / (spb * 1.5)) ** 0.6)
    const two = pairOf(scene, next)
    const dip = due < spb * 0.3 ? 0.14 : 0
    const [hx, hy, grip] = two ? [187, mix(-60, -330, k), 0] : [104, mix(-60, -390, k), 0.72]
    pose({
      sy: 1 + k * 0.03 - dip, sx: 1 - k * 0.02 + dip * 0.6, look: [toward(next), -0.2 + k * 0.6],
      left: [-hx - (1 - k) * 80, hy, -1.57 + grip, 'open', 40], right: [hx + (1 - k) * 80, hy, -1.57 - grip, 'open', -40],
    })
  } else if (next && due < spb && next.kind === 'small') {
    const k = ease(clamp(1 - held(due, 16) / spb))
    pose({ look: [toward(next), 0.8], lean: -0.09 * k, sy: 1 - k * 0.09, sx: 1 + k * 0.05, left: [-150 - k * 22, -150 - k * 116, -1.9, 'fist', 40] })
  } else if (next && due < spb * 1.3 && next.kind === 'slam') {
    // Folding: in half, and in half again.
    const k = clamp(1 - held(due, 16) / (spb * 1.3))
    pose({ angry: 1, look: [0, 1], sx: 1 - ease(k) * 0.55, sy: 1 + k * 0.05, shake: Math.sin(time * 60) * (2 + k * 4), left: [-120, -230, -0.5, 'flat', 40], right: [120, -230, -2.64, 'flat', -40] })
  } else if (last && age < 0.45 && last.kind !== 'slam') {
    const k = Math.exp(-age * 6)
    const way = toward(last)
    if (last.kind === 'small') pose({ open: clamp(0.7 - age * 1.8), lean: 0.13 * k, sy: 1 + 0.1 * k, sx: 1 - 0.05 * k, left: [-176 + k * 70, -196 + k * 90, 1.9, 'open', 30] })
    else pose({ open: clamp(0.6 - age), sy: 1 - 0.18 * k, sx: 1 + 0.1 * k, lean: way * 0.12 * k, left: [-126 + way * 40, -80, 1.4, 'open', 30], right: [126 + way * 40, -80, 1.7, 'open', -30] })
  }
  return knocked(scene, p)
}

/** The size it stands at. */
const SIZE = 0.95

function move(scene: Scene, dt: number): void {
  const { view, fight, boss } = scene
  const { spots, bossY, bellY } = view
  const t = fight.slam
  const time = fight.time
  boss.air = 0
  if (t && time < t.leave) {
    const u = clamp((time - t.thrown) / (t.land - t.thrown))
    const high = bellY - 420
    const way = t.lane === 1 ? 1 : Math.sign(t.lane - 1)
    // Out wide of the spot as it climbs, and in under itself as it turns over.
    const wide = Math.min(110, view.half - Math.abs(spots[t.lane]) - 132)
    boss.x = mix(0, spots[t.lane], ease(clamp(u / TURNS))) + Math.sin(clamp(u / TURNS) * Math.PI) * Math.max(0, wide) * way
    boss.ground = mix(bossY, bellY - 4, ease(clamp(u / TURNS)))
    boss.air = u < TURNS ? ease(clamp(u / 0.46)) * high : high * (1 - ((u - TURNS) / (1 - TURNS)) ** 2)
  } else if (t) {
    const u = clamp((time - t.leave) / (t.back - t.leave))
    boss.x = mix(spots[t.lane], 0, ease(u))
    boss.ground = mix(bellY - 4, bossY, u)
    boss.air = Math.sin(u * Math.PI) * 210
  } else settle(scene, dt)
  // It is presented: unrolled from the ceiling, all the way down.
  if (fight.state === 'intro' && fight.beat < 2) boss.air = (1 - fight.beat / 2) ** 1.6 * (bossY - 40)
}

/** The rest of the roll it comes in on, until it tears itself off. */
function rope(c: Ctx, { fight, boss }: Scene): void {
  if (fight.state !== 'intro' || fight.beat > 4.7) return
  const end = boss.y + (TOP + 6) * SIZE - ease(clamp((fight.beat - 4) / 0.6)) * (boss.y + 60)
  const w = 104 * SIZE
  if (end < -40) return
  c.fillStyle = PAPER2
  c.fillRect(-w, -60, w * 2, end + 60)
  c.fillStyle = PAPER
  c.fillRect(-w, -60, w * 2 - 14, end + 60)
  for (let y = end - 20; y > -60; y -= 23 * SIZE) line(c, `M${-w} ${y} H${w}`, 2, 'rgba(52,101,159,.32)')
  line(c, `M${-w} -60 V${end} M${w} -60 V${end}`, LW)
}

export const BILL: Act = {
  shout: 'PAY UP!',
  beaten: ['PAID', 'IN FULL!'],
  name: 'the bill',
  arrives: 'stamp',
  heavy: true,
  face: 235,
  lifts: true,
  ends: { at: STAMPED, noise: 'thud', shake: 26 },
  move,
  rope,
  origin(scene, t) {
    const { boss, fight } = scene
    // What comes back sets off from where it got to.
    if (t.was) return { x: boss.x, y: boss.y - BILL.face }
    if (t.kind === 'small') return fight.slam ? { x: boss.x + inward(fight.slam.lane) * 158, y: boss.y - 300 } : { x: boss.x - 164 * SIZE, y: boss.y - 300 * SIZE }
    const pair = pairOf(scene, t)
    const side = pair ? Math.sign(t.lane - pair.lane) : 0
    return { x: boss.x + side * 178, y: boss.y - 448 * SIZE }
  },
  path(t, from, to, u) {
    if (t.kind === 'small') return lob(from, to, u, t.was ? 130 : 150, t.was ? 0.86 : 0.7, held(u * 7, 1.6))
    if (!t.was) return lob(from, to, u, 185, 0.72, Math.sin(u * Math.PI * 2) * 0.3)
    // It swells as it comes, a third at a time, so nobody can say they were not told.
    const k = clamp(u * 1.25) * 3
    const swell = Math.min(1, (Math.floor(k) + ease(k % 1)) / 3)
    return { ...lob(from, to, u, 190, 0, Math.sin(u * Math.PI * 4) * 0.16), size: mix(0.36, 1, swell) }
  },
  draw(c, scene) {
    const pose = billPose(scene)
    if (scene.calm) pose.shake = 0
    if (pose.dart === undefined) bill(c, pose)
    else dart(c, pose)
  },
  portrait: (c) => bill(c, { angry: 0.35, look: [0, 0.6], left: [-142, -84, 0.7, 'fist', 52], right: [160, -196, -1.05, 'fist', -40] }),
  small,
  big: (c, look, spin) => DAMAGES[look].big(c, 0, spin),
  grown,
  litter: (c, look) => (look ? shred(c, look) : small(c, 0, 0)),
}
