// The survey's cutaway shows every reading, and tells nothing (#216).
//
//   npx tsx voxel-digger/cutaway_test.ts
//
// Two things can be wrong with a cutaway, and they pull against each other.
// It can leave soil between a reading and the eye. And it can cut through
// ground nobody has dug, and draw what is really in there: a vein of granite
// to dig round, or a hole the shape of a cache. The first is measured with a
// line of sight, walked through the grid, from any camera an orbit can
// reach. The second by playing two rounds a player cannot tell apart, and
// requiring the same drawing.
import { PLOT, allCells, heightOf, key, onSurface, unkey } from './block'
import { cutCells, cutViewOf, faceSeen, LOOKS_AT, type CutView } from './cutaway'
import { SIDES, cellOfFace, createRockFaces } from './faces'
import { generateLayout, mulberry32 } from './generate'
import { lineOfSight } from './head'
import { GRANITE, SOIL, createHunt, scoop, viewOf, type Hunt } from './hunt'
import { planScoop } from './solve'
import { YARD } from './walk'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const N = PLOT.size
const H = heightOf(PLOT)
const MID = (N - 1) / 2

/** A round dug by the solver for a number of scoops: pits where a player who reads the detector would have them. */
function dugRound(seed: number, scoops: number): Hunt {
  const hunt = createHunt(generateLayout(seed, PLOT).layout)
  for (let i = 0; i < scoops && hunt.charges > 0 && !hunt.found.every(Boolean); i++) {
    const k = planScoop(viewOf(hunt))
    if (k === null) break
    scoop(hunt, k)
  }
  return hunt
}

/** Where a survey camera is, in the plot's cells. */
const eyeOf = (yaw: number, pitch: number, far: number) => ({
  x: MID + Math.sin(yaw) * Math.cos(pitch) * far,
  y: H - 0.5 - LOOKS_AT + Math.sin(pitch) * far,
  z: MID + Math.cos(yaw) * Math.cos(pitch) * far,
})

/** What the survey's camera sees through, worked out here from the yard's plan. */
function openWith(hunt: Hunt, cut: ReadonlySet<number>, near: readonly boolean[]) {
  return (x: number, y: number, z: number): boolean => {
    if (y < 0 || y >= H) return true
    if (x >= 0 && z >= 0 && x < N && z < N) {
      const k = key(PLOT, x, y, z)
      return hunt.removed.has(k) || cut.has(k)
    }
    if (x < -YARD || z < -YARD || x >= N + YARD || z >= N + YARD) return true
    return (x >= N && near[0]) || (x < 0 && near[1]) || (z >= N && near[2]) || (z < 0 && near[3])
  }
}

// --- every reading shows ------------------------------------------------------------

{
  const rand = mulberry32(2162)
  const rounds = Array.from({ length: 16 }, (_, i) => dugRound(i, 6 + i * 2))
  let lines = 0
  let hidden = 0
  let whole = 0
  let taken = 0
  let views = 0
  const worst: string[] = []
  for (const hunt of rounds) {
    let last: CutView | undefined
    let yaw = rand() * 7
    for (let i = 0; i < 90; i++) {
      // Turned on from the last view, as an orbit is, so the hold at a sector's edge is part of it.
      yaw += (rand() - 0.4) * 0.5
      const pitch = rand() < 0.3 ? 0.62 : 0.05 + rand() * 1.4
      const far = 16 + rand() * 34
      const view = cutViewOf(PLOT, yaw, pitch, far, last)
      last = view
      const cut = cutCells(PLOT, hunt.removed, view)
      const { near } = view
      const eye = eyeOf(yaw, pitch, far)
      const open = openWith(hunt, cut, near)
      const shut = openWith(hunt, new Set(), [false, false, false, false])
      views++
      taken += cut.size
      for (const r of hunt.readings) {
        if (!hunt.removed.has(r.at)) continue
        const at = unkey(PLOT, r.at)
        lines++
        if (!lineOfSight(open, eye, at)) {
          hidden++
          if (worst.length < 3) worst.push(`${at.x},${at.y},${at.z} from ${yaw.toFixed(2)},${pitch.toFixed(2)} at ${far.toFixed(0)}`)
        }
        if (!lineOfSight(shut, eye, at)) whole++
      }
    }
  }
  check(
    'from anywhere over the lawn, no ground is left between the camera and any reading',
    lines > 5000 && hidden === 0,
    `${hidden} of ${lines} hidden${worst.length ? ': ' + worst.join('; ') : ''}`,
  )
  check('the control: with nothing cut, many are hidden', whole > lines / 5, `${whole} of ${lines}`)
  check('and most of the plot is left standing', taken / views < 0.35 * N * N * H, `${(taken / views).toFixed(0)} of ${N * N * H} cubes cut on average`)
  const hunt = rounds[12]
  check('from under the lawn nothing is cut', cutCells(PLOT, hunt.removed, cutViewOf(PLOT, 1, -0.6, 30)).size === 0)
  const over = cutCells(PLOT, hunt.removed, cutViewOf(PLOT, 1, 1.45, 30)).size
  const low = cutCells(PLOT, hunt.removed, cutViewOf(PLOT, 1, 0.1, 30)).size
  check('and less is cut the further over the pits the camera is', over < low, `${over} from overhead, ${low} from the side`)
}

// --- the cut holds still ----------------------------------------------------------------

{
  // Turned back and forth over the edge between two sectors, it must not flicker.
  const wobble = (hold: boolean) => {
    let last: CutView | undefined
    let changes = 0
    for (let i = 0; i < 200; i++) {
      const next = cutViewOf(PLOT, Math.PI / 16 + (i % 2 ? 0.03 : -0.03), 0.62, 30, hold ? last : undefined)
      if (last && next.sector !== last.sector) changes++
      last = next
    }
    return changes
  }
  check('turned a little back and forth over a sector’s edge, the cut keeps still', wobble(true) <= 1, `${wobble(true)} changes`)
  check('the control: without the hold it changes every time', wobble(false) > 100, `${wobble(false)} changes`)
}

// --- and it tells nothing ------------------------------------------------------------------

{
  /**
   * What the survey draws of a round: every face of the plot, and what each
   * says it is. `honest` is what the game does; the other draws every face as
   * what it is, as #215's survey did, and leaves a buried cache out of the
   * ground.
   */
  const drawing = (hunt: Hunt, view: CutView, honest: boolean): string => {
    const cut = cutCells(PLOT, hunt.removed, view)
    const opened = (k: number) => {
      const c = hunt.cacheOf.get(k)
      return c === undefined ? hunt.removed.has(k) : hunt.found[c]
    }
    const faces = createRockFaces({
      size: N,
      height: H,
      isRock: (k) => !hunt.removed.has(k) && !cut.has(k) && (!hunt.cacheOf.has(k) || (honest && !opened(k))),
    })
    return [...faces.index.live()]
      .sort((a, b) => a - b)
      .map((f) => `${f}:${honest && !faceSeen(PLOT, f, hunt.removed) ? 'section' : hunt.layout.rock[cellOfFace(f)]}`)
      .join(' ')
  }
  /** The round with everything a player has not seen made otherwise: other veins, and the caches still buried somewhere else. */
  const twin = (hunt: Hunt, rand: () => number): Hunt => {
    const view = viewOf(hunt)
    const unseen = allCells(PLOT).filter((k) => !hunt.removed.has(k) && view.seen(k) === undefined && !onSurface(PLOT, k))
    const rock = Uint8Array.from(hunt.layout.rock)
    for (const k of unseen) rock[k] = rand() < 0.4 ? GRANITE : SOIL
    const caches = hunt.layout.caches.map((c, i) => {
      if (hunt.found[i]) return c
      return { ...c, cells: c.cells.map(() => unseen[Math.floor(rand() * unseen.length)]) }
    })
    const cacheOf = new Map(caches.flatMap((c, i) => c.cells.map((k) => [k, i] as const)))
    return { ...hunt, layout: { ...hunt.layout, rock: rock as typeof hunt.layout.rock, caches }, cacheOf }
  }
  const rand = mulberry32(2163)
  let same = 0
  let told = 0
  let of = 0
  for (let seed = 0; seed < 12; seed++) {
    const hunt = dugRound(seed, 8 + seed * 2)
    const other = twin(hunt, rand)
    for (const [yaw, pitch] of [
      [0.2, 0.62],
      [2.1, 0.1],
      [4, 1.2],
      [5.3, -0.8],
    ]) {
      const view = cutViewOf(PLOT, yaw, pitch, 30)
      of++
      if (drawing(hunt, view, true) === drawing(other, view, true)) same++
      if (drawing(hunt, view, false) !== drawing(other, view, false)) told++
    }
  }
  check('two rounds a player cannot tell apart are drawn the same in the survey', same === of, `${same} of ${of} views`)
  check('the control: drawn as what it is, the ground gives them away', told === of, `${told} of ${of} views`)
  // And it is not that nothing is ever said: the plot's top and the holes' sides say what they are.
  const hunt = dugRound(3, 20)
  const said = drawing(hunt, cutViewOf(PLOT, 0.2, 0.62, 30), true).split(' ')
  const plain = said.filter((f) => !f.endsWith('section')).length
  check('while the top and the sides of every hole are drawn as what they are', plain > 100 && plain < said.length / 2, `${plain} of ${said.length} faces, ${SIDES} to a cube`)
}

if (!ok) {
  console.log('\nCUTAWAY CHECKS FAILED')
  process.exit(1)
}
console.log('\nALL CUTAWAY CHECKS PASS')
