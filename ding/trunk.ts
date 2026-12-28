// Stage one's boss: a steamer trunk, what it throws, and how it goes about it.
import { BLUE, BLUE2, BRASS, BRASS2, CREAM, CREAM2, INK, LW, MAROON, RED, RED2, TAU, WHITE, cel, eye, glove, hose, line, mouth, oval, shoe, smooth, wob, type Ctx } from './ink'
import { letter } from './lettering'
import { cues, knocked, temper, type BossPose } from './poses'
import type { Thing } from './rules'
import { bellAt, clamp, ease, held, lob, mix, pairOf, settle, type Act, type Scene } from './scene'

// ---- the trunk ----

function teeth(c: Ctx, y: number, dir: number, half: number, tall: number, key: number): void {
  const n = 6
  const w = (half * 2) / n
  for (let i = 0; i < n; i++) {
    const x = -half + i * w
    const h = tall * (i % 2 ? 0.8 : 1) * dir
    const p = new Path2D()
    p.moveTo(x + 1, y)
    p.lineTo(x + 2, y + h * 0.7)
    p.quadraticCurveTo(x + w / 2 + wob(key + i, 1), y + h * 1.25, x + w - 2, y + h * 0.7)
    p.lineTo(x + w - 1, y)
    p.closePath()
    c.fillStyle = WHITE
    c.fill(p)
    line(c, p, 4)
  }
}

/** A steamer trunk on end. The lid is its forehead and the gap is its mouth. */
function trunk(c: Ctx, p: BossPose): void {
  const { sx = 1, sy = 1, lean = 0, open = 0, look = [0, 0], eyes = 'open', angry = 0.3, awake = 1, phase = 0, shake = 0, turn = 0 } = p
  const { left = [-170, -60, 2, 'fist', 30], right = [170, -60, 1.1, 'fist', -30], footL = [-60, 0, 0], footR = [60, 0, 0] } = p
  const hip = -46 * awake
  if (awake > 0.3) {
    hose(c, -54, hip, footL[0], footL[1] - 14, 10, 16)
    hose(c, 54, hip, footR[0], footR[1] - 14, -10, 16)
    c.save()
    shoe(c, footL[0], footL[1], footL[2], -1.25, BRASS, BRASS2)
    shoe(c, footR[0], footR[1], footR[2], 1.25, BRASS, BRASS2)
    c.restore()
  }
  c.save()
  c.translate(shake, hip)
  c.rotate(lean)
  c.scale(sx, sy)
  if (awake > 0.3) {
    hose(c, -112, -112, left[0], left[1], left[4], 17)
    hose(c, 112, -112, right[0], right[1], right[4], 17)
  }
  const gap = awake > 0.3 ? 26 + open * 96 : 0
  const TOP = -152

  // Inside the mouth, behind both halves.
  if (gap) {
    const maw = smooth([[-108, TOP + 6, 1], [-114, TOP - gap / 2], [-108, TOP - gap - 6, 1], [108, TOP - gap - 6, 1], [114, TOP - gap / 2], [108, TOP + 6, 1]], 40)
    c.fillStyle = MAROON
    c.fill(maw)
    if (open > 0.15) {
      c.save()
      c.clip(maw)
      cel(c, oval(wob(3, 3), TOP + 8, 66, 20 + open * 42, 43), RED, RED2, { by: [8, 4], width: 5 })
      line(c, `M0 ${TOP - open * 24} V${TOP}`, 4, RED2)
      c.restore()
    }
    line(c, maw, LW)
  }

  const straps = (y0: number, y1: number) => {
    for (const x of [-74, 74]) {
      c.fillStyle = RED
      c.fillRect(x - 14, y0, 28, y1 - y0)
      c.fillStyle = 'rgba(29,27,26,.25)'
      c.fillRect(x + 5, y0, 9, y1 - y0)
      line(c, `M${x - 14} ${y0} V${y1} M${x + 14} ${y0} V${y1}`, 4.5)
    }
  }
  const corner = (x: number, y: number, dx: number, dy: number) => {
    const q = smooth([[x, y, 1], [x + dx, y, 1], [x + dx * 0.8, y + dy * 0.8], [x, y + dy, 1]], 60 + x)
    cel(c, q, BRASS, BRASS2, { by: [3, 3], width: 4.5 })
  }

  if (gap) teeth(c, TOP + 2, -1, 92, 17, 300)
  const body = smooth([[-116, 0, 1], [-126, -76], [-116, TOP, 1], [116, TOP, 1], [126, -76], [116, 0, 1], [0, 5]], 50)
  cel(c, body, BLUE, BLUE2, {
    by: [22, 14],
    inside: () => {
      // Wooden slats, so it reads as luggage and not as a safe.
      line(c, 'M-130 -50 H130 M-130 -100 H130', 3, 'rgba(29,27,26,.35)')
      straps(TOP - 4, 8)
    },
  })
  corner(-118, 2, 30, -28)
  corner(118, 2, -30, -28)
  for (const x of [-74, 74]) {
    const b = new Path2D()
    b.roundRect(x - 20, -92, 40, 30, 6)
    cel(c, b, BRASS, BRASS2, { by: [4, 5], width: 5 })
    line(c, `M${x - 9} -77 H${x + 12}`, 5)
  }
  // Labels from where it has been.
  c.save()
  c.translate(0, -52)
  c.rotate(-0.12)
  cel(c, oval(0, 0, 37, 28, 88), CREAM, CREAM2, { by: [4, 5], width: 4 })
  line(c, 'M-26 11 H26', 3, RED)
  letter(c, 'LIDO', 0, -15, 17, { weight: 2, fill: RED2, painted: true })
  c.restore()
  c.save()
  c.translate(8, -118)
  c.rotate(0.1)
  c.fillStyle = CREAM
  c.fillRect(-30, -12, 60, 24)
  line(c, 'M-30 -12 H30 V12 H-30 Z', 3.5)
  letter(c, 'FRAGILE', 0, -4.5, 9, { weight: 1.9, fill: INK, painted: true })
  c.restore()

  // The lid.
  c.save()
  c.translate(0, TOP - gap)
  const lid = smooth([[-119, 0, 1], [-125, -62], [-108, -122], [-58, -157], [0, -166], [58, -157], [108, -122], [125, -62], [119, 0, 1]], 56)
  cel(c, lid, BLUE, BLUE2, {
    by: [22, 12],
    inside: () => {
      if (phase === 2) {
        const g = c.createLinearGradient(0, -170, 0, 0)
        g.addColorStop(0, 'rgba(207,42,55,.95)')
        g.addColorStop(0.75, 'rgba(207,42,55,0)')
        c.fillStyle = g
        c.fillRect(-130, -175, 260, 180)
      }
      straps(-170, 6)
    },
  })
  line(c, 'M-104 -98 Q-90 -132 -52 -145', 7, 'rgba(255,250,234,.85)')
  corner(-121, 2, 28, -26)
  corner(121, 2, -28, -26)
  if (gap) teeth(c, -1, 1, 92, 19, 320)
  if (awake > 0.3) {
    const lidDown = eyes === 'open' ? 0.18 + angry * 0.3 : 0
    const skin = phase === 2 ? '#7d3f5c' : BLUE
    const white = phase === 2 ? '#ffe79a' : WHITE
    eye(c, -37, -78, 32, 44, { look, how: eyes, lid: lidDown, slant: 0.15 + angry * 0.45, skin, white, key: 11, turn })
    eye(c, 37, -78, 32, 44, { look, how: eyes, lid: lidDown, slant: -0.15 - angry * 0.45, skin, white, key: 12, turn: -turn })
    const tip = 14 + angry * 20
    line(c, `M-82 ${-128 - angry * 6} Q-44 ${-140} -10 ${-128 + tip}`, 15)
    line(c, `M82 ${-128 - angry * 6} Q44 ${-140} 10 ${-128 + tip}`, 15)
  }
  // The lock is its nose.
  const lock = smooth([[-17, -30, 1], [17, -30, 1], [20, -8], [0, 3], [-20, -8]], 65, 0.8)
  cel(c, lock, BRASS, BRASS2, { by: [5, 5], width: 5 })
  c.fillStyle = INK
  c.beginPath()
  c.arc(0, -18, 5, 0, TAU)
  c.fill()
  line(c, 'M0 -18 V-7', 5)
  if (phase >= 1) {
    c.save()
    c.translate(66, -134)
    c.rotate(0.75)
    for (const a of [0.8, -0.8]) {
      c.save()
      c.rotate(a)
      const strip = new Path2D()
      strip.roundRect(-25, -8, 50, 16, 7)
      c.fillStyle = CREAM
      c.fill(strip)
      line(c, strip, 4)
      c.restore()
    }
    c.restore()
  }
  c.restore()

  if (awake > 0.3) {
    glove(c, left[0], left[1], left[2], left[3], 1.18, -1)
    glove(c, right[0], right[1], right[2], right[3], 1.18, 1)
  }
  c.restore()
}

// ---- what it throws ----

/** Small and round, about 36 across the middle: ring it. */
function small(c: Ctx, look: number, spin = 0): void {
  c.save()
  c.rotate(spin)
  if (look === 0) {
    // An alarm clock.
    line(c, 'M-20 28 L-28 40 M20 28 L28 40', 8)
    cel(c, oval(-21, -33, 14, 11, 401, -0.6), BRASS, BRASS2, { by: [3, 4], width: 5 })
    cel(c, oval(21, -33, 14, 11, 402, 0.6), BRASS, BRASS2, { by: [3, 4], width: 5 })
    cel(c, oval(0, 0, 36, 35, 403), RED, RED2, { by: [7, 7] })
    c.fillStyle = WHITE
    const face = oval(0, 0, 25, 24, 404)
    c.fill(face)
    line(c, face, 4)
    line(c, 'M0 1 V-14 M0 1 L11 7', 4.5)
  } else if (look === 1) {
    // A pair of rolled socks.
    const p = smooth([[-38, 2], [-26, -28], [6, -36], [34, -20], [38, 10], [16, 34], [-20, 32]], 410)
    cel(c, p, CREAM, CREAM2, {
      by: [8, 9],
      inside: () => line(c, 'M-34 -30 Q2 -4 -8 44 M-8 -44 Q32 -10 18 44', 11, RED),
    })
    line(c, 'M-12 4 Q8 -12 18 6 Q14 22 0 16', 4.5)
  } else {
    // Somebody's teeth.
    for (const s of [-1, 1]) {
      c.save()
      c.rotate(s * (0.16 + Math.abs(wob(5, 0.1))))
      const gum = smooth([[-37, s * 5, 1], [-33, s * 27], [0, s * 37], [33, s * 27], [37, s * 5, 1]], 420 + s)
      cel(c, gum, RED, RED2, { by: [5, 6] })
      for (let i = -2; i <= 2; i++) {
        const t = new Path2D()
        t.roundRect(i * 13.5 - 6.5, s > 0 ? 0 : -17, 13, 17, 4)
        c.fillStyle = WHITE
        c.fill(t)
        line(c, t, 3.4)
      }
      c.restore()
    }
  }
  c.restore()
}

/** What the trunk was packed with. */
function shirt(c: Ctx, color: string): void {
  const p = smooth([[-15, -34, 1], [-46, -18, 1], [-36, 6, 1], [-23, -2, 1], [-24, 38, 1], [24, 38, 1], [23, -2, 1], [36, 6, 1], [46, -18, 1], [15, -34, 1], [0, -25]], 440)
  cel(c, p, color, color === CREAM ? CREAM2 : BLUE2, { by: [7, 6] })
  line(c, 'M0 -22 V34', 3)
  for (const y of [-8, 6, 20]) line(c, `M6 ${y} V${y + 0.5}`, 5)
}

/** Big, square and cross, a whole spot wide: get out from under it. */
function big(c: Ctx, look: number, spin = 0): void {
  c.save()
  c.rotate(spin)
  const [color, shade] = [['#b4692f', '#74401f'], ['#4f7f6d', '#2f5348'], ['#a33a55', '#6b2238']][look]
  line(c, 'M-34 -78 Q-34 -108 0 -108 Q34 -108 34 -78', 17)
  line(c, 'M-34 -78 Q-34 -108 0 -108 Q34 -108 34 -78', 6, CREAM2)
  const box = smooth([[-112, 72, 1], [-118, 0], [-110, -74, 1], [0, -80], [110, -74, 1], [118, 0], [112, 72, 1], [0, 78]], 500 + look)
  cel(c, box, color, shade, {
    by: [16, 14],
    inside: () => {
      if (look === 0) {
        line(c, 'M-122 -46 H122', 5)
      } else if (look === 1) {
        for (let x = -100; x < 120; x += 50) line(c, `M${x} -90 V90`, 13, 'rgba(248,233,196,.55)')
      } else {
        for (let x = -90; x <= 90; x += 45) for (const y of [-50, 45]) line(c, `M${x} ${y - 9} L${x + 9} ${y} L${x} ${y + 9} L${x - 9} ${y} Z`, 5, 'rgba(240,184,63,.7)')
      }
    },
  })
  for (const [x, y, dx, dy] of [[-113, 73, 30, -28], [113, 73, -30, -28], [-111, -75, 30, 28], [111, -75, -30, 28]]) {
    const q = smooth([[x, y, 1], [x + dx, y, 1], [x + dx * 0.8, y + dy * 0.8], [x, y + dy, 1]], 520 + x)
    cel(c, q, BRASS, BRASS2, { by: [3, 3], width: 4.5 })
  }
  line(c, 'M-92 -36 Q-84 -58 -56 -60', 6, 'rgba(255,250,234,.7)')
  eye(c, -30, -16, 21, 26, { look: [0, 0.7], lid: 0.42, slant: 0.5, skin: color, key: 51 })
  eye(c, 30, -16, 21, 26, { look: [0, 0.7], lid: 0.42, slant: -0.5, skin: color, key: 52 })
  mouth(c, 0, 38, 'grit', 1.7)
  c.restore()
}

function trunkPose(scene: Scene): BossPose {
  const { fight: f, boss } = scene
  const { time, spb, nod: b, next, due, age, toward } = cues(scene)
  const bx = bellAt(scene).x
  const p: BossPose = {
    phase: f.phase,
    angry: [0.25, 0.6, 1][f.phase],
    look: [clamp((bx - boss.x) / 260, -1, 1), 0.75],
    sx: 1 - b * 0.03,
    sy: 1 + b * 0.035,
    left: [-172, -52 + b * 9, 1.75, 'fist', 34],
    right: [172, -52 + b * 9, 1.4, 'fist', -34],
  }
  const pose = (more: BossPose) => Object.assign(p, more)
  if (f.state === 'intro' && f.beat < 4) {
    const a = held(time - boss.landedAt)
    p.awake = 0
    p.sx = p.sy = 1
    if (!boss.thudded) pose({ sy: 1.14, sx: 0.92 })
    else if (a < 0.5) pose({ sy: 1 - 0.4 * Math.exp(-a * 9) * Math.cos(a * 16), sx: 1 + 0.3 * Math.exp(-a * 9) * Math.cos(a * 16) })
    if (f.beat > 3.3) p.shake = Math.sin(f.beat * 40) * 4
    return p
  }
  if (f.state === 'intro' && f.beat < 5.5) {
    const a = held(((f.beat - 4) * 60) / f.stage.phases[0].bpm)
    const k = 0.34 * Math.exp(-a * 6) * Math.cos(a * 15)
    return pose({ sy: 1 + k, sx: 1 - k * 0.7, open: 0.9 - a * 0.5, look: [0, 0], left: [-190, -190, -2.3, 'open', 30], right: [190, -190, -0.85, 'open', -30] })
  }
  if (f.state === 'won') {
    const a = held(time - f.since)
    const sag = clamp(a - 0.9)
    return pose({
      eyes: 'x', open: 0.95, sy: 1.15 - sag * 0.55 + Math.sin(a * 30) * 0.05 * (1 - sag), sx: 1 + sag * 0.24, lean: Math.sin(a * 9) * 0.1 * (1 - sag),
      left: [-190, -150 + sag * 140, -2.6 + sag * 4.2, 'open', 30], right: [190, -150 + sag * 140, -0.5 + sag * 2, 'open', -30], shake: Math.sin(a * 50) * 7 * (1 - sag),
    })
  }
  const mood = temper(scene)
  if (mood) return pose(mood)

  // In the fight, a pose is either the wind-up to the next throw, the follow-
  // through from the last, or a knock on the head.
  const last = boss.threw
  const slam = f.slam

  if (slam && time < slam.land) {
    pose({ sy: 1.2, sx: 0.88, open: 0.55, angry: 1, look: [0, 1], left: [-165, -255, -2, 'open', 22], right: [165, -255, -1.15, 'open', -22], footL: [-46, -4, 0.7], footR: [46, -4, -0.7] })
    return p
  }
  if (slam && time - slam.land < 0.45) {
    const a = held(time - slam.land)
    const k = 0.42 * Math.exp(-a * 7) * Math.cos(a * 17)
    pose({ sy: 1 - k, sx: 1 + k * 0.42, left: [-165, -36, 2.1, 'flat', 40], right: [165, -36, 1, 'flat', -40] })
  } else if (slam && time > slam.leave) {
    pose({ sy: 1.12, sx: 0.93, left: [-170, -170, -2.4, 'open', 22], right: [170, -170, -0.8, 'open', -22] })
    return p
  }

  if (next && due < spb * 1.6 && next.kind === 'big') {
    const k = ease(clamp(1 - due / (spb * 1.6)) ** 0.6)
    const two = pairOf(scene, next)
    const dip = due < spb * 0.3 ? 0.16 : 0
    const hy = mix(-60, two ? -332 : -392, k)
    const hx = two ? 187 : 106
    const grip = two ? 0 : 0.72
    pose({
      sy: 1 + k * 0.06 - dip, sx: 1 - k * 0.03 + dip * 0.7, look: [toward(next), -0.2 + k * 0.6],
      left: [-hx - (1 - k) * 90, hy, -1.57 + grip, 'open', 40], right: [hx + (1 - k) * 90, hy, -1.57 - grip, 'open', -40],
    })
  } else if (next && due < spb && next.kind === 'small') {
    const k = ease(clamp(1 - held(due, 16) / spb))
    pose({
      sy: 1 - k * 0.27, sx: 1 + k * 0.17, look: [toward(next), 0.8], lean: -toward(next) * k * 0.1,
      left: [-146 - k * 14, -120 - k * 26, -1.15, 'fist', 34], right: [146 + k * 14, -120 - k * 26, -1.99, 'fist', -34],
    })
  } else if (next && due < spb * 1.3 && next.kind === 'slam') {
    const k = ease(clamp(1 - held(due, 16) / (spb * 1.3)))
    pose({ sy: 1 - k * 0.38, sx: 1 + k * 0.2, angry: 1, look: [0, 1], left: [-168, -20, 2.2, 'flat', 40], right: [168, -20, 0.94, 'flat', -40], shake: Math.sin(time * 60) * k * 4 })
  } else if (last && age < 0.5 && last.kind !== 'slam') {
    const k = Math.exp(-age * 6)
    const way = toward(last)
    if (last.kind === 'small') {
      const ring = 0.32 * k * Math.cos(age * 13)
      pose({ open: clamp(1 - age * 2.4), sy: 1 + ring, sx: 1 - ring * 0.55, lean: way * 0.14 * k, left: [-186, -140, -2.5, 'open', 26], right: [186, -140, -0.64, 'open', -26] })
    } else {
      pose({ open: clamp(0.6 - age), sy: 1 - 0.2 * k, sx: 1 + 0.12 * k, lean: way * 0.12 * k, left: [-120 + way * 40, -70, 1.4, 'open', 30], right: [120 + way * 40, -70, 1.7, 'open', -30] })
    }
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
    const u = clamp((time - t.thrown) / (t.land - t.thrown))
    boss.x = mix(0, spots[t.lane], ease(u))
    boss.ground = mix(bossY, bellY - 4, u)
    boss.air = Math.sin(u * Math.PI) * 640
  } else if (t) {
    const u = clamp((time - t.leave) / (t.back - t.leave))
    boss.x = mix(spots[t.lane], 0, ease(u))
    boss.ground = mix(bellY - 4, bossY, u)
    boss.air = Math.sin(u * Math.PI) * 210
  } else settle(scene, dt)
  if (fight.state === 'intro' && fight.beat < 2) boss.air = Math.pow(1 - fight.beat / 2, 1.4) * (bossY + 200)
}

/** The size it stands at. */
const SIZE = 0.95

export const TRUNK: Act = {
  shout: 'FRONT!',
  beaten: ['BAGGAGE', 'CLAIMED!'],
  name: 'the steamer trunk',
  arrives: 'thud',
  heavy: true,
  face: 255,
  lifts: true,
  move,
  origin(scene: Scene, t: Thing) {
    const { boss } = scene
    if (t.kind === 'small') return { x: boss.x, y: boss.y - 215 * SIZE }
    const pair = pairOf(scene, t)
    const side = pair ? Math.sign(t.lane - pair.lane) : 0
    return { x: boss.x + side * 178, y: boss.y - 452 * SIZE }
  },
  path: (t, from, to, u) => lob(from, to, u, t.kind === 'small' ? 171 : 189, 0.72, t.kind === 'small' ? held(u * 7, 1.6) : t.kind === 'big' ? Math.sin(u * TAU) * 0.35 : 0),
  draw(c, scene) {
    const pose = trunkPose(scene)
    trunk(c, scene.calm ? { ...pose, shake: 0 } : pose)
  },
  portrait: (c) => trunk(c, { angry: 0.5, look: [0, 0.6], open: 0.12 }),
  small,
  big,
  litter: (c, look) => (look < 2 ? small(c, 1, 0) : shirt(c, look === 2 ? CREAM : BLUE)),
}
