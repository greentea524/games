// Voxel Digger's fairness solver, and whether the detector matters (#202).
//
//   npx tsx voxel-digger/solve_test.ts
//
// The solver proves that reading the detector is enough to clear a round, so
// two things have to be true of it. It must not see the answer — a solver
// that aims at caches it has not found proves nothing. And reading must be
// what clears the rounds: a player who drills a pattern and never looks has
// to fail most of them, or the detector is decoration.
import { BLOCK, key } from './block'
import { BEDROCK, believedGround, blankLayout, createHunt, tap, viewOf, type Cache, type Hunt, type Layout, type View } from './hunt'
import { dealLayout, mixSeed } from './generate'
import { blind, deaf, lineTo, planTap, play, type Line, type Plan } from './solve'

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

const SEEDS = 150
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

if (!ok) {
  console.log('\nSOLVER CHECKS FAILED')
  process.exit(1)
}
console.log('\nALL SOLVER CHECKS PASS')
