// Deep Signal's layouts (#202).
//
//   npx tsx voxel-digger/generate_test.ts
//
// What the generator deals: the same round for the same seed, rock and
// caches by the rules, and only rounds a player who reads the detector can
// clear. The last is checked by playing every round dealt again, apart from
// the generator, and the generator is shown to need the check: dealing
// without it hands out rounds the solver cannot clear.
import { BLOCK, PLOT, cellCount, heightOf, key, onSurface, unkey } from './block'
import { BEDROCK, CACHE_SPECS, GRANITE, blankLayout, manhattan, type Layout } from './hunt'
import { MAX_ATTEMPTS, MIN_APART, dealLayout, generateLayout, isFair, isReachable, mixSeed } from './generate'
import { play, playScoops } from './solve'

const FULL = process.env.FULL === '1'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const b = BLOCK
const mid = (b.size - 1) / 2
const at = (x: number, y: number, z: number) => key(b, x, y, z)
const same = (p: Layout, q: Layout) =>
  p.rock.every((r, i) => r === q.rock[i]) && JSON.stringify(p.caches) === JSON.stringify(q.caches)

{
  const a = generateLayout(17).layout
  const c = generateLayout(17).layout
  const d = generateLayout(18).layout
  check('the same seed deals the same round', same(a, c))
  check('and another seed another', !same(a, d))
}

const SEEDS = FULL ? 200 : 40
const VERIFY_CUBE = FULL ? SEEDS : 12
const dealt: Layout[] = []
let attempts = 0
let worst = 0
let ms = 0
for (let seed = 0; seed < SEEDS; seed++) {
  const t = performance.now()
  const r = generateLayout(seed)
  ms += performance.now() - t
  dealt.push(r.layout)
  attempts += r.attempts
  worst = Math.max(worst, r.attempts)
}

{
  const unfair = dealt.filter((layout, i) => !isReachable(layout) || (i < VERIFY_CUBE && !play(layout).cleared)).length
  check(
    `every round dealt for ${SEEDS} seeds is reachable, and ${VERIFY_CUBE} played again apart from the generator are cleared`,
    unfair === 0,
    `${unfair} not cleared`,
  )
  check(
    'and the generator rarely throws a deal away: the rules are not fighting it',
    attempts / SEEDS <= 1.4 && worst < MAX_ATTEMPTS,
    `${(attempts / SEEDS).toFixed(2)} deals a round on average, ${worst} at worst; ${(ms / SEEDS).toFixed(0)} ms a round here`,
  )
  // The control: the same seeds' first deals, with no fairness check. Some
  // are rounds the solver cannot clear, so the check above is doing work.
  let raw = 0
  let rawUnfair = 0
  for (let seed = 0; seed < SEEDS; seed++) {
    const layout = dealLayout(mixSeed(seed, 0))
    if (!layout) continue
    raw++
    if (!isFair(layout)) rawUnfair++
  }
  check('dealing without the check hands out rounds the solver cannot clear', rawUnfair > 0, `${rawUnfair} of ${raw}`)
}

// --- the rules of a deal ---------------------------------------------------------------

{
  const inner = Math.floor((b.size - 5) / 2)
  const isInner = (k: number) => {
    const c = unkey(b, k)
    return [c.x, c.y, c.z].every((v) => v >= inner && v <= inner + 4)
  }
  const problems: string[] = []
  dealt.forEach((layout, seed) => {
    const kinds = layout.caches.map((c) => c.kind).join()
    if (kinds !== CACHE_SPECS.map((s) => s.kind).join()) problems.push(`${seed}: caches ${kinds}`)
    for (const cache of layout.caches) {
      if (cache.cells.some((k) => onSurface(b, k))) problems.push(`${seed}: ${cache.kind} on the surface`)
      if (cache.cells.some((k) => layout.rock[k] !== 0)) problems.push(`${seed}: ${cache.kind} not in soil`)
      if (cache.kind === 'gem' && !cache.cells.every(isInner)) problems.push(`${seed}: gem outside the inner 5×5×5`)
      if (cache.kind === 'chest') {
        const cs = cache.cells.map((k) => unkey(b, k))
        const span = (f: (c: { x: number; y: number; z: number }) => number) =>
          Math.max(...cs.map(f)) - Math.min(...cs.map(f))
        if (new Set(cache.cells).size !== 4 || span((c) => c.x) !== 1 || span((c) => c.z) !== 1 || span((c) => c.y) !== 0) {
          problems.push(`${seed}: chest is not two by two, one high`)
        }
      }
    }
    for (let i = 0; i < layout.caches.length; i++) {
      for (let j = i + 1; j < layout.caches.length; j++) {
        const near = Math.min(
          ...layout.caches[i].cells.flatMap((p) => layout.caches[j].cells.map((q) => manhattan(b, p, q))),
        )
        if (near < MIN_APART) problems.push(`${seed}: caches ${near} apart`)
      }
    }
    for (let k = 0; k < b.size ** 3; k++) {
      if (layout.rock[k] === BEDROCK && onSurface(b, k)) {
        problems.push(`${seed}: bedrock on the surface`)
        break
      }
    }
  })
  check(
    'every deal buries one of each cache below the surface, in soil, apart, the gem in the middle and the chest flat',
    problems.length === 0,
    problems.slice(0, 3).join('; ') || `${SEEDS} deals`,
  )
  const share = (rock: number) =>
    dealt.reduce((n, layout) => n + layout.rock.filter((r) => r === rock).length, 0) / (SEEDS * b.size ** 3)
  check(
    'and has rock to plan around: granite and bedrock in every deal',
    dealt.every((l) => l.rock.includes(GRANITE) && l.rock.includes(BEDROCK)),
    `granite ${(100 * share(GRANITE)).toFixed(1)}%, bedrock ${(100 * share(BEDROCK)).toFixed(1)}% of the block`,
  )
}

// --- reachability -----------------------------------------------------------------------

{
  const gem = at(mid, mid, mid)
  const shell = [at(mid + 1, mid, mid), at(mid - 1, mid, mid), at(mid, mid + 1, mid), at(mid, mid - 1, mid), at(mid, mid, mid + 1), at(mid, mid, mid - 1)]
  const build = (walls: number[]): Layout => {
    const layout = blankLayout(b)
    for (const k of walls) layout.rock[k] = BEDROCK
    return {
      ...layout,
      caches: [
        { kind: 'coin', cells: [at(2, 2, 2)] },
        { kind: 'chest', cells: [at(9, 2, 9), at(10, 2, 9), at(9, 2, 10), at(10, 2, 10)] },
        { kind: 'gem', cells: [gem] },
      ],
    }
  }
  check('a gem sealed in bedrock is unreachable, and not fair', !isReachable(build(shell)) && !isFair(build(shell)))
  check('with one side of the shell open it is reachable', isReachable(build(shell.slice(1))))
}

// --- the cube's deals did not move (#214) ----------------------------------------------
//
// The plot is dealt by the same code laid out per axis. The cube's deals
// must come out exactly as they did: seed 7 is the touch suite's and the hub
// card's. A digest of the first twenty, pinned from before the plot was added.

{
  const lines: string[] = []
  for (let seed = 0; seed < 20; seed++) {
    const layout = dealLayout(mixSeed(seed, 0))
    if (!layout) {
      lines.push(`${seed}:null`)
      continue
    }
    const rock = layout.rock.reduce((a, r, i) => (a * 31 + r * (i + 1)) % 1000000007, 7)
    lines.push(`${seed}:${layout.rock.length}:${rock}:${JSON.stringify(layout.caches)}`)
  }
  let h = 0x811c9dc5
  for (const ch of lines.join('\n')) {
    h ^= ch.charCodeAt(0)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  check('the cube’s first twenty deals are the ones it always dealt', h.toString(16) === '6ce8b80b', h.toString(16))
}

// --- the plot (#214) -----------------------------------------------------------------------

{
  const p = PLOT
  const top = heightOf(p) - 1
  const PLOTS = FULL ? 60 : 20
  const VERIFY_PLOT = FULL ? PLOTS : 8
  const plots: Layout[] = []
  let plotAttempts = 0
  let plotWorst = 0
  const started = performance.now()
  for (let seed = 0; seed < PLOTS; seed++) {
    const r = generateLayout(seed, p)
    plots.push(r.layout)
    plotAttempts += r.attempts
    plotWorst = Math.max(plotWorst, r.attempts)
  }
  const unfair = plots.filter((layout, i) => !isReachable(layout) || (i < VERIFY_PLOT && !playScoops(layout).cleared)).length
  check(
    `every plot dealt for ${PLOTS} seeds is reachable, and ${VERIFY_PLOT} played again apart from the generator are cleared`,
    unfair === 0 && plots.every((l) => l.block === p),
    `${unfair} not cleared`,
  )
  check(
    'and the generator rarely throws a plot away',
    plotAttempts / PLOTS <= 1.4 && plotWorst < MAX_ATTEMPTS,
    `${(plotAttempts / PLOTS).toFixed(2)} deals a round on average, ${plotWorst} at worst; ${((performance.now() - started) / PLOTS).toFixed(0)} ms a round here`,
  )
  let raw = 0
  let rawUnfair = 0
  for (let seed = 0; seed < PLOTS; seed++) {
    const layout = dealLayout(mixSeed(seed, 0), p)
    if (!layout) continue
    raw++
    if (!isFair(layout)) rawUnfair++
  }
  check('dealing plots without the check hands out rounds the scoop solver cannot clear', rawUnfair > 0, `${rawUnfair} of ${raw}`)

  // The rules, laid out on a plot: every cache under the lawn, one to six
  // deep; the gem in the middle five of each axis; bedrock never on the lawn.
  const middle = (d: number) => {
    const lo = Math.floor((d - 5) / 2)
    return (v: number) => v >= lo && v <= lo + 4
  }
  const across = middle(p.size)
  const down = middle(heightOf(p))
  const problems: string[] = []
  const depths = new Set<number>()
  plots.forEach((layout, seed) => {
    const kinds = layout.caches.map((c) => c.kind).join()
    if (kinds !== CACHE_SPECS.map((s) => s.kind).join()) problems.push(`${seed}: caches ${kinds}`)
    for (const cache of layout.caches) {
      for (const k of cache.cells) {
        const c = unkey(p, k)
        depths.add(top - c.y)
        if (c.y >= top) problems.push(`${seed}: ${cache.kind} on the lawn`)
        if (layout.rock[k] !== 0) problems.push(`${seed}: ${cache.kind} not in soil`)
        if (cache.kind === 'gem' && !(across(c.x) && across(c.z) && down(c.y))) problems.push(`${seed}: gem outside the middle`)
      }
    }
    for (let i = 0; i < layout.caches.length; i++) {
      for (let j = i + 1; j < layout.caches.length; j++) {
        const near = Math.min(...layout.caches[i].cells.flatMap((a) => layout.caches[j].cells.map((q) => manhattan(p, a, q))))
        if (near < MIN_APART) problems.push(`${seed}: caches ${near} apart`)
      }
    }
    for (let k = 0; k < cellCount(p); k++) {
      if (layout.rock[k] === BEDROCK && onSurface(p, k)) {
        problems.push(`${seed}: bedrock on the lawn`)
        break
      }
    }
  })
  const deepest = Math.max(...depths)
  const shallowest = Math.min(...depths)
  check(
    'every plot buries one of each cache under the lawn, in soil, apart, the gem in the middle, and no bedrock on the lawn',
    problems.length === 0 && shallowest === 1 && deepest === top,
    problems.slice(0, 3).join('; ') || `caches ${shallowest} to ${deepest} under the lawn`,
  )
  check(
    'and has rock to plan around: granite and bedrock in every plot',
    plots.every((l) => l.rock.includes(GRANITE) && l.rock.includes(BEDROCK)),
  )
}

if (!ok) {
  console.log('\nLAYOUT CHECKS FAILED')
  process.exit(1)
}
console.log('\nALL LAYOUT CHECKS PASS')
