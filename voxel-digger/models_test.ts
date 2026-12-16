// The cache models, held inside the cells they fill (#203).
//
//   npx tsx voxel-digger/models_test.ts
//
// A cache is found when any cube of it is in sight, and then drawn whole. If
// a model reached past its cells it would be drawn over rock the rules still
// call solid, and a cache could seem to show before it was found. Every part
// of every model must lie inside its cells' box, less `INSET`. A model with a
// coin pushed out through the pouch is the control.
import * as THREE from 'three'
import { CACHE_SPECS, type CacheKind } from './hunt'
import { INSET, MINER_BOX, buildCache, buildMiner } from './models'
import { CACHE, MINER } from './palette'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

/** A cache's cells' extent in cubes, from its spec. */
function extentOf(kind: CacheKind): [number, number, number] {
  const spec = CACHE_SPECS.find((s) => s.kind === kind)!
  const span = (axis: 0 | 1 | 2) => Math.max(...spec.offsets.map((o) => o[axis])) + 1
  return [span(0), span(1), span(2)]
}

/** How far the model's furthest vertex is outside its allowed box, 0 when inside. */
function overrun(model: THREE.Object3D, extent: [number, number, number]): number {
  model.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(model, true)
  let worst = 0
  for (let a = 0; a < 3; a++) {
    const limit = extent[a] / 2 - INSET
    worst = Math.max(worst, box.max.getComponent(a) - limit, -limit - box.min.getComponent(a))
  }
  return worst
}

for (const { kind } of CACHE_SPECS) {
  const model = buildCache(kind)
  const extent = extentOf(kind)
  const over = overrun(model, extent)
  check(`the ${kind} lies inside its ${extent.join('×')} cells`, over <= 1e-9, over > 0 ? `${over.toFixed(3)} over` : 'inside')

  // Its colours are the palette's, which `palette_test.ts` holds clear of the rock.
  const colours = new Set<number>()
  model.traverse((o) => {
    if (o instanceof THREE.Mesh) colours.add((o.material as THREE.MeshLambertMaterial).color.getHex(THREE.SRGBColorSpace))
  })
  const allowed = new Set([CACHE[kind].body, CACHE[kind].trim])
  check(
    `and is drawn only in its palette colours`,
    [...colours].every((c) => allowed.has(c)),
    [...colours].map((c) => `#${c.toString(16).padStart(6, '0')}`).join(', '),
  )
}

// The control: the coin pushed out of the pouch's top.
{
  const model = buildCache('coin')
  const coin = model.children[model.children.length - 1]
  coin.position.y += 0.2
  const over = overrun(model, extentOf('coin'))
  check('a coin pushed out through the pouch is caught', over > 0, `${over.toFixed(3)} over`)
}

// The miner (#212), inside the box it walks in: feet at the origin, so the
// box runs from 0 up rather than about the middle. A raised hand is the control.
{
  const inBox = (model: THREE.Object3D) => {
    model.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(model, true)
    const [w, h, d] = MINER_BOX
    return Math.max(box.max.x - w / 2, -w / 2 - box.min.x, box.max.z - d / 2, -d / 2 - box.min.z, box.max.y - h, -box.min.y)
  }
  const over = inBox(buildMiner())
  check(`the miner stands inside its ${MINER_BOX.join('×')} box`, over <= 1e-9, over > 0 ? `${over.toFixed(3)} over` : 'inside')
  const colours = new Set<number>()
  buildMiner().traverse((o) => {
    if (o instanceof THREE.Mesh) colours.add((o.material as THREE.MeshLambertMaterial).color.getHex(THREE.SRGBColorSpace))
  })
  const allowed = new Set(Object.values(MINER))
  check('and is drawn only in its palette colours', [...colours].every((c) => allowed.has(c)))
  const raised = buildMiner()
  raised.children[raised.children.length - 1].position.y += 0.3
  check('a lamp raised above the head is caught', inBox(raised) > 0, `${inBox(raised).toFixed(3)} over`)
}

if (!ok) {
  console.log('\nMODEL CHECKS FAILED')
  process.exit(1)
}
console.log('\nALL MODEL CHECKS PASS')
