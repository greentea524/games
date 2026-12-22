// The drawn runner, against the rules it stands for.
//
//   npx tsx tube-runner/runner_test.ts
//
// The game collides a box 0.5 u tall, or 0.25 u in a slide. The figure is
// decoration over that box, so a figure that is taller, or sunk in the deck,
// or drawn low while the rule is tall, tells a player something untrue. These
// measure the figure itself, every vertex of it, in every pose.
import * as THREE from 'three'
import { ARCH_CLEARANCE, BODY_HEIGHT, SLIDE_HEIGHT } from './course'
import {
  BODY_DEPTH,
  crashFrame,
  feetOf,
  flailPose,
  GET_UP_LEAN,
  SPILL_MOST,
  SPILL_TIME,
  spillCount,
  spilledCoin,
  type CrashFrame,
} from './crash'
import {
  createRunner,
  crouchPose,
  fallPose,
  hitPose,
  jumpPose,
  mixPose,
  runPose,
  RUNNER_SCALE,
  slidePose,
  standPose,
  type Pose,
} from './runner'
import { FIRST_OUTFIT, KIT, OUTFITS, type Outfit, type OutfitPart } from './outfits'
import { DECK_LUMA, ZONES, zoneDeck, zoneWall, type Rgb } from './zones'

let ok = true
function check(name: string, pass: boolean, detail = '') {
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!pass) ok = false
}

const figure = createRunner()

interface Extent {
  low: number
  high: number
  wide: number
}

/** The drawn body's reach in world units, the dark edge left out. */
function extent(pose: Pose): Extent {
  figure.set(pose)
  figure.group.updateMatrixWorld(true)
  const v = new THREE.Vector3()
  const out = { low: Infinity, high: -Infinity, wide: 0 }
  figure.group.traverse((node) => {
    const mesh = node as THREE.Mesh
    if (!mesh.isMesh || (mesh.material as THREE.Material).side === THREE.BackSide) return
    const at = mesh.geometry.getAttribute('position')
    for (let i = 0; i < at.count; i++) {
      v.fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld)
      out.low = Math.min(out.low, v.y)
      out.high = Math.max(out.high, v.y)
      out.wide = Math.max(out.wide, Math.abs(v.x))
    }
  })
  return out
}

const TURN = Math.PI * 2
const STEPS = 48
const phases = Array.from({ length: STEPS }, (_, i) => (i / STEPS) * TURN)
const EFFORTS = [0.7, 0.85, 1]
const strides = EFFORTS.flatMap((effort) => phases.map((phase) => ({ phase, effort })))
const f = (n: number) => n.toFixed(3)

console.log('its height')
{
  const stand = extent(standPose())
  check(
    'standing, it is as tall as the body the rule collides, with its feet on the deck',
    Math.abs(stand.high - BODY_HEIGHT) < 0.012 && Math.abs(stand.low) < 0.006,
    `${f(stand.low)} to ${f(stand.high)} u, for ${BODY_HEIGHT}`,
  )
}
{
  const all = strides.map(({ phase, effort }) => extent(runPose(phase, effort)))
  const top = Math.max(...all.map((e) => e.high))
  const least = Math.min(...all.map((e) => e.high))
  check(
    'running, it is never taller than that, and never so low it looks like a slide',
    top <= BODY_HEIGHT + 0.012 && least > ARCH_CLEARANCE,
    `the top is ${f(least)} to ${f(top)} u; an arch is ${ARCH_CLEARANCE} up`,
  )
  // The foot that is down is on the deck, all the way through the stride.
  const sunk = Math.min(...all.map((e) => e.low))
  const float = Math.max(...all.map((e) => e.low))
  check(
    'and one foot is on the deck at every moment of it',
    sunk > -0.012 && float < 0.012,
    `lowest point ${f(sunk)} to ${f(float)} u over ${all.length} strides`,
  )
  const calm = strides.map(({ phase, effort }) => extent(runPose(phase, effort, true)))
  check(
    'under reduced motion the hips hold still and neither foot goes through the deck',
    new Set(phases.map((phase) => runPose(phase, 1, true).hipsY)).size === 1 &&
      Math.min(...calm.map((e) => e.low)) > -0.012,
    `lowest ${f(Math.min(...calm.map((e) => e.low)))} u`,
  )
}
{
  const slide = extent(slidePose())
  check(
    'sliding, it is no taller than the low body, and not through the deck',
    slide.high <= SLIDE_HEIGHT + 0.012 && slide.low > -0.012,
    `${f(slide.low)} to ${f(slide.high)} u, for ${SLIDE_HEIGHT}`,
  )
  check(
    'control: the figure on its feet does not fit under the arch',
    extent(standPose()).high > ARCH_CLEARANCE,
  )
}
{
  const air = Array.from({ length: 21 }, (_, i) => extent(jumpPose(i / 20)))
  check(
    'jumping, its feet are never below where the rule has them',
    Math.min(...air.map((e) => e.low)) > -0.012 && Math.max(...air.map((e) => e.high)) < BODY_HEIGHT + 0.06,
    `${f(Math.min(...air.map((e) => e.low)))} to ${f(Math.max(...air.map((e) => e.high)))} u`,
  )
}

const HITS = ['hurdle', 'arch', 'barrel', 'gate', 'fork'] as const
const moments = Array.from({ length: 63 }, (_, i) => i / 62)
const tumbles = HITS.flatMap((why) =>
  [false, true].flatMap((last) => moments.map((t) => ({ why, last, t, frame: crashFrame(why, t, last) }))),
)

console.log('its crashes (#259)')
{
  /** The body's reach in a frame of a tumble, up and on along the road. */
  const reach = (frame: CrashFrame, feet = feetOf(frame)) => {
    figure.set(frame.pose)
    figure.group.position.set(feet.side, feet.up, -feet.along)
    figure.body.rotation.set(frame.pitch, 0, frame.roll)
    figure.group.updateMatrixWorld(true)
    const v = new THREE.Vector3()
    const out = { low: Infinity, on: -Infinity }
    figure.group.traverse((node) => {
      const mesh = node as THREE.Mesh
      if (!mesh.isMesh || (mesh.material as THREE.Material).side === THREE.BackSide) return
      const at = mesh.geometry.getAttribute('position')
      for (let i = 0; i < at.count; i++) {
        v.fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld)
        out.low = Math.min(out.low, v.y)
        out.on = Math.max(out.on, -v.z)
      }
    })
    figure.group.position.set(0, 0, 0)
    figure.body.rotation.set(0, 0, 0)
    return out
  }
  const all = tumbles.map((c) => ({ ...c, ...reach(c.frame) }))
  const lowest = all.reduce((a, b) => (b.low < a.low ? b : a))
  check(
    'no tumble puts any of it through the deck, whatever was hit and however it ends',
    lowest.low > -0.02,
    `lowest ${f(lowest.low)} u, ${lowest.why} at ${lowest.t.toFixed(2)}, over ${all.length} frames`,
  )
  const aboutFeet = Math.min(
    ...tumbles.map((c) => reach(c.frame, { along: c.frame.along, up: 0, side: 0 }).low),
  )
  check('control: the same turns about the feet go through it', aboutFeet < -0.2, `${f(aboutFeet)} u`)

  const flat = all.filter((c) => c.why !== 'hurdle' && c.why !== 'arch')
  const into = Math.max(...flat.map((c) => c.on))
  check(
    'flat against a wall, it is on the near side of it',
    into <= BODY_DEPTH + 0.01,
    `reaches ${f(into)} u ahead of its middle, for a wall at ${BODY_DEPTH}`,
  )
  const same = (a: number, b: number) => Math.abs(Math.sin((a - b) / 2)) < 1e-9
  check(
    'every tumble but the last life’s ends in the lean the get-up starts from',
    HITS.every((why) => {
      const end = crashFrame(why, 1, false)
      return same(end.pitch, GET_UP_LEAN) && end.roll === 0
    }) && HITS.every((why) => !same(crashFrame(why, 1, true).pitch, GET_UP_LEAN)),
  )
  const shapes = ['hurdle', 'arch', 'barrel'].map((why) =>
    crashFrame(why as (typeof HITS)[number], 0.33, false).pitch.toFixed(1),
  )
  check('a hurdle, an arch and a barrel each go their own way', new Set(shapes).size === 3, shapes.join(', '))
}
{
  const ages = Array.from({ length: 241 }, (_, i) => i / 200)
  const coins = ages.flatMap((age) =>
    Array.from({ length: SPILL_MOST }, (_, i) => ({ age, coin: spilledCoin(i, age) })),
  )
  const live = coins.flatMap((c) => (c.coin ? [{ age: c.age, ...c.coin }] : []))
  check(
    'every coin is gone before the shortest crash and get-up is over',
    SPILL_TIME < 0.88 && live.every((c) => c.age < SPILL_TIME) && live.length > 1000,
    `the last at ${Math.max(...live.map((c) => c.age)).toFixed(2)} s of 0.88`,
  )
  check(
    'and is never up the road from the runner, nor in the deck',
    live.every((c) => c.back > 0 && c.up >= 0.05),
    `${f(Math.min(...live.map((c) => c.up)))} to ${f(Math.max(...live.map((c) => c.up)))} u up`,
  )
  check(
    'a run throws what it holds, up to ten',
    spillCount(0) === 0 && spillCount(3) === 3 && spillCount(10) === 10 && spillCount(73) === SPILL_MOST,
  )
}

console.log('its joints')
{
  // A shin folds back and a forearm folds up. Either the other way is a
  // broken limb, and at this size it would only look "wrong".
  const poses: [string, Pose][] = [
    ['stand', standPose()],
    ['slide', slidePose()],
    ['hit', hitPose()],
    ['fall', fallPose()],
    ['crouch', crouchPose()],
    ...moments.map((t): [string, Pose] => [`flail ${t.toFixed(2)}`, flailPose(t)]),
    ...tumbles.map((c): [string, Pose] => [`${c.why} ${c.t.toFixed(2)}`, c.frame.pose]),
    ...[0, 0.25, 0.5, 0.75, 1].map((t): [string, Pose] => [`jump ${t}`, jumpPose(t)]),
    ...strides.map(({ phase, effort }): [string, Pose] => [`run ${phase.toFixed(1)}`, runPose(phase, effort)]),
  ]
  const broken = poses.filter(
    ([, p]) => p.kneeL > 0 || p.kneeR > 0 || p.elbowL < 0 || p.elbowR < 0 || p.kneeL < -2.5 || p.kneeR < -2.5,
  )
  check('no knee or elbow bends the wrong way in any pose', broken.length === 0, broken.map(([n]) => n).join(', '))
}
{
  const knees = phases.map((phase) => runPose(phase, 1).kneeL)
  check(
    'the knee folds as the leg comes through and is nearly straight as it drives back',
    Math.min(...knees) < -1.5 && Math.max(...knees) > -0.3,
    `${Math.min(...knees).toFixed(2)} to ${Math.max(...knees).toFixed(2)} rad`,
  )
  const uneven = phases.filter((phase) => {
    const a = runPose(phase, 1)
    const b = runPose(phase + Math.PI, 1)
    return (
      Math.abs(a.hipL - b.hipR) > 1e-9 ||
      Math.abs(a.kneeL - b.kneeR) > 1e-9 ||
      Math.abs(a.armL - b.armR) > 1e-9 ||
      Math.abs(a.outL - b.outR) > 1e-9
    )
  })
  check('and the left stride is the right one half a turn later', uneven.length === 0)
  const across = phases.filter((phase) => {
    const p = runPose(phase, 1)
    // The arm goes with the other side's leg.
    return Math.abs(Math.sin(phase)) > 0.3 && Math.sign(p.armL + 0.12) === Math.sign(Math.sin(phase))
  })
  check('and each arm swings against its own leg', across.length === 0)
}
{
  const a = standPose()
  const b = slidePose()
  const joints = Object.keys(a) as (keyof Pose)[]
  const ends = joints.every((j) => mixPose(a, b, 0)[j] === a[j] && Math.abs(mixPose(a, b, 1)[j] - b[j]) < 1e-12)
  check('easing between two poses starts on one and ends on the other', ends)
}

console.log('its colours')
{
  /** Distance in a space where a step looks like a step (OKLab), times 100. */
  const lab = (colour: number | Rgb): [number, number, number] => {
    const c = typeof colour === 'number' ? new THREE.Color(colour) : colour
    const l = Math.cbrt(0.4122214708 * c.r + 0.5363325363 * c.g + 0.0514459929 * c.b)
    const m = Math.cbrt(0.2119034982 * c.r + 0.6806995451 * c.g + 0.1073969566 * c.b)
    const s = Math.cbrt(0.0883024619 * c.r + 0.2817188376 * c.g + 0.6299787005 * c.b)
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ]
  }
  const apart = (a: number | Rgb, b: number | Rgb) => {
    const [p, q] = [lab(a), lab(b)]
    return 100 * Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
  }
  const MEANS: Record<string, number> = {
    'a hazard': 0xd06450,
    'a lane dash': 0xf0b45a,
    'a coin': 0xffc94d,
    'the best line': 0xf4fbff,
  }
  /** Pairs of a kit colour and a road colour too near to tell apart. */
  const near = (kit: Record<string, number>) =>
    Object.entries(kit).flatMap(([part, colour]) =>
      Object.entries(MEANS)
        .filter(([, taken]) => apart(colour, taken) < 5)
        .map(([what, taken]) => `${part} is ${apart(colour, taken).toFixed(1)} from ${what}`),
    )
  check('nothing it wears is a colour the road already uses', near(KIT).length === 0, near(KIT).join('; '))
  check(
    'control: soles in the best line’s white are caught',
    near({ ...KIT, pale: 0xf0f8fc }).length === 1,
    near({ ...KIT, pale: 0xf0f8fc }).join('; '),
  )

  // The parts that touch in the picture. The dark edge parts the figure from
  // the deck; inside the figure only the colours do.
  const touching: [keyof typeof KIT, keyof typeof KIT][] = [
    ['jacket', 'jacketShade'],
    ['jacket', 'pack'],
    ['jacketShade', 'hair'],
    ['jacketShade', 'packShade'],
    ['jacket', 'trousers'],
    ['jacketShade', 'trousers'],
    ['pack', 'packShade'],
    ['hair', 'hairLight'],
    ['hair', 'pale'],
    ['trousers', 'pale'],
    ['pack', 'pale'],
    ['skin', 'jacketShade'],
  ]
  const worn = OUTFITS.map((outfit) => ({ ...outfit, kit: { ...KIT, ...outfit.colours } }))
  const merged = worn.flatMap(({ id, kit }) =>
    touching
      .map(([a, b]) => ({ what: `${id}: ${a} and ${b}`, by: apart(kit[a], kit[b]) }))
      .filter(({ by }) => by < 9),
  )
  check(
    'every two parts that touch can be told apart, in every outfit',
    merged.length === 0,
    merged.map(({ what, by }) => `${what} ${by.toFixed(1)}`).join('; ') ||
      `nearest ${Math.min(...worn.flatMap(({ kit }) => touching.map(([a, b]) => apart(kit[a], kit[b])))).toFixed(1)}`,
  )
  const luma = (hex: number) => {
    const c = new THREE.Color(hex).convertLinearToSRGB()
    return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b
  }
  const dim = worn.filter(({ kit }) => luma(kit.jacket) <= DECK_LUMA + 0.3 || luma(kit.hair) >= DECK_LUMA - 0.1)
  check(
    'the jacket is brighter than every zone’s deck and the hair darker, in every outfit',
    ZONES.length === 5 && dim.length === 0,
    dim.map(({ id }) => id).join(', ') ||
      `${luma(KIT.jacket).toFixed(2)} and ${luma(KIT.hair).toFixed(2)}, for a deck of ${DECK_LUMA}`,
  )

  // The outfits (#258). The shipped one is the measure: it is known to be seen
  // on all five zones, so each other must stand as far from every one of them.
  const grounds = ZONES.flatMap((zone) => [zoneDeck(zone), zoneWall(zone)])
  const clear = (colours: Outfit['colours'], part: OutfitPart) =>
    Math.min(...grounds.map((ground) => apart(colours[part], ground)))
  const parts = Object.keys(FIRST_OUTFIT.colours) as OutfitPart[]
  const jacketClear = clear(FIRST_OUTFIT.colours, 'jacket')
  const partClear = Math.min(...parts.map((part) => clear(FIRST_OUTFIT.colours, part)))
  /** What is wrong with an outfit's colours, or nothing. */
  const faults = ({ id, colours }: Pick<Outfit, 'id' | 'colours'>) => [
    ...(clear(colours, 'jacket') < jacketClear
      ? [`${id}: the jacket is ${clear(colours, 'jacket').toFixed(1)} from the road, for ${jacketClear.toFixed(1)}`]
      : []),
    ...parts
      .filter((part) => clear(colours, part) < partClear)
      .map((part) => `${id}: ${part} is ${clear(colours, part).toFixed(1)} from the road, for ${partClear.toFixed(1)}`),
    ...near(colours).map((what) => `${id}: ${what}`),
    // The jacket is most of what is seen, so it is held further off than a trim.
    ...Object.entries(MEANS)
      .filter(([, taken]) => apart(colours.jacket, taken) < 9)
      .map(([what, taken]) => `${id}: the jacket is ${apart(colours.jacket, taken).toFixed(1)} from ${what}`),
  ]
  const wrong = OUTFITS.flatMap(faults)
  check(
    'every outfit stands as clear of all five zones as the first, and off the four taken colours',
    OUTFITS.length === 6 && wrong.length === 0,
    wrong.join('; ') ||
      OUTFITS.map(({ id, colours }) => `${id} ${clear(colours, 'jacket').toFixed(0)}`).join(', '),
  )
  const red = faults({ id: 'gala', colours: { ...FIRST_OUTFIT.colours, jacket: 0xd8473a } })
  check('control: a red jacket is caught, as a hazard and against the road', red.length >= 2, red.join('; '))
  const jackets = OUTFITS.flatMap((a, i) => OUTFITS.slice(i + 1).map((b) => apart(a.colours.jacket, b.colours.jacket)))
  check('and no two jackets are the same to look at', Math.min(...jackets) > 7, `nearest ${Math.min(...jackets).toFixed(1)}`)
}

console.log('its cost')
{
  let meshes = 0
  let triangles = 0
  figure.group.traverse((node) => {
    const mesh = node as THREE.Mesh
    if (!mesh.isMesh) return
    meshes++
    triangles += (mesh.geometry.getIndex()?.count ?? 0) / 3
  })
  check(
    'it is a few dozen draws and a few thousand triangles',
    meshes <= 32 && triangles < 16000,
    `${meshes} draws, ${triangles} triangles, at a scale of ${RUNNER_SCALE}`,
  )
}

console.log(ok ? '\nALL RUNNER CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
