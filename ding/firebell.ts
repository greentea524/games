// Stage eight's boss: the fire bell. It is a bell as well, and a far louder one,
// and in thirty years nobody has once put out a finger to it. It clangs a rhythm
// and then throws in the same one, to see who is listening.
import { BLUE, BLUE2, BRASS, BRASS2, CREAM, INK, RED, RED2, TAU, WHITE, cel, eye, glove, hose, line, mouth, oval, scowl, shoe, smooth, wob, type Ctx } from './ink'
import { letter } from './lettering'
import { LIFT } from './lift'
import { beatsIn, cues, knocked, onDuty, type BossPose } from './poses'
import { bellAt, clamp, ease, held, lob, mix, settle, type Act, type Scene } from './scene'

const GONG = '#d8323a'
const GONG2 = '#8f1b2a'

interface GongPose extends BossPose {
  /** How long since it last struck itself, in seconds. */
  struck?: number
  /** On its rim, with its feet and hands in, and how far round it has gone. */
  roll?: number
  /** Laid flat, from 0 to 1. */
  flat?: number
}

// ---- the fire bell ----

const R = 126
/** How high the middle of it is, over its feet. */
const MID = -218

function gong(c: Ctx, p: GongPose): void {
  const { sx = 1, sy = 1, lean = 0, open = 0, look = [0, 0], eyes = 'open', angry = 0.3, awake = 1, phase = 0, shake = 0, turn = 0, struck = 9, roll, flat = 0 } = p
  const { left = [-172, 20, 2.3, 'fist', 40], right = [176, -40, -0.7, 'fist', -40], footL = [-44, 0, 0], footR = [44, 0, 0] } = p
  const up = awake > 0.3
  const ball = roll !== undefined || flat > 0
  const mid = ball ? -R * mix(sy, 0.2, flat) : MID
  if (up && !ball) {
    hose(c, -40, mid + 100, footL[0], footL[1] - 14, 8, 15)
    hose(c, 40, mid + 100, footR[0], footR[1] - 14, -8, 15)
    shoe(c, footL[0], footL[1], footL[2], -1.2, BLUE, BLUE2)
    shoe(c, footR[0], footR[1], footR[2], 1.2, BLUE, BLUE2)
  }
  c.save()
  c.translate(shake, mid)
  c.rotate(lean)
  c.scale(sx * (1 + flat * 0.1), sy * mix(1, 0.24, flat))
  const hum = struck < 0.5 ? Math.exp(-struck * 7) : 0
  if (up && roll === undefined) {
    hose(c, -92, 24, left[0], left[1], left[4], 16)
    hose(c, 92, 24, right[0], right[1], right[4], 16)
  }
  c.save()
  c.rotate(roll ?? 0)
  const rim = oval(0, 0, R + hum * 5, R - hum * 5, 1800)
  cel(c, rim, GONG, GONG2, {
    by: [19, 17],
    inside: () => {
      if (phase < 2) return
      const g = c.createRadialGradient(0, -30, 20, 0, 0, R)
      g.addColorStop(0, 'rgba(255,170,60,.55)')
      g.addColorStop(1, 'rgba(255,170,60,0)')
      c.fillStyle = g
      c.fillRect(-R, -R, R * 2, R * 2)
    },
  })
  line(c, oval(0, 0, R - 17, R - 17, 1804), 4.5, 'rgba(29,27,26,.6)')
  line(c, 'M-92 -46 Q-74 -80 -42 -96', 8, 'rgba(255,250,234,.8)')
  line(c, 'M-101 -22 V-20', 8, 'rgba(255,250,234,.8)')
  if (up) {
    const lid = eyes === 'open' ? 0.08 + angry * 0.28 : 0
    const white = phase === 2 ? '#ffe79a' : WHITE
    eye(c, -44, -34, 30, 38, { look, how: eyes, lid, slant: 0.06 + angry * 0.42, skin: GONG, white, key: 47, turn })
    eye(c, 44, -34, 30, 38, { look, how: eyes, lid, slant: -0.06 - angry * 0.42, skin: GONG, white, key: 48, turn: -turn })
    if (open > 0.25) mouth(c, 0, 56 + open * 6, 'shout', 1.25 + open * 0.7)
    else mouth(c, 0, 58, angry > 0.8 ? 'grit' : angry > 0.4 ? 'sad' : 'smile', 1.5)
  } else for (const [x, y] of [[-46, 0], [46, 0]]) line(c, `M${x} ${y} v.5`, 14)
  // The nut that holds it together, and its nose.
  cel(c, oval(0, 10, 21, 18, 1808), BRASS, BRASS2, { by: [5, 5], width: 5.5 })
  line(c, 'M-10 4 Q-6 -2 0 -3', 4, WHITE)
  c.restore()
  if (hum > 0.05) {
    // It can be seen to ring, by whoever has the sound off.
    for (const [i, side] of [-1, 1, -1, 1].entries()) {
      const r = R + 26 + (i > 1 ? 28 : 0) + struck * 120
      const arc = new Path2D()
      const a = side > 0 ? 0 : Math.PI
      arc.arc(0, 0, r, a - 0.42 - 0.5 * side, a + 0.42 - 0.5 * side)
      c.globalAlpha = clamp(hum * 2)
      line(c, arc, 12 - i)
      line(c, arc, 5, CREAM)
      c.globalAlpha = 1
    }
  }
  if (up && roll === undefined) {
    glove(c, left[0], left[1], left[2], left[3], 1.14, -1)
    // Its hammer, which has never been out of its hand.
    c.save()
    c.translate(right[0], right[1])
    c.rotate(right[2])
    line(c, 'M8 0 H70', 15)
    line(c, 'M8 0 H70', 6, '#b9ad92')
    cel(c, oval(80, 0, 21, 21, 1812), BRASS, BRASS2, { by: [5, 5], width: 6 })
    line(c, 'M70 -8 Q74 -13 80 -13', 4, WHITE)
    c.restore()
    glove(c, right[0], right[1], right[2], right[3], 1.14, 1)
  }
  c.restore()
}

// ---- what it knocks at you ----

function small(c: Ctx, look: number, spin = 0): void {
  c.save()
  c.rotate(spin)
  if (look === 0) {
    // A bucket of sand.
    line(c, 'M-32 -22 Q0 -66 32 -22', 6)
    cel(c, oval(0, -22, 32, 11, 1900), '#e3bf7c', '#b08a4a', { by: [3, 4], width: 5 })
    cel(c, smooth([[-37, -22, 1], [0, -13], [37, -22, 1], [26, 34, 1], [0, 39], [-26, 34, 1]], 1904), RED, RED2, { by: [7, 6] })
    letter(c, 'FIRE', 0, 0, 16, { weight: 2.5, fill: CREAM, painted: true })
  } else if (look === 1) {
    // The brigade's helmet.
    cel(c, smooth([[-46, 22, 1], [-32, 4], [32, 4], [46, 22, 1], [0, 32]], 1910), BRASS, BRASS2, { by: [5, 5] })
    cel(c, smooth([[-33, 12, 1], [-31, -14], [0, -34], [31, -14], [33, 12, 1], [0, 18]], 1914), BRASS, BRASS2, { by: [7, 6] })
    cel(c, smooth([[-7, -28, 1], [0, -44], [7, -28, 1], [6, 4, 1], [-6, 4, 1]], 1918), RED, RED2, { by: [2, 4], width: 5 })
    line(c, 'M-22 -8 Q-20 -18 -13 -23', 4.5, WHITE)
  } else {
    // The end of a hose, and no hose.
    cel(c, smooth([[-42, -15, 1], [-10, -17, 1], [40, -8, 1], [40, 8, 1], [-10, 17, 1], [-42, 15, 1]], 1920), BRASS, BRASS2, { by: [5, 7] })
    const grip = new Path2D()
    grip.roundRect(-40, -20, 26, 40, 7)
    cel(c, grip, RED, RED2, { by: [4, 6], width: 5.5 })
    line(c, 'M36 -13 V13', 9)
    line(c, 'M0 -7 H22', 4.5, WHITE)
  }
  c.restore()
}

function big(c: Ctx, look: number, spin = 0): void {
  c.save()
  c.rotate(spin)
  if (look === 0) {
    // A hydrant, up by the roots.
    const skin = '#e0b040'
    for (const side of [-1, 1]) cel(c, smooth([[side * 60, -22, 1], [side * 116, -26, 1], [side * 118, 24, 1], [side * 60, 22, 1]], 1930 + side), BRASS, BRASS2, { by: [6, 7] })
    cel(c, oval(0, -104, 16, 13, 1934), RED, RED2, { by: [4, 4], width: 5.5 })
    cel(c, smooth([[-78, -56, 1], [-52, -92], [0, -104], [52, -92], [78, -56, 1]], 1936), RED, RED2, { by: [11, 9] })
    cel(c, smooth([[-76, -58, 1], [76, -58, 1], [80, 60, 1], [-80, 60, 1]], 1940), skin, '#a87718', { by: [15, 10] })
    const foot = new Path2D()
    foot.roundRect(-102, 54, 204, 28, 9)
    cel(c, foot, RED, RED2, { by: [7, 8] })
    scowl(c, -18, skin, 121)
    mouth(c, 0, 32, 'grit', 1.6)
  } else if (look === 1) {
    // Fifty yards of hose, on its reel.
    const skin = '#dcc79a'
    cel(c, oval(0, -4, 112, 90, 1950), skin, '#a68c56', {
      by: [15, 14],
      inside: () => {
        for (const k of [0.92, 0.8]) line(c, oval(0, -4, 112 * k, 90 * k, 1952 + k * 10), 3.4, 'rgba(29,27,26,.5)')
      },
    })
    const hub = oval(0, -4, 78, 62, 1956)
    cel(c, hub, RED, RED2, { by: [10, 10] })
    line(c, 'M100 40 Q122 58 112 80', 17)
    line(c, 'M100 40 Q122 58 112 80', 8, skin)
    scowl(c, -20, RED, 123)
    mouth(c, 0, 30, 'grit', 1.4)
  } else {
    // An extinguisher, that wants putting out.
    const skin = '#c22f3a'
    line(c, 'M40 -78 Q124 -86 112 6', 17)
    line(c, 'M40 -78 Q124 -86 112 6', 7, '#8c8f98')
    cel(c, smooth([[96, 2, 1], [128, 2, 1], [124, 44, 1], [100, 44, 1]], 1960), BRASS, BRASS2, { by: [5, 6], width: 5.5 })
    cel(c, smooth([[-26, -104, 1], [40, -100, 1], [32, -72, 1], [-26, -72, 1]], 1964), BRASS, BRASS2, { by: [6, 6] })
    cel(c, smooth([[-82, 80, 1], [-88, -30], [-58, -72], [0, -82], [58, -72], [88, -30], [82, 80, 1]], 1968), skin, '#7f1724', { by: [16, 12] })
    line(c, 'M-86 64 H84', 16)
    line(c, 'M-84 64 H82', 7, BRASS)
    line(c, 'M-70 -34 Q-66 -52 -50 -60', 6, 'rgba(255,250,234,.7)')
    scowl(c, -18, skin, 125)
    mouth(c, 0, 32, 'grit', 1.6)
  }
  c.restore()
}

// ---- how it goes about it ----

/** How high up the wall it is hung, until it shakes itself down. */
const HUNG = 84
/** How much of its run is over when it has stopped winding itself up. */
const WINDS = 0.3
const DROPS = 0.5

/** How much of it is still on the wall: all of it, until the last round. */
function onWall({ fight: f }: Scene): number {
  if (f.phase < 2) return 1
  return f.state === 'change' ? 1 - clamp((beatsIn(f) - 3.7) * 2.6) ** 2 : 0
}

function gongPose(scene: Scene): GongPose {
  const { fight: f, boss, calm } = scene
  const { time, nod: b } = cues(scene)
  const wall = onWall(scene)
  const kick = calm ? 0 : Math.sin(held(f.beat, 6) * Math.PI) * 12
  const { p, busy } = onDuty<GongPose>(scene, {
    left: [-160, 62 + b * 6, 2.1, 'fist', 44],
    right: [164, 6 + b * 6, -0.9, 'fist', -44],
    // Its feet do not reach the floor from up there, and it has never liked that.
    footL: wall > 0.5 ? [-40 - kick * 0.6, 4 - Math.max(0, kick), kick * 0.02] : [-44, 0, 0],
    footR: wall > 0.5 ? [40 - kick * 0.6, 4 + Math.min(0, kick), kick * 0.02] : [44, 0, 0],
  })
  const pose = (more: GongPose) => Object.assign(p, more)
  // The others are held by the hip and this is held by the middle, so its hands are lower.
  const lower = () => {
    for (const side of ['left', 'right'] as const) {
      const hand = p[side]
      if (hand) p[side] = [hand[0], hand[1] + 134, hand[2], hand[3], hand[4]]
    }
  }
  if (busy) {
    if (p.left && p.left[1] < -20) lower()
    if (f.state === 'intro' && f.beat >= 4) p.struck = held(((f.beat - 4) * 60) / f.stage.phases[0].bpm) % 0.2
    return p
  }
  if (f.state === 'won') {
    const a = held(time - f.since)
    if (a < DROPS) return pose({ eyes: 'x', open: 0.8, struck: a % 0.12, shake: Math.sin(a * 70) * 12, left: [-184, -110, -2.4, 'open', 30], right: [184, -110, -0.7, 'open', -30] })
    // Round and round on its rim, as a dropped lid goes, and flat.
    const u = clamp((a - DROPS) / 1.1)
    return pose({ eyes: 'x', angry: 0, flat: 0.55 + 0.45 * u + Math.sin(a * 30) * 0.12 * (1 - u), lean: Math.sin(a * 22) * 0.2 * (1 - u), left: [-170, 40, 2.6, 'open', 20], right: [170, 40, 0.5, 'open', -20] })
  }
  const slam = f.slam
  if (slam && time < slam.land) {
    const u = clamp((time - slam.thrown) / (slam.land - slam.thrown))
    const way = slam.lane === 0 ? -1 : 1
    return pose({ angry: 1, open: 0.8, look: [0, 0.6], roll: way * (u < WINDS ? -u * 5 : ((u - WINDS) / (1 - WINDS)) ** 1.5 * TAU * 2 - WINDS * 5 * (1 - (u - WINDS) / (1 - WINDS))) })
  }
  if (slam && time > slam.leave) return pose({ sy: 1.08, sx: 0.95, left: [-160, 60, 2, 'open', 22], right: [160, 60, 1.1, 'open', -22] })
  // The last thing it did with its hammer: a clang, or a knock at something.
  const clangs = f.things.filter((t) => t.said).map((t) => time - (t.called ?? 0))
  const since = held(Math.min(9, ...clangs), 16)
  p.struck = since
  if (since < 0.34) {
    const k = Math.exp(-since * 9)
    const loud = f.things.some((t) => t.said && t.kind === 'big' && time - (t.called ?? 0) < 0.34)
    pose({ sx: 1 + 0.08 * k, sy: 1 - 0.06 * k, shake: Math.sin(since * 80) * (loud ? 11 : 6) * k, open: loud ? 0.55 * k : 0.1, right: since < 0.09 ? [142, -66, 3.5, 'fist', -30] : [184, -92, -1.3, 'fist', -34] })
  } else if (f.slam && time - f.slam.land < 0.5) {
    const a = held(time - f.slam.land)
    pose({ eyes: 'dizzy', turn: a * 14, sy: 1 - 0.3 * Math.exp(-a * 7) * Math.cos(a * 17), lean: Math.sin(a * 16) * 0.16, left: [-176, 30, 2.6, 'open', 30], right: [176, 30, 0.4, 'open', -30] })
  } else if (time - boss.threwAt < 0.3) {
    const k = Math.exp(-held(time - boss.threwAt) * 7)
    const way = boss.threw ? boss.threw.lane - 1 : 0
    pose({ lean: way * 0.14 * k, left: [-170, 30, 2.6, 'open', 30], right: [150 + way * 20, 46 + k * 34, 0.9, 'fist', -30] })
  } else {
    // Its arms are where they are at rest, whatever it is about to throw.
    p.left = [-160, 62 + b * 6, 2.1, 'fist', 44]
    p.right = [164, 6 + b * 6, -0.9, 'fist', -44]
  }
  p.look = [clamp((bellAt(scene).x - boss.x) / 260, -1, 1), 0.7]
  return knocked(scene, p)
}

function move(scene: Scene, dt: number): void {
  const { view, fight, boss } = scene
  const { spots, bossY, bellY, half } = view
  const t = fight.slam
  const time = fight.time
  const wall = onWall(scene) * HUNG
  boss.air = wall
  if (t && time < t.leave) {
    // Back a little on its rim, and then all the way across the floor.
    const u = clamp((time - t.thrown) / (t.land - t.thrown))
    const way = t.lane === 0 ? -1 : 1
    const v = clamp((u - WINDS) / (1 - WINDS)) ** 1.6
    const wide = Math.min(70, half - Math.abs(spots[t.lane]) - 128)
    boss.x = mix(-way * 60 * Math.sin(clamp(u / WINDS) * Math.PI * 0.5), spots[t.lane], v) + Math.sin(v * Math.PI) * Math.max(0, wide) * way
    boss.ground = mix(bossY, bellY - 4, v)
    boss.air = 0
  } else if (t) {
    const u = clamp((time - t.leave) / (t.back - t.leave))
    boss.x = mix(spots[t.lane], 0, ease(u))
    boss.ground = mix(bellY - 4, bossY, u)
    boss.air = Math.sin(u * Math.PI) * 180
  } else settle(scene, dt)
  if (fight.state === 'intro' && fight.beat < 2) boss.air = HUNG + (1 - fight.beat / 2) ** 2 * (bossY + 60)
  if (fight.state === 'won') {
    const a = time - fight.since
    boss.air = a < DROPS * 0.5 ? wall : Math.max(0, wall - 1800 * (a - DROPS * 0.5) ** 2)
  }
}

/** The board it is screwed to, and the pipe its wire runs down. */
function rope(c: Ctx, scene: Scene): void {
  const { view, fight, boss, calm } = scene
  const wall = onWall(scene)
  const first = fight.state === 'intro' && fight.beat < 2
  const y = view.bossY - HUNG + MID * 0.95
  const lift = first ? boss.air - HUNG : 0
  line(c, `M0 -60 V${y - lift - 60}`, 26)
  line(c, `M0 -60 V${y - lift - 60}`, 15, '#8c9aa0')
  c.save()
  c.translate(0, y - lift)
  const plate = new Path2D()
  plate.roundRect(-104, -104, 208, 208, 22)
  cel(c, plate, '#a9793f', '#6f4a20', { by: [10, 10] })
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) line(c, `M${sx * 84} ${sy * 84} v.5`, 13, BRASS)
  if (wall < 0.5) {
    // Two holes in it, and a wire that is still live.
    for (const x of [-46, 46]) {
      const hole = oval(x, 0, 15, 14, 1980 + x)
      c.fillStyle = INK
      c.fill(hole)
      line(c, `M${x} 0 l${x > 0 ? 20 : -20} -16 M${x} 0 l${x > 0 ? -8 : 8} 24`, 4)
    }
    const d = `M0 -10 Q${wob(1990, 5)} 30 ${8 + wob(1991, 4)} 60`
    line(c, d, 11)
    line(c, d, 4, BRASS)
    if (!calm && Math.floor(fight.time * 9) % 5 < 2) for (let i = 0; i < 4; i++) line(c, `M8 62 l${wob(1992 + i, 26)} ${10 + Math.abs(wob(1996 + i, 24))}`, 5, i % 2 ? BRASS : WHITE)
  }
  c.restore()
}

export const FIREBELL: Act = {
  shout: 'RING THIS!',
  beaten: ['FALSE', 'ALARM!'],
  name: 'the fire bell',
  arrives: 'clang',
  heavy: false,
  calls: 'clang',
  heed: 'IT THROWS IN THAT RHYTHM!',
  face: 205,
  lifts: false,
  ends: { at: DROPS, noise: 'clank', shake: 16 },
  move,
  // It lights up a spot for each clang, as the lift does. When is up to the ear.
  glow: LIFT.glow,
  signs: LIFT.signs,
  rope,
  origin: ({ boss }) => ({ x: boss.x + 96, y: boss.y - 170 }),
  path(t, from, to, u) {
    if (t.kind === 'small') return lob(from, to, u, 90, 0.66, held(u * 6, 1.6))
    return lob(from, to, u, 120, 0.42, Math.sin(u * TAU) * 0.16)
  },
  draw(c, scene) {
    const pose = gongPose(scene)
    gong(c, scene.calm ? { ...pose, shake: 0 } : pose)
  },
  portrait: (c) => gong(c, { angry: 0.3, look: [0, 0.6], left: [-160, 62, 2.1, 'fist', 44], right: [164, 6, -0.9, 'fist', -44] }),
  small,
  big,
  litter: (c, look) => (look === 3 ? line(c, oval(0, 0, 17, 17, 1999), 9, BRASS) : small(c, look, 0)),
}
