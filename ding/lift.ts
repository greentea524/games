// Stage two's boss: a lift with the floor dial for a hat. It says what is
// coming before it sends it, on the lamps in the dial, and it is losing its
// grip on its cable.
import { BLUE, BLUE2, BRASS, BRASS2, CREAM, CREAM2, INK, LW, MAROON, RED, RED2, TAU, WHITE, cel, eye, glove, hose, line, mouth, oval, shoe, smooth, wob, type Ctx } from './ink'
import { letter } from './lettering'
import { cues, knocked, temper, type BossPose } from './poses'
import type { Thing } from './rules'
import { bellAt, clamp, ease, held, lob, mix, settle, type Act, type Scene } from './scene'

const TEAL = '#3f8d7c'
const TEAL2 = '#255c51'

interface LiftPose extends BossPose {
  /** Where the dial's hand points, from -1 to 1. */
  hand?: number
  /** What each of its lamps is lit for. */
  lamps?: readonly (Lamp | null)[]
}
export type Lamp = 'small' | 'big'

/**
 * What is called for a spot and still lit, in order. It can be two: the first
 * round's lamps stay on until their things land, and one spot may be called
 * twice running.
 */
export const calledOn = ({ fight }: Pick<Scene, 'fight'>, lane: number): Thing[] =>
  fight.things
    .filter((t) => t.lane === lane && t.called !== undefined && t.state === 'coming' && fight.time >= t.called && fight.time < (t.kept ?? 0))
    .sort((a, b) => a.land - b.land)
/** The latest call on each spot, for the lift's own dial. */
const lampsOf = (scene: Scene): (Thing | null)[] =>
  [0, 1, 2].map((lane) => {
    const lit = calledOn(scene, lane)
    return lit.length ? lit[lit.length - 1] : null
  })
export const lampOf = (t: Thing): Lamp => (t.kind === 'small' ? 'small' : 'big')

/** Round and yellow to ring, square and red to leave: never the colour alone. */
export function lamp(c: Ctx, x: number, y: number, r: number, on: Lamp | null, key: number): void {
  const p = new Path2D()
  if (on === 'big') p.roundRect(x - r * 1.12, y - r * 1.12, r * 2.24, r * 2.24, r * 0.3)
  else p.arc(x, y, r, 0, TAU)
  c.fillStyle = on === 'big' ? RED : on ? BRASS : '#8c7b5c'
  c.fill(p)
  line(c, p, Math.min(LW, 2 + r * 0.14))
  if (!on) return
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + wob(key + i, 0.05) + 0.2
    const from = r * (on === 'big' ? 1.62 : 1.3)
    line(c, `M${x + Math.cos(a) * from} ${y + Math.sin(a) * from} L${x + Math.cos(a) * (from + r * 0.45)} ${y + Math.sin(a) * (from + r * 0.45)}`, Math.min(5, r * 0.22), on === 'big' ? RED : BRASS)
  }
}

// ---- the lift ----

const TOP = -318

function dial(c: Ctx, hand: number, lamps: readonly (Lamp | null)[]): void {
  const half = (r: number) => {
    const p = new Path2D()
    p.arc(0, TOP, r, Math.PI, TAU)
    p.closePath()
    return p
  }
  cel(c, oval(0, TOP - 106, 13, 12, 640), BRASS, BRASS2, { by: [3, 3], width: 5 })
  cel(c, half(104), BRASS, BRASS2, { by: [9, 6] })
  const face = half(87)
  cel(c, face, CREAM, CREAM2, { by: [6, 6], width: 4.5 })
  for (let i = 1; i < 12; i++) {
    const a = Math.PI + (i / 12) * Math.PI
    line(c, `M${Math.cos(a) * 80} ${TOP + Math.sin(a) * 80} L${Math.cos(a) * 73} ${TOP + Math.sin(a) * 73}`, 2.6)
  }
  for (let i = 0; i < 3; i++) {
    const a = -Math.PI / 2 + (i - 1) * 0.92
    lamp(c, Math.cos(a) * 55, TOP + Math.sin(a) * 55, 15, lamps[i] ?? null, 650 + i * 9)
  }
  const a = -Math.PI / 2 + hand * 0.92
  line(c, `M0 ${TOP - 6} L${Math.cos(a) * 38} ${TOP - 6 + Math.sin(a) * 34}`, 8)
  line(c, `M0 ${TOP - 6} L${Math.cos(a) * 36} ${TOP - 6 + Math.sin(a) * 32}`, 3.5, RED)
  cel(c, oval(0, TOP - 6, 9, 9, 645), BRASS, BRASS2, { by: [2, 2], width: 4 })
}

/** The gate is its teeth: cream bars that slide back to either side. */
function gate(c: Ctx, open: number, top: number, foot: number, half: number): void {
  const step = (half / 4) * (1 - open * 0.76)
  for (const side of [-1, 1]) {
    for (let i = 3; i >= 0; i--) {
      const x = side * (half - (i + 0.5) * step)
      const w = mix(half / 4 - 3, 9, open)
      const bar = new Path2D()
      bar.roundRect(x - w / 2 + wob(660 + i * side, 0.6), top + 3, w, foot - top - 6, 6)
      c.fillStyle = i % 2 ? '#efdcae' : WHITE
      c.fill(bar)
      line(c, bar, 4)
    }
  }
  const mid = (top + foot) / 2
  for (const side of [-1, 1]) line(c, `M${side * half} ${mid} H${side * (half - 4 * step)}`, 4)
}

function lift(c: Ctx, p: LiftPose): void {
  const { sx = 1, sy = 1, lean = 0, open = 0, look = [0, 0], eyes = 'open', angry = 0.3, awake = 1, phase = 0, shake = 0, turn = 0, hand = 0, lamps = [] } = p
  const { left = [-170, -60, 2, 'fist', 30], right = [170, -60, 1.1, 'fist', -30], footL = [-58, 0, 0], footR = [58, 0, 0] } = p
  const up = awake > 0.3
  const hip = up ? -42 : 0
  if (up) {
    hose(c, -54, hip, footL[0], footL[1] - 14, 9, 16)
    hose(c, 54, hip, footR[0], footR[1] - 14, -9, 16)
    shoe(c, footL[0], footL[1], footL[2], -1.25, BLUE, BLUE2)
    shoe(c, footR[0], footR[1], footR[2], 1.25, BLUE, BLUE2)
  }
  c.save()
  c.translate(shake, hip)
  c.rotate(lean)
  c.scale(sx, sy)
  if (up) {
    hose(c, -108, -118, left[0], left[1], left[4], 17)
    hose(c, 108, -118, right[0], right[1], right[4], 17)
  }
  dial(c, hand, lamps)
  const body = smooth([[-119, 0, 1], [-124, -160], [-117, TOP, 1], [117, TOP, 1], [124, -160], [119, 0, 1], [0, 4]], 600)
  cel(c, body, TEAL, TEAL2, {
    by: [20, 14],
    inside: () => {
      if (phase === 2) {
        const g = c.createLinearGradient(0, TOP, 0, -150)
        g.addColorStop(0, 'rgba(207,42,55,.95)')
        g.addColorStop(1, 'rgba(207,42,55,0)')
        c.fillStyle = g
        c.fillRect(-130, TOP - 5, 260, 180)
      }
      c.fillStyle = BRASS
      c.fillRect(-130, TOP - 6, 260, 20)
      line(c, `M-130 ${TOP + 14} H130`, 4.5)
      line(c, 'M-106 -294 V-14 M106 -294 V-14', 3, 'rgba(29,27,26,.35)')
    },
  })
  line(c, 'M-104 -188 V-262', 6, 'rgba(255,250,234,.7)')

  // The car behind the gate, and the carpet for a tongue.
  const half = 80
  const foot = -28
  const top = -136 - open * 34
  const door = smooth([[-half, foot, 1], [-half - 3, (top + foot) / 2], [-half, top + 14], [-half + 22, top], [half - 22, top], [half, top + 14], [half + 3, (top + foot) / 2], [half, foot, 1]], 610, 0.8)
  c.fillStyle = MAROON
  c.fill(door)
  c.save()
  c.clip(door)
  if (open > 0.12) {
    const glow = c.createRadialGradient(0, top + 8, 4, 0, top + 8, 90)
    glow.addColorStop(0, 'rgba(240,184,63,.65)')
    glow.addColorStop(1, 'rgba(240,184,63,0)')
    c.fillStyle = glow
    c.fillRect(-half, top, half * 2, foot - top)
  }
  gate(c, open, top - 4, foot + 6, half)
  c.restore()
  line(c, door, LW * 1.1)
  if (up && open > 0.3) {
    const out = (open - 0.3) * 62
    const wag = wob(620, 3)
    const tongue = smooth([[-34, foot - 20, 1], [-37 + wag, foot + out * 0.6], [-30 + wag, foot + 14 + out], [30 + wag, foot + 14 + out], [37 + wag, foot + out * 0.6], [34, foot - 20, 1]], 622)
    cel(c, tongue, RED, RED2, {
      by: [7, 5],
      width: 5,
      inside: () => line(c, `M-24 ${foot - 24} V${foot + 40 + out} M24 ${foot - 24} V${foot + 40 + out}`, 4, BRASS),
    })
  }

  if (up) {
    const down = eyes === 'open' ? 0.2 + angry * 0.26 : 0
    const skin = phase === 2 ? '#8c4a4f' : TEAL
    const white = phase === 2 ? '#ffe79a' : WHITE
    eye(c, -39, -226, 31, 43, { look, how: eyes, lid: down, slant: 0.12 + angry * 0.42, skin, white, key: 21, turn })
    eye(c, 39, -226, 31, 43, { look, how: eyes, lid: down, slant: -0.12 - angry * 0.42, skin, white, key: 22, turn: -turn })
    const tip = 12 + angry * 20
    line(c, `M-84 ${-276 - angry * 5} Q-46 -288 -12 ${-276 + tip}`, 14)
    line(c, `M84 ${-276 - angry * 5} Q46 -288 12 ${-276 + tip}`, 14)
  }
  // The call buttons are its nose.
  const plate = new Path2D()
  plate.roundRect(-13, -207, 26, 42, 7)
  cel(c, plate, BRASS, BRASS2, { by: [4, 4], width: 4.5 })
  c.fillStyle = INK
  c.fill(new Path2D('M0 -201 L7 -190 H-7 Z M0 -170 L7 -181 H-7 Z'))

  if (phase >= 1) {
    c.save()
    c.translate(86, TOP + 22)
    c.rotate(0.3 + wob(630, 0.03))
    line(c, 'M-24 -22 L0 -44 L24 -22', 3)
    c.fillStyle = CREAM
    c.fillRect(-37, -23, 74, 44)
    line(c, 'M-37 -23 H37 V21 H-37 Z', 4.5)
    letter(c, 'OUT OF', 0, -16, 12, { weight: 2, fill: RED2, painted: true })
    letter(c, 'ORDER', 0, 2, 12, { weight: 2, fill: RED2, painted: true })
    c.restore()
  }
  if (up) {
    glove(c, left[0], left[1], left[2], left[3], 1.18, -1)
    glove(c, right[0], right[1], right[2], right[3], 1.18, 1)
  }
  c.restore()
}

// ---- what it sends ----

function small(c: Ctx, look: number, spin = 0): void {
  c.save()
  c.rotate(spin)
  if (look === 0) {
    // The button for the floor you wanted.
    cel(c, oval(0, 0, 37, 37, 700), BRASS, BRASS2, { by: [7, 7] })
    const face = oval(0, 0, 26, 26, 701)
    c.fillStyle = WHITE
    c.fill(face)
    line(c, face, 4)
    c.fillStyle = RED
    c.fill(new Path2D('M0 -17 L15 3 H6 V15 H-6 V3 H-15 Z'))
  } else if (look === 1) {
    // A rubber duck that somebody will be missing.
    const body = smooth([[-40, -10], [-30, 24], [2, 34], [32, 24], [38, 0], [14, -4], [-14, 0]], 710)
    cel(c, body, BRASS, BRASS2, { by: [7, 8] })
    line(c, 'M-16 12 Q0 26 16 10', 4.5)
    cel(c, oval(15, -20, 21, 20, 712), BRASS, BRASS2, { by: [5, 5] })
    cel(c, smooth([[33, -26, 1], [52, -20], [34, -10, 1]], 714, 0.6), RED, RED2, { by: [3, 4], width: 5 })
    c.fillStyle = WHITE
    const e = oval(19, -26, 7, 9, 715)
    c.fill(e)
    line(c, e, 3.4)
    c.fillStyle = INK
    c.fill(oval(21, -25, 3.4, 5, 716))
  } else {
    // The morning paper, rolled.
    const roll = smooth([[-38, -19, 1], [38, -21, 1], [44, 0], [38, 19, 1], [-38, 21, 1], [-44, 0]], 720)
    cel(c, roll, CREAM, CREAM2, {
      by: [5, 8],
      inside: () => {
        for (const x of [-30, -21, 18, 27]) line(c, `M${x} -26 V26`, 3, 'rgba(29,27,26,.5)')
        line(c, 'M-2 -30 V30', 15, RED)
      },
    })
    line(c, 'M38 -8 Q28 0 38 8', 4)
  }
  c.restore()
}

/** The same cross face on all of them, so big still says big. */
function scowl(c: Ctx, y: number, skin: string, key: number): void {
  eye(c, -30, y, 21, 26, { look: [0, 0.7], lid: 0.42, slant: 0.5, skin, key })
  eye(c, 30, y, 21, 26, { look: [0, 0.7], lid: 0.42, slant: -0.5, skin, key: key + 1 })
}

function big(c: Ctx, look: number, spin = 0): void {
  c.save()
  c.rotate(spin)
  if (look === 0) {
    // A bathtub, on its own four feet.
    for (const x of [-72, 72]) cel(c, smooth([[x - 15, 46, 1], [x + 15, 46, 1], [x + 20, 72], [x, 80], [x - 20, 72]], 730 + x), BRASS, BRASS2, { by: [4, 4], width: 5 })
    line(c, 'M96 -44 V-86 Q96 -102 78 -102 Q64 -102 64 -88', 17)
    line(c, 'M96 -44 V-86 Q96 -102 78 -102 Q64 -102 64 -88', 7, BRASS)
    const tub = smooth([[-112, -46, 1], [-104, 14], [-76, 54], [0, 62], [76, 54], [104, 14], [112, -46, 1]], 734)
    cel(c, tub, WHITE, '#cfc3a4', { by: [16, 14] })
    const rim = new Path2D()
    rim.roundRect(-122, -62, 244, 26, 13)
    cel(c, rim, WHITE, '#cfc3a4', { by: [6, 8] })
    for (const [x, r] of [[-70, 17], [-44, 24], [-12, 18], [18, 25]] as const) cel(c, oval(x, -66 - r * 0.4, r, r, 736 + x), '#cfe4e6', '#93b8be', { by: [4, 5], width: 4.5 })
    scowl(c, -6, WHITE, 61)
    mouth(c, 0, 38, 'grit', 1.4)
  } else if (look === 1) {
    // The laundry, going down by itself.
    for (const [x, y, r, color, shade] of [[-58, -72, 32, CREAM, CREAM2], [52, -70, 34, CREAM, CREAM2], [0, -82, 38, RED, RED2]] as const) cel(c, oval(x, y, r, r * 0.8, 740 + x), color, shade, { by: [6, 7] })
    const skin = '#b88246'
    cel(c, smooth([[-114, -62, 1], [-106, 10], [-94, 76, 1], [0, 80], [94, 76, 1], [106, 10], [114, -62, 1]], 744), skin, '#7c5226', {
      by: [16, 14],
      inside: () => {
        for (let y = -44; y < 90; y += 22) line(c, `M-120 ${y} H120`, 3, 'rgba(29,27,26,.38)')
        for (let x = -110; x < 120; x += 22) line(c, `M${x} -70 V90`, 3, 'rgba(29,27,26,.2)')
      },
    })
    const rim = new Path2D()
    rim.roundRect(-122, -74, 244, 24, 11)
    cel(c, rim, '#d6a566', '#8f6330', { by: [6, 7] })
    scowl(c, -12, skin, 63)
    mouth(c, 0, 42, 'grit', 1.7)
  } else {
    // An upright piano, and the keys are its teeth.
    const skin = '#7d3040'
    for (const x of [-92, 92]) cel(c, smooth([[x - 11, 40, 1], [x + 11, 40, 1], [x + 9, 80, 1], [x - 9, 80, 1]], 750 + x), skin, '#4d1a28', { by: [4, 4], width: 5 })
    cel(c, smooth([[-108, 46, 1], [-112, -20], [-108, -92, 1], [0, -98], [108, -92, 1], [112, -20], [108, 46, 1], [0, 50]], 752), skin, '#4d1a28', { by: [16, 13] })
    line(c, 'M-94 -78 H94', 5, 'rgba(255,250,234,.45)')
    scowl(c, -40, skin, 65)
    const keys = new Path2D()
    keys.roundRect(-118, 4, 236, 38, 7)
    c.fillStyle = WHITE
    c.fill(keys)
    for (let i = 1; i < 11; i++) line(c, `M${-118 + i * 21.4} 5 V41`, 3)
    for (const i of [1, 2, 4, 5, 6, 8, 9]) line(c, `M${-118 + i * 21.4} 6 V23`, 10)
    line(c, keys, LW)
  }
  c.restore()
}

// ---- how it goes about it ----

function liftPose(scene: Scene): LiftPose {
  const { fight: f, boss, calm } = scene
  const { time, spb, nod: b, next, due, age, toward } = cues(scene)
  const bx = bellAt(scene).x
  const lit = lampsOf(scene)
  const p: LiftPose = {
    phase: f.phase,
    angry: [0.05, 0.5, 1][f.phase],
    look: [clamp((bx - boss.x) / 260, -1, 1), 0.7],
    sx: 1 - b * 0.02,
    sy: 1 + b * 0.025,
    // Hands behind its back until it has something to say.
    left: [-160, -44 + b * 6, 1.5, 'fist', 40],
    right: [160, -44 + b * 6, 1.64, 'fist', -40],
    lamps: lit.map((t) => t && lampOf(t)),
    hand: calm ? 0 : Math.sin(held(f.beat, 6) * 0.8) * (f.phase === 2 ? 1 : 0.3),
  }
  const pose = (more: LiftPose) => Object.assign(p, more)
  if (f.state === 'intro' && f.beat < 4) {
    const a = held(time - boss.landedAt)
    const k = boss.thudded ? 0.09 * Math.exp(-a * 7) * Math.cos(a * 20) : 0
    return pose({ awake: 0, open: 0, sx: 1 + k, sy: 1 - k, hand: 1 - Math.min(2, f.beat), lamps: [f.beat >= 2 ? 'small' : null], shake: f.beat > 3.3 ? Math.sin(f.beat * 40) * 4 : 0 })
  }
  if (f.state === 'intro' && f.beat < 5.5) {
    const a = held(((f.beat - 4) * 60) / f.stage.phases[0].bpm)
    const k = 0.24 * Math.exp(-a * 6) * Math.cos(a * 15)
    return pose({ sy: 1 + k, sx: 1 - k * 0.6, open: clamp(1 - a * 0.4), look: [0, 0], left: [-185, -150, -2.6, 'open', 30], right: [185, -150, -0.55, 'open', -30], hand: 0 })
  }
  if (f.state === 'won') {
    const a = held(time - f.since)
    if (a < SNAPS) return pose({ eyes: 'x', open: 0.5, lean: Math.sin(a * 16) * 0.09, shake: Math.sin(a * 60) * 8, left: [-188, -130, -2.6, 'open', 30], right: [188, -130, -0.5, 'open', -30], hand: Math.sin(a * 40) })
    // It looks up at where the cable was, and then it goes.
    const going = a > DROPS
    return pose({ angry: 0, open: going ? 1 : 0.25, look: [0, going ? 0.2 : -1], sy: going ? 1.12 : 0.96, sx: going ? 0.92 : 1.03, left: [-150, going ? -330 : -100, going ? -1.9 : 2.7, 'open', 30], right: [150, going ? -330 : -100, going ? -1.2 : 0.4, 'open', -30], hand: going ? -1 : 0 })
  }
  const mood = temper(scene)
  if (mood) return pose({ ...mood, hand: calm ? 0 : Math.sin(held(time) * 17) })

  const slam = f.slam
  if (slam && time < slam.land) {
    const u = clamp((time - slam.thrown) / (slam.land - slam.thrown))
    const falls = u > HANGS
    pose({ angry: 1, open: falls ? 0.8 : 0.1, sy: falls ? 1.16 : 1.06, sx: falls ? 0.9 : 0.96, look: [0, 1], left: [-150, falls ? -320 : -20, falls ? -1.9 : 2, 'open', 24], right: [150, falls ? -320 : -20, falls ? -1.2 : 1.1, 'open', -24], footL: [-46, -4, 0.7], footR: [46, -4, -0.7], hand: Math.sin(time * 50) })
    return p
  }
  if (slam && time - slam.land < 0.45) {
    const a = held(time - slam.land)
    const k = 0.34 * Math.exp(-a * 7) * Math.cos(a * 17)
    pose({ sy: 1 - k, sx: 1 + k * 0.42, left: [-165, -36, 2.1, 'flat', 40], right: [165, -36, 1, 'flat', -40] })
  } else if (slam && time > slam.leave) {
    return pose({ sy: 1.1, sx: 0.94, look: [0, -1], left: [-160, -40, 1.8, 'open', 22], right: [160, -40, 1.3, 'open', -22] })
  }

  // Pointing out each spot as its lamp comes on.
  const said = f.things.filter((t) => t.said && time - (t.called ?? 0) < spb * 0.85).sort((x, y) => (y.called ?? 0) - (x.called ?? 0))[0]
  if (said) {
    const a = held(time - (said.called ?? 0), 16)
    const k = Math.exp(-a * 8)
    const way = said.lane - 1
    pose({ hand: way, look: [way, 0.5], sy: 1 + 0.12 * k, sx: 1 - 0.07 * k, lean: way * 0.05 })
    if (way <= 0) p.left = way ? [-196, -86, 2.75, 'point', 18] : [-128, -26, 1.75, 'point', 46]
    if (way >= 0) p.right = way ? [196, -86, 0.4, 'point', -18] : [128, -26, 1.4, 'point', -46]
  }
  const last = boss.threw
  if (last && age < 0.2 && last.kind !== 'slam') {
    const way = toward(last)
    const k = Math.exp(-age * 7)
    const heft = last.kind === 'big' ? 1.5 : 1
    pose({ open: 1 - age * 1.4, hand: last.lane - 1, sy: 1 + 0.16 * k * heft, sx: 1 - 0.09 * k * heft, lean: way * 0.08 * k, left: [-186, -140, -2.6, 'open', 26], right: [186, -140, -0.54, 'open', -26] })
  } else if (next && due < spb * 0.6 && next.kind !== 'slam') {
    const k = ease(clamp(1 - held(due, 16) / (spb * 0.6)))
    pose({ sy: 1 - k * 0.15, sx: 1 + k * 0.1, look: [toward(next), 0.8], open: 0, left: [-150, -90 - k * 20, -1.3, 'fist', 34], right: [150, -90 - k * 20, -1.84, 'fist', -34] })
  } else if (next && due < spb * 1.3 && next.kind === 'slam') {
    const k = ease(clamp(1 - held(due, 16) / (spb * 1.3)))
    pose({ angry: 1, look: [0, -1], shake: Math.sin(time * 60) * (2 + k * 5), hand: Math.sin(time * 40), left: [-120, -196 - k * 40, -1, 'open', 50], right: [120, -196 - k * 40, -2.14, 'open', -50] })
  }
  return knocked(scene, p)
}

/** When the cable parts on a lift that is beaten, and when it notices. */
const SNAPS = 0.55
const DROPS = 1.15
/** How much of a cage drop is over when it stops hanging and falls. */
const HANGS = 0.62
const SIZE = 0.95

function move(scene: Scene, dt: number): void {
  const { view, fight, boss } = scene
  const { spots, bossY, bellY } = view
  const t = fight.slam
  const time = fight.time
  boss.air = 0
  if (t && time < t.leave) {
    // Up the shaft, along, and then the cable slips.
    const u = clamp((time - t.thrown) / (t.land - t.thrown))
    const high = bellY - 170
    boss.x = mix(0, spots[t.lane], ease(clamp((u - 0.12) / 0.4)))
    boss.ground = mix(bossY, bellY - 4, ease(clamp(u / 0.5)))
    boss.air = u < HANGS ? ease(clamp(u / 0.42)) * high : high * (1 - ((u - HANGS) / (1 - HANGS)) ** 2)
  } else if (t) {
    const u = clamp((time - t.leave) / (t.back - t.leave))
    boss.x = mix(spots[t.lane], 0, ease(u))
    boss.ground = mix(bellY - 4, bossY, u)
    boss.air = Math.sin(u * Math.PI) * 210
  } else settle(scene, dt)
  if (fight.state === 'intro' && fight.beat < 2) boss.air = (1 - fight.beat / 2) ** 2 * (bossY + 60)
}

/** The floor lit up under each spot that is called. */
function glow(c: Ctx, scene: Scene): void {
  const { view } = scene
  view.spots.forEach((x, lane) => {
    const lit = calledOn(scene, lane)
    if (!lit.length) return
    const y = view.bellY
    const tone = lampOf(lit[0]) === 'big' ? '255,150,130' : '255,238,170'
    const beam = c.createLinearGradient(0, y, 0, y - 330)
    beam.addColorStop(0, `rgba(${tone},.75)`)
    beam.addColorStop(1, `rgba(${tone},0)`)
    c.fillStyle = beam
    c.beginPath()
    c.moveTo(x - 116, y)
    c.ellipse(x, y, 116, 33, 0, Math.PI, 0, true)
    c.lineTo(x + 64, y - 330)
    c.lineTo(x - 64, y - 330)
    c.fill()
  })
}

/**
 * What is being called, over the spot it is called for: a lamp the shape of the
 * thing, with its place in the order on it. Two on one spot are side by side,
 * or the first would cover the second and it would be thrown with nobody told.
 */
function signs(c: Ctx, scene: Scene): void {
  const { fight, view, calm } = scene
  view.spots.forEach((x, lane) => {
    const lit = calledOn(scene, lane)
    lit.forEach((t, i) => {
      const on = lampOf(t)
      const age = held(fight.time - (t.called ?? 0), 18)
      const at = x + (i - (lit.length - 1) / 2) * 112
      const y = view.bellY - 272
      const r = (lit.length > 1 ? 32 : 38) * (calm || age > 0.12 ? 1 : age < 0.06 ? 0.7 : 1.2)
      lamp(c, at, y, r, on, 690 + lane * 11 + i * 5)
      letter(c, String(t.turn), at, y - r * 0.5, r, { weight: 2.4, fill: on === 'big' ? CREAM : INK })
    })
  })
}

/** Its cable, from above the screen to its hat. */
function rope(c: Ctx, scene: Scene): void {
  const { fight, boss, calm } = scene
  const gone = fight.state === 'won' && fight.time - fight.since > SNAPS
  const taut = !gone && !(fight.slam && fight.time > fight.slam.thrown + (fight.slam.land - fight.slam.thrown) * HANGS && fight.time < fight.slam.leave)
  const end = boss.y - 420 * SIZE
  if (taut) {
    for (const x of [-9, 9]) {
      line(c, `M${boss.x + x * 0.4} -60 L${boss.x + x} ${end + 60}`, 9)
      line(c, `M${boss.x + x * 0.4} -60 L${boss.x + x} ${end + 60}`, 3, '#b9ad92')
    }
    if (fight.phase === 2) for (const [i, [x, y]] of ([[-16, -34], [14, -52], [-12, -76], [18, -88]] as const).entries()) line(c, `M${boss.x + Math.sign(x) * 5} ${end + y + 34} q${x * 0.4} -14 ${x + wob(680 + i, 3)} -18`, 3.6)
    return
  }
  // Parted: the end of it swings, a good way up.
  const a = calm ? 0 : Math.sin(fight.time * 9) * 26
  const to = scene.view.bossY - 470
  line(c, `M${boss.x} -60 Q${boss.x} ${to * 0.6} ${boss.x + a} ${to}`, 12)
  for (const s of [-12, 0, 12]) line(c, `M${boss.x + a} ${to} q${s * 0.4} 12 ${s} 22`, 4)
}

export const LIFT: Act = {
  shout: 'GOING UP?',
  beaten: ['GOING', 'DOWN!'],
  name: 'the lift',
  arrives: 'call',
  heavy: false,
  face: 250,
  lifts: false,
  ends: { at: DROPS, noise: 'heave', shake: 0 },
  move,
  glow,
  signs,
  rope,
  origin: ({ boss }) => ({ x: boss.x, y: boss.y - 122 * SIZE }),
  path(t, from, to, u) {
    if (t.kind === 'small') return lob(from, to, u, 118, 0.6, held(u * 6, 1.6))
    return lob(from, to, u, 150, 0.34, Math.sin(u * TAU) * 0.2)
  },
  draw(c, scene) {
    const { fight, view } = scene
    const pose = liftPose(scene)
    const a = fight.time - fight.since
    if (fight.state === 'won' && a > DROPS) {
      // Down past the floor it stood on. What is under the floor is not seen.
      c.fillStyle = INK
      c.beginPath()
      c.ellipse(0, 2, 150, 34, 0, 0, TAU)
      c.fill()
      c.beginPath()
      c.rect(-400, -view.bottom * 2, 800, view.bottom * 2)
      c.ellipse(0, 0, 146, 32, 0, 0, Math.PI)
      c.clip()
      c.translate(0, 1900 * (a - DROPS) ** 2)
    }
    lift(c, scene.calm ? { ...pose, shake: 0 } : pose)
  },
  portrait: (c) => lift(c, { angry: 0.1, look: [0, 0.6], lamps: ['small', null, 'big'], hand: -1 }),
  small,
  big,
  litter: (c, look) => small(c, look % 3, 0),
}
