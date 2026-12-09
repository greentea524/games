/**
 * Potion Sort's chapter benches (#201): each chapter is a bench of its own,
 * the potions read on all five, and no prop stands in the rack or in another.
 *
 *   npx tsx potion-sort/bench_test.ts
 */
import {
  BENCH_THEMES,
  PROP_RADIUS,
  benchFor,
  backRowZ,
  hashSeed,
  mulberry32,
  propLayout,
  rackBackEdge,
  type BenchTheme,
  type PlacedProp,
} from './bench'
import { layoutFlasks, type FlaskSlot } from './framing'
import { CHAPTERS, LEVELS } from './levels'
import { POTION_PALETTE, colorDistance, toOklab } from './palette'
import { POTION_COLORS } from './puzzle'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

// --- a bench per chapter -----------------------------------------------------

{
  const wrong: string[] = []
  CHAPTERS.forEach((c, i) => {
    for (const level of [c.start, c.start + c.count - 1]) {
      if (benchFor(level) !== BENCH_THEMES[i]) wrong.push(`L${level + 1} on ${benchFor(level).name}`)
    }
  })
  check(
    'each chapter is played on its own bench, from its first level to its last',
    BENCH_THEMES.length === CHAPTERS.length && wrong.length === 0,
    wrong.length ? wrong.join(', ') : `${CHAPTERS.length} chapters, ${BENCH_THEMES.length} benches`,
  )
}

/**
 * The closest two benches' tops. Dark woods and dark stones are near one
 * another however they are named, so this is what says a player turning a
 * chapter sees a different bench.
 */
const MIN_DESK_DISTANCE = 8

function closestDesks(themes: readonly BenchTheme[]): { distance: number; pair: string } {
  let distance = Infinity
  let pair = ''
  for (let i = 0; i < themes.length; i++) {
    for (let j = i + 1; j < themes.length; j++) {
      const d = colorDistance(themes[i].desk.tone, themes[j].desk.tone)
      if (d < distance) {
        distance = d
        pair = `${themes[i].name} / ${themes[j].name}`
      }
    }
  }
  return { distance, pair }
}

{
  const now = closestDesks(BENCH_THEMES)
  check(
    'no two chapters share a bench top',
    now.distance >= MIN_DESK_DISTANCE,
    `closest ${now.pair} at ${now.distance.toFixed(1)}`,
  )
  // Control: the five chapters as they were, one walnut bench throughout.
  const before = closestDesks(BENCH_THEMES.map(() => BENCH_THEMES[0]))
  check('  control: one bench for every chapter fails', before.distance < MIN_DESK_DISTANCE)
}

// --- the potions read on every bench -----------------------------------------

/**
 * The walnut bench shipped with crimson 25.8 from its riser shelf, the nearest
 * any potion came to it. A bench must not come much nearer to any potion.
 */
const MIN_POTION_DISTANCE = 24

function nearestPotion(theme: BenchTheme): { distance: number; what: string } {
  let distance = Infinity
  let what = ''
  for (const c of POTION_COLORS) {
    for (const [part, tone] of [
      ['top', theme.desk.tone],
      ['shelf', theme.shelf.tone],
    ] as const) {
      const d = colorDistance(POTION_PALETTE[c].base, tone)
      if (d < distance) {
        distance = d
        what = `${c} on the ${part}`
      }
    }
  }
  return { distance, what }
}

{
  const bad = BENCH_THEMES.map((t) => ({ t, ...nearestPotion(t) })).filter(
    (r) => r.distance < MIN_POTION_DISTANCE,
  )
  const worst = BENCH_THEMES.map((t) => ({ t, ...nearestPotion(t) })).sort((a, b) => a.distance - b.distance)[0]
  check(
    'every potion stands clear of every bench it is poured on',
    bad.length === 0,
    bad.length
      ? bad.map((r) => `${r.t.name}: ${r.what} at ${r.distance.toFixed(1)}`).join('; ')
      : `nearest ${worst.what} of ${worst.t.name}, at ${worst.distance.toFixed(1)}`,
  )
  const crimsonTop: BenchTheme = {
    ...BENCH_THEMES[2],
    desk: { ...BENCH_THEMES[2].desk, tone: '#b02a36' },
  }
  check(
    '  control: a crimson bench fails',
    nearestPotion(crimsonTop).distance < MIN_POTION_DISTANCE,
    `${nearestPotion(crimsonTop).what} at ${nearestPotion(crimsonTop).distance.toFixed(1)}`,
  )
}

{
  // A grain or vein is a line darker or lighter than the top it is drawn on.
  // Given the wrong way round, a bench is a flat colour with a pattern in it.
  const L = (hex: string) => toOklab(hex)[0]
  const flat = (t: BenchTheme) =>
    !(L(t.desk.dark) < L(t.desk.tone) && L(t.desk.tone) < L(t.desk.light)) ||
    !(L(t.shelf.dark) < L(t.shelf.tone) && L(t.shelf.tone) < L(t.shelf.light))
  const bad = BENCH_THEMES.filter(flat)
  check(
    'every bench has a grain darker and lighter than its own tone',
    bad.length === 0,
    bad.length ? bad.map((t) => t.name).join(', ') : 'top and shelf, all five',
  )
}

{
  // A new chapter brings something to its bench that no earlier one had.
  const seen = new Set<string>()
  const stale: string[] = []
  BENCH_THEMES.forEach((t, i) => {
    const kinds = t.props.map((p) => p.kind)
    if (i > 0 && kinds.every((k) => seen.has(k))) stale.push(t.name)
    for (const k of kinds) seen.add(k)
  })
  check(
    'every chapter after the first brings a prop no earlier bench had',
    stale.length === 0,
    stale.length ? stale.join(', ') : [...seen].join(', '),
  )
}

// --- props stand on the desk, apart, and behind the rack ---------------------

/** Clear air left between two props and between a prop and the rack. */
const GAP = 0.05

interface Footprint {
  readonly kind: string
  readonly x: number
  readonly z: number
  readonly r: number
}

function problems(props: readonly Footprint[], slots: readonly FlaskSlot[]): string[] {
  const out: string[] = []
  const edge = rackBackEdge(slots)
  for (const p of props) {
    if (p.z + p.r > edge - GAP) out.push(`${p.kind} reaches the rack (${(p.z + p.r).toFixed(2)} > ${edge.toFixed(2)})`)
    // The desk is 46 by 36 about the middle; the back wall stands at -10.25.
    if (Math.abs(p.x) + p.r > 23 || p.z - p.r < -10.25) out.push(`${p.kind} is off the desk`)
  }
  for (let i = 0; i < props.length; i++) {
    for (let j = i + 1; j < props.length; j++) {
      const a = props[i]
      const b = props[j]
      const d = Math.hypot(a.x - b.x, a.z - b.z)
      if (d < a.r + b.r + GAP) out.push(`${a.kind} and ${b.kind} overlap (${d.toFixed(2)} apart)`)
    }
  }
  return out
}

const footprints = (props: readonly PlacedProp[]): Footprint[] =>
  props.map((p) => ({ kind: p.kind, x: p.x, z: p.z, r: PROP_RADIUS[p.kind] }))

/** The screen shapes a rack is laid out for: phones upright and on their side. */
const ASPECTS = [390 / 844, 768 / 1024, 1280 / 720, 844 / 390]

{
  const found: string[] = []
  let layouts = 0
  for (let i = 0; i < LEVELS.length; i++) {
    for (const aspect of ASPECTS) {
      const slots = layoutFlasks(LEVELS[i].flasks.length, aspect)
      for (const p of problems(footprints(propLayout(slots, i, LEVELS[i].name)), slots)) {
        found.push(`L${i + 1} at ${aspect.toFixed(2)}: ${p}`)
      }
      layouts++
    }
  }
  // The Daily board is dealt on the apprentice's bench, seeded by its date.
  for (const date of ['2026-01-01', '2026-06-15', '2026-12-09', '2027-02-28']) {
    for (const aspect of ASPECTS) {
      for (const n of [7, 9, 11]) {
        const slots = layoutFlasks(n, aspect)
        for (const p of problems(footprints(propLayout(slots, 7, date)), slots)) {
          found.push(`Daily ${date}: ${p}`)
        }
        layouts++
      }
    }
  }
  check(
    'no prop stands in the rack, in another prop or off the desk',
    found.length === 0,
    found.length ? `${found.length}: ${found.slice(0, 4).join('; ')}` : `${layouts} layouts`,
  )
}

{
  // Control: the bench as #193 placed it, each prop at its own seeded offset
  // with nothing to keep the far ones off the near. Its candle could stand in
  // its cork bowl.
  function shipped(slots: readonly FlaskSlot[], levelIndex: number, name: string): Footprint[] {
    const rand = mulberry32(hashSeed(levelIndex, name))
    const propZ = backRowZ(slots) - 2.35
    const flip = rand() < 0.5 ? 1 : -1
    const out: Footprint[] = []
    // The draws in the order #193 made them: three per cork in the bowl, two
    // for the pestle's lean, one for the notebook's turn.
    for (let i = 0; i < 15; i++) rand()
    out.push({ kind: 'corkBowl', x: flip * (1.85 + rand() * 0.55), z: propZ - rand() * 0.45, r: PROP_RADIUS.corkBowl })
    rand()
    rand()
    out.push({ kind: 'mortar', x: -flip * (1.85 + rand() * 0.55), z: propZ - 0.1 - rand() * 0.4, r: PROP_RADIUS.mortar })
    out.push({ kind: 'notebook', x: (rand() - 0.5) * 1.1, z: propZ - 0.95 - rand() * 0.35, r: PROP_RADIUS.notebook })
    rand()
    if (levelIndex >= 4) {
      out.push({ kind: 'candle', x: flip * (3.05 + rand() * 0.4), z: propZ - 0.65 - rand() * 0.4, r: PROP_RADIUS.candle })
    }
    if (levelIndex >= 9) {
      for (let i = 0; i < 2; i++) {
        out.push({ kind: 'weight', x: -flip * (2.85 + i * 0.42), z: propZ - 0.7 - i * 0.15, r: 0.19 })
      }
    }
    return out
  }
  let bad = 0
  for (let i = 0; i < 15; i++) {
    const slots = layoutFlasks(LEVELS[i].flasks.length, 1280 / 720)
    if (problems(shipped(slots, i, LEVELS[i].name), slots).length > 0) bad++
  }
  check('  control: the bench as it shipped puts props in one another', bad > 0, `${bad} of 15 levels`)

  const slots = layoutFlasks(8, 390 / 844)
  const inRack = problems([{ kind: 'mortar', x: 0, z: backRowZ(slots), r: PROP_RADIUS.mortar }], slots)
  check('  control: a prop in the rack fails', inRack.length > 0, inRack[0])
}

console.log(ok ? '\nALL BENCH CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
