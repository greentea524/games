/**
 * The liquid's motion in a flask: a surface that sloshes and settles, and the
 * bubbles that rise through it.
 *
 * Pure arithmetic with no `three` or DOM imports, so `slosh_test.ts` can hold
 * it under `tsx`. `liquid.ts` draws what this works out.
 *
 * ## The surface is a plane on a spring
 *
 * Not a fluid simulation. The liquid's top is a plane through the flask's
 * axis, `y = sx * x + sz * z` above its resting height, in the flask's own
 * frame. Its slope `(sx, sz)` is a damped spring pulled toward where gravity
 * would level it, and kicked by the flask's changes of velocity: a flask
 * moved to the right leaves its liquid behind, so the surface rises on the
 * left, overshoots, and rocks back.
 *
 * Every boundary between two layers is displaced by the same plane, so the
 * layers stay parallel and each keeps its thickness: no slope can make two
 * colours cross. Only the bottom layer is a wedge, because the flask's floor
 * stays flat; `MAX_SLOPE` keeps that wedge from closing.
 *
 * ## Kicked by impulses, not accelerations
 *
 * The spring's forcing is the flask's acceleration. Integrated over a frame,
 * that is just the frame's change of velocity, so each frame adds
 * `-ω² Δv / g` to the slope's rate and no second difference is taken. The
 * spring runs in substeps of at most `SLOSH_SUBSTEP`, so it is the same
 * spring at the software renderer's few frames a second as at 240:
 * `slosh_test.ts` holds a carry's slosh within 15% from 240 down to 12.
 */
import { FLASK_HEIGHT, FLASK_RADIUS } from './framing'
import { FLASK_CAPACITY } from './puzzle'

export const LIQUID_BASE_Y = 0.16
export const LIQUID_INNER_RADIUS = FLASK_RADIUS * 0.84
export const LAYER_HEIGHT = (FLASK_HEIGHT - 0.36) / FLASK_CAPACITY

/** Angular frequency of the slosh, rad/s: about one and a half rocks a second. */
export const SLOSH_OMEGA = 9
/** Damping ratio: a slosh dies away in about a second. */
export const SLOSH_DAMPING = 0.14
/**
 * Gravity in world units per second squared. A flask is 2.4 units tall, so a
 * unit is a few centimetres and gravity is a couple of hundred of them.
 */
export const SLOSH_GRAVITY = 220
/** The longest step the spring is integrated over, in seconds. */
export const SLOSH_SUBSTEP = 1 / 120

/**
 * The steepest the surface may lean, as rise over run. At the liquid's edge
 * it lifts the surface by 0.35 of a layer: the bottom layer's wedge keeps
 * 0.65 of its thickness, and a full flask's top stays below the rim.
 */
export const MAX_SLOPE = (0.35 * LAYER_HEIGHT) / LIQUID_INNER_RADIUS

/** How far over the bottom of the column the surface's lean is let in. */
export const SLOSH_RAMP = LAYER_HEIGHT

/** The slope's state for one flask, in the flask's own frame. */
export interface SloshState {
  sx: number
  sz: number
  vx: number
  vz: number
  /** Last frame's body position and velocity, for the impulse. */
  px: number
  py: number
  pz: number
  ux: number
  uy: number
  uz: number
  seeded: boolean
  /** How many kicks it has had, which picks each kick's direction. */
  kicks: number
}

export function createSlosh(): SloshState {
  return {
    sx: 0,
    sz: 0,
    vx: 0,
    vz: 0,
    px: 0,
    py: 0,
    pz: 0,
    ux: 0,
    uy: 0,
    uz: 0,
    seeded: false,
    kicks: 0,
  }
}

/** Stills a flask's liquid at once, and forgets where it was. */
export function stillSlosh(s: SloshState): void {
  s.sx = 0
  s.sz = 0
  s.vx = 0
  s.vz = 0
  s.ux = 0
  s.uy = 0
  s.uz = 0
  s.seeded = false
}

/**
 * Where gravity would level the surface of a flask leaned by `tilt` radians
 * about its z axis, as a slope in its own frame, clamped to `MAX_SLOPE`.
 */
export function levelSlope(tilt: number): number {
  // World up in the flask's frame is (sin t, cos t, 0); the level plane is
  // y = -tan(t) x. Past the clamp only the sign matters.
  const c = Math.cos(tilt)
  const raw = Math.abs(c) < 1e-6 ? -Math.sign(Math.sin(tilt)) * 1e6 : -Math.tan(tilt)
  return Math.max(-MAX_SLOPE, Math.min(MAX_SLOPE, raw))
}

/** Holds the slope inside `MAX_SLOPE`, as a wall the liquid stops against. */
function confine(s: SloshState): void {
  const m = Math.hypot(s.sx, s.sz)
  if (m <= MAX_SLOPE) return
  const nx = s.sx / m
  const nz = s.sz / m
  s.sx = nx * MAX_SLOPE
  s.sz = nz * MAX_SLOPE
  const out = s.vx * nx + s.vz * nz
  if (out > 0) {
    s.vx -= out * nx
    s.vz -= out * nz
  }
}

/**
 * Advances one flask's surface by `dt` seconds.
 *
 * `x, y, z` is the flask body's position relative to where it stands and
 * `tilt` its lean about z, both as the frame left them. Positions relative to
 * the stand, not the world, so a reframe that moves the whole rack is not a
 * shove.
 */
export function stepSlosh(
  s: SloshState,
  dt: number,
  x: number,
  y: number,
  z: number,
  tilt: number,
): void {
  if (!(dt > 0)) return
  if (!s.seeded) {
    s.px = x
    s.py = y
    s.pz = z
    s.ux = 0
    s.uy = 0
    s.uz = 0
    s.seeded = true
  }
  const ux = (x - s.px) / dt
  const uy = (y - s.py) / dt
  const uz = (z - s.pz) / dt
  const dvx = ux - s.ux
  const dvy = uy - s.uy
  const dvz = uz - s.uz
  s.px = x
  s.py = y
  s.pz = z
  s.ux = ux
  s.uy = uy
  s.uz = uz

  // The change of velocity in the flask's frame, which is turned by `tilt`
  // about z: a lean puts some of a vertical move across the surface.
  const c = Math.cos(tilt)
  const sn = Math.sin(tilt)
  const lx = c * dvx + sn * dvy
  const lz = dvz
  const k = (SLOSH_OMEGA * SLOSH_OMEGA) / SLOSH_GRAVITY
  s.vx -= k * lx
  s.vz -= k * lz

  const tx = levelSlope(tilt)
  const w2 = SLOSH_OMEGA * SLOSH_OMEGA
  const c2 = 2 * SLOSH_DAMPING * SLOSH_OMEGA
  const n = Math.max(1, Math.ceil(dt / SLOSH_SUBSTEP))
  const h = dt / n
  for (let i = 0; i < n; i++) {
    s.vx += (-w2 * (s.sx - tx) - c2 * s.vx) * h
    s.vz += (-w2 * s.sz - c2 * s.vz) * h
    s.sx += s.vx * h
    s.sz += s.vz * h
    confine(s)
  }
}

/**
 * Sets the surface rocking without moving the flask sideways: a lift, a set
 * down, a refused tap or liquid landing in it. `strength` 1 rocks it to
 * about half of `MAX_SLOPE`. Each kick turns a golden angle from the last, so
 * kicks in a row do not all rock the same way.
 */
export function kickSlosh(s: SloshState, strength: number): void {
  const angle = s.kicks * 2.399963 + 0.6
  s.kicks++
  const speed = strength * 0.5 * MAX_SLOPE * SLOSH_OMEGA
  s.vx += Math.cos(angle) * speed
  s.vz += Math.sin(angle) * speed
}

/** How far the surface is rocking, as a slope: lean and motion together. */
export function sloshAmplitude(s: SloshState): number {
  return Math.hypot(s.sx, s.sz, s.vx / SLOSH_OMEGA, s.vz / SLOSH_OMEGA)
}

/**
 * How much of the surface's lean a point at height `y` in the flask takes:
 * none at the floor, all of it from one layer up. The liquid's shader does
 * the same sum, so a bubble and the colour it rises through agree.
 */
export function leanWeight(y: number): number {
  return Math.max(0, Math.min(1, (y - LIQUID_BASE_Y) / SLOSH_RAMP))
}

/** The displaced height of a point at rest height `y` and offset `x, z`. */
export function displacedY(s: Pick<SloshState, 'sx' | 'sz'>, x: number, y: number, z: number): number {
  return y + (s.sx * x + s.sz * z) * leanWeight(y)
}

// ---------------------------------------------------------------- bubbles

/** The most bubbles one flask holds at once. */
export const BUBBLES_PER_FLASK = 6
/** A bubble's radius, smallest and largest. */
export const BUBBLE_MIN_RADIUS = 0.035
export const BUBBLE_MAX_RADIUS = 0.06
/** Bubbles a second from a flask at rest: a slow fizz. */
export const FIZZ_RATE = 0.9
/** Extra bubbles a second, per unit of `sloshAmplitude / MAX_SLOPE`. */
export const AGITATION_RATE = 4
/** Extra bubbles a second while liquid is pouring in. */
export const INFLOW_RATE = 9
/**
 * Bubbles ride the liquid's skin, centred on it so half of each shows, and
 * only on the side facing the camera (+z): one behind the liquid is never
 * seen. This is how far either side of +z they may be, in radians.
 */
export const BUBBLE_ARC = 1.1

export interface Bubble {
  /** Height in the flask's frame, at rest (before the surface's lean). */
  y: number
  /** Angle round the axis, from +x toward +z. */
  angle: number
  radius: number
  speed: number
  /** Side-to-side wander as it rises. */
  phase: number
}

export interface BubbleState {
  readonly list: Bubble[]
  /** Fractional bubbles owed, carried between frames. */
  owed: number
  seed: number
}

export function createBubbles(seed: number): BubbleState {
  return { list: [], owed: 0, seed: (seed * 2654435761) >>> 0 || 1 }
}

function rand(b: BubbleState): number {
  b.seed = (b.seed * 1664525 + 1013904223) >>> 0
  return b.seed / 4294967296
}

/** Where a bubble is in the flask's frame, its surface lean included. */
export function bubblePosition(
  bubble: Bubble,
  s: Pick<SloshState, 'sx' | 'sz'>,
): { x: number; y: number; z: number } {
  const wander = Math.sin(bubble.phase) * 0.12
  const a = bubble.angle + wander
  const x = Math.cos(a) * LIQUID_INNER_RADIUS
  const z = Math.sin(a) * LIQUID_INNER_RADIUS
  return { x, y: displacedY(s, x, bubble.y, z), z }
}

/**
 * Rises, pops and spawns one flask's bubbles over `dt` seconds.
 *
 * `top` is the liquid's resting height in the flask's frame, or anything at
 * or below `LIQUID_BASE_Y` for an empty flask. `rate` is bubbles a second.
 * A bubble pops when its top would break the (leaning) surface, and one is
 * only born where it fits under it.
 */
export function stepBubbles(
  b: BubbleState,
  s: Pick<SloshState, 'sx' | 'sz'>,
  dt: number,
  top: number,
  rate: number,
): void {
  if (!(dt > 0)) return
  const list = b.list
  for (let i = list.length - 1; i >= 0; i--) {
    const bubble = list[i]
    bubble.y += bubble.speed * dt
    bubble.phase += dt * 5
    const p = bubblePosition(bubble, s)
    const surface = displacedY(s, p.x, top, p.z)
    if (p.y + bubble.radius >= surface || bubble.y > top) list.splice(i, 1)
  }

  const depth = top - LIQUID_BASE_Y
  if (depth < 2 * BUBBLE_MAX_RADIUS + 0.05) {
    b.owed = 0
    list.length = 0
    return
  }
  b.owed = Math.min(BUBBLES_PER_FLASK, b.owed + Math.max(0, rate) * dt)
  while (b.owed >= 1) {
    b.owed -= 1
    if (list.length >= BUBBLES_PER_FLASK) continue
    const radius = BUBBLE_MIN_RADIUS + rand(b) * (BUBBLE_MAX_RADIUS - BUBBLE_MIN_RADIUS)
    const bubble: Bubble = {
      // Clear of the floor by a little more than the floor's lean can take.
      y: LIQUID_BASE_Y + radius + 0.03 + rand(b) * Math.min(depth * 0.4, LAYER_HEIGHT),
      angle: Math.PI / 2 + (rand(b) * 2 - 1) * BUBBLE_ARC,
      radius,
      speed: 0.45 + rand(b) * 0.45,
      phase: rand(b) * Math.PI * 2,
    }
    const p = bubblePosition(bubble, s)
    if (p.y + radius < displacedY(s, p.x, top, p.z)) list.push(bubble)
  }
}
