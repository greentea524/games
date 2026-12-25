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
  CHARGES,
  CLEAR_BONUS,
  DRILL_DEPTH,
  GRANITE,
  PAR,
  READING_RANGE,
  SCOOP_BONUS,
  blankLayout,
  createHunt,
  drillCells,
  giveUp,
  groundOf,
  isDiggable,
  isOver,
  isVisible,
  openFaces,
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
  check('the cube keys its cells as it always did', key(BLOCK, 3, 7, 11) === (3 * 13 + 7) * 13 + 11)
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
  check('a plot round is scored against par, with the scoop’s bonus', fresh.charges === PAR && fresh.bonus === SCOOP_BONUS, `par ${PAR}, ${SCOOP_BONUS} a scoop under`)
  const cube = createHunt({ ...blankLayout(BLOCK), caches: [{ kind: 'coin', cells: [key(BLOCK, 6, 6, 6)] }] })
  check('and a cube round still with the drill’s', cube.charges === CHARGES && cube.bonus === CLEAR_BONUS)

  // Only the lawn's side is open. A cube on the plot's side or underside is
  // underground, and cannot be dug.
  const h = plotHunt()
  const side = pt(0, 3, 6)
  const under = pt(6, 0, 6)
  const refused = scoop(h, side) === null && scoop(h, under) === null && h.charges === PAR
  check('a cube on the plot’s side or underside cannot be scooped, and nothing is spent', refused)
  const openBlock: Block = { size: p.size, height: heightOf(p) }
  const inOpen = createHunt({ ...blankLayout(openBlock), caches: [{ kind: 'coin', cells: [key(openBlock, 6, 3, 6)] }] })
  check(
    'the control: on the same shape standing in the open, both can',
    scoop(inOpen, key(openBlock, 0, 3, 6)) !== null && scoop(inOpen, key(openBlock, 6, 0, 6)) !== null,
  )

  // One cube a scoop, from the lawn, then from beside what is dug.
  const first = scoop(h, pt(6, top, 6))
  check('a scoop on the lawn takes that one cube', !!first && h.removed.size === 1 && h.removed.has(pt(6, top, 6)) && h.charges === PAR - 1)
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
  check('granite’s first scoop cracks it and takes nothing', cracked && viewOf(gh).cracked.has(granite) && gh.charges === PAR - 1)
  const taken = scoop(gh, granite)
  check(
    'and its second takes it and reads',
    !!taken && !taken.cracked && gh.removed.has(granite) && gh.readings.length === 1 && gh.charges === PAR - 2 && !gh.cracked.has(granite),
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
    'a cleared plot round adds the scoop bonus for each scoop under par',
    parts.bonus === SCOOP_BONUS * (PAR - 1) && score(won) === parts.total,
    `${parts.bonus} of ${score(won)}`,
  )

  // There is no limit: twice par is dug, and the round goes on. Row by row
  // over the lawn, which is 169 cubes.
  const digMany = (h: Hunt, n: number) => {
    let dug = 0
    for (let x = 0; x < p.size; x++) for (let z = 0; z < p.size && dug < n; z++) if (scoop(h, pt(x, top, z))) dug++
    return dug
  }
  const long = plotHunt()
  const many = digMany(long, PAR * 2)
  check('digging on past par is not refused, and does not end the round', many === PAR * 2 && !isOver(long), `${many} scoops`)
  check('and it is still counted', PAR - long.charges === PAR * 2)
  const limited = createHunt(long.layout, { limited: true })
  const stopped = digMany(limited, PAR * 2)
  check('the control: a limited round, as the solver plays, stops there', stopped === PAR && isOver(limited), `${stopped} scoops`)

  // A clear past par scores the caches and no more, and takes nothing away.
  const late = createHunt({ ...blankLayout(p), caches: [{ kind: 'coin', cells: [pt(12, top - 1, 12)] }] })
  digMany(late, PAR + 5)
  scoop(late, pt(12, top, 12))
  const lateParts = hunt.tally(late)
  check(
    'a clear past par has no bonus, and loses nothing for it',
    late.found.every(Boolean) && late.charges < 0 && lateParts.bonus === 0 && lateParts.total === specOf('coin').value,
    `${PAR - late.charges} scoops, ${lateParts.total}`,
  )

  // Giving up ends the round with what was found, and no bonus.
  const quit = createHunt({
    ...blankLayout(p),
    caches: [
      { kind: 'coin', cells: [pt(6, top - 1, 6)] },
      { kind: 'gem', cells: [pt(6, 0, 1)] },
    ],
  })
  scoop(quit, pt(6, top, 6))
  const gave = giveUp(quit)
  check(
    'giving up ends the round, keeping what was found and adding no bonus',
    gave && isOver(quit) && score(quit) === specOf('coin').value && hunt.tally(quit).bonus === 0,
    `${score(quit)}`,
  )
  check('no scoop once the round is over', scoop(quit, pt(5, top, 6)) === null && quit.removed.size === 1)
  check('and a round that is over cannot be given up', !giveUp(quit) && !giveUp(won) && !won.gaveUp)
}

if (!ok) {
  console.log('\nHUNT RULE CHECKS FAILED')
  process.exit(1)
}
console.log('\nALL HUNT RULE CHECKS PASS')
