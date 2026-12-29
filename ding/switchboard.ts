// Stage six's boss: a telephone switchboard with cords for arms, and more calls
// than it can count. It plugs a cord in over the spot it means, and as often as
// not pulls it out again and puts it in over another.
import { BLUE, BRASS, BRASS2, CREAM, CREAM2, INK, LW, MAROON, RED, RED2, TAU, WHITE, cel, eye, glove, hose, line, mouth, oval, scowl, shoe, smooth, wob, type Ctx, type Hand } from './ink'
import { letter } from './lettering'
import { lamp, lampOf } from './lift'
import { cues, knocked, onDuty, type BossPose } from './poses'
import type { Thing } from './rules'
import { clamp, ease, held, lob, mix, settle, type Act, type Scene } from './scene'

const WOOD = '#b5713c'
const WOOD2 = '#74401f'
const PANEL = '#4c3a36'

interface BoardPose extends BossPose {
  /** How far over it has gone, and which way its head is. */
  over?: number
  way?: number
  /** Its little lamps are going, and how fast. */
  busy?: number
  time?: number
  /** Cut off: nothing is lit, and its cords are down. */
  dead?: boolean
}

// ---- the switchboard ----

/** A cord in cloth, with a thread of colour round it. */
function cord(c: Ctx, p: Path2D, color: string, width = 15): void {
  line(c, p, width)
  line(c, p, width - 8, CREAM2)
  c.save()
  c.setLineDash([7, 9])
  c.lineCap = 'butt'
  c.strokeStyle = color
  c.lineWidth = width - 8
  c.stroke(p)
  c.restore()
}
function arm(c: Ctx, x: number, y: number, hand: Hand, color: string): void {
  const [dx, dy] = [hand[0] - x, hand[1] - y]
  const long = Math.hypot(dx, dy) || 1
  const [mx, my] = [x + dx / 2 - (dy / long) * hand[4], y + dy / 2 + (dx / long) * hand[4]]
  const p = new Path2D()
  p.moveTo(x, y)
  p.quadraticCurveTo(mx + wob(x, 1.5), my + wob(y, 1.5), hand[0], hand[1])
  cord(c, p, color, 17)
}

const TOP = -322

function board(c: Ctx, p: BoardPose): void {
  const { sx = 1, sy = 1, lean = 0, open = 0, look = [0, 0], eyes = 'open', angry = 0.3, awake = 1, phase = 0, shake = 0, turn = 0, over = 0, way = 1, busy = 0, time = 0, dead } = p
  const { left = [-166, -90, 2.3, 'open', 40], right = [166, -90, 0.8, 'open', -40], footL = [-54, 0, 0], footR = [54, 0, 0] } = p
  const up = awake > 0.3
  const hip = -42
  c.save()
  // Flat on its side it lies along the floor, with its middle where it stood.
  c.translate(-way * 156 * over, -70 * over)
  if (up) {
    hose(c, -54, hip, footL[0], footL[1] - 14, 9, 15)
    hose(c, 54, hip, footR[0], footR[1] - 14, -9, 15)
    shoe(c, footL[0], footL[1], footL[2], -1.2, RED, RED2)
    shoe(c, footR[0], footR[1], footR[2], 1.2, RED, RED2)
  } else for (const x of [-84, 84]) line(c, `M${x} -50 V-6`, 24)
  c.translate(shake, hip)
  c.rotate(lean + way * 1.54 * over)
  c.scale(sx, sy)
  if (up) {
    arm(c, -108, -118, left, RED)
    arm(c, 108, -118, right, BLUE)
  }
  // The cabinet, with a carved top.
  const body = smooth([[-112, 2, 1], [-116, -150], [-112, TOP + 42, 1], [-70, TOP + 20], [-34, TOP + 26], [0, TOP], [34, TOP + 26], [70, TOP + 20], [112, TOP + 42, 1], [116, -150], [112, 2, 1]], 1400)
  cel(c, body, WOOD, WOOD2, {
    by: [18, 13],
    inside: () => {
      for (const x of [-60, 14, 74]) line(c, `M${x} -96 Q${x + 9} -50 ${x - 3} 6`, 2.4, 'rgba(29,27,26,.3)')
    },
  })
  const field = new Path2D()
  field.roundRect(-94, -262, 188, 154, 14)
  cel(c, field, PANEL, '#2f2423', {
    by: [7, 8],
    width: 5.5,
    inside: () => {
      if (phase < 2) return
      const g = c.createLinearGradient(0, -262, 0, -120)
      g.addColorStop(0, 'rgba(207,42,55,.95)')
      g.addColorStop(1, 'rgba(207,42,55,.1)')
      c.fillStyle = g
      c.fillRect(-100, -270, 200, 170)
    },
  })
  // A row of lamps over the holes, all of them wanting something.
  for (let i = 0; i < 7; i++) {
    const on = !dead && up && Math.sin(time * (5 + phase * 3) + i * 2.4) > 0.75 - busy
    cel(c, oval(-75 + i * 25, -248, 7.5, 7.5, 1410 + i), on ? '#ffe28a' : '#8d7a5c', on ? BRASS : '#5f5140', { by: [2, 2], width: 3.6 })
  }
  for (let i = 0; i < 7; i++) for (const y of [-128, -116]) line(c, `M${-75 + i * 25} ${y} v.5`, 9)

  // The shelf, and the plugs standing on it.
  for (let i = 0; i < 6; i++) {
    const x = -82 + i * 33
    if (dead || (i === 2 && busy > 0.2) || (i === 3 && busy > 0.2)) continue
    line(c, `M${x} -96 V-116`, 12)
    line(c, `M${x} -96 V-114`, 5, i % 2 ? BLUE : RED)
    line(c, `M${x} -116 V-125`, 6, BRASS)
  }
  const shelf = smooth([[-128, -98, 1], [128, -98, 1], [138, -70, 1], [-138, -70, 1]], 1430)
  cel(c, shelf, '#d29150', WOOD2, { by: [8, 8] })
  for (let i = 0; i < 8; i++) line(c, `M${-98 + i * 28} -85 v1`, 9, i % 3 ? CREAM : RED)
  // Whom to call, if it is ever out of order.
  const plate = new Path2D()
  plate.roundRect(-52, -52, 104, 34, 6)
  cel(c, plate, CREAM, CREAM2, { by: [4, 5], width: 4.5 })
  letter(c, 'OPERATOR', 0, -42, 14, { weight: 2.1, painted: true })

  // Its headset.
  const band = new Path2D(`M-116 -212 C-122 ${TOP - 40} 122 ${TOP - 40} 116 -212`)
  line(c, band, 18)
  line(c, band, 8, '#8c8f98')
  for (const side of [-1, 1]) cel(c, oval(side * 116, -200, 19, 33, 1440 + side), '#3d3a40', INK, { by: [5, 6] })
  if (up) {
    const lid = eyes === 'open' ? 0.08 + angry * 0.26 : 0
    const white = phase === 2 ? '#ffe79a' : WHITE
    eye(c, -41, -196, 31, 37, { look, how: eyes, lid, slant: 0.06 + angry * 0.4, skin: phase === 2 ? '#a5303a' : PANEL, white, key: 43, turn })
    eye(c, 41, -196, 31, 37, { look, how: eyes, lid, slant: -0.06 - angry * 0.4, skin: phase === 2 ? '#a5303a' : PANEL, white, key: 44, turn: -turn })
    // Lips in cream, or they would be lost against the panel.
    const wide = 36 + open * 8
    const lips = oval(0, -138, wide, 13 + open * 19, 1445)
    cel(c, lips, CREAM, CREAM2, { by: [3, 4], width: 5 })
    if (open > 0.2) {
      const gap = oval(0, -137, wide - 12, 4 + open * 16, 1446)
      c.fillStyle = MAROON
      c.fill(gap)
      line(c, gap, 4)
    } else line(c, angry > 0.8 ? 'M-24 -134 L-12 -142 L0 -134 L12 -142 L24 -134' : angry > 0.4 ? 'M-22 -133 Q0 -145 22 -133' : 'M-22 -141 Q0 -129 22 -141', 4.6)
  }
  // And the horn it talks into, on its own bent arm.
  const boom = 'M-114 -178 Q-108 -108 -62 -116'
  line(c, boom, 11)
  line(c, boom, 4, '#8c8f98')
  cel(c, smooth([[-66, -126, 1], [-40, -136, 1], [-38, -106, 1], [-64, -110, 1]], 1448), '#3d3a40', INK, { by: [3, 4], width: 5 })
  if (up) {
    glove(c, left[0], left[1], left[2], left[3], 1.12, -1)
    glove(c, right[0], right[1], right[2], right[3], 1.12, 1)
  }
  if (over > 0.5 || dead) {
    // In a tangle of its own making.
    for (const [i, d] of ['M-124 -40 Q-20 -96 40 -30 T126 -70', 'M-120 -150 Q-40 -60 60 -120 T122 -20'].entries()) cord(c, new Path2D(d), i ? BLUE : RED, 14)
  }
  c.restore()
}

// ---- what it puts through ----

function small(c: Ctx, look: number, spin = 0): void {
  c.save()
  c.rotate(spin)
  if (look === 0) {
    // Somebody's receiver, off the hook.
    const grip = 'M-26 0 Q0 -20 26 0'
    line(c, grip, 25)
    line(c, grip, 13, '#8b3f3a')
    for (const side of [-1, 1]) {
      cel(c, smooth([[side * 14, 2, 1], [side * 44, -4], [side * 46, 20, 1], [side * 16, 24, 1]], 1500 + side), '#8b3f3a', '#5a2423', { by: [4, 5], width: 5.5 })
      line(c, `M${side * 18} 23 L${side * 45} 19`, 7, CREAM)
    }
    line(c, 'M-14 -12 Q0 -17 12 -13', 4, 'rgba(255,250,234,.75)')
  } else if (look === 1) {
    // A message, taken down wrong.
    const slip = smooth([[-40, -28, 1], [36, -32, 1], [41, 26, 1], [-36, 31, 1]], 1510)
    cel(c, slip, WHITE, CREAM2, { by: [6, 6] })
    letter(c, 'HELLO?', 0, -20, 15, { weight: 2.1, fill: RED, painted: true })
    for (const y of [6, 16]) line(c, `M-25 ${y} H${y > 10 ? 10 : 25}`, 3, BLUE)
  } else {
    // A plug, and the end of the cord it came off.
    line(c, 'M-44 12 Q-34 -14 -18 0', 13)
    line(c, 'M-44 12 Q-34 -14 -18 0', 5, CREAM)
    const body = new Path2D()
    body.roundRect(-20, -14, 36, 28, 8)
    cel(c, body, RED, RED2, { by: [4, 6], width: 5.5 })
    cel(c, smooth([[16, -8, 1], [36, -8], [47, 0], [36, 8], [16, 8, 1]], 1522), BRASS, BRASS2, { by: [3, 4], width: 5 })
    line(c, 'M28 -7 V7', 3.4)
  }
  c.restore()
}

function big(c: Ctx, look: number, spin = 0): void {
  c.save()
  c.rotate(spin)
  if (look === 0) {
    // A telephone, of the sort that stands up to be spoken to.
    const black = '#4a4f5e'
    line(c, 'M0 -10 V-70', 36)
    line(c, 'M0 -10 V-70', 23, black)
    line(c, 'M4 -62 H74 V-84', 15)
    line(c, 'M4 -62 H74 V-84', 6, BRASS)
    cel(c, smooth([[60, -112, 1], [90, -112, 1], [84, -40], [98, -22, 1], [52, -22, 1], [66, -40]], 1530), black, '#2d303c', { by: [5, 7] })
    cel(c, smooth([[-20, -88], [14, -82], [18, -60], [-16, -58], [-62, -46, 1], [-68, -104, 1]], 1534), black, '#2d303c', { by: [6, 7] })
    cel(c, oval(-66, -75, 13, 30, 1536), BRASS, BRASS2, { by: [4, 5], width: 5.5 })
    const base = smooth([[-54, -26], [0, -34], [54, -26], [108, 26], [116, 74, 1], [-116, 74, 1], [-108, 26]], 1538)
    cel(c, base, black, '#2d303c', { by: [15, 13] })
    line(c, 'M-84 20 Q-68 -4 -44 -14', 7, 'rgba(255,250,234,.6)')
    scowl(c, 10, black, 101)
    mouth(c, 0, 54, 'grit', 1.4)
  } else if (look === 1) {
    // Everybody's number, and all of them wrong.
    const skin = '#c0913c'
    const pages = smooth([[-104, -70, 1], [112, -78, 1], [116, 66, 1], [-100, 78, 1]], 1540)
    cel(c, pages, WHITE, CREAM2, {
      by: [5, 8],
      inside: () => {
        for (let i = 0; i < 6; i++) line(c, `M90 ${-70 + i * 26} H122`, 2.4, 'rgba(29,27,26,.5)')
      },
    })
    const cover = smooth([[-114, -84, 1], [94, -90, 1], [98, 74, 1], [-110, 84, 1]], 1544)
    cel(c, cover, skin, '#875f1f', {
      by: [15, 13],
      inside: () => line(c, 'M-96 -100 L-92 100', 13, '#875f1f'),
    })
    letter(c, 'WHO IS WHO', 2, -72, 23, { weight: 2.4, painted: true })
    scowl(c, -12, skin, 103)
    mouth(c, 0, 44, 'grit', 1.6)
  } else {
    // The whole box, with somebody still in it for all it knows.
    const skin = '#a5343c'
    const box = smooth([[-104, -70, 1], [104, -70, 1], [106, 82, 1], [-106, 82, 1]], 1550)
    cel(c, box, skin, '#6b1c28', { by: [15, 12] })
    const pane = new Path2D()
    pane.roundRect(-82, -46, 164, 104, 10)
    cel(c, pane, '#dcebe4', '#a5c4c0', { by: [9, 9], width: 5.5 })
    line(c, 'M-66 -34 L-44 -42 M-68 -18 L-26 -40', 5, WHITE)
    const roof = smooth([[-116, -68, 1], [-108, -92, 1], [0, -112], [108, -92, 1], [116, -68, 1]], 1556)
    cel(c, roof, skin, '#6b1c28', { by: [8, 7] })
    letter(c, 'PHONE', 0, -92, 17, { weight: 2.5, fill: CREAM, painted: true })
    scowl(c, -8, '#dcebe4', 105)
    mouth(c, 0, 38, 'grit', 1.5)
  }
  c.restore()
}

// ---- its cords ----

/** Every cord that is in, and how long it has been where it is. */
const plugged = ({ fight }: Scene): Thing[] => fight.things.filter((t) => t.plugged && t.state === 'coming' && fight.time < t.land).sort((a, b) => a.land - b.land)
const MOVES = 0.17

/**
 * Each of them, over the spot it is in at: a lamp the shape of what it will
 * bring. One that is moved is seen to go. Two in one spot are side by side.
 */
function signs(c: Ctx, scene: Scene): void {
  const { fight, view, boss, calm } = scene
  const { time } = fight
  const all = plugged(scene)
  const seat = (t: Thing, lane: number) => {
    const here = all.filter((o) => (o === t ? lane : o.lane) === lane)
    return view.spots[lane] + (here.indexOf(t) - (here.length - 1) / 2) * 104
  }
  const y0 = view.bellY - 282
  const ends = all.map((t) => {
    const u = t.swap === undefined || time < t.swap ? 1 : clamp((time - t.swap) / MOVES)
    const x = u < 1 && t.first !== undefined ? mix(seat(t, t.first), seat(t, t.lane), ease(u)) : seat(t, t.lane)
    const drops = calm ? 1 : ease(clamp((time - t.warn) / 0.14))
    return { t, x, y: y0 - Math.sin(u * Math.PI) * (t.id % 2 ? 90 : 34) - (1 - drops) * 90 }
  })
  for (const { t, x, y } of ends) {
    const [x0, y1] = [boss.x + (t.id % 2 ? 17 : -17), boss.y - 122]
    const p = new Path2D()
    p.moveTo(x0, y1)
    p.bezierCurveTo(x0 + (x - x0) * 0.3, y1 - 60, x, y - 250, x, y - 48)
    cord(c, p, t.id % 2 ? BLUE : RED, 14)
  }
  for (const { t, x, y } of ends) {
    line(c, `M${x} ${y - 58} V${y - 34}`, 21)
    line(c, `M${x} ${y - 58} V${y - 34}`, 10, BRASS)
    const age = held(time - Math.max(t.warn, time < (t.swap ?? Infinity) ? 0 : (t.swap ?? 0) + MOVES), 18)
    lamp(c, x, y, 33 * (calm || age > 0.12 || age < 0 ? 1 : 1.2), lampOf(t), 1560 + t.lane * 7)
    line(c, t.kind === 'small' ? `M${x - 11} ${y + 1} L${x - 2} ${y + 10} L${x + 13} ${y - 10}` : `M${x - 12} ${y - 12} L${x + 12} ${y + 12} M${x + 12} ${y - 12} L${x - 12} ${y + 12}`, 7, t.kind === 'small' ? INK : CREAM)
  }
}

// ---- how it goes about it ----

/** How much of its fall is over when it starts to go. */
const TRIPS = 0.5
const CUT_OFF = 0.5

function boardPose(scene: Scene): BoardPose {
  const { fight: f, boss, calm } = scene
  const { time, nod: b, spb } = cues(scene)
  const cords = plugged(scene)
  const flap = calm ? 0 : Math.sin(held(time) * 9) * f.phase
  const { p, busy } = onDuty<BoardPose>(scene, {
    time: calm ? 0 : held(time, 8),
    busy: cords.length ? 0.4 : 0,
    left: [-164, -84 + b * 8 - flap * 10, 2.4, 'open', 44],
    right: [164, -84 + b * 8 + flap * 10, 0.74, 'open', -44],
  })
  const pose = (more: BoardPose) => Object.assign(p, more)
  if (busy) return p
  if (f.state === 'won') {
    const a = held(time - f.since)
    if (a < CUT_OFF) return pose({ eyes: 'x', open: 0.9, busy: 2, shake: Math.sin(a * 60) * 10, sy: 1.06, left: [-176, -260, -2.2, 'open', 40], right: [176, -260, -0.9, 'open', -40] })
    const k = 0.3 * Math.exp(-(a - CUT_OFF) * 6) * Math.cos((a - CUT_OFF) * 16)
    return pose({ dead: true, eyes: 'x', open: 0, angry: 0.5, sy: 0.88 - k, sx: 1.05 + k * 0.4, lean: 0.08, left: [-140, 24, 1.8, 'open', 20], right: [140, 24, 1.3, 'open', -20] })
  }
  const slam = f.slam
  const way = slam ? (slam.lane === 0 ? 1 : slam.lane === 2 ? -1 : slam.id % 2 ? 1 : -1) : 1
  if (slam && time < slam.land) {
    const u = clamp((time - slam.thrown) / (slam.land - slam.thrown))
    const a = Math.sin(time * 34)
    return pose({ angry: 1, way, over: clamp((u - TRIPS) / (1 - TRIPS)) ** 1.7, open: 0.9, look: [way, 0.4], left: [-180, -190 + a * 70, -2.6 + a * 0.4, 'open', 40], right: [180, -190 - a * 70, -0.5 + a * 0.4, 'open', -40], footL: [-54 - a * 18, -16, 0.4], footR: [54 - a * 18, -16, -0.4] })
  }
  if (slam && time < slam.leave) {
    const a = held(time - slam.land)
    const k = 0.3 * Math.exp(-a * 7) * Math.cos(a * 17)
    // Its feet are off the ground, and it goes on putting calls through.
    pose({ way, over: 1, sx: 1 - k, footL: [-way * 60, -34, way * -1.3], footR: [-way * 60 + 12, 26, way * -1.3], left: [-150, -190, -2.4, 'open', 40], right: [150, -190, -0.7, 'open', -40] })
    if (a < 0.5) pose({ eyes: 'dizzy', turn: a * 14 })
    return knocked(scene, Object.assign(p, { lean: 0 }))
  }
  if (slam) {
    const u = clamp((time - slam.leave) / (slam.back - slam.leave))
    return pose({ way, over: 1 - ease(clamp(u * 1.6)), sy: 1.05, left: [-160, -60, 1.9, 'open', 22], right: [160, -60, 1.2, 'open', -22] })
  }
  // Up on its toes, putting one in or pulling one out.
  const since = (t: Thing) => time - (t.swap !== undefined && time >= t.swap ? t.swap : t.warn)
  const fresh = cords.filter((t) => since(t) < spb * 0.6).sort((x, y) => since(x) - since(y))[0]
  if (fresh && time - boss.threwAt > 0.2) {
    const k = Math.exp(-held(since(fresh), 16) * 7)
    const to = fresh.lane - 1
    const crossed = fresh.swap !== undefined && time >= fresh.swap
    pose({ look: [to, 0.5], sy: 1 + 0.13 * k, sx: 1 - 0.07 * k, lean: to * 0.06, open: crossed ? 0.7 * k + 0.2 : 0.2 })
    if (to <= 0 || crossed) p.left = [to ? -186 : -120, -190, to ? -2.7 : -2, 'point', 40]
    if (to > 0 || crossed) p.right = [186, -190, -0.44, 'point', -40]
  }
  return knocked(scene, p)
}

function move(scene: Scene, dt: number): void {
  const { view, fight, boss } = scene
  const { spots, bossY, bellY } = view
  const t = fight.slam
  const time = fight.time
  boss.air = 0
  if (t && time < t.leave) {
    // It catches its foot, hops after its balance and does not find it.
    const u = clamp((time - t.thrown) / (t.land - t.thrown))
    const k = ease(clamp(u / 0.72))
    boss.x = mix(0, spots[t.lane], k)
    boss.ground = mix(bossY, bellY - 4, k)
    boss.air = u < 1 ? Math.abs(Math.sin(clamp(u / 0.72) * Math.PI * 1.5)) * 120 * (1 - u) + Math.sin(clamp((u - 0.5) / 0.5) * Math.PI) * 130 : 0
  } else if (t) {
    const u = clamp((time - t.leave) / (t.back - t.leave))
    boss.x = mix(spots[t.lane], 0, ease(u))
    boss.ground = mix(bellY - 4, bossY, u)
    boss.air = Math.sin(u * Math.PI) * 210
  } else settle(scene, dt)
  if (fight.state === 'intro' && fight.beat < 2) boss.air = (1 - (fight.beat / 2) ** 2) * (bossY + 60)
}

export const SWITCHBOARD: Act = {
  shout: 'HELLO?!',
  beaten: ['HUNG', 'UP!'],
  name: 'the switchboard',
  arrives: 'thud',
  heavy: true,
  face: 210,
  lifts: false,
  heed: 'THE LAST PLUG COUNTS!',
  ends: { at: CUT_OFF, noise: 'clank', shake: 12 },
  move,
  signs,
  origin: ({ boss, fight }) => (fight.slam && fight.time > fight.slam.land ? { x: boss.x, y: boss.y - 110 } : { x: boss.x, y: boss.y - 172 }),
  path(t, from, to, u) {
    if (t.kind === 'small') return lob(from, to, u, 130, 0.6, held(u * 6, 1.6))
    return lob(from, to, u, 160, 0.34, Math.sin(u * TAU) * 0.2)
  },
  draw(c, scene) {
    const pose = boardPose(scene)
    board(c, scene.calm ? { ...pose, shake: 0 } : pose)
  },
  portrait: (c) => board(c, { angry: 0.25, look: [0, 0.6], time: 1.1, busy: 0.4 }),
  small,
  big,
  litter: (c, look) => (look === 3 ? line(c, 'M-22 -10 Q0 26 10 -4 T30 8', LW * 1.6, RED) : small(c, look, 0)),
}
