// Minigolf's grass clippings, held to rules.
//
//   npx tsx minigolf/underfoot_test.ts
//
// `underfoot.ts` works out what the ball is rolling on from where it is, not
// from the physics, so the first rule is that it agrees with the physics:
// every hole of every course is played and, step by step, the green cannon
// says the ball is touching is the green `underfoot` names. The control is the
// same check with the ramps laid flat, which a rule that ignored a green's
// tilt would be.
//
// Then: clippings come off turf and nothing else, and they are a colour that
// shows on the turf they come from.
import { createSim } from './physics'
import { COURSES, type Hole } from './holes'
import { TERRAINS } from './terrain'
import { KICK_SPEED, clippingColours, clippingRate, underfoot } from './underfoot'
import { distance, luminance, rgb } from '../shared/colour'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const STEP = 1 / 60

/**
 * Plays a hole's first putt, straight at the cup at a few powers, and counts
 * the steps on which `underfoot` (asked about `asked`) and the physics disagree
 * about which green the ball is on.
 */
function agreement(hole: Hole, asked: Hole = hole) {
  let steps = 0
  let wrong = 0
  let onGreen = 0
  const grounds = new Set<string>()
  let firstWrong = ''
  // At the cup, and at the middle of every green that is not turf, so the
  // putts cross every ground the courses lay.
  const targets = [hole.cup, ...hole.boxes.filter((b) => b.surface === 'green' && b.ground)]
  for (const target of targets)
  for (const power of [0.35, 0.7, 1]) {
    const sim = createSim(hole)
    sim.tee()
    for (let i = 0; i < 30; i++) sim.step(STEP)
    sim.putt(target.x - sim.ball.position.x, target.z - sim.ball.position.z, power)
    // The bodies are added in the hole's order, so body i is box i.
    const index = new Map(sim.world.bodies.map((b, i) => [b, i]))
    for (let t = 0; t < 8 && !sim.holed() && !sim.offCourse(); t += STEP) {
      sim.step(STEP)
      if (sim.atRest()) break
      const p = sim.ball.position
      // The green the ball is pressed on, from below, by cannon's contacts.
      let touching: number | null = null
      for (const c of sim.world.contacts) {
        const other = c.bi === sim.ball ? c.bj : c.bj === sim.ball ? c.bi : null
        if (!other) continue
        const i = index.get(other)!
        if (hole.boxes[i]?.surface !== 'green') continue
        // ni points from bi to bj: up out of the green, either way round.
        const up = c.bi === sim.ball ? -c.ni.y : c.ni.y
        if (up > 0.5) touching = i
      }
      const said = underfoot(asked, p.x, p.y, p.z)
      steps++
      if (touching !== null) {
        onGreen++
        grounds.add(hole.boxes[touching].ground ?? 'turf')
      }
      const agree =
        touching === null
          ? said === null
          : said !== null && said.ground === (hole.boxes[touching].ground ?? 'turf')
      if (!agree) {
        wrong++
        if (!firstWrong) {
          firstWrong = `at ${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}: physics ${touching === null ? 'none' : hole.boxes[touching].ground ?? 'turf'}, underfoot ${said ? `${said.ground} gap ${said.gap.toFixed(3)}` : 'none'}`
        }
      }
    }
  }
  return { steps, wrong, onGreen, grounds, firstWrong }
}

// --- underfoot agrees with the physics -------------------------------------

let total = 0
let wrong = 0
let onGreen = 0
const seen = new Set<string>()
let worst = ''
for (const course of COURSES) {
  for (const hole of course.holes) {
    const a = agreement(hole)
    total += a.steps
    wrong += a.wrong
    onGreen += a.onGreen
    for (const g of a.grounds) seen.add(g)
    if (a.wrong > 0.02 * a.steps && !worst) worst = `${course.id} ${hole.name}: ${a.wrong}/${a.steps}, ${a.firstWrong}`
  }
}
check(
  'on every hole, underfoot names the green the physics has the ball on',
  wrong <= 0.01 * total && !worst,
  worst || `${wrong} of ${total} steps disagree, ${onGreen} on a green`,
)
check('and the putts crossed every ground', ['turf', 'ice', 'snow', 'sand'].every((g) => seen.has(g)), [...seen].join(', '))

// The control: the same play with each ramp laid flat where it stands.
const flattened = (h: Hole): Hole => ({ ...h, boxes: h.boxes.map((b) => ({ ...b, tiltX: 0, tiltZ: 0 })) })
const ramped = COURSES.flatMap((c) => c.holes).filter((h) => h.boxes.some((b) => b.tiltX || b.tiltZ))
let flatWrong = 0
let flatSteps = 0
for (const h of ramped) {
  const a = agreement(h, flattened(h))
  flatWrong += a.wrong
  flatSteps += a.steps
}
check(
  'and a rule that ignored a ramp\'s tilt is caught',
  flatWrong > 0.05 * flatSteps,
  `${flatWrong} of ${flatSteps} steps on the ${ramped.length} holes with ramps`,
)

// On a ramp the clippings land on the ramp: the normal leans with it.
{
  const rise = COURSES[0].holes.find((h) => h.name === 'Rise')!
  const slope = rise.boxes.find((b) => b.tiltX)!
  const top = slope.y + (slope.h / 2) * Math.cos(slope.tiltX!)
  const z = slope.z - (slope.h / 2) * Math.sin(slope.tiltX!)
  // The centre of the ramp's top, and the ball resting on it.
  const n = { y: Math.cos(slope.tiltX!), z: Math.sin(slope.tiltX!) }
  const at = underfoot(rise, slope.x, top + 0.16 * n.y, z + 0.16 * n.z)
  check(
    'a ball on Rise\'s ramp is on turf, and the surface leans with the ramp',
    at !== null && at.ground === 'turf' && Math.abs(at.normal.y - n.y) < 1e-6 && Math.abs(at.normal.z - n.z) < 1e-6,
    at ? `normal ${at.normal.x.toFixed(3)}, ${at.normal.y.toFixed(3)}, ${at.normal.z.toFixed(3)}` : 'nothing under it',
  )
}

// Over the cup the green is not there, and in the air nothing is.
{
  const opener = COURSES[0].holes[0]
  check('a ball over the cup kicks nothing', underfoot(opener, opener.cup.x, opener.cup.y + 0.16, opener.cup.z + 0.1) === null)
  check('nor does a ball in the air', underfoot(opener, 0, 0.6, 0) === null)
  check('but a ball on the green beside it is on turf', underfoot(opener, 0, 0.16, 0)?.ground === 'turf')
}

// --- clippings come off turf, and nothing else ------------------------------

check('a rolling ball kicks clippings off turf', clippingRate('turf', 3) > 0)
check(
  'and none off ice, snow or sand',
  (['ice', 'snow', 'sand'] as const).every((g) => clippingRate(g, 3) === 0 && clippingRate(g, 11) === 0),
)
check('nor while it creeps', clippingRate('turf', KICK_SPEED * 0.9) === 0)
check('and a firmer roll kicks more, up to a cap', clippingRate('turf', 6) > clippingRate('turf', 2) && clippingRate('turf', 50) <= 70)

// --- and show on the turf they came from ------------------------------------

/**
 * A clipping must stand off its turf as a ground does, by more than the two
 * mower stripes are apart, and be paler than the turf: it is the blade's
 * paler end turned up, and a dark fleck on a dark stripe is not seen.
 */
function colourRule(t: (typeof TERRAINS)[keyof typeof TERRAINS], colours = clippingColours(t)): string[] {
  const turf = [rgb(t.turf.light), rgb(t.turf.dark)]
  const step = distance(turf[0], turf[1])
  const out: string[] = []
  for (const c of colours) {
    const d = Math.min(...turf.map((s) => distance(c, s)))
    if (d < 1.5 * step) out.push(`#${c.toString(16)} ${d.toFixed(1)} from the turf, against a stripe step of ${step.toFixed(1)}`)
    if (luminance(c) <= luminance(turf[0])) out.push(`#${c.toString(16)} no paler than the turf`)
  }
  return out
}
for (const t of Object.values(TERRAINS)) {
  const failures = colourRule(t)
  check(`${t.name}: the clippings show on its turf`, failures.length === 0, failures[0] ?? clippingColours(t).map((c) => '#' + c.toString(16)).join(' '))
}
check(
  'and clippings the colour of the turf\'s light stripe are caught',
  colourRule(TERRAINS.parkland, [rgb(TERRAINS.parkland.turf.light)]).length > 0,
)
check(
  'and clippings the colour of the blades\' shadow are caught',
  colourRule(TERRAINS.parkland, [0x124224]).length > 0,
)

console.log(ok ? '\nALL MINIGOLF CLIPPINGS CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
