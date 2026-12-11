/**
 * Potion Sort's liquid motion: the surface sloshes and settles, never far
 * enough for two colours to cross, the same at any frame rate; and bubbles
 * stay inside the liquid they are drawn in.
 *
 *   npx tsx potion-sort/slosh_test.ts
 */
import { FLASK_HEIGHT, FLASK_RADIUS } from './framing'
import {
  BUBBLES_PER_FLASK,
  BUBBLE_ARC,
  BUBBLE_MAX_RADIUS,
  FIZZ_RATE,
  LAYER_HEIGHT,
  LIQUID_BASE_Y,
  LIQUID_INNER_RADIUS,
  MAX_SLOPE,
  SLOSH_DAMPING,
  SLOSH_GRAVITY,
  SLOSH_OMEGA,
  bubblePosition,
  createBubbles,
  createSlosh,
  displacedY,
  kickSlosh,
  levelSlope,
  stepBubbles,
  stepSlosh,
  type SloshState,
} from './slosh'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const smooth = (t: number) => {
  const c = Math.max(0, Math.min(1, t))
  return c * c * (3 - 2 * c)
}

/** A flask carried `dist` units to the right in `dur` seconds, then held. */
const carry = (dist: number, dur: number) => (t: number) => ({ x: dist * smooth(t / dur), tilt: 0 })

type Motion = (t: number) => { x: number; tilt: number }

/** Runs a motion at `fps` for `seconds`, and records the slope's x. */
function run(
  motion: Motion,
  fps: number,
  seconds: number,
  stepper: (s: SloshState, dt: number, x: number, tilt: number) => void = (s, dt, x, tilt) =>
    stepSlosh(s, dt, x, 0, 0, tilt),
): { t: number; sx: number }[] {
  const s = createSlosh()
  const dt = 1 / fps
  const out: { t: number; sx: number }[] = []
  for (let t = 0; t <= seconds + 1e-9; t += dt) {
    const m = motion(t)
    stepper(s, dt, m.x, m.tilt)
    out.push({ t, sx: s.sx })
  }
  return out
}

const peak = (trace: { sx: number }[]) => Math.max(...trace.map((p) => Math.abs(p.sx)))

// --- which way it leans ------------------------------------------------------

{
  // Carried to the right, the liquid is left behind: it rises on the left,
  // which is a negative slope in y = sx x.
  const trace = run(carry(1.5, 0.22), 60, 0.08)
  const first = trace.find((p) => Math.abs(p.sx) > 1e-4)
  check('a flask carried to the right leaves its liquid high on the left', !!first && first.sx < 0, `first slope ${first?.sx.toFixed(4)}`)

  // Held leaning, gravity levels it: the surface counter-leans by tan(tilt).
  const held = run(() => ({ x: 0, tilt: 0.3 }), 60, 6)
  const end = held[held.length - 1].sx
  check(
    'held leaning a little, the surface comes level in the world',
    Math.abs(end - -Math.tan(0.3)) < 1e-3,
    `${end.toFixed(4)} against ${(-Math.tan(0.3)).toFixed(4)}`,
  )
  check(
    'held tipped for a pour, it leans as far as it may toward the lip and no further',
    levelSlope(1.2) === -MAX_SLOPE && levelSlope(-1.2) === MAX_SLOPE && levelSlope(Math.PI / 2) === -MAX_SLOPE,
  )
}

// --- it sloshes, then settles -------------------------------------------------

{
  const trace = run(carry(1.5, 0.22), 60, 4)
  const p = peak(trace)
  const signs = new Set(trace.filter((q) => Math.abs(q.sx) > p * 0.1).map((q) => Math.sign(q.sx)))
  check('a carried flask sloshes: the surface rocks past level and back', signs.size === 2, `peak ${p.toFixed(3)}`)
  check('enough to see: at least a fifth of the lean it may take', p >= MAX_SLOPE * 0.2, `${(p / MAX_SLOPE).toFixed(2)} of MAX_SLOPE`)
  const late = trace.filter((q) => q.t >= 3)
  check(
    'and it settles: within 3 s it is under 3% of its peak',
    peak(late) < p * 0.03,
    `${(peak(late) / p).toFixed(4)} of peak after 3 s`,
  )
  const still = run(() => ({ x: 0, tilt: 0 }), 60, 3)
  check('a flask nobody touches stays exactly level', peak(still) === 0)

  // A kick is a lift: no sideways move, but the surface rocks and settles.
  const s = createSlosh()
  kickSlosh(s, 1)
  let most = 0
  for (let i = 0; i < 60 * 3; i++) {
    stepSlosh(s, 1 / 60, 0, 0, 0, 0)
    if (i < 60) most = Math.max(most, Math.hypot(s.sx, s.sz))
  }
  check(
    'a lift rocks the surface to about half its range, and it settles',
    most > MAX_SLOPE * 0.3 && most < MAX_SLOPE && Math.hypot(s.sx, s.sz) < most * 0.03,
    `peak ${(most / MAX_SLOPE).toFixed(2)} of MAX_SLOPE, then ${Math.hypot(s.sx, s.sz).toFixed(5)}`,
  )
  const a = createSlosh()
  kickSlosh(a, 1)
  const b = { x: a.vx, z: a.vz }
  kickSlosh(a, 1)
  check('two kicks in a row rock it two different ways', Math.abs(a.vx - 2 * b.x) + Math.abs(a.vz - 2 * b.z) > 1e-3)
}

// --- the same at any frame rate ----------------------------------------------

{
  // The software renderer runs this game at 3 to 12 frames a second; the
  // loop clamps a frame to 0.05 s. A pour's carry must slosh the same there.
  // Small enough that no rate reaches the wall, which would hide a difference.
  const motion = carry(1, 0.22)
  const ref = peak(run(motion, 240, 3))
  const rates = [60, 30, 20, 12]
  const peaks = rates.map((fps) => peak(run(motion, fps, 3)))
  const worst = Math.max(...peaks.map((p) => Math.abs(p - ref) / ref))
  check(
    'a carry sloshes the same at 240, 60, 30, 20 and 12 frames a second',
    worst < 0.15 && ref < MAX_SLOPE * 0.9,
    `peaks ${peaks.map((p) => p.toFixed(3)).join(', ')} against ${ref.toFixed(3)}; worst ${(worst * 100).toFixed(0)}% off`,
  )
  const settled = rates.every((fps) => {
    const tr = run(motion, fps, 4)
    return peak(tr.filter((q) => q.t >= 3)) < ref * 0.05
  })
  check('and settles at every one of them', settled)

  // Control: the same spring kicked by a velocity measured per frame rather
  // than per second, the slip that makes a game's feel follow its frame rate.
  // Scaled to agree with the real one at 60 frames a second.
  const perFrame = (s: SloshState & { lastV?: number }, dt: number, x: number) => {
    const v = (x - s.px) * 60
    if (s.seeded) s.vx -= ((SLOSH_OMEGA * SLOSH_OMEGA) / SLOSH_GRAVITY) * (v - (s.lastV ?? 0)) * dt * 60
    s.seeded = true
    s.px = x
    s.lastV = v
    const w2 = SLOSH_OMEGA * SLOSH_OMEGA
    s.vx += (-w2 * s.sx - 2 * SLOSH_DAMPING * SLOSH_OMEGA * s.vx) * dt
    s.sx += s.vx * dt
  }
  const slipRef = peak(run(motion, 60, 3, perFrame))
  const slipWorst = Math.max(
    ...[240, 30, 20, 12].map((fps) => Math.abs(peak(run(motion, fps, 3, perFrame)) - slipRef) / slipRef),
  )
  check('  control: a kick measured per frame is not', slipWorst >= 0.15, `${(slipWorst * 100).toFixed(0)}% off`)
}

// --- colours never cross ------------------------------------------------------

/**
 * The thinnest any layer gets at slope `m`, as a fraction of a layer. Every
 * boundary above the bottom layer leans by the same plane and keeps its
 * thickness; the bottom layer's floor is flat, so it is a wedge whose thin
 * edge is what is left.
 */
const thinnest = (m: number) => {
  let least = 1
  for (const fill of [1, 0.5, 0.2, 0.05]) {
    const top = LIQUID_BASE_Y + fill * LAYER_HEIGHT
    const low = displacedY({ sx: m, sz: 0 }, -LIQUID_INNER_RADIUS, top, 0)
    least = Math.min(least, (low - LIQUID_BASE_Y) / (fill * LAYER_HEIGHT))
  }
  return least
}

{
  // Shoved back and forth, hard, at the frame rate that steps it coarsest.
  let most = 0
  for (const fps of [240, 12]) {
    const s = createSlosh()
    const dt = 1 / fps
    for (let t = 0; t < 6; t += dt) {
      const x = Math.sign(Math.sin(t * SLOSH_OMEGA)) * 3
      stepSlosh(s, dt, x, 0, Math.cos(t * 7) * 2, Math.sin(t * 3) * 1.6)
      if (Math.floor(t * 4) !== Math.floor((t + dt) * 4)) kickSlosh(s, 3)
      most = Math.max(most, Math.hypot(s.sx, s.sz))
    }
  }
  check(
    'shoved as hard as it can be, the surface reaches the wall and stops there',
    most > MAX_SLOPE * 0.999 && most <= MAX_SLOPE + 1e-9,
    `${(most / MAX_SLOPE).toFixed(4)} of MAX_SLOPE`,
  )
  check(
    'at the wall every layer keeps most of its thickness, so no two colours meet',
    thinnest(MAX_SLOPE) >= 0.6,
    `thinnest ${(thinnest(MAX_SLOPE) * 100).toFixed(0)}% of a layer`,
  )
  const fullTop = LIQUID_BASE_Y + 4 * LAYER_HEIGHT
  check(
    'and a full flask stays inside its glass',
    displacedY({ sx: MAX_SLOPE, sz: 0 }, LIQUID_INNER_RADIUS, fullTop, 0) < FLASK_HEIGHT,
    `top edge ${displacedY({ sx: MAX_SLOPE, sz: 0 }, LIQUID_INNER_RADIUS, fullTop, 0).toFixed(3)} under the rim at ${FLASK_HEIGHT}`,
  )
  const loose = (1.05 * LAYER_HEIGHT) / LIQUID_INNER_RADIUS
  check('  control: a lean past one layer over the radius closes the bottom wedge', thinnest(loose) <= 0)
}

// --- bubbles ------------------------------------------------------------------

{
  const s = createSlosh()
  const b = createBubbles(7)
  let seen = 0
  let most = 0
  const bad: string[] = []
  const dt = 1 / 30
  for (let i = 0; i < 30 * 40; i++) {
    const t = i * dt
    // Rocked, poured from and filled again over and over.
    stepSlosh(s, dt, Math.sin(t * 2.3) * 1.5, 0, 0, Math.max(0, Math.sin(t * 0.7)) * 1.4)
    const level = 2 + 2 * Math.cos(t * 0.5)
    const top = LIQUID_BASE_Y + level * LAYER_HEIGHT
    stepBubbles(b, s, dt, top, 12)
    seen += b.list.length
    most = Math.max(most, b.list.length)
    for (const bubble of b.list) {
      const p = bubblePosition(bubble, s)
      const surface = displacedY(s, p.x, top, p.z)
      const angle = Math.atan2(p.z, p.x)
      if (p.y + bubble.radius >= surface) bad.push(`above the surface at t=${t.toFixed(2)}`)
      if (p.y - bubble.radius < 0.14) bad.push(`through the floor at t=${t.toFixed(2)}`)
      if (Math.hypot(p.x, p.z) + bubble.radius >= FLASK_RADIUS) bad.push('through the glass')
      if (Math.abs(angle - Math.PI / 2) > BUBBLE_ARC + 0.13) bad.push(`behind the liquid at ${angle.toFixed(2)}`)
    }
  }
  check('bubbles rise in a flask that is rocked, poured and filled', seen > 0, `${seen} bubble-frames`)
  check(
    'and every one stays under the surface, over the floor, inside the glass and in view',
    bad.length === 0,
    bad.slice(0, 3).join('; '),
  )
  check('no more than a flask holds at once', most <= BUBBLES_PER_FLASK, `${most}`)

  const empty = createBubbles(3)
  for (let i = 0; i < 300; i++) stepBubbles(empty, s, 1 / 30, LIQUID_BASE_Y, 12)
  check('an empty flask has none', empty.list.length === 0)

  const calm = createBubbles(5)
  const level = createSlosh()
  let calmSeen = 0
  for (let i = 0; i < 300; i++) {
    stepBubbles(calm, level, 1 / 30, LIQUID_BASE_Y + 2 * LAYER_HEIGHT, FIZZ_RATE)
    calmSeen = Math.max(calmSeen, calm.list.length)
  }
  check('a flask at rest fizzes gently', calmSeen > 0 && calmSeen < BUBBLES_PER_FLASK, `at most ${calmSeen} at once`)

  // Poured from: the surface drops under a bubble, which must go with it.
  const drained = createBubbles(9)
  const full = LIQUID_BASE_Y + 4 * LAYER_HEIGHT
  for (let i = 0; i < 90; i++) stepBubbles(drained, level, 1 / 30, full, 12)
  const highest = Math.max(...drained.list.map((q) => q.y))
  const lower = LIQUID_BASE_Y + 1.5 * LAYER_HEIGHT
  stepBubbles(drained, level, 1 / 60, lower, 0)
  check(
    'a flask poured from loses the bubbles its surface fell past',
    highest > lower && drained.list.every((q) => q.y + q.radius < lower),
    `highest was ${highest.toFixed(2)}, surface now ${lower.toFixed(2)}`,
  )
  check('the largest bubble fits between the liquid and the glass', LIQUID_INNER_RADIUS + BUBBLE_MAX_RADIUS < FLASK_RADIUS)
}

console.log(ok ? '\nALL SLOSH CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
