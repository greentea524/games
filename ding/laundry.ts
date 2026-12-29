// Stage five's boss: an old washing machine with a wringer for a mouth. What it
// throws is pegged out on its own line, which runs in from one side of the room,
// so all of it can be read a long way off.
import { BLUE, BLUE2, BRASS, BRASS2, CREAM, CREAM2, INK, MAROON, RED, RED2, WHITE, cel, eye, glove, hose, line, mouth, oval, scowl, shoe, smooth, type Ctx } from './ink'
import { letter } from './lettering'
import { cues, knocked, onDuty, type BossPose } from './poses'
import type { Thing } from './rules'
import { clamp, ease, held, lob, mix, settle, thingAt, type Act, type Scene, type View } from './scene'
import { RUN_UP } from './stages'

const TUB = '#86b9b0'
const TUB2 = '#4d807d'
const FOAM = '#eef6f0'
const FOAM2 = '#a9cbca'

interface WashPose extends BossPose {
  /** How far round its handle has gone. */
  crank?: number
  /** How much of it has boiled over. */
  froth?: number
}

// ---- the washing machine ----

function bubble(c: Ctx, x: number, y: number, r: number, key: number): void {
  cel(c, oval(x, y, r, r, key), FOAM, FOAM2, { by: [r * 0.2, r * 0.24], width: 4.5 })
  line(c, `M${x - r * 0.5} ${y - r * 0.15} Q${x - r * 0.45} ${y - r * 0.5} ${x - r * 0.1} ${y - r * 0.55}`, 3.4, WHITE)
}

/** Two rollers, which are its lips, and a towel half way through them for a tongue. */
function wringer(c: Ctx, open: number, crank: number): void {
  const inside = new Path2D()
  inside.roundRect(-72, -96, 144, 72, 12)
  c.fillStyle = MAROON
  c.fill(inside)
  line(c, inside, 6)
  if (open > 0.15) {
    const long = 20 + open * 52
    const towel = smooth([[-34, -64, 1], [34, -64, 1], [38, -60 + long, 1], [0, -66 + long], [-36, -58 + long, 1]], 1230)
    cel(c, towel, WHITE, CREAM2, {
      by: [6, 5],
      inside: () => {
        for (const x of [-22, 22]) line(c, `M${x} -70 V20`, 8, RED)
      },
    })
  }
  const gap = open * 17
  for (const side of [-1, 1]) {
    const y = -60 + side * (13 + gap)
    const roller = new Path2D()
    roller.roundRect(-74, y - 12, 148, 24, 12)
    cel(c, roller, WHITE, '#cfc3a4', { by: [3, 6], width: 5.5 })
    // A seam in the rubber, going round.
    const seam = Math.sin(crank * side) * 8
    if (Math.cos(crank * side) > 0) line(c, `M-60 ${y + seam} H60`, 2.6, 'rgba(29,27,26,.45)')
  }
  for (const x of [-82, 82]) {
    const post = new Path2D()
    post.roundRect(x - 10, -106, 20, 92, 7)
    cel(c, post, BRASS, BRASS2, { by: [4, 6], width: 5.5 })
    line(c, `M${x} -96 V-95 M${x} -25 V-24`, 6)
  }
  const [hx, hy] = [92 + Math.cos(crank) * 34, -60 + Math.sin(crank) * 34]
  line(c, `M92 -60 L${hx} ${hy}`, 16)
  line(c, `M92 -60 L${hx} ${hy}`, 7, '#a9a08d')
  cel(c, oval(92, -60, 11, 11, 1236), BRASS, BRASS2, { by: [3, 3], width: 5 })
  cel(c, oval(hx, hy, 10, 10, 1238), RED, RED2, { by: [3, 3], width: 5 })
}

function washer(c: Ctx, p: WashPose): void {
  const { sx = 1, sy = 1, lean = 0, open = 0, look = [0, 0], eyes = 'open', angry = 0.3, awake = 1, phase = 0, shake = 0, turn = 0, crank = 0.6, froth = 0 } = p
  const { left = [-150, -58, 2.2, 'fist', 40], right = [126, -40, 0.6, 'fist', -30], footL = [-56, 0, 0], footR = [56, 0, 0] } = p
  const up = awake > 0.3
  const hip = -44
  if (up) {
    hose(c, -58, hip, footL[0], footL[1] - 14, 9, 16)
    hose(c, 58, hip, footR[0], footR[1] - 14, -9, 16)
    shoe(c, footL[0], footL[1], footL[2], -1.25, BLUE, BLUE2)
    shoe(c, footR[0], footR[1], footR[2], 1.25, BLUE, BLUE2)
  } else {
    for (const x of [-68, 68]) {
      line(c, `M${x} -50 V-16`, 21)
      line(c, `M${x} -50 V-16`, 9, CREAM2)
      cel(c, oval(x, -10, 13, 11, 1200 + x), '#8d8a84', '#57534f', { by: [3, 3], width: 5 })
    }
  }
  c.save()
  c.translate(shake, hip)
  c.rotate(lean)
  c.scale(sx, sy)
  if (up) {
    hose(c, -106, -128, left[0], left[1], left[4], 16)
    hose(c, 106, -128, right[0], right[1], right[4], 16)
  }
  const n = 4 + phase * 2
  const over = 1 + phase * 0.16 + froth
  for (let i = 0; i < n; i++) bubble(c, -92 + (i * 184) / (n - 1), -214 - (i % 2) * 14 * over, (17 + ((i * 7) % 4) * 3) * over, 1240 + i * 11)

  const tub = smooth([[-108, -204, 1], [108, -204, 1], [117, -120], [99, -6, 1], [0, 5], [-99, -6, 1], [-117, -120]], 1210)
  cel(c, tub, TUB, TUB2, {
    by: [19, 13],
    inside: () => {
      if (phase === 2) {
        const g = c.createLinearGradient(0, -200, 0, -70)
        g.addColorStop(0, 'rgba(207,42,55,.95)')
        g.addColorStop(1, 'rgba(207,42,55,0)')
        c.fillStyle = g
        c.fillRect(-130, -210, 260, 150)
      }
      for (const y of [-194, -10]) {
        line(c, `M-126 ${y - 6} Q0 ${y + 12} 126 ${y - 6}`, 20)
        line(c, `M-126 ${y - 6} Q0 ${y + 12} 126 ${y - 6}`, 11, BRASS)
      }
    },
  })
  line(c, 'M-101 -168 Q-104 -130 -98 -92', 6, 'rgba(255,250,234,.75)')
  // The lid rides on whatever is trying to get out.
  c.save()
  c.translate(0, -open * 12 - phase * 5 - froth * 20)
  c.rotate(-0.03 - phase * 0.03)
  cel(c, smooth([[-119, -208, 1], [-104, -234], [0, -254], [104, -234], [119, -208, 1], [0, -196]], 1220), CREAM, CREAM2, { by: [12, 9] })
  line(c, 'M-86 -226 Q-60 -238 -30 -241', 5, WHITE)
  cel(c, oval(0, -259, 17, 12, 1224), RED, RED2, { by: [4, 4], width: 5.5 })
  c.restore()
  if (froth > 0.2) for (const [i, x] of [-104, -52, 48, 100].entries()) bubble(c, x, -196 + (i % 2) * 40 + froth * 30, 22 + (i % 3) * 5, 1270 + i * 9)

  if (up) {
    const lid = eyes === 'open' ? 0.1 + angry * 0.28 : 0
    const white = phase === 2 ? '#ffe79a' : WHITE
    const skin = phase === 2 ? '#a9606a' : TUB
    eye(c, -39, -146, 28, 36, { look, how: eyes, lid, slant: 0.08 + angry * 0.42, skin, white, key: 41, turn })
    eye(c, 39, -146, 28, 36, { look, how: eyes, lid, slant: -0.08 - angry * 0.42, skin, white, key: 42, turn: -turn })
  }
  wringer(c, up ? open : 0, crank)
  if (up) {
    glove(c, left[0], left[1], left[2], left[3], 1.14, -1)
    glove(c, right[0], right[1], right[2], right[3], 1.14, 1)
  }
  c.restore()
}

// ---- what is on the line ----

function small(c: Ctx, look: number, spin = 0): void {
  c.save()
  c.rotate(spin)
  if (look === 0) {
    // One sock. There is never the other one.
    const sock = smooth([[-21, -42, 1], [15, -42, 1], [16, -4], [38, 12], [36, 34], [6, 37], [-17, 26], [-20, 0]], 1300)
    cel(c, sock, RED, RED2, {
      by: [6, 6],
      inside: () => {
        for (const y of [-26, -10]) line(c, `M-30 ${y} H30`, 7, WHITE)
        c.fillStyle = CREAM
        c.fill(oval(36, 26, 14, 16, 1304))
      },
    })
    line(c, 'M-23 -42 H17', 9)
    line(c, 'M-20 -42 H14', 3.6, CREAM)
  } else if (look === 1) {
    // A cake of soap.
    const cake = new Path2D()
    cake.roundRect(-41, -25, 82, 52, 18)
    cel(c, cake, '#e9a28c', '#b8654f', { by: [6, 8] })
    letter(c, 'SOAP', 0, -9, 18, { weight: 2.3, fill: INK, painted: true })
    for (const [x, y, r] of [[-30, -30, 11], [-12, -37, 8], [33, -28, 9]] as const) bubble(c, x, y, r, 1310 + x)
  } else {
    // A box of the powder.
    const box = smooth([[-29, -34, 1], [29, -34, 1], [30, 36, 1], [-30, 36, 1]], 1320)
    cel(c, box, BLUE, BLUE2, {
      by: [6, 7],
      inside: () => {
        c.fillStyle = CREAM
        c.fill(oval(0, 3, 22, 19, 1322))
      },
    })
    line(c, oval(0, 3, 22, 19, 1322), 3.4)
    letter(c, 'SUDS', 0, -4, 13, { weight: 2.2, painted: true })
    line(c, 'M-28 -24 H28', 4)
    line(c, 'M8 -36 L20 -46', 6)
  }
  c.restore()
}

function big(c: Ctx, look: number, spin = 0): void {
  c.save()
  c.rotate(spin)
  if (look === 0) {
    // A week's wash, in one bag.
    const neck = smooth([[-40, -104, 1], [-14, -96], [14, -106], [42, -100, 1], [30, -66, 1], [-30, -66, 1]], 1330)
    cel(c, neck, WHITE, '#cfc3a4', { by: [7, 7] })
    const bag = smooth([[-34, -72, 1], [34, -72, 1], [96, -30], [112, 34], [78, 76], [0, 82], [-78, 76], [-112, 34], [-96, -30]], 1336)
    cel(c, bag, WHITE, '#cfc3a4', {
      by: [16, 14],
      inside: () => {
        for (const x of [-70, 70]) line(c, `M${x * 0.45} -80 Q${x * 1.35} 0 ${x} 90`, 15, BLUE)
      },
    })
    line(c, 'M-34 -70 Q0 -60 34 -70', 13)
    line(c, 'M-34 -70 Q0 -60 34 -70', 5.5, RED)
    scowl(c, -14, WHITE, 91)
    mouth(c, 0, 42, 'grit', 1.6)
  } else if (look === 1) {
    // A flat iron, straight off the stove.
    const grey = '#8b8f97'
    line(c, 'M-62 -44 V-78 Q-62 -98 -40 -98 H36 Q60 -98 60 -76 V-44', 25)
    line(c, 'M-62 -44 V-78 Q-62 -98 -40 -98 H36 Q60 -98 60 -76 V-44', 13, '#a9634a')
    const body = smooth([[-96, -46, 1], [70, -46, 1], [104, -10], [120, 46, 1], [-112, 46, 1]], 1340)
    cel(c, body, grey, '#565a66', { by: [15, 12] })
    const sole = new Path2D()
    sole.roundRect(-120, 42, 246, 28, 9)
    cel(c, sole, '#c9ccd0', '#888c94', { by: [6, 8] })
    line(c, 'M-82 -34 H-20', 6, 'rgba(255,250,234,.6)')
    c.save()
    c.translate(-4, 0)
    scowl(c, -8, grey, 93, 0.95)
    mouth(c, 0, 30, 'grit', 1.1)
    c.restore()
  } else {
    // An eiderdown, in patches.
    const quilt = smooth([[-104, -78, 1], [0, -86], [104, -78, 1], [112, 0], [106, 74, 1], [0, 80], [-106, 74, 1], [-112, 0]], 1350)
    cel(c, quilt, CREAM, CREAM2, {
      by: [15, 13],
      inside: () => {
        const tints = [RED, '#e9b9a0', BLUE, CREAM, '#e9b9a0', CREAM, RED, '#9db9a4', BLUE, CREAM, '#e9b9a0', RED]
        tints.forEach((tint, i) => {
          if (tint === CREAM) return
          c.fillStyle = tint
          c.fillRect(-112 + (i % 4) * 56, -86 + Math.floor(i / 4) * 56, 56, 56)
        })
        for (let i = 1; i < 4; i++) line(c, `M${-112 + i * 56} -90 V90`, 3, 'rgba(29,27,26,.55)')
        for (const y of [-30, 26]) line(c, `M-116 ${y} H116`, 3, 'rgba(29,27,26,.55)')
      },
    })
    const face = oval(0, 2, 74, 58, 1356)
    cel(c, face, CREAM, CREAM2, { by: [7, 7], width: 5 })
    scowl(c, -14, CREAM, 95, 0.95)
    mouth(c, 0, 33, 'grit', 1.4)
  }
  c.restore()
}

// ---- its line ----

/** How far below the line the middle of a thing hangs. */
const hang = (t: Thing) => (t.kind === 'big' ? 100 : 66)
/** How high the line is: over its head, and under the hearts. */
export const lineY = ({ hud, bossY, s }: View): number => Math.max(bossY - 470, (hud.strap.y + hud.strap.h) / s + 14)
const sag = (x: number) => 26 * (1 - clamp(Math.abs(x) / 640) ** 2)
/** Which way it runs in this round, and no way at all while it is changing its mind. */
const wayOf = ({ fight }: Scene) => fight.stage.phases[fight.phase].line?.way ?? 1
const riding = ({ fight }: Scene) => fight.things.filter((t) => t.drop !== undefined && t.told && t.state === 'coming' && fight.time < t.drop)

function rope(c: Ctx, scene: Scene): void {
  const { view, fight, boss, calm } = scene
  const { time } = fight
  const top = lineY(view)
  const on = riding(scene).map((t) => ({ t, p: thingAt(scene, t) }))
  const up = fight.slam && time > fight.slam.thrown && time < fight.slam.thrown + (fight.slam.land - fight.slam.thrown) * LETS_GO
  // It gives under whatever is on it, and rings when that has gone.
  const loads = on.map(({ t, p }) => ({ x: p.x, by: t.kind === 'big' ? 13 : 4 }))
  if (up) loads.push({ x: boss.x, by: 34 })
  const twang = calm ? 0 : Math.sin((time - boss.threwAt) * 44) * 7 * Math.exp(-(time - boss.threwAt) * 7)
  const y = (x: number) => top + sag(x) + twang * (1 - clamp(Math.abs(x) / 640)) + loads.reduce((n, l) => n + l.by * Math.exp(-(((x - l.x) / 130) ** 2)), 0)
  const far = Math.min(view.half + 30, 700)
  const p = new Path2D()
  for (let x = -far; x <= far; x += far / 24) p[x === -far ? 'moveTo' : 'lineTo'](x, y(x))
  line(c, p, 10)
  line(c, p, 4, '#ecdcb4')
  // Its lay goes by, which is how the way it runs is seen with nothing on it.
  const step = (view.spots[1] - view.spots[0]) / 2
  c.save()
  c.setLineDash([9, 37])
  c.lineDashOffset = calm ? 0 : -wayOf(scene) * held(fight.beat, 24) * step
  c.lineCap = 'butt'
  c.strokeStyle = '#a8834e'
  c.lineWidth = 4
  c.stroke(p)
  c.restore()
  for (const side of [-1, 1]) {
    const x = side * Math.min(view.half - 8, 640)
    cel(c, oval(x, y(x) + 4, 25, 25, 1360 + side), BRASS, BRASS2, { by: [5, 5] })
    const a = calm ? 0.4 : fight.beat * wayOf(scene)
    line(c, `M${x + Math.cos(a) * 17} ${y(x) + 4 + Math.sin(a) * 17} L${x - Math.cos(a) * 17} ${y(x) + 4 - Math.sin(a) * 17}`, 4)
    line(c, oval(x, y(x) + 4, 5, 5, 1364), 5)
  }
  for (const { t, p: at } of on) {
    const pegs = t.kind === 'big' ? [-36, 36] : [0]
    for (const dx of pegs) {
      const x = at.x + dx
      line(c, `M${x} ${y(x) + 6} L${at.x + dx * 0.8} ${at.y - hang(t) * 0.62}`, 6)
      const peg = new Path2D()
      peg.roundRect(x - 7, y(x) - 14, 14, 38, 5)
      cel(c, peg, '#d9ac70', '#9d6f3a', { by: [3, 5], width: 5 })
    }
  }
}

// ---- how it goes about it ----

/** How much of its slide is over when it is up there, and when it lets go. */
const CLIMBS = 0.27
const LETS_GO = 0.7
/** When it boils over, once it is beaten. */
const BURSTS = 0.6

function washPose(scene: Scene): WashPose {
  const { fight: f, boss, calm } = scene
  const { time, nod: b } = cues(scene)
  const crank = calm ? 0.6 : held(f.beat, 6) * Math.PI * wayOf(scene)
  const { p, busy } = onDuty<WashPose>(scene, {
    crank,
    left: [-146, -52 + b * 6, 2.2, 'fist', 44],
    // This one is always on the handle.
    right: [94 + Math.cos(crank) * 36, -60 + Math.sin(crank) * 36, 0.5, 'fist', -46],
  })
  if (f.state === 'intro' && f.beat < 2) p.lean = -0.1
  const pose = (more: WashPose) => Object.assign(p, more)
  if (busy) return p
  if (f.state === 'won') {
    const a = held(time - f.since)
    if (a < BURSTS) return pose({ eyes: 'dizzy', turn: a * 14, open: 0.6, froth: a / BURSTS, shake: Math.sin(a * 60) * 11, sy: 1 + a * 0.1, left: [-170, -230, -2.2, 'open', 30], right: [170, -230, -0.9, 'open', -30], crank: a * 40 })
    const k = 0.34 * Math.exp(-(a - BURSTS) * 6) * Math.cos((a - BURSTS) * 17)
    return pose({ eyes: 'x', froth: 1, open: 0.2, sy: 0.84 - k, sx: 1.08 + k * 0.5, lean: 0.06, left: [-158, 14, 2, 'open', 24], right: [158, 14, 1.1, 'open', -24], crank: 2 })
  }
  const slam = f.slam
  if (slam && time < slam.land) {
    const u = clamp((time - slam.thrown) / (slam.land - slam.thrown))
    if (u < LETS_GO) {
      const side = slam.lane === 1 ? -wayOf(scene) : 1 - slam.lane
      const slides = u > CLIMBS
      return pose({ angry: 1, open: slides ? 0.9 : 0.2, look: [-side, 0.7], lean: slides ? side * 0.22 : 0, sy: 1.06, sx: 0.95, left: [-54, -312, -1.7, 'fist', 26], right: [54, -312, -1.44, 'fist', -26], footL: [-56 + side * 34, -22, side * 0.5], footR: [56 + side * 34, -22, side * 0.5] })
    }
    return pose({ angry: 1, open: 1, look: [0, 1], sy: 1.16, sx: 0.9, left: [-150, -300, -2, 'open', 24], right: [150, -300, -1.1, 'open', -24], footL: [-50, -8, 0.6], footR: [50, -8, -0.6] })
  }
  if (slam && time > slam.leave) return pose({ sy: 1.1, sx: 0.94, left: [-160, -40, 1.8, 'open', 22], right: [160, -40, 1.3, 'open', -22] })
  if (slam && time - slam.land < 0.45) {
    const a = held(time - slam.land)
    const k = 0.34 * Math.exp(-a * 7) * Math.cos(a * 17)
    pose({ sy: 1 - k, sx: 1 + k * 0.42, froth: 0.4 * Math.exp(-a * 5), left: [-165, -26, 2.1, 'flat', 40], right: [165, -26, 1, 'flat', -40] })
  }
  if (time - boss.hitAt < 0.36) p.froth = 0.5
  return knocked(scene, p)
}

function move(scene: Scene, dt: number): void {
  const { view, fight, boss } = scene
  const { spots, bossY, bellY, half } = view
  const t = fight.slam
  const time = fight.time
  boss.air = 0
  if (t && time < t.leave) {
    // Up onto the far end of the line, along it, and off over the spot.
    const u = clamp((time - t.thrown) / (t.land - t.thrown))
    const side = t.lane === 1 ? -wayOf(scene) : 1 - t.lane
    const end = side * Math.min(half - 120, 400)
    const high = Math.max(120, bellY - 372 - lineY(view))
    const climb = ease(clamp(u / CLIMBS))
    boss.x = u < CLIMBS ? mix(0, end, climb) : mix(end, spots[t.lane], clamp((u - CLIMBS) / (LETS_GO - CLIMBS)) ** 1.3)
    boss.ground = mix(bossY, bellY - 4, climb)
    boss.air = u < LETS_GO ? climb * high : high * (1 - ((u - LETS_GO) / (1 - LETS_GO)) ** 2)
  } else if (t) {
    const u = clamp((time - t.leave) / (t.back - t.leave))
    boss.x = mix(spots[t.lane], 0, ease(u))
    boss.ground = mix(bellY - 4, bossY, u)
    boss.air = Math.sin(u * Math.PI) * 210
  } else settle(scene, dt)
  // It has castors, and no brakes.
  if (fight.state === 'intro' && fight.beat < 2) boss.x = -((1 - fight.beat / 2) ** 1.7) * (half + 190)
}

export const LAUNDRY: Act = {
  shout: 'WASH DAY!',
  beaten: ['ALL', 'WASHED UP!'],
  name: 'the washing machine',
  arrives: 'thud',
  heavy: true,
  face: 170,
  lifts: false,
  ends: { at: BURSTS, noise: 'steam', shake: 18 },
  move,
  rope,
  origin(scene, t) {
    const { boss, view, fight } = scene
    if (t.drop === undefined) return { x: boss.x, y: boss.y - 100 }
    const way = fight.stage.phases[fight.phase].line?.way ?? 1
    const along = way > 0 ? t.lane : 2 - t.lane
    return { x: view.spots[t.lane] - way * (along + RUN_UP) * (view.spots[1] - view.spots[0]), y: lineY(view) + hang(t) }
  },
  path(t, from, to, u) {
    if (t.drop === undefined) return lob(from, to, u, 140, 0.7, held(u * 6, 1.6))
    const rides = (t.drop - t.thrown) / (t.land - t.thrown)
    const size = t.kind === 'big' ? 0.86 : 0.94
    if (u < rides) {
      const x = mix(from.x, to.x, u / rides)
      return { x, y: from.y + sag(x), size, spin: Math.sin((t.land - t.thrown) * u * 5) * 0.09, u }
    }
    const v = (u - rides) / (1 - rides)
    return { x: to.x, y: mix(from.y + sag(to.x), to.y, v * v), size: mix(size, 1, v), spin: Math.sin(v * Math.PI) * (t.id % 2 ? 0.2 : -0.2), u }
  },
  draw(c, scene) {
    const pose = washPose(scene)
    washer(c, scene.calm ? { ...pose, shake: 0 } : pose)
  },
  portrait: (c) => washer(c, { angry: 0.25, look: [0, 0.6] }),
  small,
  big,
  litter: (c, look) => (look % 2 ? bubble(c, 0, 0, 18 + look * 4, 1380 + look) : small(c, look, 0)),
}
