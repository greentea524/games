// Deep Signal's detector hunt rules (#202).
//
//   npx tsx voxel-digger/hunt_test.ts
//
// Every rule in `hunt.ts`, on layouts built by hand so each check knows
// exactly what is buried where. Where a rule has a way to be wrong that the
// check would not otherwise see, the wrong version is staged next to it.
import { BLOCK, PLOT, allCells, cellCount, heightOf, key, onSurface, unkey, type Block } from './block'
import {
  BEDROCK,
  DRILL_DEPTH,
  GRANITE,
  READING_RANGE,
  SCOOPS,
  SCOOP_BONUS,
  blankLayout,
  createHunt,
  groundOf,
  isDiggable,
  isOver,
  score,
  scoop,
  specOf,
  tap,
  viewOf,
  type Cache,
  type CacheKind,
  type Hunt,
  type Layout,
} from './hunt'
import * as hunt from './hunt'
import { } from './generate'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const b = BLOCK
const last = b.size - 1
const mid = last / 2
const at = (x: number, y: number, z: number) => key(b, x, y, z)

/**
 * A layout with the given rock and caches; everything else soil. With no
 * caches given it buries one gem in a far corner, out of every reading's
 * range: a layout with no cache at all is cleared before it starts.
 */
function layoutWith(opts: {
  granite?: number[]
  bedrock?: number[]
  caches?: { kind: CacheKind; cells: number[] }[]
}): Layout {
  const layout = blankLayout(b)
  for (const k of opts.granite ?? []) layout.rock[k] = GRANITE
  for (const k of opts.bedrock ?? []) layout.rock[k] = BEDROCK
  return { ...layout, caches: (opts.caches ?? [{ kind: 'gem', cells: [at(1, 1, 1)] }]) as Cache[] }
}

// Every drill below goes in from the top face, straight down the middle.
const TOP = at(mid, last, mid)
const down = (h: Hunt, target = TOP) => tap(h, target, 1, -1)

// --- what can be dug ------------------------------------------------------------

{
  const h = createHunt(layoutWith({ bedrock: [at(5, 5, 5)], caches: [{ kind: 'coin', cells: [at(3, 3, 3)] }] }))
  const g = groundOf(h)
  let diggable = 0
  for (let k = 0; k < b.size ** 3; k++) if (isDiggable(g, k)) diggable++
  check(
    'only the block’s outer skin can be tapped to begin with',
    diggable === b.size ** 3 - (b.size - 2) ** 3,
    `${diggable} cells`,
  )
  check('bedrock and a cache are never tappable', !isDiggable(g, at(5, 5, 5)) && !isDiggable(g, at(3, 3, 3)))
}

// --- the reading -----------------------------------------------------------------

{
  const end = at(mid, last - DRILL_DEPTH + 1, mid)
  const reading = (cell: number) => {
    const h = createHunt(layoutWith({ caches: [{ kind: 'gem', cells: [cell] }] }))
    return down(h)!.reading.value
  }
  const endY = unkey(b, end).y
  const six = at(mid, endY - READING_RANGE, mid)
  check(
    'a reading is the distance to the nearest buried cache, in cells',
    reading(at(mid + 2, last - DRILL_DEPTH - 1, mid)) === 4,
    `${reading(at(mid + 2, last - DRILL_DEPTH - 1, mid))}`,
  )
  check(`and reaches ${READING_RANGE}`, reading(six) === READING_RANGE, `${reading(six)}`)
  check(
    'and reads nothing one further',
    reading(at(mid, endY - READING_RANGE - 1, mid)) === null,
  )
}

{
  // A coin found by this very tap, and a chest further down. The reading
  // points past the coin to the chest.
  const coin = at(mid + 2, last - 2, mid)
  const chest = [at(mid, 4, mid), at(mid + 1, 4, mid), at(mid, 4, mid + 1), at(mid + 1, 4, mid + 1)]
  const h = createHunt(
    layoutWith({
      caches: [
        { kind: 'coin', cells: [coin] },
        { kind: 'chest', cells: chest },
      ],
    }),
  )
  const r = down(h)!
  const toChest = last - DRILL_DEPTH + 1 - 4
  check(
    'a reading ignores a cache already found, even by the same tap',
    h.found[0] && r.reading.value === toChest,
    `${r.reading.value}`,
  )
  check('and records which caches were found when it was taken', r.reading.found.join() === 'true,false')
}

{
  // A reading stays what it read. Find the coin it pointed at, and the
  // reading already on record is unchanged.
  const coin = at(mid, last - DRILL_DEPTH - 2, mid)
  const h = createHunt(layoutWith({ caches: [{ kind: 'coin', cells: [coin] }, { kind: 'gem', cells: [at(1, 1, 1)] }] }))
  const first = down(h)!.reading.value
  down(h, at(mid, last - DRILL_DEPTH, mid))
  check(
    'a reading on record does not change when a cache is found later',
    h.found[0] && h.readings[0].value === first && first === 3,
    `read ${first}, now ${h.readings[0].value}`,
  )
}

// --- what a player knows -------------------------------------------------------------

{
  // Two rounds that differ only in where a buried coin is. Before anything
  // finds it, a player's view of the two is identical.
  const gem = at(mid, last - 2, mid)
  const a = createHunt(layoutWith({ caches: [{ kind: 'coin', cells: [at(2, 2, 2)] }, { kind: 'gem', cells: [gem] }] }))
  const z = createHunt(layoutWith({ caches: [{ kind: 'coin', cells: [at(10, 3, 9)] }, { kind: 'gem', cells: [gem] }] }))
  const snapshot = (h: Hunt) => {
    const v = viewOf(h)
    const seen: (number | undefined)[] = []
    for (let k = 0; k < b.size ** 3; k++) seen.push(v.seen(k))
    return JSON.stringify({
      removed: [...v.removed].sort((p, q) => p - q),
      seen,
      found: v.found,
      foundCells: v.foundCells,
      readings: v.readings,
      charges: v.charges,
    })
  }
  check('a player’s view of a round does not show a buried cache', snapshot(a) === snapshot(z))
  down(a)
  down(z)
  check(
    'nor after a tap that finds a different cache in both',
    a.found[1] && z.found[1] && snapshot(a) === snapshot(z),
  )
  // The control: a tap that finds the coin in one round and not the other
  // must show.
  const c = createHunt(layoutWith({ caches: [{ kind: 'coin', cells: [at(mid + 2, last - 2, mid)] }, { kind: 'gem', cells: [gem] }] }))
  down(c)
  check('and does show one it has found', snapshot(c) !== snapshot(a))
  const v = viewOf(createHunt(layoutWith({ caches: [{ kind: 'coin', cells: [at(1, 1, 1)] }] })))
  check(
    'the view reports no rock for a cell out of sight, or for a buried cache',
    v.seen(at(mid, mid, mid)) === undefined && v.seen(at(1, 1, 1)) === undefined && v.seen(TOP) === 0,
  )
}

{
  // The rules bury caches below the surface; a hand-made layout that did not
  // would still play, so this is held by the generator's test. Here, only
  // that `onSurface` agrees with the skin the first check counted.
  let skin = 0
  for (let k = 0; k < b.size ** 3; k++) if (onSurface(b, k)) skin++
  check('the surface is the outer skin', skin === b.size ** 3 - (b.size - 2) ** 3)
}

// --- the plot and the scoop (#214) ---------------------------------------------------

{
  // The plot is a block shallower than it is wide, sunk in the lawn. Its
  // cells pack and unpack like the cube's, and the cube's own keys are the
  // ones they always were, so nothing saved or dealt for the cube moved.
  const p = PLOT
  const cells = allCells(p)
  const roundTrip = cells.every((k, i) => {
    const c = unkey(p, k)
    return k === i && key(p, c.x, c.y, c.z) === k
  })
  check('every cell of the plot packs and unpacks to itself', roundTrip && cells.length === cellCount(p), `${cells.length} cells, ${p.size}×${heightOf(p)}×${p.size}`)
  const surface = cells.filter((k) => onSurface(p, k))
  check(
    'a plot’s surface is its top layer alone',
    surface.length === p.size * p.size && surface.every((k) => unkey(p, k).y === heightOf(p) - 1),
    `${surface.length} cells`,
  )
  // The control: the same shape standing in the open has a whole skin.
  const open: Block = { size: p.size, height: heightOf(p) }
  const skin = allCells(open).filter((k) => onSurface(open, k)).length
  check('and the same shape in the open has its whole skin', skin > surface.length, `${skin} cells`)
}

{
  const p = PLOT
  const top = heightOf(p) - 1
  const pt = (x: number, y: number, z: number) => key(p, x, y, z)
  /** A plot round, with a coin somewhere out of the way so it is not over before it starts. */
  const plotHunt = (layout = blankLayout(p), coin = pt(12, 0, 12)) => createHunt({ ...layout, caches: [{ kind: 'coin', cells: [coin] }] })

  const fresh = plotHunt()
  check('a plot round starts with the scoops and their bonus', fresh.charges === SCOOPS && fresh.bonus === SCOOP_BONUS, `${SCOOPS} scoops, ${SCOOP_BONUS} a scoop left`)
  // Only the lawn's side is open. A cube on the plot's side or underside is
  // underground, and cannot be dug.
  const h = plotHunt()
  const side = pt(0, 3, 6)
  const under = pt(6, 0, 6)
  const refused = scoop(h, side) === null && scoop(h, under) === null && h.charges === SCOOPS
  check('a cube on the plot’s side or underside cannot be scooped, and nothing is spent', refused)
  const openBlock: Block = { size: p.size, height: heightOf(p) }
  const inOpen = createHunt({ ...blankLayout(openBlock), caches: [{ kind: 'coin', cells: [key(openBlock, 6, 3, 6)] }] })
  check(
    'the control: on the same shape standing in the open, both can',
    scoop(inOpen, key(openBlock, 0, 3, 6)) !== null && scoop(inOpen, key(openBlock, 6, 0, 6)) !== null,
  )

  // One cube a scoop, from the lawn, then from beside what is dug.
  const first = scoop(h, pt(6, top, 6))
  check('a scoop on the lawn takes that one cube', !!first && h.removed.size === 1 && h.removed.has(pt(6, top, 6)) && h.charges === SCOOPS - 1)
  const g = groundOf(h)
  check(
    'and opens the cube under it, but not one diagonally under',
    isDiggable(g, pt(6, top - 1, 6)) && !isDiggable(g, pt(5, top - 1, 6)),
  )
  scoop(h, pt(6, top - 1, 6))
  check('which opens once the cube beside it is dug', isDiggable(groundOf(h), pt(5, top - 1, 6)))

  // Granite takes two scoops: the first cracks it, takes nothing and reads nothing.
  const veined = blankLayout(p)
  const granite = pt(6, top, 6)
  veined.rock[granite] = GRANITE
  const gh = plotHunt(veined)
  const crack = scoop(gh, granite)
  const cracked = !!crack && crack.cracked && crack.reading === null && !gh.removed.has(granite) && gh.readings.length === 0
  check('granite’s first scoop cracks it and takes nothing', cracked && viewOf(gh).cracked.has(granite) && gh.charges === SCOOPS - 1)
  const taken = scoop(gh, granite)
  check(
    'and its second takes it and reads',
    !!taken && !taken.cracked && gh.removed.has(granite) && gh.readings.length === 1 && gh.charges === SCOOPS - 2 && !gh.cracked.has(granite),
  )

  // Bedrock takes none.
  const slab = blankLayout(p)
  slab.rock[pt(6, top - 1, 6)] = BEDROCK
  const bh = plotHunt(slab)
  scoop(bh, pt(6, top, 6))
  const spent = bh.charges
  check('bedrock cannot be scooped, and nothing is spent', scoop(bh, pt(6, top - 1, 6)) === null && bh.charges === spent)

  // The reading is from the cube taken, after anything it uncovered is found.
  const rh = createHunt({
    ...blankLayout(p),
    caches: [
      { kind: 'coin', cells: [pt(6, top - 1, 6)] },
      { kind: 'gem', cells: [pt(6, top - 4, 6)] },
    ],
  })
  const r = scoop(rh, pt(6, top, 6))
  check(
    'a scoop that uncovers a cache finds it, then reads the next from the cube it took',
    !!r && r.newlyFound.join() === '0' && r.reading?.value === 4 && r.reading.at === pt(6, top, 6),
    `found ${r?.newlyFound.join()}; read ${r?.reading?.value}`,
  )

  // The score's bonus is the round's own.
  const won = createHunt({ ...blankLayout(p), caches: [{ kind: 'coin', cells: [pt(6, top - 1, 6)] }] })
  scoop(won, pt(6, top, 6))
  const parts = hunt.tally(won)
  check(
    'a cleared plot round adds the scoop bonus for each scoop left',
    parts.bonus === SCOOP_BONUS * (SCOOPS - 1) && score(won) === parts.total,
    `${parts.bonus} of ${score(won)}`,
  )

  // One of two found scores its value, and no bonus for what is left.
  const half = createHunt({
    ...blankLayout(p),
    caches: [
      { kind: 'coin', cells: [pt(6, top - 1, 6)] },
      { kind: 'gem', cells: [pt(1, 1, 1)] },
    ],
  })
  scoop(half, pt(6, top, 6))
  check('a round with a cache still buried scores what is found and no bonus', !isOver(half) && score(half) === specOf('coin').value, `${score(half)}`)

  // No scoop once the round is over.
  const out = plotHunt()
  out.charges = 0
  check('no scoop once the scoops are gone', scoop(out, pt(6, top, 6)) === null && out.removed.size === 0)
}

if (!ok) {
  console.log('\nHUNT RULE CHECKS FAILED')
  process.exit(1)
}
console.log('\nALL HUNT RULE CHECKS PASS')
