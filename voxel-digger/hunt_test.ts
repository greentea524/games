// Voxel Digger's detector hunt rules (#202).
//
//   npx tsx voxel-digger/hunt_test.ts
//
// Every rule in `hunt.ts`, on layouts built by hand so each check knows
// exactly what is buried where. Where a rule has a way to be wrong that the
// check would not otherwise see, the wrong version is staged next to it.
import { BLOCK, key, onSurface, unkey } from './block'
import {
  BEDROCK,
  CHARGES,
  CLEAR_BONUS,
  DRILL_DEPTH,
  GRANITE,
  READING_RANGE,
  blankLayout,
  createHunt,
  drillCells,
  groundOf,
  isDiggable,
  isOver,
  isVisible,
  openFaces,
  score,
  specOf,
  tap,
  viewOf,
  type Cache,
  type CacheKind,
  type Hunt,
  type Layout,
} from './hunt'
import * as hunt from './hunt'
import { dealLayout, mixSeed } from './generate'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const b = BLOCK
const last = b.size - 1
const mid = last / 2
const at = (x: number, y: number, z: number) => key(b, x, y, z)
const where = (k: number) => {
  const c = unkey(b, k)
  return `(${c.x},${c.y},${c.z})`
}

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

const quiet = () => layoutWith({})

// Every drill below goes in from the top face, straight down the middle.
const TOP = at(mid, last, mid)
const down = (h: Hunt, target = TOP) => tap(h, target, 1, -1)
const centreColumn = (cells: number[]) => cells.filter((k) => unkey(b, k).x === mid && unkey(b, k).z === mid)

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

// --- the drill -----------------------------------------------------------------

{
  const h = createHunt(quiet())
  const r = down(h)!
  const centre = centreColumn(r.cells)
  check(
    `a tap takes a 3×3 core, ${DRILL_DEPTH} deep`,
    r.cells.length === 9 * DRILL_DEPTH,
    `${r.cells.length} cubes`,
  )
  check(
    'and the reading is taken at the bottom of the tapped cube’s own column',
    r.end === at(mid, last - DRILL_DEPTH + 1, mid) && centre.at(-1) === r.end,
    where(r.end),
  )
  // The old drill went clean through. Staged, it takes the whole column:
  // the depth is what makes a deep cache cost charges.
  const through = drillCells(groundOf(createHunt(quiet())), TOP, 1, -1, b.size)!
  check(
    'and stops there, where the old drill went clean through',
    through.cells.length === 9 * b.size && r.cells.length < through.cells.length,
    `${through.cells.length} cubes clean through`,
  )
  const second = down(h, at(mid, last - DRILL_DEPTH, mid))!
  check(
    'a second tap at the bottom of the hole goes on, another 4 deep',
    second.end === at(mid, last - 2 * DRILL_DEPTH + 1, mid),
    where(second.end),
  )
}

{
  // A vein under the second cube of the middle column.
  const vein = at(mid, last - 2, mid)
  const h = createHunt(layoutWith({ granite: [vein] }))
  const r = down(h)!
  check(
    'a column stops when it meets granite',
    centreColumn(r.cells).length === 2 && r.end === at(mid, last - 1, mid) && !h.removed.has(vein),
    `${centreColumn(r.cells).length} cubes, reading at ${where(r.end)}`,
  )
  check(
    'and the columns beside it carry on',
    r.cells.length === 2 + 8 * DRILL_DEPTH,
    `${r.cells.length} cubes`,
  )
  const on = down(h, vein)!
  check(
    'a tap on the granite drills through it: one more charge',
    centreColumn(on.cells)[0] === vein && centreColumn(on.cells).length === DRILL_DEPTH,
    `${centreColumn(on.cells).length} cubes`,
  )
}

{
  // Two cubes of granite in a row: starting on granite carries through both.
  const thick = [at(mid, last - 2, mid), at(mid, last - 3, mid)]
  const h = createHunt(layoutWith({ granite: thick }))
  down(h)
  const on = down(h, thick[0])!
  check(
    'and through a vein two thick, as one crossing',
    thick.every((k) => on.cells.includes(k)) && centreColumn(on.cells).length === DRILL_DEPTH,
  )
}

{
  // Granite entered out of an open hole is met, as it is from soil. Drill a
  // shaft, then tap the shaft's wall and drill across it toward granite on
  // the far side.
  const vein = at(mid + 2, last - 1, mid)
  const across = (layout: Layout) => {
    const h = createHunt(layout)
    down(h)
    tap(h, at(mid - 2, last - 1, mid), 0, 1)
    return h
  }
  check(
    'granite met on the far side of an open hole stops the column',
    !across(layoutWith({ granite: [vein] })).removed.has(vein),
  )
  check('where soil there is taken', across(quiet()).removed.has(vein))
}

{
  const floor = at(mid, last - 2, mid)
  const h = createHunt(layoutWith({ bedrock: [floor] }))
  const r = down(h)!
  check('bedrock stops a column', centreColumn(r.cells).length === 2 && !h.removed.has(floor))
  const charges = h.charges
  check(
    'and a tap on it is refused, costing nothing',
    down(h, floor) === null && h.charges === charges && !isDiggable(groundOf(h), floor),
  )
}

{
  const coin = at(mid, last - 2, mid)
  const h = createHunt(layoutWith({ caches: [{ kind: 'coin', cells: [coin] }] }))
  const r = down(h)!
  check(
    'a cache stops a column, and is found the moment it is in sight',
    centreColumn(r.cells).length === 2 && h.found[0] && r.newlyFound.join() === '0' && !h.removed.has(coin),
  )
}

{
  // Beside the core, not under it: the cube next to the outer column at the
  // bottom of the hole.
  const coin = at(mid + 2, last - 2, mid)
  const h = createHunt(layoutWith({ caches: [{ kind: 'coin', cells: [coin] }] }))
  down(h)
  check('a cache beside the core is found too', h.found[0])
  const far = at(mid + 3, last - 2, mid)
  const missed = createHunt(layoutWith({ caches: [{ kind: 'coin', cells: [far] }] }))
  down(missed)
  check('and one a cube further out is not', !missed.found[0])
}

{
  // Every cube a drill takes could have been dug one at a time, in the order
  // it takes them: each in sight and not bedrock or a cache when its turn
  // comes. Random taps on dealt layouts, replayed cube by cube.
  let taps = 0
  let bad = ''
  for (let seed = 0; seed < 40 && !bad; seed++) {
    const layout = dealLayout(mixSeed(seed, 900))
    if (!layout) continue
    const h = createHunt(layout, { charges: 40 })
    let rand = seed * 7919 + 1
    const next = () => {
      rand = (rand * 1103515245 + 12345) % 2147483648
      return rand / 2147483648
    }
    for (let t = 0; t < 30 && !isOver(h); t++) {
      const g = groundOf(h)
      const options: number[] = []
      for (let k = 0; k < b.size ** 3; k++) if (isDiggable(g, k)) options.push(k)
      const target = options[Math.floor(next() * options.length)]
      const faces = openFaces(g, target)
      const face = faces[Math.floor(next() * faces.length)]
      const before = new Set(h.removed)
      const r = tap(h, target, face.axis, face.dir)
      if (!r) continue
      taps++
      for (const k of r.cells) {
        const solid = h.cacheOf.has(k) || layout.rock[k] === BEDROCK
        if (solid || !isVisible(b, before, k)) {
          bad = `seed ${seed}: ${where(k)} taken while ${solid ? 'solid' : 'out of sight'}`
          break
        }
        before.add(k)
      }
      if (bad) break
    }
  }
  check('every cube a drill takes could have been dug one at a time, in order', !bad, bad || `${taps} random taps`)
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

// --- charges and the score ---------------------------------------------------------

{
  const h = createHunt(quiet())
  down(h)
  check(`a round starts with ${CHARGES} charges, and a tap spends one`, h.charges === CHARGES - 1)
  const spent = createHunt(quiet(), { charges: 0 })
  check('no tap once they are gone', down(spent) === null && isOver(spent))
}

{
  // All three under the top face, found in three taps.
  const coin = at(mid, last - 2, mid)
  const chest = [at(2, last - 1, 2), at(3, last - 1, 2), at(2, last - 1, 3), at(3, last - 1, 3)]
  const gem = at(10, last - 1, 10)
  const all = layoutWith({
    caches: [
      { kind: 'coin', cells: [coin] },
      { kind: 'chest', cells: chest },
      { kind: 'gem', cells: [gem] },
    ],
  })
  const h = createHunt(all)
  down(h)
  tap(h, at(2, last, 2), 1, -1)
  tap(h, at(10, last, 10), 1, -1)
  const values = specOf('coin').value + specOf('chest').value + specOf('gem').value
  check(
    'finding all three ends the round, and scores their value plus a bonus per charge left',
    isOver(h) && score(h) === values + CLEAR_BONUS * (CHARGES - 3),
    `${score(h)}`,
  )
  // Two of three: the value of the two, and no bonus.
  const two = createHunt(all)
  down(two)
  tap(two, at(2, last, 2), 1, -1)
  check(
    'two of three score their value and no bonus',
    !isOver(two) && score(two) === specOf('coin').value + specOf('chest').value,
    `${score(two)}`,
  )
}

check(
  'there is no undo: it would take a drill back after its reading',
  // As a word: `/undo/i` matches gro-und-Of.
  !Object.keys(hunt).some((name) => /^undo|Undo/.test(name)),
)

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

if (!ok) {
  console.log('\nHUNT RULE CHECKS FAILED')
  process.exit(1)
}
console.log('\nALL HUNT RULE CHECKS PASS')
