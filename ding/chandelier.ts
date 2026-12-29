// Stage three's boss: a grand chandelier, who dances. She hangs from the
// ceiling on a chain and comes down on one spot after another, a beat apart.
import { BRASS, BRASS2, CREAM, CREAM2, INK, RED, RED2, TAU, WHITE, cel, eye, glove, hose, line, mouth, oval, smooth, wob, type Ctx, type Hand } from './ink'
import { cues, knocked, temper, type BossPose } from './poses'
import type { Thing } from './rules'
import { bellAt, clamp, ease, held, lob, mix, settle, type Act, type Scene } from './scene'

const PLUM = '#8a4a86'
const PLUM2 = '#57295a'
const ICE = '#e3f1ef'
const ICE2 = '#9cc3c6'

interface HangPose extends BossPose {
  /** How far her crystals trail behind her. */
  trail?: number
  /** Her candles are burning. */
  lit?: boolean
}

// ---- the chandelier ----

/** One cut drop, hung from x, y and swung by `turn`. */
function drop(c: Ctx, x: number, y: number, size: number, turn: number, key: number): void {
  c.save()
  c.translate(x, y)
  c.rotate(turn + wob(key, 0.05))
  c.scale(size, size)
  const p = new Path2D('M0 0 L5 9 Q15 24 0 40 Q-15 24 -5 9 Z')
  c.fillStyle = key % 3 ? WHITE : ICE
  c.fill(p)
  c.fillStyle = key % 3 ? CREAM2 : ICE2
  c.fill(new Path2D('M2 6 L5 9 Q15 24 0 40 Q6 24 2 6 Z'))
  line(c, p, 3.6 / size)
  c.restore()
}

function candle(c: Ctx, x: number, y: number, lit: boolean, key: number): void {
  cel(c, smooth([[x - 19, y - 5, 1], [x + 19, y - 5, 1], [x + 11, y + 9], [x, y + 13], [x - 11, y + 9]], key), BRASS, BRASS2, { by: [4, 4], width: 5 })
  const stick = new Path2D()
  stick.roundRect(x - 9, y - 38, 18, 35, 5)
  cel(c, stick, CREAM, CREAM2, { by: [5, 2], width: 4.5 })
  line(c, `M${x} ${y - 38} V${y - 44}`, 3)
  if (!lit) return
  const f = wob(key + 7, 3)
  const flame = smooth([[x, y - 42], [x - 10, y - 55], [x + f, y - 80, 1], [x + 10, y - 55]], key + 3, 1.6)
  cel(c, flame, BRASS, RED, { by: [2, 4], width: 4.5 })
}

/** Where she turns: the ring her chain is hooked through. */
const HOOK = -372

function chandelier(c: Ctx, p: HangPose): void {
  const { sx = 1, sy = 1, lean = 0, open = 0, look = [0, 0], eyes = 'open', angry = 0.3, awake = 1, phase = 0, shake = 0, turn = 0, trail = 0, lit = true } = p
  const { left = [-170, -160, 2, 'open', 30], right = [170, -160, 1.1, 'open', -30] } = p
  const up = awake > 0.3
  c.save()
  c.translate(shake, HOOK)
  c.rotate(lean)
  c.scale(sx, sy)
  c.translate(0, -HOOK)

  // The arms that hold her candles, the far pair behind her.
  for (const side of [-1, 1]) {
    const far = new Path2D(`M${side * 34} -262 Q${side * 62} -236 ${side * 84} -272`)
    line(c, far, 14)
    line(c, far, 6, BRASS)
    candle(c, side * 84, -276, lit, 800 + side)
  }

  // Three tiers of glass, the longest at the back.
  for (const [n, half, y, size] of [[4, 28, -78, 1.75], [6, 66, -106, 1.45], [9, 104, -134, 1.2]] as const) {
    for (let i = 0; i < n; i++) {
      const k = n > 1 ? (i / (n - 1)) * 2 - 1 : 0
      drop(c, k * half, y + (1 - k * k) * 9, size, -trail * (0.6 + size * 0.5) - k * 0.12, 820 + n * 10 + i)
    }
    const band = new Path2D()
    band.roundRect(-half - 12, y - 10, half * 2 + 24, 18, 9)
    cel(c, band, BRASS, BRASS2, { by: [5, 5], width: 5 })
  }

  for (const side of [-1, 1]) {
    const near = new Path2D(`M${side * 60} -168 Q${side * 104} -128 ${side * 136} -186`)
    line(c, near, 16)
    line(c, near, 7, BRASS)
    candle(c, side * 136, -190, lit, 810 + side)
  }

  if (up) {
    hose(c, -66, -204, left[0], left[1], left[4], 15)
    hose(c, 66, -204, right[0], right[1], right[4], 15)
  }
  const body = smooth([[-62, -146, 1], [-84, -196], [-70, -262], [-34, -298, 1], [34, -298, 1], [70, -262], [84, -196], [62, -146, 1], [0, -138]], 850)
  cel(c, body, PLUM, PLUM2, {
    by: [18, 11],
    inside: () => {
      if (phase === 2) {
        const g = c.createLinearGradient(0, -300, 0, -170)
        g.addColorStop(0, 'rgba(207,42,55,.95)')
        g.addColorStop(1, 'rgba(207,42,55,0)')
        c.fillStyle = g
        c.fillRect(-90, -302, 180, 160)
      }
      if (up) {
        c.fillStyle = 'rgba(207,42,55,.5)'
        c.beginPath()
        c.ellipse(-56, -186, 13, 9, 0, 0, TAU)
        c.ellipse(56, -186, 13, 9, 0, 0, TAU)
        c.fill()
      }
    },
  })
  line(c, 'M-66 -224 Q-60 -258 -40 -276', 6.5, 'rgba(255,250,234,.75)')

  // Her crown, and the ring on it.
  c.save()
  if (phase >= 1) {
    c.translate(6, -298)
    c.rotate(0.14)
    c.translate(0, 298)
  }
  const crown = smooth([[-40, -294, 1], [-50, -340, 1], [-25, -318, 1], [0, -352, 1], [25, -318, 1], [50, -340, 1], [40, -294, 1], [0, -288]], 860)
  cel(c, crown, BRASS, BRASS2, { by: [7, 6] })
  for (const [x, y] of [[-50, -342], [0, -354], [50, -342]]) cel(c, oval(x, y, 7, 7, 865 + x), RED, RED2, { by: [2, 2], width: 4 })
  c.restore()
  line(c, `M0 -356 V${HOOK + 12}`, 9)
  line(c, oval(0, HOOK, 12, 12, 868), 12)
  line(c, oval(0, HOOK, 12, 12, 868), 5, BRASS)

  if (up) {
    const down = eyes === 'open' ? 0.24 + angry * 0.24 : 0
    const skin = phase === 2 ? '#a34a68' : PLUM
    const white = phase === 2 ? '#ffe79a' : WHITE
    for (const side of [-1, 1]) {
      eye(c, side * 30, -228, 25, 35, { look, how: eyes, lid: down, slant: -side * (0.1 + angry * 0.42), skin, white, key: 870 + side, turn: side * turn })
      // Lashes, because she would not be seen without them.
      if (eyes === 'open') for (const [x, y] of [[50, -252], [57, -240], [60, -226]]) line(c, `M${side * x} ${y} L${side * (x + 13)} ${y - 9}`, 4.5)
      line(c, `M${side * 58} ${-272 - angry * 3} Q${side * 34} -284 ${side * 10} ${-272 + angry * 17}`, 9)
    }
    if (open > 0.3) mouth(c, 0, -174, 'shout', 1 + open * 0.55)
    else if (angry > 0.8) mouth(c, 0, -172, 'grit', 1.2)
    else {
      const lips = smooth([[-24, -178], [-10, -186], [0, -181], [10, -186], [24, -178], [10, -164], [-10, -164]], 880, 0.6)
      cel(c, lips, RED, RED2, { by: [2, 5], width: 4.5 })
      line(c, 'M-20 -177 Q0 -168 20 -177', 3.4)
    }
    c.fillStyle = INK
    c.beginPath()
    c.arc(38, -176, 3.4, 0, TAU)
    c.fill()
    for (const [hand, side] of [[left, -1], [right, 1]] as const) opera(c, hand, side)
  }
  c.restore()
}

/** Gloves to the elbow. */
function opera(c: Ctx, [x, y, turn, shape]: Hand, side: number): void {
  const dx = side * 66 - x
  const dy = -204 - y
  const k = 46 / (Math.hypot(dx, dy) || 1)
  const p = new Path2D()
  p.moveTo(x, y)
  p.lineTo(x + dx * k, y + dy * k)
  line(c, p, 21)
  line(c, p, 12, CREAM)
  glove(c, x, y, turn, shape, 1.08, side)
}

// ---- what she throws ----

function small(c: Ctx, look: number, spin = 0): void {
  c.save()
  c.rotate(spin)
  if (look === 0) {
    // One of her own crystals.
    const p = smooth([[0, -44, 1], [15, -22, 1], [32, 8], [18, 34], [0, 42], [-18, 34], [-32, 8], [-15, -22, 1]], 900)
    cel(c, p, ICE, ICE2, { by: [9, 7] })
    line(c, 'M-15 -20 L0 8 L15 -20 M0 8 V38 M-29 10 L0 8 L29 10', 3, 'rgba(29,27,26,.5)')
    line(c, 'M-17 4 Q-18 18 -10 26', 5.5, WHITE)
  } else if (look === 1) {
    // A stub of candle, still burning.
    cel(c, smooth([[-26, -14, 1], [-26, 34, 1], [0, 38], [26, 34, 1], [26, -14, 1], [0, -20]], 910), CREAM, CREAM2, {
      by: [8, 6],
      inside: () => {
        c.fillStyle = WHITE
        c.fill(new Path2D('M-30 -24 H30 V-6 Q22 10 16 -4 Q8 -10 4 4 Q-2 18 -8 0 Q-16 -10 -20 -2 Q-26 8 -30 -6 Z'))
      },
    })
    cel(c, smooth([[0, -14], [-12, -26], [wob(912, 3), -52, 1], [12, -26]], 914, 1.4), BRASS, RED, { by: [2, 5], width: 5 })
  } else {
    // A bead as big as a fist.
    cel(c, oval(0, 0, 36, 35, 920), PLUM, PLUM2, {
      by: [8, 8],
      inside: () => {
        line(c, 'M-40 -8 Q0 14 40 -8', 9, BRASS)
        line(c, 'M-40 6 Q0 28 40 6', 3, 'rgba(255,250,234,.5)')
      },
    })
    line(c, 'M-20 -16 Q-13 -25 -3 -26', 6, WHITE)
    line(c, oval(0, -38, 8, 7, 922), 5)
  }
  c.restore()
}

/** A square of the ceiling, plaster rose and all, that she has pulled loose. */
function big(c: Ctx, look: number, spin = 0): void {
  c.save()
  c.rotate(spin)
  const [color, shade] = [['#e2cf9f', '#a88f5f'], ['#8fb0a6', '#5a7a72'], ['#c98d86', '#8b5450']][look]
  const slab = smooth([[-114, 70, 1], [-118, -46, 1], [-84, -74, 1], [-58, -58, 1], [-22, -86, 1], [12, -62, 1], [48, -80, 1], [78, -60, 1], [116, -72, 1], [114, 70, 1]], 930 + look)
  for (const x of [-64, 26]) line(c, `M${x} -66 q8 -18 -3 -32`, 6)
  cel(c, slab, color, shade, {
    by: [15, 13],
    inside: () => {
      line(c, 'M-98 54 V-50 M98 54 V-50 M-98 54 H98', 4, 'rgba(29,27,26,.4)')
      for (const x of [-98, 98]) {
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * TAU + look
          line(c, `M${x} 48 l${Math.cos(a) * 24} ${Math.sin(a) * 24}`, 6, 'rgba(255,250,234,.6)')
        }
      }
      line(c, 'M-120 -4 L-92 8 L-86 32 M118 -28 L92 -18', 3.4)
    },
  })
  eye(c, -30, -8, 21, 26, { look: [0, 0.7], lid: 0.42, slant: 0.5, skin: color, key: 71 })
  eye(c, 30, -8, 21, 26, { look: [0, 0.7], lid: 0.42, slant: -0.5, skin: color, key: 72 })
  mouth(c, 0, 42, 'grit', 1.7)
  c.restore()
}

// ---- how she goes about it ----

/** Every dip of the sweep she is on, or about to begin, in order. */
export function dips({ fight }: Scene): Thing[] {
  const all = fight.things.filter((t) => t.kind === 'sweep').sort((a, b) => a.land - b.land)
  const spb = 60 / fight.stage.phases[fight.phase].bpm
  // Only the series that is on now: the next pattern's may be dealt already.
  const end = all.findIndex((t, i) => i > 0 && t.land - all[i - 1].land > spb * 1.5)
  const series = end < 0 ? all : all.slice(0, end)
  if (end > 0 && fight.time > series[series.length - 1].land + spb * 1.2) return all.slice(end)
  return series
}

/** She hangs this far off the floor, and rises this far between two dips. */
const HANGS = 74
const LIFTS = 205

function move(scene: Scene, dt: number): void {
  const { view, fight, boss, calm } = scene
  const { spots, bossY, bellY } = view
  const { time, beat } = fight
  const spb = 60 / fight.stage.phases[fight.phase].bpm
  const was = boss.x
  let x = calm || fight.state !== 'fight' ? 0 : Math.sin((beat / 6) * TAU) * 34
  let ground = bossY
  let air = HANGS + (calm ? 0 : Math.sin((beat / 3) * TAU) * 7)
  let quick = 9
  const on = fight.state === 'fight' ? dips(scene) : []
  if (on.length) {
    const i = on.findIndex((t) => t.land > time)
    const next = on[i]
    const before = i > 0 ? on[i - 1] : null
    if (next && before) {
      // From one spot to the next, up and over the bell on its way under.
      const u = clamp((time - before.land) / (next.land - before.land))
      x = mix(spots[before.lane], spots[next.lane], ease(u))
      ground = bellY - 4
      air = LIFTS * Math.sin(u * Math.PI) ** 2 * (Math.abs(next.lane - before.lane) > 1 ? 1.25 : 1)
      quick = 34
    } else if (next) {
      const left = (next.land - time) / spb
      if (left < 1) {
        const u = 1 - left
        x = mix(spots[next.lane] * 0.8, spots[next.lane], ease(u))
        ground = mix(mix(bossY, bellY, 0.4), bellY - 4, ease(u))
        air = 250 * (1 - u * u)
        quick = 34
      } else if (left < 2.6) {
        // Drawn back and held high, over the end she will begin from.
        x = spots[next.lane] * 0.8
        ground = mix(bossY, bellY, 0.4)
        air = 250
        quick = 6
      }
    } else {
      const end = on[on.length - 1]
      const u = clamp((time - end.land) / spb)
      x = mix(spots[end.lane], 0, ease(u))
      ground = mix(bellY - 4, bossY, ease(u))
      air = mix(0, HANGS, u) + Math.sin(u * Math.PI) * 170
      quick = 34
    }
  }
  if (fight.state === 'intro') {
    // Let down on her chain, and brought up short.
    const u = clamp(fight.beat / 2)
    boss.x = 0
    boss.ground = bossY
    boss.air = HANGS + (1 - u) ** 2 * (bossY + 40)
    boss.swing = 0
    return
  }
  if (fight.state === 'won') {
    const a = time - fight.since
    if (a > PARTS) {
      boss.air = Math.max(0, HANGS - 2400 * (a - PARTS) ** 2)
      boss.swing *= Math.exp(-dt * 12)
      return
    }
  }
  const k = 1 - Math.exp(-dt * quick)
  if (on.length) {
    boss.x += (x - boss.x) * k
    boss.ground += (ground - boss.ground) * k
  } else {
    settle(scene, dt)
    boss.x += x * (1 - Math.exp(-dt * 9))
  }
  boss.air += (air - boss.air) * k
  if (dt > 0) boss.swing += (clamp((boss.x - was) / dt / 2600, -0.34, 0.34) - boss.swing) * (1 - Math.exp(-dt * 11))
}

function hangPose(scene: Scene): HangPose {
  const { fight: f, boss, calm } = scene
  const { time, spb, nod: b, next, due, age, toward } = cues(scene)
  const bx = bellAt(scene).x
  const swing = calm ? boss.swing * 0.5 : boss.swing
  const p: HangPose = {
    phase: f.phase,
    angry: [0.1, 0.5, 1][f.phase],
    look: [clamp((bx - boss.x) / 260, -1, 1), 0.7],
    sx: 1 - b * 0.015,
    sy: 1 + b * 0.02,
    lean: swing,
    trail: swing * 1.4,
    // One hand out and one up, as if there were someone to dance with.
    left: [-168, -150 + b * 9, 2.75, 'open', 34],
    right: [158, -290 + b * 9, -1.1, 'open', -34],
  }
  const pose = (more: HangPose) => Object.assign(p, more)
  if (f.state === 'intro' && f.beat < 4) {
    const a = held(time - boss.landedAt)
    const k = boss.thudded ? 0.1 * Math.exp(-a * 5) * Math.cos(a * 17) : 0
    return pose({ awake: 0, lit: false, sy: 1 + k, sx: 1 - k * 0.5, trail: calm ? 0 : Math.sin(a * 11) * 0.22 * Math.exp(-a * 2), shake: f.beat > 3.3 ? Math.sin(f.beat * 40) * 3 : 0 })
  }
  if (f.state === 'intro' && f.beat < 5.5) {
    const a = held(((f.beat - 4) * 60) / f.stage.phases[0].bpm)
    const k = 0.16 * Math.exp(-a * 6) * Math.cos(a * 15)
    return pose({ sy: 1 + k, sx: 1 - k * 0.6, open: clamp(1 - a * 0.5), look: [0, 0], left: [-178, -270, -2.5, 'open', 30], right: [178, -270, -0.64, 'open', -30] })
  }
  if (f.state === 'won') {
    const a = held(time - f.since)
    const down = a > PARTS + 0.18
    const k = down ? Math.exp(-(a - PARTS - 0.18) * 7) : 0
    return pose({
      eyes: down ? 'x' : 'open', lit: a < 0.25, look: [0, -1], open: down ? 0 : 0.8, angry: 0, lean: down ? 0.07 : Math.sin(a * 22) * 0.06, shake: Math.sin(a * 60) * 7 * (down ? k : 1),
      sy: down ? 0.9 - 0.3 * k : 1.05, sx: down ? 1.06 + 0.2 * k : 0.97, trail: Math.sin(a * 24) * 0.3 * (down ? k : 1),
      left: down ? [-150, -96, 2.2, 'open', 40] : [-150, -350, -1.9, 'open', 30], right: down ? [150, -96, 0.9, 'open', -40] : [150, -350, -1.2, 'open', -30],
    })
  }
  const mood = temper(scene)
  if (mood) {
    // The others stand, so their hands are nearer the floor than hers are.
    const lift = ([x, y, ...rest]: Hand): Hand => [x * 0.92, y - 90, ...rest]
    return pose({ ...mood, left: lift(mood.left ?? p.left!), right: lift(mood.right ?? p.right!), sy: 1 + ((mood.sy ?? 1) - 1) * 0.4, sx: 1 + ((mood.sx ?? 1) - 1) * 0.6, trail: calm ? 0 : Math.sin(held(time) * 15) * 0.16 })
  }

  const on = dips(scene)
  const to = on.find((t) => t.land > time)
  const dipped = [...on].reverse().find((t) => t.land <= time)
  const since = dipped ? held(time - dipped.land) : 9
  if (to && (dipped || to.land - time < spb)) {
    const way = Math.sign((dipped ? to.lane - dipped.lane : 1 - to.lane) || 1)
    const k = Math.exp(-since * 9)
    return knocked(scene, pose({
      open: 0.7, angry: Math.max(0.5, p.angry ?? 0), look: [way, 0.6], sy: 1 - 0.1 * k, sx: 1 + 0.12 * k,
      left: [-176, -250 - way * 60, -2.6 - way * 0.3, 'open', 26], right: [176, -250 + way * 60, -0.54 - way * 0.3, 'open', -26],
    }))
  }
  if (since < 0.3) {
    const k = Math.exp(-since * 8)
    pose({ open: 0.4, sy: 1 - 0.1 * k, sx: 1 + 0.12 * k, left: [-180, -220, -2.8, 'open', 26], right: [180, -220, -0.34, 'open', -26] })
  } else if (to && to.land - time < spb * 2.6) {
    const k = ease(clamp((spb * 2.6 - (to.land - time)) / spb))
    const way = to.lane - 1
    pose({ look: [-way * 0.6, 0.9], angry: Math.max(0.6, p.angry ?? 0), lean: swing + way * 0.12 * k, left: [-160, -230 - k * 70, -2.2, 'open', 30], right: [160, -230 - k * 70, -0.94, 'open', -30] })
  } else if (next && next.kind === 'big' && due < spb * 1.3) {
    // Reaching up for a bit of the ceiling, and then pulling.
    const k = ease(clamp(1 - due / (spb * 1.3)) ** 0.6)
    const pull = due < spb * 0.3 ? 46 : 0
    pose({ look: [toward(next), -0.9], sy: 1 + k * 0.05, left: [-112, mix(-200, -392, k) + pull, -1.5, 'open', 40], right: [112, mix(-200, -392, k) + pull, -1.64, 'open', -40] })
  } else if (next && next.kind === 'small' && due < spb) {
    const k = ease(clamp(1 - held(due, 16) / spb))
    const way = toward(next) || 1
    pose({ look: [toward(next), 0.8], lean: swing - way * k * 0.1, trail: way * k * 0.3, [way > 0 ? 'right' : 'left']: [way * (150 - k * 60), -110 + k * 10, way > 0 ? 2.2 : 0.94, 'fist', -way * 50] })
  } else if (boss.threw && age < 0.45 && boss.threw.kind !== 'sweep') {
    const k = Math.exp(-age * 6)
    const way = toward(boss.threw) || 1
    if (boss.threw.kind === 'big') pose({ open: clamp(0.8 - age), left: [-170, -150, 2.4, 'fist', 30], right: [170, -150, 0.7, 'fist', -30], sy: 1 - 0.08 * k })
    else pose({ open: clamp(0.8 - age * 1.5), lean: swing + way * 0.12 * k, trail: -way * 0.4 * k, [way > 0 ? 'right' : 'left']: [way * 186, -150, way > 0 ? 0.2 : 2.94, 'open', -way * 20] })
  }
  return knocked(scene, p)
}

/** When the chain of a beaten chandelier parts. */
const PARTS = 0.5
const SIZE = 0.95

/** Her chain, link by link from the ceiling's middle to her ring. */
function rope(c: Ctx, scene: Scene): void {
  const { fight, boss, view, calm } = scene
  const a = fight.time - fight.since
  if (fight.state === 'won') {
    // Lights out: the whole room dims with her.
    c.fillStyle = `rgba(18,14,30,${0.5 * clamp(a * 5)})`
    c.fillRect(-view.half - 60, -60, view.half * 2 + 120, view.bottom + 120)
  }
  const parted = fight.state === 'won' && a > PARTS
  const x0 = 0
  const y0 = -70
  const x1 = parted ? (calm ? 0 : Math.sin(fight.time * 9) * 30) : boss.x
  const y1 = parted ? view.bossY - 520 : boss.y + HOOK * SIZE
  const long = Math.hypot(x1 - x0, y1 - y0)
  const n = Math.max(2, Math.round(long / 27))
  const turn = Math.atan2(y1 - y0, x1 - x0)
  // It has worked loose by the last round, and it rattles.
  const loose = fight.phase === 2 && !calm ? 5 : 0
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n
    const off = loose ? Math.sin(u * 9 + fight.time * 21) * loose * Math.sin(u * Math.PI) : 0
    c.save()
    c.translate(mix(x0, x1, u) + off, mix(y0, y1, u))
    c.rotate(turn)
    const flat = i % 2 ? 4 : 9
    const link = new Path2D()
    link.ellipse(0, 0, 17, flat, 0, 0, TAU)
    line(c, link, 9)
    line(c, link, 3.6, BRASS)
    c.restore()
  }
}

export const CHANDELIER: Act = {
  shout: 'SHALL WE?',
  beaten: ['LIGHTS', 'OUT!'],
  name: 'the chandelier',
  arrives: 'chime',
  heavy: false,
  face: 210,
  lifts: false,
  ends: { at: PARTS + 0.18, noise: 'thud', shake: 24 },
  move,
  rope,
  // Glass comes off her skirt, and a tile down from the ceiling over its spot.
  origin: ({ boss, view }, t) => (t.kind === 'big' ? { x: view.spots[Math.max(0, t.lane)], y: -120 } : { x: boss.x, y: boss.y - 96 }),
  path(t, from, to, u) {
    if (t.kind === 'small') return lob(from, to, u, 150, 0.7, held(u * 6, 1.6))
    // It hangs by a corner for a moment, and then it does not.
    const v = clamp((u - 0.18) / 0.82)
    return { x: to.x, y: mix(from.y + 90 * ease(clamp(u / 0.18)), to.y, v * v), size: 1, spin: (1 - v) * 0.22 * (t.id % 2 ? 1 : -1), u }
  },
  draw(c, scene) {
    const pose = hangPose(scene)
    chandelier(c, scene.calm ? { ...pose, shake: 0 } : pose)
  },
  portrait: (c) => chandelier(c, { angry: 0.15, look: [0, 0.6], left: [-168, -150, 2.75, 'open', 34], right: [158, -290, -1.1, 'open', -34] }),
  small,
  big,
  litter: (c, look) => small(c, look === 3 ? 2 : 0, 0),
}
