// Deep Signal's colours, held to rules (#203).
//
//   npx tsx voxel-digger/palette_test.ts
//
// What the player reads the round by — the rock a vein is made of, a
// reading's band, a cache, and its glow through the rock — has to stand
// clear of every rock it can be seen against. Each rule is run on the
// palette and on a staged colour that breaks it: a rule that cannot fail
// holds nothing.
import { contrast, distance, mix } from '../shared/colour'
import { BEDROCK, GRANITE, SOIL } from './hunt'
import { CACHE, DIGGER, GLOW, HOLE, READING, ROCK, SOIL_LAYERS, STAKE, YARD_COLOURS, bandOf, readingLabel, soilAt, type Band } from './palette'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`

// The floors are the game as it shipped before the hunt, which the touch
// suite already measured on screen: its orange find in its one brown rock,
// and its glow at half opacity over that rock. What the player reads now must
// stand at least that far from *every* rock, not just the one.
const SHIPPED = { rock: 0x8d8271, find: 0xe8a63a, glow: 0xffb040, opacity: 0.5 }
/** OKLab distance, times 100. About 2 is the least an eye can tell apart. */
const CLEAR_OF_ROCK = distance(SHIPPED.find, SHIPPED.rock)
const GLOW_SHOWS = distance(mix(SHIPPED.rock, SHIPPED.glow, SHIPPED.opacity), SHIPPED.rock)
const ROCKS_APART = 15
const BANDS_APART = 20
const INK_CONTRAST = 4.5

/** Two colours of ground that run into each other, told apart where they meet: twice what an eye can just tell. */
const LAYERS_APART = 4

/**
 * Everything a cube of the plot can be drawn as: each layer of the soil
 * (#216), granite and bedrock. A rule about "every rock" is about all five.
 */
type Ground = Record<string, number>
const GROUND: Ground = {
  ...Object.fromEntries(SOIL_LAYERS.map((l) => [l.name, l.colour])),
  granite: ROCK[GRANITE],
  bedrock: ROCK[BEDROCK],
}
const SOILS = SOIL_LAYERS.map((l) => l.name)
const rocks = Object.keys(GROUND)
/** What a spade goes through: all of it but bedrock. */
const DUG = rocks.filter((n) => n !== 'bedrock')

/** The nearest any rock comes to a colour, and which. */
const nearestRock = (colour: number, palette: Ground = GROUND) => {
  let best = { name: '', d: Infinity }
  for (const name of rocks) {
    const d = distance(colour, palette[name])
    if (d < best.d) best = { name, d }
  }
  return best
}

// --- the rock ----------------------------------------------------------------------

{
  // Two layers of soil dig alike, so they need only be seen to differ. Any
  // other two do not.
  const pairs = (palette: Ground) => {
    let least = Infinity
    for (let i = 0; i < rocks.length; i++) {
      for (let j = i + 1; j < rocks.length; j++) {
        if (SOILS.includes(rocks[i]) && SOILS.includes(rocks[j])) continue
        least = Math.min(least, distance(palette[rocks[i]], palette[rocks[j]]))
      }
    }
    return least
  }
  check(
    'granite and bedrock are told from each other and from every layer of soil, so a vein can be planned around',
    pairs(GROUND) >= ROCKS_APART,
    `nearest pair ${pairs(GROUND).toFixed(1)}`,
  )
  const layers = (names: number[]) => Math.min(...names.slice(1).map((c, i) => distance(c, names[i])))
  const soils = SOIL_LAYERS.map((l) => l.colour)
  check(
    'and each layer of soil from the one under it, so a pit’s wall reads as a cut through layers',
    layers(soils) >= LAYERS_APART,
    `nearest ${layers(soils).toFixed(1)}`,
  )
  check('and one soil a little darker for each layer fails', layers([0x6e552c, 0x6a522a, 0x665028]) < LAYERS_APART)
  check(
    'the depths the layers start at go down, and a depth finds its own',
    SOIL_LAYERS[0].from === 0 && SOIL_LAYERS.every((l, i) => i === 0 || l.from > SOIL_LAYERS[i - 1].from) && SOIL_LAYERS.every((l) => soilAt(l.from + 0.01) === l.colour),
  )
  check('and the soil a clod is thrown in is the topsoil, before any depth is asked', ROCK[SOIL] === SOIL_LAYERS[0].colour)
  // The control: granite as a brown stone a shade off the soil.
  const control = { ...GROUND, granite: 0x7a5636 }
  check('and a granite near the soil’s colour fails', pairs(control) < ROCKS_APART, `${pairs(control).toFixed(1)}`)
}

// --- the readings ----------------------------------------------------------------------

{
  const bands: Band[] = ['hot', 'warm', 'cool', 'none']
  check(
    'a reading’s band is 1–2 hot, 3–4 warm, 5–6 cool, and none past range',
    [1, 2].every((v) => bandOf(v) === 'hot') &&
      [3, 4].every((v) => bandOf(v) === 'warm') &&
      [5, 6].every((v) => bandOf(v) === 'cool') &&
      bandOf(null) === 'none',
  )
  check(
    'and every reading says something, not only a colour',
    [1, 2, 3, 4, 5, 6].every((v) => readingLabel(v) === String(v)) && readingLabel(null) === '—',
  )
  const worst = bands.map((band) => ({ band, ...nearestRock(READING[band].fill) })).sort((a, b) => a.d - b.d)[0]
  check(
    'every reading’s marker stands clear of every rock',
    worst.d >= CLEAR_OF_ROCK,
    `nearest is ${worst.band} to ${worst.name}, ${worst.d.toFixed(1)}`,
  )
  const grey = nearestRock(0xa8a6a4, { ...GROUND, granite: 0x9c9a98 })
  check('and a grey blank on a grey granite fails', grey.d < CLEAR_OF_ROCK, `${grey.d.toFixed(1)}`)

  let least = { pair: '', d: Infinity }
  for (let i = 0; i < bands.length; i++) {
    for (let j = i + 1; j < bands.length; j++) {
      const d = distance(READING[bands[i]].fill, READING[bands[j]].fill)
      if (d < least.d) least = { pair: `${bands[i]}/${bands[j]}`, d }
    }
  }
  check('the four bands are told apart', least.d >= BANDS_APART, `nearest ${least.pair}, ${least.d.toFixed(1)}`)
  check(
    'and an amber hot beside the warm fails',
    distance(0xf08a2f, READING.warm.fill) < BANDS_APART,
    `${distance(0xf08a2f, READING.warm.fill).toFixed(1)}`,
  )

  const inks = bands.map((band) => ({ band, ratio: contrast(READING[band].fill, READING[band].ink) }))
  const faint = inks.sort((a, b) => a.ratio - b.ratio)[0]
  check(
    `every reading’s number is drawn at ${INK_CONTRAST}:1 or better on its marker`,
    faint.ratio >= INK_CONTRAST,
    `faintest ${faint.band}, ${faint.ratio.toFixed(2)}:1`,
  )
  check('and white on the amber fails', contrast(READING.warm.fill, 0xffffff) < INK_CONTRAST)
}

// --- the caches ---------------------------------------------------------------------------

{
  const worst = (Object.keys(CACHE) as (keyof typeof CACHE)[])
    .map((kind) => ({ kind, ...nearestRock(CACHE[kind].body) }))
    .sort((a, b) => a.d - b.d)[0]
  check(
    'every cache stands clear of every rock',
    worst.d >= CLEAR_OF_ROCK,
    `nearest is the ${worst.kind} to ${worst.name}, ${worst.d.toFixed(1)}`,
  )
  const wooden = nearestRock(0x7a4a28)
  check('and a wooden chest in the soil fails', wooden.d < CLEAR_OF_ROCK, `${wooden.name}, ${wooden.d.toFixed(1)}`)
}

// --- the glow --------------------------------------------------------------------------------
//
// The glow is drawn over the rock in front of a cache, half see-through, so
// what the eye gets is the two mixed. That mix must stand clear of the rock
// it is on, for every rock, for both the found glow and the missed one.

{
  const shows = (glow: number, opacity: number) =>
    rocks
      .map((name) => ({ name, d: distance(mix(GROUND[name], glow, opacity), GROUND[name]) }))
      .sort((a, b) => a.d - b.d)[0]
  for (const [name, colour] of [
    ['found', GLOW.found],
    ['missed', GLOW.missed],
  ] as const) {
    const w = shows(colour, GLOW.opacity)
    check(`a ${name} cache’s glow shows on every rock`, w.d >= GLOW_SHOWS, `faintest on ${w.name}, ${w.d.toFixed(1)}`)
  }
  const faint = shows(GLOW.found, 0.12)
  check('and a glow at an eighth opacity fails', faint.d < GLOW_SHOWS, `on ${faint.name}, ${faint.d.toFixed(1)}`)
  const apart = rocks.map((name) =>
    distance(mix(GROUND[name], GLOW.found, GLOW.opacity), mix(GROUND[name], GLOW.missed, GLOW.opacity)),
  )
  check(
    'and a found cache’s glow is told from a missed one’s on every rock',
    Math.min(...apart) >= GLOW_SHOWS,
    `nearest ${Math.min(...apart).toFixed(1)}`,
  )
}

// --- the yard and the digger (#215) -----------------------------------------------

{
  const lawnFrom = (lawn: number) => Math.min(...DUG.map((name) => distance(lawn, GROUND[name])))
  const turfs = Object.values(YARD_COLOURS)
  check(
    'the lawn and the plot’s turf are told from the ground a spade goes through, as the rocks are from each other',
    Math.min(lawnFrom(YARD_COLOURS.lawn), lawnFrom(YARD_COLOURS.plot)) >= ROCKS_APART,
    `${lawnFrom(YARD_COLOURS.lawn).toFixed(1)}, ${lawnFrom(YARD_COLOURS.plot).toFixed(1)}`,
  )
  // The turf's cut edge is only ever drawn over topsoil.
  const edgeFrom = (edge: number) => distance(edge, GROUND.topsoil)
  check('and the turf’s cut edge from the topsoil under it', edgeFrom(YARD_COLOURS.turfEdge) >= ROCKS_APART, edgeFrom(YARD_COLOURS.turfEdge).toFixed(1))
  check('and #215’s darker edge fails', edgeFrom(0x3c5a26) < ROCKS_APART, edgeFrom(0x3c5a26).toFixed(1))
  check('and a lawn in the soil’s brown fails', lawnFrom(0x5e4630) < ROCKS_APART, `${lawnFrom(0x5e4630).toFixed(1)}`)

  const caches = Object.values(CACHE).flatMap((c) => [c.body, c.trim])
  const marks = [...Object.values(READING).map((r) => r.fill), GLOW.found, GLOW.missed]
  const overallsFrom = (colour: number) => ({
    ground: Math.min(nearestRock(colour).d, ...turfs.map((t) => distance(colour, t)), ...caches.map((c) => distance(colour, c))),
    marks: Math.min(...marks.map((m) => distance(colour, m))),
  })
  const worn = overallsFrom(DIGGER.overalls)
  check(
    'the digger’s overalls stand clear of every layer, granite, bedrock, the turf and every cache',
    worn.ground >= CLEAR_OF_ROCK,
    `nearest ${worn.ground.toFixed(1)} of ${CLEAR_OF_ROCK.toFixed(1)}`,
  )
  check(
    'and of every reading and both glows, as the rocks are from each other',
    worn.marks >= ROCKS_APART,
    `nearest ${worn.marks.toFixed(1)} of ${ROCKS_APART}`,
  )
  const green = overallsFrom(0x34ac30)
  check('control: #212’s green suit is lost on the lawn', green.ground < CLEAR_OF_ROCK, `${green.ground.toFixed(1)}`)
  const orange = overallsFrom(0xe36b2b)
  check('control: orange overalls sit on the warm reading', orange.marks < ROCKS_APART, `${orange.marks.toFixed(1)}`)
}

// --- the stakes (#216) ----------------------------------------------------------
//
// In the survey a reading is a flag on a garden stake. The flag is the
// reading's marker, held above; what is new is that it flies over turf, and
// its stake stands in whatever the hole is cut in.

{
  const stands = [...rocks.map((n) => GROUND[n]), ...Object.values(YARD_COLOURS)]
  const from = (colour: number) => Math.min(...stands.map((s) => distance(colour, s)))
  check('a stake stands clear of every layer, granite, bedrock and the turf', from(STAKE) >= CLEAR_OF_ROCK, `nearest ${from(STAKE).toFixed(1)} of ${CLEAR_OF_ROCK.toFixed(1)}`)
  check('and one of the spade handle’s brown fails', from(DIGGER.handle) < CLEAR_OF_ROCK, `${from(DIGGER.handle).toFixed(1)}`)
  const turfs = Object.values(YARD_COLOURS)
  const flags = Object.entries(READING).map(([band, r]) => ({ band, d: Math.min(...turfs.map((t) => distance(r.fill, t))) })).sort((a, b) => a.d - b.d)
  check('and every flag stands clear of the turf it flies over', flags[0].d >= CLEAR_OF_ROCK, `nearest ${flags[0].band}, ${flags[0].d.toFixed(1)}`)
  const leaf = Math.min(...turfs.map((t) => distance(0x3aa648, t)))
  check('and a green flag fails', leaf < CLEAR_OF_ROCK, `${leaf.toFixed(1)}`)
  // The bars a hole's colour is told by on every rock hold beside the turf at its rim too.
  const rims = Object.values(HOLE.tint).flatMap((t) => DUG.map((n) => mix(GROUND[n], t, HOLE.share)))
  const rim = Math.min(...rims.flatMap((h) => turfs.map((t) => distance(h, t))))
  check('a hole’s colour stands clear of the turf at its rim', rim >= CLEAR_OF_ROCK, `nearest ${rim.toFixed(1)}`)
}

// --- a hole in its reading's colour (#215) -----------------------------------------
//
// A dug hole's soil and granite are tinted toward its band, and that is all
// that is left of a reading on the yard once its number goes. So on every rock
// a spade goes through, the tint must show on the rock, the three bands must
// be told apart as the rocks are, and none may be taken for a cache or a
// cache's glow. Bedrock is left plain (palette.ts), so it is not held here.

{
  type Tints = typeof HOLE.tint
  const dug = DUG
  const bandsOf = (tints: Tints) => Object.entries(tints) as [string, number][]
  const marks: [string, number][] = [
    ...Object.entries(CACHE).flatMap(([kind, c]) => [[`${kind} body`, c.body], [`${kind} trim`, c.trim]] as [string, number][]),
    ...rocks.flatMap((name) => [
      [`found glow on ${name}`, mix(GROUND[name], GLOW.found, GLOW.opacity)] as [string, number],
      [`missed glow on ${name}`, mix(GROUND[name], GLOW.missed, GLOW.opacity)] as [string, number],
    ]),
  ]
  const measure = (tints: Tints, share: number) => {
    let shows = { d: Infinity, at: '' }
    let apart = { d: Infinity, at: '' }
    let clear = { d: Infinity, at: '' }
    for (const rockName of dug) {
      const holes = bandsOf(tints).map(([band, colour]) => [band, mix(GROUND[rockName], colour, share)] as const)
      for (const [band, hole] of holes) {
        const d = distance(hole, GROUND[rockName])
        if (d < shows.d) shows = { d, at: `${band} on ${rockName}` }
        for (const [mark, colour] of marks) {
          const m = distance(hole, colour)
          if (m < clear.d) clear = { d: m, at: `${band} on ${rockName} to the ${mark}` }
        }
      }
      for (let i = 0; i < holes.length; i++) {
        for (let j = i + 1; j < holes.length; j++) {
          const d = distance(holes[i][1], holes[j][1])
          if (d < apart.d) apart = { d, at: `${holes[i][0]}/${holes[j][0]} on ${rockName}` }
        }
      }
    }
    return { shows, apart, clear }
  }
  const held = measure(HOLE.tint, HOLE.share)
  check(
    'a hole’s colour shows on every rock a spade goes through, as a glow does',
    held.shows.d >= GLOW_SHOWS,
    `faintest ${held.shows.at}, ${held.shows.d.toFixed(1)} of ${GLOW_SHOWS.toFixed(1)}`,
  )
  const faint = measure(HOLE.tint, 0.3)
  check('control: the same colours mixed in at 0.3 do not show', faint.shows.d < GLOW_SHOWS, `${faint.shows.at}, ${faint.shows.d.toFixed(1)}`)
  check(
    'and the three bands’ holes are told apart on every rock, as the rocks are',
    held.apart.d >= ROCKS_APART,
    `nearest ${held.apart.at}, ${held.apart.d.toFixed(1)} of ${ROCKS_APART}`,
  )
  check(
    'and no hole is taken for a cache or a cache’s glow',
    held.clear.d >= GLOW_SHOWS,
    `nearest ${held.clear.at}, ${held.clear.d.toFixed(1)} of ${GLOW_SHOWS.toFixed(1)}`,
  )
  const markers = { hot: READING.hot.fill, warm: READING.warm.fill, cool: READING.cool.fill }
  const plain = measure(markers, HOLE.share)
  check(
    'control: the markers’ own colours, mixed in as strongly, are taken for one',
    plain.clear.d < GLOW_SHOWS,
    `${plain.clear.at}, ${plain.clear.d.toFixed(1)}`,
  )
  const near = measure({ ...HOLE.tint, warm: 0xff6f20 }, HOLE.share)
  check('control: an orange as near the red as the amber is to it fails the bands', near.apart.d < ROCKS_APART, `${near.apart.at}, ${near.apart.d.toFixed(1)}`)
}

console.log(
  `\n  rock: ${rocks.map((n) => `${n} ${hex(GROUND[n])}`).join(', ')}; ` +
    `floors: clear of rock ${CLEAR_OF_ROCK.toFixed(1)}, glow ${GLOW_SHOWS.toFixed(1)}`,
)

if (!ok) {
  console.log('\nPALETTE CHECKS FAILED')
  process.exit(1)
}
console.log('\nALL PALETTE CHECKS PASS')
