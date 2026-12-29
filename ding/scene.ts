// Where everything is, on a screen of any shape, at any moment of the fight.
//
// The world is 980 units from ceiling to floor at the least and 860 across. A
// taller or wider screen shows more of the room, never less of the fight.
import type { Noise } from './band'
import type { Ctx } from './ink'
import { HEARTS, HOP, RETURN, type Fight, type Thing } from './rules'

export const TAU = Math.PI * 2
export const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x))
export const mix = (a: number, b: number, u: number) => a + (b - a) * u
export const ease = (u: number) => u * u * (3 - 2 * u)
/** The drawing that is up, for something that began `age` ago. */
export const held = (age: number, rate = 12) => Math.floor(age * rate + 1e-6) / rate

/**
 * How a beaten boss shakes, from -1 to 1: a slow wobble, under one a
 * second. It was a tremble of ten, which showed every line of it, light and
 * dark, more than three times a second.
 */
export const wobble = (age: number) => Math.sin(age * 4.5)

/** How anything shakes in a fight: once and a half a second, where it was ten times. */
export const tremble = (time: number) => Math.sin(time * 10)

/** How far a beaten boss is squashed, `age` after it drops: down, and once back. */
export const flop = (age: number) => 0.2 * Math.exp(-age * 5) * Math.cos(age * 8)

export interface Box {
  x: number
  y: number
  w: number
  h: number
}
export interface Hud {
  /** The size everything on it is drawn at. */
  u: number
  hearts: Box
  strap: Box
}
export interface View {
  w: number
  h: number
  dpr: number
  /** Screen pixels to a unit. */
  s: number
  half: number
  bottom: number
  bossY: number
  bellY: number
  spots: readonly number[]
  /** The gap in the page's own controls, from its left to its right, and where they end. */
  aisle: readonly [number, number]
  under: number
  hud: Hud
}

/** How far to a side a boss gets at home, with its arms out. */
const REACH = 290
const EDGE = 12

/**
 * The hearts and the boss's strap, clear of the page's own controls and of the
 * fight. `back` is the way back to the hub and `buttons` are mute and pause, as
 * the page has laid them out.
 *
 * With room beside the boss both go there, one under the other. Without it
 * they share the top row, or take one of their own under it on a phone.
 */
export function planHud(w: number, h: number, s: number, back: Box, buttons: Box): Hud {
  const u = clamp(Math.min(w / 390, h / 420), 0.85, 1.5)
  const hearts: Box = { x: back.x, y: 0, w: (HEARTS * 33 - 3) * u, h: 26 * u }
  const strap: Box = { x: back.x, y: 0, w: 0, h: 25 * u }
  const under = Math.max(back.y + back.h, buttons.y + buttons.h) + 6
  const beside = w / 2 - REACH * s - back.x
  if (beside >= 150) {
    hearts.y = back.w > 0 ? under : back.y + (back.h - hearts.h) / 2
    strap.y = hearts.y + hearts.h + 6 * u
    strap.w = Math.min(200 * u, beside)
    return { u, hearts, strap }
  }
  const row = back.w > 0 ? back.x + back.w + EDGE : back.x
  if (buttons.x - EDGE - row >= hearts.w + EDGE + 170) {
    hearts.x = row
    hearts.y = back.y + (back.h - hearts.h) / 2
    strap.w = buttons.x - EDGE
  } else {
    hearts.y = under
    strap.w = w - EDGE
  }
  strap.x = hearts.x + hearts.w + EDGE
  strap.w -= strap.x
  strap.y = hearts.y + (hearts.h - strap.h) / 2
  return { u, hearts, strap }
}

/** `level` is the page's too, but only on the title, so nothing in a fight keeps clear of it. */
export function layoutView(w: number, h: number, ratio: number, back: Box, buttons: Box, level: Box): View {
  const s = Math.min(w / 860, h / 980)
  const half = w / 2 / s
  const bottom = h / s
  const extra = bottom - 980
  const gap = Math.min(290, half - 150)
  return {
    w,
    h,
    dpr: Math.min(ratio || 1, 2),
    s,
    half,
    bottom,
    bossY: 555 + extra * 0.45,
    bellY: 880 + extra * 0.67,
    spots: [-gap, 0, gap],
    aisle: [(back.x + back.w - w / 2) / s + 8, (Math.min(buttons.x, level.x) - w / 2) / s - 8],
    under: Math.max(back.y + back.h, buttons.y + buttons.h) / s + 6,
    hud: planHud(w, h, s, back, buttons),
  }
}

/** What the picture remembers of the boss, that the rules have no use for. */
export interface Boss {
  x: number
  /** Its feet. `ground` is the floor under them and `air` how far above it. */
  y: number
  ground: number
  air: number
  threwAt: number
  threw: Thing | null
  hitAt: number
  /** The last thing to hit it had been rung right on the beat. */
  hard: boolean
  landedAt: number
  thudded: boolean
  woke: boolean
  roared: boolean
  ended: boolean
  /** How far it leans as it swings, for one that hangs. */
  swing: number
  /** The bell, knocked aside as the boss lands where it stood. */
  shove: { from: number; to: number; at: number } | null
}
export const newBoss = (view: View): Boss => ({
  x: 0, y: view.bossY, ground: view.bossY, air: 0,
  threwAt: -9, threw: null, hitAt: -9, hard: false, landedAt: -9,
  thudded: false, woke: false, roared: false, ended: false, swing: 0, shove: null,
})

/**
 * One boss, as the picture needs it. Its rules are a table in `stages.ts`; its
 * file has what it looks like, how it moves and what it throws.
 */
export interface Act {
  /** What it shouts as the fight begins, and the end card's title when it is beaten. */
  shout: string
  beaten: readonly [string, string]
  /** What to call it, to a player who cannot see it. */
  name: string
  /** The noise of it arriving, and whether the floor feels it. */
  arrives: Noise
  heavy: boolean
  /** What a call of its sounds like, and one of its dips, if not a lamp's bell and a glass chime. */
  calls?: Noise
  dips?: Noise
  /** What a player is told to do with a call, the first few times. */
  heed?: string
  /** How high above its feet a thing rung back hits it. */
  face: number
  /** It holds a big thing up overhead before it throws it, for all to see. */
  lifts: boolean
  /** The noise of what becomes of it, `at` seconds after it is beaten. */
  ends?: { at: number; noise: Noise; dust?: boolean }
  /** Puts its body where it is for this frame: `x`, `ground` and `air`. */
  move(scene: Scene, dt: number): void
  /** Where a thing leaves it, and how that thing comes down from there. */
  origin(scene: Scene, t: Thing): { x: number; y: number }
  path(t: Thing, from: { x: number; y: number }, to: { x: number; y: number }, u: number): Placed
  /** What it lights up on the floor, under every mark, and what it hangs over that, clear of the shadows. */
  glow?(c: Ctx, scene: Scene): void
  signs?(c: Ctx, scene: Scene): void
  /** What it hangs from, in the world, and then itself with its feet at 0, 0. */
  rope?(c: Ctx, scene: Scene): void
  draw(c: Ctx, scene: Scene): void
  /** The same, standing for its picture on the title. */
  portrait(c: Ctx): void
  small(c: Ctx, look: number, spin: number): void
  big(c: Ctx, look: number, spin: number): void
  /** A small thing it has sent back big, for one that does. */
  grown?(c: Ctx, look: number, spin: number): void
  /** One of the things it is full of, for when it is beaten. */
  litter(c: Ctx, look: number): void
}

export interface Scene {
  view: View
  fight: Fight
  act: Act
  boss: Boss
  /** Where each thing left the boss, and which big ones have gone up in smoke. */
  from: Map<number, { x: number; y: number }>
  puffed: Set<number>
  /** The player has asked for less motion. */
  calm: boolean
}

const SHOVE = 0.22
export const shoved = ({ boss, fight }: Scene) => (boss.shove && fight.time < boss.shove.at + SHOVE ? boss.shove : null)

export function bellAt(scene: Scene): { x: number; y: number } {
  const { view, fight } = scene
  const { spots, bellY } = view
  const shove = shoved(scene)
  if (shove) {
    const u = (fight.time - shove.at) / SHOVE
    return { x: mix(spots[shove.from], spots[shove.to], ease(u)), y: bellY - Math.sin(u * Math.PI) * 70 }
  }
  const hop = fight.hop
  if (!hop) return { x: spots[fight.lane], y: bellY }
  const u = clamp((fight.time - hop.at) / HOP)
  return { x: mix(spots[hop.from], spots[hop.to], ease(u)), y: bellY - Math.sin(u * Math.PI) * 58 }
}

/** How high up the bell a small thing meets it: at the hat. */
export const MEETS = 152

export interface Placed {
  x: number
  y: number
  size: number
  spin: number
  /** How far along its way it is. */
  u: number
}
export function thingAt(scene: Scene, t: Thing): Placed {
  const { view, fight, boss, act } = scene
  const { spots, bellY } = view
  const lx = spots[t.lane]
  const ly = t.kind === 'small' ? bellY - MEETS : bellY - 74
  const time = fight.time
  if (t.state === 'rung') {
    const u = clamp((time - (t.rungAt ?? time)) / RETURN)
    return { x: mix(lx, boss.x, u), y: mix(ly, boss.y - act.face, u) - 260 * u * (1 - u), size: mix(1, 0.78, u), spin: -u * 14, u }
  }
  if (t.missedAt !== undefined) {
    const a = (time - t.missedAt) / 0.8
    const side = t.lane === 0 ? -1 : t.lane === 2 ? 1 : t.id % 2 ? 1 : -1
    const y = ly + (t.state === 'missed' ? 100 : -20) - Math.sin(clamp(a * 1.6) * Math.PI) * 130 + a * a * 760
    return { x: lx + side * a * 250, y, size: 1 + a * 0.5, spin: side * a * 9, u: 1 }
  }
  const u = clamp((time - t.thrown) / (t.land - t.thrown))
  return act.path(t, scene.from.get(t.id) ?? act.origin(scene, t), { x: lx, y: ly }, u)
}

/** A lob: up and over, in an arc `high` units above the straight way. */
export function lob(from: { x: number; y: number }, to: { x: number; y: number }, u: number, high: number, small: number, spin: number): Placed {
  return { x: mix(from.x, to.x, u), y: mix(from.y, to.y, u) - high * 4 * u * (1 - u), size: mix(small, 1, u), spin, u }
}

/** The other big thing landing with this one, if there is one. */
export const pairOf = ({ fight }: Scene, t: Thing) => fight.things.find((o) => o !== t && o.kind === 'big' && Math.abs(o.land - t.land) < 0.01)

/** Back to where it stands, wherever it was left. */
export function settle({ boss, view }: Scene, dt: number): void {
  const k = 1 - Math.exp(-dt * 9)
  boss.x += (0 - boss.x) * k
  boss.ground += (view.bossY - boss.ground) * k
}
