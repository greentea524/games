// The quick scoop solver against the plain one it came from.
//
//   npx tsx voxel-digger/plan_test.ts
//
// `planScoop` plays every deal before the game shows it, so it was made
// quick. It has to be the same solver: ties decide which cube it scoops, one
// scoop chosen differently can turn a fair deal into one thrown away, and
// then a seed deals another round. The plain solver it replaced is kept below
// as the definition, a little shortened. It asks about every cell of the
// plot, cell by cell, and `planScoop` is held to it scoop for scoop.
import { PLOT, cellCount, neighbours, onSurface, topOf, unkey } from './block'
import {
  GRANITE,
  READING_RANGE,
  believedGround,
  isDiggable,
  isVisible,
  manhattan,
  type Ground,
  type Reading,
  type View,
} from './hunt'
import { dealLayout, generateLayout, mixSeed, mulberry32 } from './generate'
import { planScoop, playScoops, reachableScoops, spaceOf } from './solve'
import { standsToDig } from './walk'

const FULL = process.env.FULL === '1'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

// --- the definition ------------------------------------------------------------------

function explained(view: View, r: Reading): boolean {
  return view.foundCells.some(
    (cells, i) => cells !== null && !r.found[i] && cells.some((k) => manhattan(view.block, r.at, k) === r.value),
  )
}

/** The cells that could still hold part of a cache, each with how many unexplained readings point at it. */
function inQuestion(view: View): Map<number, number> {
  const b = view.block
  const found = new Set(view.foundCells.flatMap((cells) => cells ?? []))
  const open = view.readings.filter((r) => r.value !== null && !explained(view, r))
  const out = new Map<number, number>()
  for (let k = 0; k < cellCount(b); k++) {
    if (isVisible(b, view.removed, k) || onSurface(b, k) || view.removed.has(k) || found.has(k)) continue
    const near = (r: Reading) => manhattan(b, r.at, k)
    if (view.readings.some((r) => (r.value === null ? near(r) <= READING_RANGE : near(r) < r.value))) continue
    out.set(k, open.filter((r) => near(r) === r.value).length)
  }
  return out
}

/** The cubes a scoop can take now from somewhere the digger can stand. */
function inReach(view: View, g: Ground): number[] {
  const space = spaceOf(view)
  const out: number[] = []
  for (let k = 0; k < cellCount(view.block); k++) {
    if (!isDiggable(g, k)) continue
    const c = unkey(view.block, k)
    if (c.y === topOf(view.block) || standsToDig(space, c.x, c.y, c.z).length > 0) out.push(k)
  }
  return out
}

/** The fewest scoops to dig each cube out from the cubes in reach, and the cube before it on the way. */
function runsFrom(view: View, g: Ground, costs: number[], sources: number[]) {
  const dist = costs.map(() => Infinity)
  const via = costs.map(() => -1)
  const buckets: number[][] = []
  const push = (k: number, d: number) => (buckets[d] ??= []).push(k)
  for (const k of sources) {
    dist[k] = costs[k]
    push(k, costs[k])
  }
  for (let d = 0; d < buckets.length; d++) {
    for (const c of buckets[d] ?? []) {
      if (dist[c] !== d) continue
      for (const n of neighbours(view.block, c)) {
        if (g.removed.has(n) || d + costs[n] >= dist[n]) continue
        dist[n] = d + costs[n]
        via[n] = c
        push(n, dist[n])
      }
    }
  }
  return { dist, via }
}

/** The next scoop. `otherTies` takes the last of equals in place of the first: the control. */
function planPlainly(view: View, otherTies = false): number | null {
  const b = view.block
  const g = believedGround(view)
  const cells = inQuestion(view)
  if (cells.size === 0) return null
  const sources = inReach(view, g)
  if (sources.length === 0) return null
  const costs = Array.from({ length: cellCount(b) }, (_, k) =>
    g.removed.has(k) ? 0 : g.solid(k) ? Infinity : g.rock(k) === GRANITE && !view.cracked.has(k) ? 2 : 1,
  )
  const { dist, via } = runsFrom(view, g, costs, sources)
  const firstOf = (k: number) => {
    while (via[k] !== -1) k = via[k]
    return k
  }
  const beats = (a: number, z: number) => a > z || (otherTies && a === z)
  /** The cube whose scoop brings `t` into sight most cheaply, and what the run to it costs. */
  const revealer = (t: number): { cell: number; cost: number } | null => {
    let best: { cell: number; cost: number } | null = null
    for (const n of neighbours(b, t)) if (dist[n] < (best?.cost ?? Infinity)) best = { cell: n, cost: dist[n] }
    return best
  }
  const coverOf = (n: number) => neighbours(b, n).reduce((sum, m) => sum + (cells.get(m) ?? 0), 0)

  // Chase a reading.
  for (let want = Math.max(...cells.values()); want > 0; want--) {
    let best: { cell: number; cost: number; cover: number } | null = null
    for (const [k, w] of cells) {
      const r = w === want ? revealer(k) : null
      if (!r) continue
      const cover = coverOf(r.cell)
      if (!best || r.cost < best.cost || (r.cost === best.cost && beats(cover, best.cover))) best = { ...r, cover }
    }
    if (best) return firstOf(best.cell)
  }

  // Listen.
  let listen: number | null = null
  let bestValue = 0
  const keys = [...cells.keys()]
  for (const s of sources) {
    let covered = 0
    for (const k of keys) if (manhattan(b, s, k) <= READING_RANGE) covered++
    const value = covered / costs[s]
    if (value > 0 && beats(value, bestValue)) {
      bestValue = value
      listen = s
    }
  }
  if (listen !== null) return listen

  // Nothing a scoop in reach can hear: head for the nearest cell in question.
  let nearest: { cell: number; cost: number } | null = null
  for (const k of cells.keys()) {
    const r = revealer(k)
    if (r && r.cost < (nearest?.cost ?? Infinity)) nearest = r
  }
  return nearest ? firstOf(nearest.cell) : null
}

// --- scoop for scoop -------------------------------------------------------------------

/**
 * Plays raw deals, fair or not, asking both before every scoop. `wander` is
 * how often the scoop taken is any cube in reach, so that the solver is asked
 * from holes it would never dig itself.
 */
function sideBySide(rounds: number, wander: number) {
  let asked = 0
  let differed = 0
  let otherTies = 0
  let stale = 0
  let unseen = 0
  for (let seed = 0; seed < rounds; seed++) {
    const layout = dealLayout(mixSeed(seed, 0), PLOT)
    if (!layout) continue
    const rand = mulberry32(seed)
    playScoops(layout, (view, reach) => {
      // What it is told of the rock, and how often it asks for a cell nobody can see.
      const seen = (k: number) => {
        if (!isVisible(PLOT, view.removed, k)) unseen++
        return view.seen(k)
      }
      const k = planScoop({ ...view, seen }, reach)
      const plain = planPlainly(view)
      const near = inReach(view, believedGround(view))
      asked++
      if (k !== plain) differed++
      if (seed < 2 && k !== planPlainly(view, true)) otherTies++
      if (reachableScoops(view, undefined, undefined, reach).join() !== near.join()) stale++
      return rand() < wander && near.length ? near[Math.floor(rand() * near.length)] : plain
    })
  }
  return { asked, differed, otherTies, stale, unseen }
}

{
  const own = sideBySide(FULL ? 40 : 5, 0)
  check('the solver takes every scoop its definition takes', own.asked > 0 && own.differed === 0, `${own.asked} scoops`)
  const led = sideBySide(FULL ? 40 : 5, 0.7)
  check('and from holes it would not have dug', led.asked > 0 && led.differed === 0, `${led.asked} scoops`)
  check(
    'the control: the same definition with its ties broken the other way does not',
    own.otherTies > 0 && led.otherTies > 0,
    `${own.otherTies + led.otherTies} scoops differ`,
  )
  check(
    'what it remembers of the reach between scoops is what it would work out afresh',
    own.stale + led.stale === 0,
    `${own.stale + led.stale} scoops with a stale memory`,
  )
  // What it was slow for: the rock of every cell, asked again for each thing
  // it wanted to know, most of them out of sight.
  check('and it asks for the rock of no cell out of sight', own.unseen + led.unseen === 0, `${own.unseen + led.unseen} asked for`)
}

{
  // The rounds the game deals did not move: a digest of the plot's first
  // forty, taken before the solver was made quick.
  let h = 0x811c9dc5
  for (let seed = 0; seed < 40; seed++) {
    const { layout, attempts } = generateLayout(seed, PLOT)
    for (const v of [attempts, ...layout.rock, ...layout.caches.flatMap((c) => c.cells)]) {
      h = Math.imul(h ^ v, 0x01000193) >>> 0
    }
  }
  check('the plot’s first forty deals are the ones it always dealt', h.toString(16) === '91cc4aa8', h.toString(16))
}

if (!ok) {
  console.log('\nPLAN CHECKS FAILED')
  process.exit(1)
}
console.log('\nALL PLAN CHECKS PASS')
