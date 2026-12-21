// Deep Signal's fairness solver, and whether the detector matters (#202).
//
//   npx tsx voxel-digger/solve_test.ts
//
// The solver proves that reading the detector is enough to clear a round, so
// two things have to be true of it. It must not see the answer — a solver
// that aims at caches it has not found proves nothing. And reading must be
// what clears the rounds: a player who drills a pattern and never looks has
// to fail most of them, or the detector is decoration.
import { BLOCK, PLOT, heightOf, key, unkey } from './block'
import {
  BEDROCK,
  GRANITE,
  SCOOPS,
  believedGround,
  blankLayout,
  createHunt,
  groundOf,
  isDiggable,
  scoop,
  tap,
  viewOf,
  type Cache,
  type Hunt,
  type Layout,
  type View,
} from './hunt'
import { dealLayout, isFair, mixSeed } from './generate'
import {
  blind,
  blindShafts,
  deaf,
  deafScoop,
  lineTo,
  planScoop,
  planTap,
  play,
  playScoops,
  reachableScoops,
  spaceOf,
  type Line,
  type Plan,
} from './solve'
import { standsToDig } from './walk'

const FULL = process.env.FULL === '1'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const b = BLOCK
const last = b.size - 1
const mid = last / 2
const at = (x: number, y: number, z: number) => key(b, x, y, z)
const pct = (n: number, of: number) => `${((100 * n) / of).toFixed(1)}%`

function withCaches(caches: Cache[], bedrock: number[] = []): Layout {
  const layout = blankLayout(b)
  for (const k of bedrock) layout.rock[k] = BEDROCK
  return { ...layout, caches }
}

// --- it cannot see the answer --------------------------------------------------------

{
  // Two rounds alike in everything but where the coin is buried. The solver
  // is handed a view and nothing more, so until something finds the coin it
  // must make the same choices in both. Played side by side for as long as
  // the two views agree.
  const chest = [at(2, 9, 2), at(3, 9, 2), at(2, 9, 3), at(3, 9, 3)]
  const gem = at(mid, mid, mid)
  const pair = () => [
    createHunt(withCaches([{ kind: 'coin', cells: [at(10, 2, 3)] }, { kind: 'chest', cells: chest }, { kind: 'gem', cells: [gem] }])),
    createHunt(withCaches([{ kind: 'coin', cells: [at(3, 2, 10)] }, { kind: 'chest', cells: chest }, { kind: 'gem', cells: [gem] }])),
  ]
  /** Plays the two side by side while their views agree; how many taps were chosen alike. */
  const sideBySide = (choose: (h: Hunt, view: View) => Plan | null) => {
    const [a, z] = pair()
    let same = 0
    for (let t = 0; t < 12; t++) {
      const pa = choose(a, viewOf(a))
      const pz = choose(z, viewOf(z))
      if (JSON.stringify(pa) !== JSON.stringify(pz)) return { same, differed: true }
      same++
      tap(a, pa!.target, pa!.axis, pa!.dir)
      tap(z, pz!.target, pz!.axis, pz!.dir)
      if (JSON.stringify(a.readings) !== JSON.stringify(z.readings) || a.found.join() !== z.found.join()) break
    }
    return { same, differed: false }
  }
  const fair = sideBySide((_, view) => planTap(view))
  check(
    'the solver chooses alike in two rounds a player cannot tell apart',
    fair.same > 0 && !fair.differed,
    `${fair.same} taps alike, until the readings differed`,
  )
  // The control: a solver that peeks at where the coin is chooses
  // differently from its very first tap.
  const peek = sideBySide((h, view) => lineTo(believedGround(view), h.layout.caches[0].cells[0]))
  check('and one that peeks at the coin does not', peek.differed && peek.same === 0)
}

// --- it fails where a round cannot be won ------------------------------------------------

{
  // The gem sealed in a shell of bedrock: nothing beside it can be dug.
  const gem = at(mid, mid, mid)
  const shell = [at(mid + 1, mid, mid), at(mid - 1, mid, mid), at(mid, mid + 1, mid), at(mid, mid - 1, mid), at(mid, mid, mid + 1), at(mid, mid, mid - 1)]
  const sealed = withCaches(
    [
      { kind: 'coin', cells: [at(2, 2, 2)] },
      { kind: 'chest', cells: [at(9, 2, 9), at(10, 2, 9), at(9, 2, 10), at(10, 2, 10)] },
      { kind: 'gem', cells: [gem] },
    ],
    shell,
  )
  const r = play(sealed)
  check('a gem sealed in bedrock is never found', !r.cleared && !r.hunt.found[2], `${r.found} of 3 found`)
}

// --- the detector matters ----------------------------------------------------------------
//
// Measured over raw deals: rock and caches by the rules, before the
// generator throws away the ones the solver cannot clear. On the layouts the
// game deals the solver clears every one by construction, so a rate there
// would say nothing.

const centres: Line[] = ([0, 1, 2] as const).flatMap((axis) =>
  ([1, -1] as const).map((dir) => ({ axis, dir, u: mid, w: mid })),
)
/** Down each face's centre, then down each again: a cross through the middle. */
const CROSS: Line[] = [...centres, ...centres]
/** A 3×3 grid down the top face, then the middle row again. */
const GRID: Line[] = [
  ...[2, 6, 10].flatMap((u) => [2, 6, 10].map((w) => ({ axis: 1 as const, dir: -1 as const, u, w }))),
  ...[2, 6, 10].map((u) => ({ axis: 1 as const, dir: -1 as const, u, w: 6 })),
]

const SEEDS = FULL ? 150 : 36
const layouts: Layout[] = []
for (let seed = 0; layouts.length < SEEDS; seed++) {
  const layout = dealLayout(mixSeed(seed, 0))
  if (layout) layouts.push(layout)
}
const rate = (policy: Parameters<typeof play>[1], depth?: number) =>
  layouts.filter((layout) => play(layout, policy, depth ? { depth } : {}).cleared).length

{
  const reader = rate(planTap)
  check('a player who reads the detector clears most raw deals', reader >= 0.8 * SEEDS, pct(reader, SEEDS))
  const cross = rate(blind(CROSS))
  const grid = rate(blind(GRID))
  const notListening = rate(deaf)
  check(
    'a player who drills a cross through the middle and never reads it fails most',
    cross < 0.35 * SEEDS,
    `clears ${pct(cross, SEEDS)}`,
  )
  check('and so does one who drills a grid down the top', grid < 0.35 * SEEDS, `clears ${pct(grid, SEEDS)}`)
  check(
    'and so does the same reasoning with the detector switched off',
    notListening < 0.35 * SEEDS,
    `clears ${pct(notListening, SEEDS)}`,
  )
  // The control: the old drill, which went clean through the block. With it
  // the grid sweeps most of the block in a dozen taps, and needs no
  // detector — so the check above is one that can fail, and the 4-deep drill
  // is what makes it pass.
  const gridThrough = rate(blind(GRID), b.size)
  check(
    'with the old drill clean through, the grid clears most rounds without it',
    gridThrough >= 0.5 * SEEDS,
    `clears ${pct(gridThrough, SEEDS)}`,
  )
}

// --- the scoop (#214) --------------------------------------------------------------------
//
// The backyard's rules: one cube a scoop, from the lawn or beside a cube
// dug, in a plot sunk in the ground. The same three things are held as for
// the drill: the solver sees only a view, it fails where a round cannot be
// won, and over raw deals the detector is what clears a round.

const p = PLOT
const pt = (x: number, y: number, z: number) => key(p, x, y, z)
const plotWith = (caches: readonly Cache[], bedrock: number[] = []): Layout => {
  const layout = blankLayout(p)
  for (const k of bedrock) layout.rock[k] = BEDROCK
  return { ...layout, caches: [...caches] }
}

{
  // Two plot rounds alike in everything but where the coin is buried.
  const chest = [pt(2, 3, 2), pt(3, 3, 2), pt(2, 3, 3), pt(3, 3, 3)]
  const gem = pt(6, 2, 6)
  const pair = () => [
    createHunt(plotWith([{ kind: 'coin', cells: [pt(11, 1, 2)] }, { kind: 'chest', cells: chest }, { kind: 'gem', cells: [gem] }])),
    createHunt(plotWith([{ kind: 'coin', cells: [pt(2, 1, 11)] }, { kind: 'chest', cells: chest }, { kind: 'gem', cells: [gem] }])),
  ]
  const sideBySide = (choose: (h: Hunt, view: View) => number | null) => {
    const [a, z] = pair()
    let same = 0
    for (let t = 0; t < SCOOPS; t++) {
      const ka = choose(a, viewOf(a))
      const kz = choose(z, viewOf(z))
      if (ka !== kz) return { same, differed: true }
      if (ka === null) break
      same++
      scoop(a, ka)
      scoop(z, kz!)
      if (JSON.stringify(a.readings) !== JSON.stringify(z.readings) || a.found.join() !== z.found.join()) break
    }
    return { same, differed: false }
  }
  const fair = sideBySide((_, view) => planScoop(view))
  check(
    'the scoop solver chooses alike in two plot rounds a player cannot tell apart',
    fair.same > 0 && !fair.differed,
    `${fair.same} scoops alike, until the readings differed`,
  )
  // The control: one that peeks scoops whichever cube in reach is nearest the coin.
  const peek = sideBySide((h, view) => {
    const coin = unkey(p, h.layout.caches[0].cells[0])
    let best: number | null = null
    let near = Infinity
    for (const k of reachableScoops(view)) {
      const c = unkey(p, k)
      const d = Math.abs(c.x - coin.x) + Math.abs(c.y - coin.y) + Math.abs(c.z - coin.z)
      if (d < near) {
        near = d
        best = k
      }
    }
    return best
  })
  check('and one that peeks at the coin does not', peek.differed && peek.same === 0)
}

{
  // The gem sealed in bedrock under the lawn: nothing beside it can be dug.
  const gem = pt(6, 3, 6)
  const shell = [pt(7, 3, 6), pt(5, 3, 6), pt(6, 4, 6), pt(6, 2, 6), pt(6, 3, 7), pt(6, 3, 5)]
  const sealed = plotWith(
    [
      { kind: 'coin', cells: [pt(2, 4, 2)] },
      { kind: 'chest', cells: [pt(9, 4, 9), pt(10, 4, 9), pt(9, 4, 10), pt(10, 4, 10)] },
      { kind: 'gem', cells: [gem] },
    ],
    shell,
  )
  const r = playScoops(sealed)
  check('a gem sealed in bedrock under the lawn is never found, and the deal is not fair', !r.cleared && !r.hunt.found[2] && !isFair(sealed), `${r.found} of 3 found`)
  // The control: with the bedrock over it opened, it is.
  const open = plotWith(sealed.caches, shell.filter((k) => k !== pt(6, 4, 6)))
  check('with the bedrock over it opened, it is found and fair', playScoops(open).cleared && isFair(open))
}

{
  // A shaft five deep down a lawn of granite, with readings that point at
  // cells around its upper walls. The walls are open to the shaft and so can
  // be dug by the rules, at one scoop against the granite's two, but nowhere
  // the digger can stand reaches them: from the shaft's floor they are 2.7
  // away. The solver must go in through the granite instead.
  const top = heightOf(p) - 1
  const layout = blankLayout(p)
  for (let x = 0; x < p.size; x++) for (let z = 0; z < p.size; z++) if (x !== 6 || z !== 6) layout.rock[pt(x, top, z)] = GRANITE
  const hunt = createHunt({ ...layout, caches: [{ kind: 'coin', cells: [pt(8, top - 1, 6)] }] })
  for (let y = top; y >= top - 4; y--) scoop(hunt, pt(6, y, 6))
  const view = viewOf(hunt)
  const k = planScoop(view)
  const c = k === null ? null : unkey(p, k)
  const wall = unkey(p, pt(7, top - 1, 6))
  check(
    'the scoop solver never chooses a cube the digger cannot reach, even where it is the cheapest',
    !!c && (c.y === top || standsToDig(spaceOf(view), c.x, c.y, c.z).length > 0),
    c ? `chose ${c.x},${c.y},${c.z}` : 'chose nothing',
  )
  check(
    'the staging: a wall of the shaft can be dug by the rules and is out of reach',
    isDiggable(groundOf(hunt), pt(wall.x, wall.y, wall.z)) &&
      reachableScoops(view).every((r) => r !== pt(wall.x, wall.y, wall.z)) &&
      standsToDig(spaceOf(view), wall.x, wall.y, wall.z).length === 0 &&
      hunt.readings.length === 5,
  )
}

{
  // Every scoop the solver chooses is one the rules allow: never refused.
  let refused = 0
  let scoops = 0
  const verifyRounds = FULL ? 20 : 10
  for (let seed = 0; seed < verifyRounds; seed++) {
    const layout = dealLayout(mixSeed(seed, 0), p)!
    const hunt = createHunt(layout)
    while (hunt.charges > 0 && !hunt.found.every(Boolean)) {
      const k = planScoop(viewOf(hunt))
      if (k === null) break
      scoops++
      if (!scoop(hunt, k)) {
        refused++
        break
      }
    }
  }
  check('the scoop solver never chooses a cube the rules refuse', refused === 0 && scoops > 0, `${scoops} scoops in ${verifyRounds} rounds`)
}

// Over raw plot deals, as for the drill. A blind digger sinks shafts straight
// down a pattern of columns, one in five, that leaves no column more than one
// from a shaft: the whole plot in sight, given the scoops. Ordered from the
// middle out, as a player who knew the gem is in the middle would.
const PLOT_SEEDS = FULL ? 150 : 36
const plots: Layout[] = []
for (let seed = 0; plots.length < PLOT_SEEDS; seed++) {
  const layout = dealLayout(mixSeed(seed, 0), p)
  if (layout) plots.push(layout)
}
const columns: [number, number][] = []
for (let x = 0; x < p.size; x++) for (let z = 0; z < p.size; z++) if ((x + 2 * z) % 5 === 0) columns.push([x, z])
const middle = (p.size - 1) / 2
columns.sort((a, b) => Math.hypot(a[0] - middle, a[1] - middle) - Math.hypot(b[0] - middle, b[1] - middle))
const scoopRate = (policy: Parameters<typeof playScoops>[1], charges = SCOOPS) =>
  plots.filter((layout) => playScoops(layout, policy, { charges }).cleared).length

{
  const started = performance.now()
  const reader = scoopRate(planScoop)
  check(
    `a player who reads the detector clears about nine raw plot deals in ten with ${SCOOPS} scoops`,
    reader >= 0.85 * PLOT_SEEDS,
    `${pct(reader, PLOT_SEEDS)}; ${((performance.now() - started) / 1000).toFixed(1)} s`,
  )
  const shafts = scoopRate(blindShafts(columns))
  check('a digger who sinks shafts and never reads it fails most', shafts < 0.35 * PLOT_SEEDS, `clears ${pct(shafts, PLOT_SEEDS)}`)
  const notListening = scoopRate(deafScoop)
  check('and so does the same reasoning with the detector switched off', notListening < 0.35 * PLOT_SEEDS, `clears ${pct(notListening, PLOT_SEEDS)}`)
  // The control: the same shafts with six times the scoops put the whole
  // plot in sight and clear most rounds, so the check above can fail, and
  // the scoops a round has are what make it pass.
  const plenty = scoopRate(blindShafts(columns), SCOOPS * 6)
  check('the control: with six times the scoops, the shafts clear most rounds without it', plenty >= 0.5 * PLOT_SEEDS, `clears ${pct(plenty, PLOT_SEEDS)}`)
}

if (!ok) {
  console.log('\nSOLVER CHECKS FAILED')
  process.exit(1)
}
console.log('\nALL SOLVER CHECKS PASS')
