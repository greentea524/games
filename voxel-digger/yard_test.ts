// What stands in the yard is where the digger is stopped (#216).
//
//   npx tsx voxel-digger/yard_test.ts
//
// The fence, the shed and the tree are drawn by `yard.ts` and solid by
// `walk.ts`, and nothing makes the two agree. A picket drawn over the lawn is
// walked through; a wall drawn short of its cells stops a digger in the open.
import * as THREE from 'three'
import { PLOT, heightOf } from './block'
import { groundPattern } from './soil'
import { CROWN, FENCE_DEPTH, FENCE_HEIGHT, beyond, fenceSide, plotString, shed, tree } from './yard'
import { HALF_WIDTH, SHED, STAND_HEIGHT, YARD, cellSolid, trunkOf, type Space } from './walk'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}
const N = PLOT.size
const boxOf = (g: THREE.BufferGeometry) => {
  g.computeBoundingBox()
  return g.boundingBox!
}
const f = (v: number) => v.toFixed(2)

{
  const b = boxOf(fenceSide(N))
  const long = N + YARD * 2
  check(
    'a side of the fence runs the lawn’s whole edge, from the grass up, and is drawn outside the last cube the digger can stand in',
    b.min.x <= -long / 2 + 0.01 && b.max.x >= long / 2 - 0.01 && b.min.z >= -0.011 && b.max.z <= FENCE_DEPTH + 0.06 && Math.abs(b.min.y) < 1e-6,
    `${f(b.min.x)} to ${f(b.max.x)} along, ${f(b.min.z)} to ${f(b.max.z)} out`,
  )
  check('and is lower than the digger, who is seen over it', b.max.y <= FENCE_HEIGHT + 0.01 && FENCE_HEIGHT < STAND_HEIGHT * 0.75, `${f(b.max.y)} of ${STAND_HEIGHT}`)
}

{
  // The shed's walls, against the cells that stop the digger: the walls reach
  // to within an arm of them on every side, and no part under a head's height
  // is outside them.
  const g = shed()
  const pos = g.getAttribute('position')
  let out = 0
  const low = new THREE.Box3()
  const v = new THREE.Vector3()
  const inside = (p: THREE.Vector3) => p.x >= SHED.lo[0] - 0.5 && p.x <= SHED.hi[0] + 0.5 && p.z >= SHED.lo[1] - 0.5 && p.z <= SHED.hi[1] + 0.5
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i)
    if (v.y > STAND_HEIGHT) continue
    low.expandByPoint(v)
    if (!inside(v)) out++
  }
  const gap = Math.max(low.min.x - (SHED.lo[0] - 0.5), SHED.hi[0] + 0.5 - low.max.x, low.min.z - (SHED.lo[1] - 0.5), SHED.hi[1] + 0.5 - low.max.z)
  check('the shed is drawn inside the cells that stop the digger, and fills them', out === 0 && gap < 0.2, `${out} corners outside, at most ${f(gap)} short`)
  check('and is as high as it is said to be', boxOf(g).max.y <= SHED.high + 0.1 && boxOf(g).max.y > SHED.high - 0.3, f(boxOf(g).max.y))
}

{
  const g = tree(N)
  const t = trunkOf(N)
  const pos = g.getAttribute('position')
  const v = new THREE.Vector3()
  let trunkOut = 0
  let headroom = Infinity
  let spread = 0
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i)
    const away = Math.max(Math.abs(v.x - t.x), Math.abs(v.z - t.z))
    spread = Math.max(spread, away)
    if (away > 0.5) headroom = Math.min(headroom, v.y)
    if (away > 0.5 && v.y < STAND_HEIGHT) trunkOut++
  }
  check('the tree’s trunk is inside its cell, and nothing else of it is within the digger’s height', trunkOut === 0 && headroom > STAND_HEIGHT, `lowest leaf ${f(headroom)}`)
  check('and its crown is inside the box the camera looks round', spread <= CROWN.spread + 0.35 && headroom >= CROWN.from - 0.35 && boxOf(g).max.y <= CROWN.to + 0.1, `${f(spread)} out, ${f(headroom)} to ${f(boxOf(g).max.y)}`)
}

{
  // The corners are out of the way of digging: from every cube of the lawn
  // beside the plot, the digger can stand, and pass from one to the next.
  const space: Space = { size: N, height: heightOf(PLOT), yard: true, solid: () => true }
  let shut = 0
  for (let i = -1; i <= N; i++) for (const [x, z] of [[i, -1], [i, N], [-1, i], [N, i]]) if (cellSolid(space, x, heightOf(PLOT), z)) shut++
  check('there is a way round the plot, a cube wide, past the shed and the tree', shut === 0 && HALF_WIDTH < 0.5, `${shut} cubes shut`)
}

{
  const b = boxOf(plotString(N))
  const edge = N - 0.5
  check('the string is round the plot’s edge, ankle high', b.min.x > -0.6 && b.min.x < -0.5 && b.max.x < edge + 0.1 && b.max.x > edge && b.max.y < 0.45, `${f(b.min.x)} to ${f(b.max.x)}`)
  const far = boxOf(beyond(N))
  check('and the field starts where the lawn ends, a little under it', far.max.x > N / 2 + YARD + 5 && far.min.y < 0, `out to ${f(far.max.x)}`)
}

{
  // The ground's patterns are laid over each colour as a shade either side of
  // it, so each must average the middle: the palette's rules are about the
  // colour, and a pattern that darkened it would move it.
  const data = groundPattern()
  const mean = [0, 1, 2, 3].map((c) => {
    let sum = 0
    for (let i = c; i < data.length; i += 4) sum += data[i]
    return sum / (data.length / 4) / 255
  })
  const level = [0, 2, 3].every((c) => Math.abs(mean[c] - 0.5) < 0.06)
  check('the soil’s, the lumps’ and the grass’s patterns average the middle, so a colour stays the palette’s', level, mean.map(f).join(', '))
  const other = data.slice()
  for (let i = 0; i < other.length; i += 4) other[i] = Math.max(0, other[i] - 60)
  let sum = 0
  for (let i = 0; i < other.length; i += 4) sum += other[i]
  check('and one a quarter darker fails', Math.abs(sum / (other.length / 4) / 255 - 0.5) > 0.06)
}

if (!ok) {
  console.log('\nYARD CHECKS FAILED')
  process.exit(1)
}
console.log('\nALL YARD CHECKS PASS')
