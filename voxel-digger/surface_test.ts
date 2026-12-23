// The soil is drawn rounded, and stays where the cubes are (#217).
//
//   npx tsx voxel-digger/surface_test.ts
//
// The digger walks on cubes and sees a surface that is not them. If the two
// part by more than a boot's height the digger stands on air, or sinks. So
// rounds are dug as the solver digs them, and the mesh `plotmesh.ts` makes,
// the one the game draws, is measured against the cubes at the corners and
// the middle of every triangle. This took the place of #210's rule that the
// picture is whole cubes'. The control is the full smoothing, with nothing
// holding a point to its cube.
//
// Two more things can go wrong that a distance does not show. A crack: a flat
// face is drawn with few points and a rounded one with many, and where they
// meet they must have the same ones. And a tell: ground rounded otherwise
// beside a cache still buried would say where it is.
import * as THREE from 'three'
import { PLOT, allCells, heightOf, key, onSurface, unkey } from './block'
import { cutCells, cutViewOf } from './cutaway'
import { axisOfSide, cellOfFace, createRockFaces, sideOfFace } from './faces'
import { generateLayout, mulberry32 } from './generate'
import { createHunt, scoop, viewOf, type Hunt } from './hunt'
import { createPlotMesh, type Look, type PlotOptions } from './plotmesh'
import { planScoop } from './solve'
import { MOST, POINTS, groundIn } from './surface'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const N = PLOT.size
const H = heightOf(PLOT)
const PLAIN: Look = { kind: 0, tint: 0xffffff, share: 0, cracked: false, section: false }

const openedIn = (hunt: Hunt) => (k: number) => {
  const c = hunt.cacheOf.get(k)
  return c === undefined ? hunt.removed.has(k) : hunt.found[c]
}

interface DrawOptions extends PlotOptions {
  cut?: ReadonlySet<number>
  /** Off, a cache still buried is not ground to the shapes: the control for the tell. */
  honest?: boolean
}

/** A round's plot, drawn as the game draws it, and kept as it is dug. */
function draw(hunt: Hunt, { cut, honest = true, ...options }: DrawOptions = {}) {
  const opened = openedIn(hunt)
  const plot = createPlotMesh(
    PLOT,
    groundIn(PLOT, (x, y, z) => {
      const k = key(PLOT, x, y, z)
      return !opened(k) && (honest || !hunt.cacheOf.has(k))
    }),
    new THREE.MeshBasicMaterial(),
    options,
  )
  const faces = createRockFaces({
    size: N,
    height: H,
    isRock: (k) => !hunt.removed.has(k) && !cut?.has(k) && (!hunt.cacheOf.has(k) || (!!cut && !opened(k))),
    against: (side) => side !== 2 && !cut,
  })
  faces.index.live().forEach((face, slot) => plot.write(slot, face, PLAIN))
  plot.show(faces.index.count())
  return {
    plot,
    faces,
    dig(cell: number) {
      const before = [...hunt.found]
      scoop(hunt, cell)
      if (!hunt.removed.has(cell)) return
      const open = [cell]
      hunt.layout.caches.forEach((c, i) => {
        if (hunt.found[i] && !before[i]) open.push(...c.cells)
      })
      const round = plot.changed(open)
      for (const slot of faces.drill([cell])) plot.write(slot, faces.index.cellOf(slot), PLAIN)
      for (const c of round) {
        for (let side = 0; side < 6; side++) {
          const slot = faces.index.slotOf(c * 6 + side)
          if (slot >= 0) plot.write(slot, c * 6 + side, PLAIN)
        }
      }
      plot.show(faces.index.count())
    },
  }
}

/** Every triangle drawn, as its three points and the face it is of. */
function* triangles({ plot, faces }: ReturnType<typeof draw>): Generator<{ face: number; at: number[][] }> {
  const { geometry } = plot.mesh
  const place = geometry.getAttribute('position').array
  const index = geometry.getIndex()!.array
  for (let i = 0; i < geometry.drawRange.count; i += 3) {
    const at = [0, 1, 2].map((j) => [0, 1, 2].map((a) => place[index[i + j] * 3 + a]))
    yield { face: faces.index.cellOf(Math.floor(index[i] / POINTS)), at }
  }
}

/** What is drawn, whichever slots it is in: the same text for the same picture. */
const shapeOf = (drawn: ReturnType<typeof draw>): string =>
  [...triangles(drawn)].map((t) => `${t.face}:${t.at.flat().map((v) => Math.round(v * 1e4))}`).sort().join('\n')

/** How far a point is from the surface of the cubes: the nearest square with ground on one side of it and not the other. */
function fromCubes(p: number[], solid: (x: number, y: number, z: number) => boolean): number {
  let best = Infinity
  const c = p.map(Math.round)
  for (let x = c[0] - 1; x <= c[0] + 1; x++) {
    for (let y = c[1] - 1; y <= c[1] + 1; y++) {
      for (let z = c[2] - 1; z <= c[2] + 1; z++) {
        if (!solid(x, y, z)) continue
        const mid = [x, y, z]
        for (let axis = 0; axis < 3; axis++) {
          for (const sign of [-1, 1]) {
            const next = [x, y, z]
            next[axis] += sign
            if (solid(next[0], next[1], next[2])) continue
            let d = 0
            for (let a = 0; a < 3; a++) {
              const by = Math.abs(p[a] - (mid[a] + (a === axis ? sign * 0.5 : 0)))
              d += (a === axis ? by : Math.max(0, by - 0.5)) ** 2
            }
            best = Math.min(best, d)
          }
        }
      }
    }
  }
  return Math.sqrt(best)
}

/** The furthest anything drawn is from the cubes it is drawn for. */
function furthest(hunt: Hunt, drawn: ReturnType<typeof draw>, cut?: ReadonlySet<number>): { worst: number; of: number } {
  const opened = openedIn(hunt)
  const solid = (x: number, y: number, z: number) => {
    if (y >= H) return false
    // From outside, the survey shows the plot's own sides.
    if (x < 0 || y < 0 || z < 0 || x >= N || z >= N) return !cut
    const k = key(PLOT, x, y, z)
    return !opened(k) && !cut?.has(k)
  }
  let worst = 0
  let of = 0
  const seen = new Set<number>()
  for (const { at, face } of triangles(drawn)) {
    // A cache still buried has faces drawn round it, inside the ground: on no surface, and in nobody's sight.
    if (!cut) {
      const c = unkey(PLOT, cellOfFace(face))
      const p = [c.x, c.y, c.z]
      p[axisOfSide(sideOfFace(face))] += sideOfFace(face) & 1 ? -1 : 1
      if (solid(p[0], p[1], p[2])) continue
    }
    const middle = [0, 1, 2].map((a) => (at[0][a] + at[1][a] + at[2][a]) / 3)
    for (const p of [...at, middle]) {
      const id = p.reduce((t, v) => t * 200000 + Math.round((v + 1) * 10000), 0)
      if (seen.has(id)) continue
      seen.add(id)
      worst = Math.max(worst, fromCubes(p, solid))
      of++
    }
  }
  return { worst, of }
}

/**
 * Edges of triangles that no other triangle meets the other way along, away
 * from the plot's sides and bottom, where the lawn's ground carries on: cracks.
 */
function cracks(drawn: ReturnType<typeof draw>): number {
  const edges = new Map<string, number>()
  for (const { at } of triangles(drawn)) {
    const ids = at.map((p) => p.map((v) => (Math.round(v * 1e4) + 0).toString()).join())
    for (let i = 0; i < 3; i++) {
      const [a, b] = [ids[i], ids[(i + 1) % 3]]
      if (a === b) continue
      const way = a < b ? 1 : -1
      const id = a < b ? `${a}|${b}` : `${b}|${a}`
      edges.set(id, (edges.get(id) ?? 0) + way)
    }
  }
  // Along one of those planes, both ends of it: from side to side is a crack.
  const at = (p: string, a: number, v: number) => p.split(',')[a] === String(v * 1e4)
  const along = ([p, q]: string[]) =>
    [
      [0, -0.5],
      [0, N - 0.5],
      [1, -0.5],
      [2, -0.5],
      [2, N - 0.5],
    ].some(([a, v]) => at(p, a, v) && at(q, a, v))
  return [...edges].filter(([id, n]) => n !== 0 && !along(id.split('|'))).length
}

/** A round the solver digs, with `look` called after some of its scoops. */
function playRound(seed: number, options: DrawOptions, at: readonly number[], look: (hunt: Hunt, drawn: ReturnType<typeof draw>) => void) {
  const hunt = createHunt(generateLayout(seed, PLOT).layout)
  const drawn = draw(hunt, options)
  let scoops = 0
  while (hunt.charges > 0 && !hunt.found.every(Boolean)) {
    const k = planScoop(viewOf(hunt))
    if (k === null) break
    drawn.dig(k)
    if (at.includes(++scoops)) look(hunt, drawn)
  }
  look(hunt, drawn)
  return hunt
}

const ROUNDS = 6
const STOPS = [2, 14]

// --- where the cubes are ------------------------------------------------------------

{
  let worst = 0
  let of = 0
  let open = 0
  let looked = 0
  let moved = 0
  for (let seed = 0; seed < ROUNDS; seed++) {
    playRound(seed, {}, STOPS, (hunt, drawn) => {
      const f = furthest(hunt, drawn)
      worst = Math.max(worst, f.worst)
      of += f.of
      open += cracks(drawn)
      looked++
      // Kept as it was dug, it is what would be drawn afresh.
      const afresh = draw(hunt)
      if (shapeOf(drawn) !== shapeOf(afresh)) moved++
    })
  }
  check(
    `over the solver’s rounds, the soil drawn is within ${MOST} of a cube of the cubes everywhere`,
    worst <= MOST + 1e-5 && of > 20000,
    `${worst.toFixed(3)} at most, ${of} points over ${ROUNDS} rounds`,
  )
  check('and it is not the cubes themselves: an edge is well in from its cube’s', worst > MOST * 0.8)
  check('no crack opens in it: every edge is met by another, but at the lawn', open === 0, `${open} edges open, ${looked} looks`)
  check('kept up as it is dug, it is what is drawn from the start', moved === 0, `${moved} of ${looked} differ`)

  let smooth = 0
  let gaps = 0
  for (let seed = 0; seed < 3; seed++) {
    playRound(seed, { surface: { round: 0.5, most: Infinity } }, [], (hunt, drawn) => (smooth = Math.max(smooth, furthest(hunt, drawn).worst)))
    playRound(seed, { join: false }, [], (_, drawn) => (gaps += cracks(drawn)))
  }
  check('the control: smoothed all the way, it leaves them', smooth > MOST * 1.5, `${smooth.toFixed(3)} at most`)
  check('the control: a flat face with no points for its rounded neighbour leaves cracks', gaps > 20, `${gaps} edges open`)
}

// --- cut open ------------------------------------------------------------------------

{
  let worst = 0
  let bent = 0
  let flat = 0
  for (let seed = 0; seed < 3; seed++) {
    const hunt = playRound(seed, {}, [], () => {})
    {
      for (const [yaw, pitch] of [
        [0.3 + seed, 0.62],
        [2.2 + seed, 0.1],
      ]) {
        const cut = cutCells(PLOT, hunt.removed, cutViewOf(PLOT, yaw, pitch, 30))
        const drawn = draw(hunt, { cut })
        worst = Math.max(worst, furthest(hunt, drawn, cut).worst)
        // A section is a slice: a point of one is off its plane only where it is a hole's edge.
        const opened = openedIn(hunt)
        for (const { face, at } of triangles(drawn)) {
          const c = unkey(PLOT, cellOfFace(face))
          const axis = axisOfSide(sideOfFace(face))
          const q = [c.x, c.y, c.z]
          q[axis] += sideOfFace(face) & 1 ? -1 : 1
          const outside = q[0] < 0 || q[1] < 0 || q[2] < 0 || q[0] >= N || q[1] >= H || q[2] >= N
          if (outside ? q[1] >= H : opened(key(PLOT, q[0], q[1], q[2]))) continue
          const plane = [c.x, c.y, c.z][axis] + (sideOfFace(face) & 1 ? -0.5 : 0.5)
          const ground = groundIn(PLOT, (x, y, z) => !opened(key(PLOT, x, y, z)))
          if (at.some((p) => Math.abs(p[axis] - plane) > 1e-5 && fromCubes(p, ground) > MOST + 1e-5)) bent++
          else flat++
        }
      }
    }
  }
  check('cut open for the survey, it is as near', worst <= MOST + 1e-5, `${worst.toFixed(3)} at most`)
  check('and a section through it is a flat slice', bent === 0 && flat > 5000, `${bent} triangles off its plane, ${flat} on it`)
}

// --- and it tells nothing -----------------------------------------------------------

{
  const rand = mulberry32(2171)
  const shape = (hunt: Hunt, honest: boolean) => {
    return shapeOf(draw(hunt, { cut: new Set(), honest }))
  }
  let same = 0
  let told = 0
  const of = 12
  for (let seed = 0; seed < of; seed++) {
    const hunt = createHunt(generateLayout(seed, PLOT).layout)
    for (let i = 0; i < 10; i++) {
      const k = planScoop(viewOf(hunt))
      if (k !== null) scoop(hunt, k)
    }
    // The same round to a player, with the caches still buried put right beside what is dug, unseen.
    const view = viewOf(hunt)
    const unseen = allCells(PLOT).filter((k) => !hunt.removed.has(k) && !openedIn(hunt)(k) && view.seen(k) === undefined && !onSurface(PLOT, k))
    const beside = unseen.filter((k) => {
      const { x, y, z } = unkey(PLOT, k)
      return hunt.dug.some((d) => {
        const e = unkey(PLOT, d)
        return Math.max(Math.abs(e.x - x), Math.abs(e.y - y), Math.abs(e.z - z)) === 1
      })
    })
    const caches = hunt.layout.caches.map((c, i) =>
      hunt.found[i] ? c : { ...c, cells: c.cells.map(() => beside[Math.floor(rand() * beside.length)]) },
    )
    const cacheOf = new Map(caches.flatMap((c, i) => c.cells.map((k) => [k, i] as const)))
    const other: Hunt = { ...hunt, layout: { ...hunt.layout, caches }, cacheOf }
    if (shape(hunt, true) === shape(other, true)) same++
    if (shape(hunt, false) !== shape(other, false)) told++
  }
  check('with a cache still buried at a hole’s corner, the hole is the same shape', same === of, `${same} of ${of} rounds`)
  check('the control: a buried cache that is not ground to the shapes shows', told > of / 2, `${told} of ${of} rounds`)
}

if (!ok) {
  console.log('\nFAIL')
  process.exit(1)
}
console.log('\nALL PASS')
