// Stage seven's boss: the boiler, which has been keeping something in for years.
// Steam comes up through the floor where it has a mind to, and nobody can stand
// there until it is done. In the end it blows its lid, which has its own ideas.
import { BLUE, BLUE2, BRASS, BRASS2, CREAM, CREAM2, INK, MAROON, RED, RED2, TAU, WHITE, cel, eye, glove, hose, line, mouth, oval, scowl, shoe, smooth, wob, type Ctx, type Hand } from './ink'
import { dips } from './chandelier'
import { letter } from './lettering'
import { cues, knocked, onDuty, type BossPose } from './poses'
import { roundOf } from './rules'
import { clamp, ease, held, lob, mix, settle, type Act, type Scene } from './scene'

const IRON = '#6f8492'
const IRON2 = '#3f4f5c'
const FIRE = '#f7a63a'
const FOAM = '#f3f5ec'
const FOAM2 = '#b9c9c9'

interface BoilerPose extends BossPose {
  /** How high its fire is, and how far round its needle has gone, from 0 to 1. */
  fire?: number
  needle?: number
  /** Its lid is off, and somewhere else. */
  bare?: boolean
}

// ---- the boiler ----

const TOP = -288

/** The lid, which is most of a dome with a whistle on it. */
function cap(c: Ctx, key: number): void {
  line(c, 'M0 -40 V-64', 19)
  line(c, 'M0 -40 V-64', 8, BRASS)
  cel(c, smooth([[-19, -62, 1], [19, -62, 1], [13, -88, 1], [-13, -88, 1]], key), BRASS, BRASS2, { by: [4, 4], width: 5.5 })
  cel(c, smooth([[-84, 2, 1], [-66, -28], [0, -46], [66, -28], [84, 2, 1], [0, 12]], key + 6), RED, RED2, { by: [10, 8] })
  line(c, 'M-56 -20 Q-34 -34 -10 -37', 5, 'rgba(255,250,234,.75)')
  for (const x of [-60, -30, 0, 30, 60]) line(c, `M${x} ${1 - Math.abs(x) * 0.05} v.5`, 8, BRASS)
}

function flames(c: Ctx, half: number, foot: number, high: number, key: number): void {
  for (const [grow, color] of [[1, RED], [0.72, FIRE], [0.4, '#ffe9a0']] as const) {
    const n = 5
    const p = new Path2D()
    p.moveTo(-half, foot)
    for (let i = 0; i < n; i++) {
      const x = -half + ((i + 0.5) * 2 * half) / n
      p.quadraticCurveTo(x - half / n, foot - high * grow * 0.3, x + wob(key + i, 4), foot - high * grow * (0.7 + 0.3 * Math.abs(wob(key + i * 3, 1)) + (i % 2) * 0.2))
      p.quadraticCurveTo(x + half / n, foot - high * grow * 0.3, x + half / n, foot)
    }
    p.lineTo(half, foot)
    p.closePath()
    c.fillStyle = color
    c.fill(p)
  }
}

/** The furnace, whose bars are its teeth. */
function furnace(c: Ctx, open: number, fire: number): void {
  const p = smooth([[-66, -112, 1], [0, -122], [66, -112, 1], [72, -76], [62, -40, 1], [0, -34], [-62, -40, 1], [-72, -76]], 1610)
  const rim = smooth([[-78, -122, 1], [0, -134], [78, -122, 1], [86, -76], [73, -28, 1], [0, -22], [-73, -28, 1], [-86, -76]], 1616)
  cel(c, rim, BRASS, BRASS2, { by: [6, 8] })
  c.save()
  c.clip(p)
  c.fillStyle = fire > 0.05 ? MAROON : INK
  c.fillRect(-90, -140, 180, 120)
  if (fire > 0.05) flames(c, 74, -34, 26 + fire * 46 + open * 12, 1620)
  // Two rows of them, that part to let anything out.
  for (const side of [-1, 1]) {
    const y = -77 + side * (19 + open * 30)
    for (let i = 0; i < 6; i++) {
      const bar = new Path2D()
      bar.roundRect(-70 + i * 24, y - 19, 20, 38, 5)
      c.fillStyle = i % 2 ? '#efdcae' : WHITE
      c.fill(bar)
      line(c, bar, 4)
    }
  }
  c.restore()
  line(c, p, 5.5)
}

/** An arm of pipe, with a brass union a third of the way along it. */
function arm(c: Ctx, x: number, y: number, hand: Hand): void {
  hose(c, x, y, hand[0], hand[1], hand[4], 19)
  const [dx, dy] = [hand[0] - x, hand[1] - y]
  const long = Math.hypot(dx, dy) || 1
  const u = 0.34
  const mid = [x + dx / 2 - (dy / long) * hand[4], y + dy / 2 + (dx / long) * hand[4]]
  const [px, py] = [(1 - u) ** 2 * x + 2 * u * (1 - u) * mid[0] + u * u * hand[0], (1 - u) ** 2 * y + 2 * u * (1 - u) * mid[1] + u * u * hand[1]]
  cel(c, oval(px, py, 15, 15, 1630 + x), BRASS, BRASS2, { by: [4, 4], width: 5.5 })
}

function boiler(c: Ctx, p: BoilerPose): void {
  const { sx = 1, sy = 1, lean = 0, open = 0, look = [0, 0], eyes = 'open', angry = 0.3, awake = 1, phase = 0, shake = 0, turn = 0, fire = 0.5, needle = 0.3, bare } = p
  const { left = [-172, -90, 2.3, 'fist', 40], right = [172, -90, 0.8, 'fist', -40], footL = [-62, 0, 0], footR = [62, 0, 0] } = p
  const up = awake > 0.3
  const hip = -36
  for (const [f, side] of [[footL, -1], [footR, 1]] as const) {
    hose(c, side * 60, hip, f[0], f[1] - 14, side * -8, 19)
    if (up) shoe(c, f[0], f[1], f[2], side * 1.3, BLUE, BLUE2)
    else cel(c, oval(f[0], f[1] - 9, 22, 10, 1640 + side), IRON, IRON2, { by: [4, 4], width: 5 })
  }
  c.save()
  c.translate(shake, hip)
  c.rotate(lean)
  c.scale(sx, sy)
  if (up) {
    arm(c, -118, -128, left)
    arm(c, 118, -128, right)
  }
  const swell = phase * 5 + open * 6
  const body = smooth([[-74, TOP + 26], [0, TOP], [74, TOP + 26], [116 + swell, -208], [130 + swell, -120], [112 + swell, -24], [60, 4], [-60, 4], [-112 - swell, -24], [-130 - swell, -120], [-116 - swell, -208]], 1600)
  cel(c, body, IRON, IRON2, {
    by: [21, 15],
    inside: () => {
      if (phase === 2) {
        const g = c.createLinearGradient(0, TOP, 0, -120)
        g.addColorStop(0, 'rgba(222,52,45,.95)')
        g.addColorStop(1, 'rgba(222,52,45,0)')
        c.fillStyle = g
        c.fillRect(-160, TOP - 6, 320, 190)
      }
      // Two hoops, and every rivet in them.
      for (const y of [-146, -12]) {
        const d = `M-160 ${y - 8} Q0 ${y + 14} 160 ${y - 8}`
        line(c, d, 25)
        line(c, d, 15, phase === 2 && y < -100 ? '#b5525a' : '#92a5ad')
        for (let i = -5; i <= 5; i++) line(c, `M${i * 26} ${y + 3 - (i * i) / 2.6} v.5`, 7)
      }
    },
  })
  line(c, 'M-108 -204 Q-118 -178 -118 -166', 7, 'rgba(255,250,234,.7)')
  if (bare) {
    // What was under it.
    c.fillStyle = INK
    c.fill(oval(0, TOP + 8, 60, 14, 1650))
    if (up) flames(c, 48, TOP + 8, 44, 1654)
    line(c, `M-60 ${TOP + 9} Q0 ${TOP + 32} 60 ${TOP + 9}`, 6)
  } else {
    c.save()
    c.translate(0, TOP + 12 - open * 8 - (phase ? 5 : 0))
    c.rotate(phase ? -0.05 : 0)
    cap(c, 1660)
    c.restore()
  }
  furnace(c, up ? open : 0, up ? fire : fire * 0.4)
  if (up) {
    const lid = eyes === 'open' ? 0.08 + angry * 0.28 : 0
    const white = phase === 2 ? '#ffe79a' : WHITE
    const skin = phase === 2 ? '#a4555c' : IRON
    eye(c, -42, -196, 30, 38, { look, how: eyes, lid, slant: 0.06 + angry * 0.42, skin, white, key: 45, turn })
    eye(c, 42, -196, 30, 38, { look, how: eyes, lid, slant: -0.06 - angry * 0.42, skin, white, key: 46, turn: -turn })
  }
  // Its gauge, on its hip where it hopes nobody will look.
  cel(c, oval(97, -58, 25, 25, 1666), BRASS, BRASS2, { by: [5, 5], width: 5.5 })
  const dial = oval(97, -58, 17, 17, 1668)
  c.fillStyle = WHITE
  c.fill(dial)
  c.save()
  c.clip(dial)
  c.fillStyle = RED
  c.fillRect(103, -84, 20, 24)
  c.restore()
  line(c, dial, 3.6)
  const a = -Math.PI + clamp(needle, 0, 1.1) * Math.PI
  line(c, `M97 -56 L${97 + Math.cos(a) * 13} ${-56 + Math.sin(a) * 13}`, 4)
  if (up) {
    glove(c, left[0], left[1], left[2], left[3], 1.2, -1)
    glove(c, right[0], right[1], right[2], right[3], 1.2, 1)
  }
  c.restore()
}

// ---- what it spits ----

function small(c: Ctx, look: number, spin = 0): void {
  c.save()
  c.rotate(spin)
  if (look === 0) {
    // A lump of coal, with a corner of it still going.
    const coal = smooth([[-38, -8, 1], [-20, -34, 1], [16, -36, 1], [38, -10, 1], [32, 24, 1], [2, 37, 1], [-30, 26, 1]], 1700)
    cel(c, coal, '#5a5560', '#322d38', { by: [7, 8] })
    line(c, 'M-20 -34 L-6 -6 L38 -10 M-6 -6 L2 37 M-6 -6 L-38 -8', 3.4)
    line(c, 'M-26 -18 L-16 -28 M8 -26 L22 -20', 5, WHITE)
    c.fillStyle = FIRE
    c.fill(smooth([[4, 10, 1], [26, 4, 1], [24, 20, 1], [6, 28, 1]], 1704))
  } else if (look === 1) {
    // A hot water bottle.
    cel(c, smooth([[-12, -44, 1], [12, -44, 1], [10, -28, 1], [-10, -28, 1]], 1710), CREAM, CREAM2, { by: [3, 3], width: 5 })
    const bag = smooth([[-13, -30, 1], [13, -30, 1], [31, -18], [33, 28], [14, 38], [-14, 38], [-33, 28], [-31, -18]], 1714)
    cel(c, bag, RED, RED2, { by: [7, 7] })
    for (const y of [-6, 8, 22]) line(c, `M-19 ${y} Q0 ${y + 5} 19 ${y}`, 3.6, 'rgba(255,250,234,.75)')
  } else {
    // A tap, that came off in somebody's hand.
    line(c, 'M0 20 V-10', 19)
    line(c, 'M0 20 V-10', 8, BRASS)
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + 0.4
      cel(c, oval(Math.cos(a) * 25, -14 + Math.sin(a) * 22, 13, 13, 1720 + i), BRASS, BRASS2, { by: [3, 3], width: 5 })
    }
    cel(c, oval(0, -14, 18, 17, 1726), BRASS, BRASS2, { by: [4, 4], width: 5 })
    const plate = oval(0, -14, 9, 9, 1728)
    c.fillStyle = WHITE
    c.fill(plate)
    line(c, plate, 3.4)
    cel(c, smooth([[-13, 18, 1], [13, 18, 1], [10, 38, 1], [-10, 38, 1]], 1730), RED, RED2, { by: [3, 4], width: 5 })
  }
  c.restore()
}

function big(c: Ctx, look: number, spin = 0): void {
  c.save()
  c.rotate(spin)
  if (look === 0) {
    // A scuttle, and a hundredweight in it.
    for (const [x, y, r] of [[-56, -70, 30], [-8, -84, 36], [46, -70, 31]] as const) cel(c, smooth([[x - r, y, 1], [x - r * 0.4, y - r * 0.8, 1], [x + r * 0.6, y - r * 0.7, 1], [x + r, y + r * 0.1, 1], [x, y + r * 0.8, 1]], 1740 + x), '#5a5560', '#322d38', { by: [7, 7] })
    const skin = '#c58b52'
    cel(c, smooth([[-122, -76, 1], [-84, -52], [0, -46], [98, -58, 1], [104, 0], [84, 78, 1], [0, 84], [-80, 78, 1], [-102, 10]], 1746), skin, '#865427', { by: [16, 13] })
    line(c, 'M-92 58 Q0 70 90 58', 5)
    line(c, 'M-94 -30 Q-88 4 -82 30', 6, 'rgba(255,250,234,.6)')
    scowl(c, -6, skin, 111)
    mouth(c, 0, 40, 'grit', 1.6)
  } else if (look === 1) {
    // A radiator, coming home.
    const skin = '#a9b8b4'
    for (let i = 0; i < 6; i++) {
      const fin = new Path2D()
      fin.roundRect(-116 + i * 39, -84, 37, 156, 17)
      cel(c, fin, skin, '#6d817f', { by: [7, 9] })
      line(c, `M${-104 + i * 39} -62 V-34`, 5, 'rgba(255,250,234,.75)')
    }
    for (const x of [-96, 98]) line(c, `M${x} 72 V82`, 20)
    const face = oval(1, -8, 82, 56, 1752)
    cel(c, face, skin, '#6d817f', { by: [8, 8], width: 5 })
    scowl(c, -24, skin, 113)
    mouth(c, 0, 24, 'grit', 1.6)
  } else {
    // A length of pipe that has been round the corner.
    const skin = '#b8683e'
    line(c, 'M-64 -92 V-20 Q-64 22 0 22', 74)
    line(c, 'M-64 -92 V-20 Q-64 22 0 22', 60, skin)
    line(c, 'M-82 -80 V-20 Q-80 6 -66 22', 8, 'rgba(255,250,234,.55)')
    const drum = smooth([[-54, -46], [40, -52], [100, -44, 1], [104, 72, 1], [30, 80], [-54, 72], [-76, 14]], 1760)
    cel(c, drum, skin, '#7c3d20', { by: [15, 13] })
    for (const [x, y, w, h] of [[-112, -104, 96, 28], [86, -56, 30, 140]] as const) {
      const flange = new Path2D()
      flange.roundRect(x, y, w, h, 9)
      cel(c, flange, BRASS, BRASS2, { by: [7, 7] })
    }
    c.save()
    c.translate(14, 0)
    scowl(c, -6, skin, 115)
    mouth(c, 0, 42, 'grit', 1.5)
    c.restore()
  }
  c.restore()
}

// ---- its steam, and its lid ----

const steams = ({ fight }: Scene) => fight.things.filter((t) => t.kind === 'steam' && (t.state === 'coming' ? fight.time >= t.warn : fight.time < t.leave))

/** The grating glows under each spot that is about to go, and while it is going. */
function glow(c: Ctx, scene: Scene): void {
  const { fight, view, calm } = scene
  for (const t of steams(scene)) {
    const x = view.spots[t.lane]
    const y = view.bellY
    const k = clamp((fight.time - t.warn) / (t.land - t.warn))
    const g = c.createRadialGradient(x, y, 6, x, y, 150)
    g.addColorStop(0, `rgba(255,150,70,${0.85 * k})`)
    g.addColorStop(1, 'rgba(255,150,70,0)')
    c.save()
    c.translate(0, y * 0.7)
    c.scale(1, 0.3)
    c.fillStyle = g
    c.fillRect(x - 150, y - 150, 300, 300)
    c.restore()
    if (t.state !== 'coming') continue
    // Wisps first, and more of them, and higher.
    const age = calm ? k * 2 : held(fight.time - t.warn)
    for (let i = 0; i < 5; i++) {
      const u = (age * 1.3 + i / 5) % 1
      const wx = x + Math.sin(i * 2.6) * 62
      const wy = y - 6 - u * (50 + k * 120)
      const d = `M${wx} ${wy} q${10 + wob(1770 + i, 3)} -14 0 -28 t0 -28`
      c.globalAlpha = clamp((1 - u) * 2) * clamp(k * 3)
      line(c, d, 12)
      line(c, d, 5.5, FOAM)
      c.globalAlpha = 1
    }
  }
}

/** A spot that is shut: a pillar of it, from the floor to over the bell's head. */
function pillar(c: Ctx, x: number, y: number, age: number, left: number, calm: boolean): void {
  // Up at once, and down over the last of it, so nobody has to guess when it is safe.
  const high = 330 * Math.min(ease(clamp(age / 0.14)), 0.12 + 0.88 * clamp(left / 0.45))
  const n = 7
  const rise = calm ? 0.5 : (held(age) * 1.9) % 1
  const puffs = Array.from({ length: n }, (_, i) => {
    const u = (i + rise) / n
    return { x: x + Math.sin(i * 2.1 + Math.floor(held(age) * 1.9) * 2.1) * 26, y: y - 14 - u * high, r: (50 + u * 26 + wob(1780 + i, 3)) * clamp(high / 120, 0.4) }
  })
  for (const [grow, color] of [[6, INK], [0, FOAM2], [-1, FOAM]] as const) {
    c.fillStyle = color
    for (const q of puffs) {
      c.beginPath()
      c.arc(q.x - (color === FOAM ? 9 : 0), q.y - (color === FOAM ? 9 : 0), Math.max(1, q.r + grow - (color === FOAM ? 9 : 0)), 0, TAU)
      c.fill()
    }
  }
  for (const [i, q] of puffs.entries()) if (i % 2) line(c, `M${q.x - q.r * 0.5} ${q.y + q.r * 0.1} q${q.r * 0.3} ${q.r * 0.42} ${q.r * 0.86} ${q.r * 0.12}`, 4.5, 'rgba(29,27,26,.55)')
}

/** Where the lid sits, over the floor it stands on. */
const LID = (36 - TOP) * 0.95 - 14

/** Where the lid is, once it is off, and how far round it has turned. */
function lidAt(scene: Scene): { x: number; y: number; spin: number; flat: number } {
  const { fight, view, boss, calm } = scene
  const { spots, bossY, bellY } = view
  const { time } = fight
  const spb = 60 / roundOf(fight).bpm
  const home = { x: boss.x, y: bossY - LID - 40 - (calm ? 0 : Math.sin(fight.beat * Math.PI) * 16), spin: calm ? 0 : Math.sin(fight.beat * 2.2) * 0.16, flat: 0 }
  const on = fight.state === 'fight' ? dips(scene) : []
  if (!on.length) return home
  const i = on.findIndex((t) => t.land > time)
  const floor = bellY - 6
  const spot = (n: number) => ({ x: spots[on[n].lane], y: floor })
  const last = i < 0 ? on.length - 1 : i - 1
  const since = last >= 0 ? time - on[last].land : 9
  const flat = 0.4 * Math.exp(-held(since) * 9)
  if (i < 0) {
    // All the way home, and on.
    const u = clamp(since / (spb * 1.2))
    return { x: mix(spots[on[last].lane], home.x, ease(u)), y: mix(floor, home.y, ease(u)) - Math.sin(u * Math.PI) * 130, spin: u * TAU, flat }
  }
  const to = spot(i)
  const first = i === 0
  const left = (to && on[i].land - time) / spb
  if (first && left > 1.6) return { ...home, spin: home.spin + (left < 2.6 && !calm ? Math.sin(time * 50) * 0.12 : 0) }
  const u = clamp(first ? 1 - left / 1.6 : 1 - left)
  const from = first ? home : spot(i - 1)
  return { x: mix(from.x, to.x, u), y: mix(from.y, to.y, first ? u * u : u) - Math.sin(u * Math.PI) * (first ? 60 : 250), spin: u * TAU * Math.sign(to.x - from.x || 1), flat: first ? 0 : flat }
}

/** What is nearer than it is, and so is drawn over it. */
function inFront(c: Ctx, scene: Scene, bare: boolean): void {
  const { fight, view, calm } = scene
  if (fight.state === 'fight') for (const t of steams(scene)) if (t.state !== 'coming') pillar(c, view.spots[t.lane], view.bellY, fight.time - t.land, t.leave - fight.time, calm)
  if (!bare) return
  const at = lidAt(scene)
  c.save()
  c.translate(at.x, at.y - 24)
  c.rotate(at.spin)
  c.scale(1.12 * (1 + at.flat * 0.5), 1.12 * (1 - at.flat))
  c.translate(0, 24)
  cap(c, 1690)
  c.restore()
}

// ---- how it goes about it ----

const SIZE = 0.95
/** When it runs out, once it is beaten. */
const EMPTY = 1

/** The lid goes as it loses its temper for the last time. */
function lidOff({ fight: f }: Scene): boolean {
  return f.phase === 2 && !(f.state === 'change' && ((f.time - f.since) * roundOf(f).bpm) / 60 < 4)
}

function boilerPose(scene: Scene): BoilerPose {
  const { fight: f, calm } = scene
  const { time, nod: b, spb } = cues(scene)
  const steaming = f.things.filter((t) => t.kind === 'steam')
  const brewing = f.state === 'fight' && steaming.some((t) => t.state === 'coming' && t.told)
  const { p, busy } = onDuty<BoilerPose>(scene, {
    fire: f.state === 'intro' && f.beat < 2 ? 0 : 0.35 + f.phase * 0.25,
    needle: 0.3 + f.phase * 0.28 + (calm ? 0 : Math.sin(held(time) * 13) * 0.05) + (brewing ? 0.16 : 0),
    bare: lidOff(scene),
    left: [-176, -72 + b * 7, 2.3, 'fist', 48],
    right: [176, -72 + b * 7, 0.84, 'fist', -48],
  })
  const pose = (more: BoilerPose) => Object.assign(p, more)
  if (f.state === 'intro' && f.beat < 4 && f.beat >= 2) p.shake = calm ? 0 : Math.sin(held(time, 24) * 40) * (1 + (f.beat - 2) * 2.4)
  if (busy) return p
  if (f.state === 'won') {
    const a = held(time - f.since)
    if (a < EMPTY) return pose({ eyes: 'shut', open: 0.7, fire: 0.4, needle: 1.1 - a, bare: true, sx: 1.16 - a * 0.1, sy: 1.06 - a * 0.1, shake: Math.sin(a * 70) * 9 * (1 - a * 0.6), left: [-190, -230, -2.2, 'open', 30], right: [190, -230, -0.9, 'open', -30] })
    const k = 0.2 * Math.exp(-(a - EMPTY) * 6) * Math.cos((a - EMPTY) * 14)
    return pose({ eyes: 'x', open: 0, angry: 0, fire: 0, needle: 0, bare: true, sy: 0.76 - k, sx: 1.06 + k * 0.5, lean: -0.05, left: [-164, 16, 1.9, 'open', 20], right: [164, 16, 1.2, 'open', -20] })
  }
  const next = steaming.filter((t) => t.state === 'coming' && t.told).sort((x, y) => x.land - y.land)[0]
  if (next && time - scene.boss.threwAt > 0.3) {
    // It holds its breath, and points at nothing, and hopes to look innocent.
    const k = clamp(1 - (next.land - time) / (spb * 2))
    pose({ sx: (p.sx ?? 1) + k * 0.07, open: 0, look: [next.lane - 1, 1], shake: calm ? 0 : Math.sin(time * 55) * k * 4 })
  }
  return knocked(scene, p)
}

function move(scene: Scene, dt: number): void {
  const { boss } = scene
  boss.air = 0
  settle(scene, dt)
}

/** Its flue, from the ceiling, and off to one side of its lid. */
function rope(c: Ctx, { boss }: Scene): void {
  const x = boss.x - 92
  const y = boss.y - 236
  const d = `M${x} ${y} Q${x - 34} ${y - 30} ${x - 34} ${y - 90} V-60`
  line(c, d, 48)
  line(c, d, 36, IRON)
  c.save()
  c.translate(-10, 0)
  line(c, d, 6, 'rgba(255,250,234,.4)')
  c.restore()
  for (let up = y - 110; up > -40; up -= 170) {
    const ring = new Path2D()
    ring.roundRect(x - 62, up - 11, 56, 22, 7)
    cel(c, ring, BRASS, BRASS2, { by: [5, 6], width: 5.5 })
  }
}

export const BOILER: Act = {
  shout: 'STAND BACK!',
  beaten: ['OUT OF', 'STEAM!'],
  name: 'the boiler',
  arrives: 'steam',
  heavy: false,
  dips: 'clank',
  face: 220,
  lifts: false,
  ends: { at: EMPTY, noise: 'steam', shake: 0 },
  move,
  glow,
  rope,
  origin: ({ boss }) => ({ x: boss.x, y: boss.y - 112 * SIZE }),
  path(t, from, to, u) {
    if (t.kind === 'small') return lob(from, to, u, 128, 0.6, held(u * 6, 1.6))
    return lob(from, to, u, 160, 0.34, Math.sin(u * TAU) * 0.2)
  },
  draw(c, scene) {
    const { boss, calm } = scene
    const pose = boilerPose(scene)
    boiler(c, calm ? { ...pose, shake: 0 } : pose)
    // Back to the room's own measure, for what is not a part of it.
    c.scale(1 / SIZE, 1 / SIZE)
    c.translate(-boss.x, -boss.y)
    inFront(c, scene, lidOff(scene) && scene.fight.state !== 'won')
  },
  portrait: (c) => boiler(c, { angry: 0.25, look: [0, 0.6], fire: 0.5 }),
  small,
  big,
  litter: (c, look) => (look === 3 ? letter(c, 'PSST', 0, -12, 26, { weight: 2.6, edge: 1, fill: CREAM, painted: true }) : small(c, look, 0)),
}
