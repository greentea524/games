// Deep Signal's layouts (#202).
//
//   npx tsx voxel-digger/generate_test.ts
//
// What the generator deals: the same round for the same seed, rock and
// caches by the rules, and only rounds a player who reads the detector can
// clear. The last is checked by playing every round dealt again, apart from
// the generator, and the generator is shown to need the check: dealing
// without it hands out rounds the solver cannot clear.
import { PLOT, cellCount, heightOf, key, onSurface, unkey } from './block'
import { BEDROCK, CACHE_SPECS, GRANITE, blankLayout, manhattan, type Layout } from './hunt'
import { MAX_ATTEMPTS, MIN_APART, dealLayout, generateLayout, isFair, isReachable, mixSeed } from './generate'
import { playScoops } from './solve'

const FULL = process.env.FULL === '1'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const b = PLOT
const mid = (b.size - 1) / 2
const deep = 3
const at = (x: number, y: number, z: number) => key(b, x, y, z)
const same = (p: Layout, q: Layout) =>
  p.rock.every((r, i) => r === q.rock[i]) && JSON.stringify(p.caches) === JSON.stringify(q.caches)

{
  const a = generateLayout(17, PLOT).layout
  const c = generateLayout(17, PLOT).layout
  const d = generateLayout(18, PLOT).layout
  check('the same seed deals the same round', same(a, c))
  check('and another seed another', !same(a, d))
}

// --- reachability -----------------------------------------------------------------------

{
  const gem = at(mid, deep, mid)
  const shell = [at(mid + 1, deep, mid), at(mid - 1, deep, mid), at(mid, deep + 1, mid), at(mid, deep - 1, mid), at(mid, deep, mid + 1), at(mid, deep, mid - 1)]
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
      if (cache.kind === 'chest') {
        const cs = cache.cells.map((k) => unkey(p, k))
        const span = (f: (c: { x: number; y: number; z: number }) => number) => Math.max(...cs.map(f)) - Math.min(...cs.map(f))
        if (new Set(cache.cells).size !== 4 || span((c) => c.x) !== 1 || span((c) => c.z) !== 1 || span((c) => c.y) !== 0) {
          problems.push(`${seed}: chest is not two by two, one high`)
        }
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
    'every plot buries one of each cache under the lawn, in soil, apart, the gem in the middle, the chest flat, and no bedrock on the lawn',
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
