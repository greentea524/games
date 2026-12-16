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
import { DIGGER_BOX, INSET, SPADE_LENGTH, buildCache, buildDigger } from './models'
import { CACHE, DIGGER } from './palette'
import { DIG_LIFT, DIG_TIME, DIP_LIFT, DIP_TIME, REST, applyStance, digPose, swingOf, thrustPose } from './pose'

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

// The digger (#215), inside the box it walks in: feet at the origin, so the
// box runs from 0 up rather than about the middle. At rest, spade and hat
// brim included. The spade swung out for the toss is the control.
{
  const posed = (spade = REST) => {
    const model = buildDigger()
    applyStance(model, { stride: 0, step: 0, aloft: false, spade, twoHands: false })
    return model
  }
  const inBox = (model: THREE.Object3D) => {
    model.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(model, true)
    const [w, h, d] = DIGGER_BOX
    return Math.max(box.max.x - w / 2, -w / 2 - box.min.x, box.max.z - d / 2, -d / 2 - box.min.z, box.max.y - h, -box.min.y)
  }
  const over = inBox(posed())
  check(`the digger at rest stands inside its ${DIGGER_BOX.join('×')} box, spade and hat included`, over <= 1e-9, over > 0 ? `${over.toFixed(3)} over` : 'inside')
  const colours = new Set<number>()
  posed().traverse((o) => {
    if (o instanceof THREE.Mesh) colours.add((o.material as THREE.MeshLambertMaterial).color.getHex(THREE.SRGBColorSpace))
  })
  const allowed = new Set(Object.values(DIGGER))
  check('and is drawn only in its palette colours', [...colours].every((c) => allowed.has(c)), [...colours].map((c) => c.toString(16)).join(' '))
  const ahead = { x: 0, y: 0, z: -1 }
  const out = inBox(posed(digPose(ahead, 0.4, false)))
  check('a spade swung out to toss the soil is caught', out > 0, `${out.toFixed(3)} over`)

  // The spade's tip goes to the face it digs, for faces at the feet, ahead,
  // to the side and overhead, all within the spade's reach.
  // In the digger's frame: the ground ahead and to the right, and in a pit
  // the wall beside the feet and the wall ahead at the head.
  const targets = [
    { x: 0, y: 0, z: -1 },
    { x: 1, y: 0, z: 0 },
    { x: 0.5, y: 0.5, z: 0 },
    { x: 0, y: 1.5, z: -0.5 },
  ]
  const misses = targets.map((t) => {
    const tip = digPose(t, 0.15, false).tip
    return Math.hypot(tip.x - t.x, tip.y - t.y, tip.z - t.z)
  })
  check('driven in, the blade’s tip is at the face it digs', misses.every((m) => m < 0.02), misses.map((m) => m.toFixed(3)).join(' '))
  const lengths = [0, 0.1, 0.2, DIG_LIFT, 0.35, 0.45, 0.55].map((t) => {
    const p = digPose(targets[0], t, false)
    return Math.hypot(p.tip.x - p.grip.x, p.tip.y - p.grip.y, p.tip.z - p.grip.z)
  })
  check('and the spade never stretches or shrinks', lengths.every((l) => Math.abs(l - SPADE_LENGTH) < 1e-9), lengths.map((l) => l.toFixed(3)).join(' '))
  const ends = [digPose(targets[0], 0, false), digPose(targets[0], DIG_TIME, false), digPose(targets[0], DIP_TIME, true)]
  check('a scoop and a dip both start and end at rest', ends.every((p) => swingOf(p) < 1e-9))
  check(
    'the cube goes as the spade comes out: after it is in, before it is back',
    DIG_LIFT > 0.15 && DIG_LIFT < DIG_TIME && DIP_LIFT > 0 && DIP_LIFT < DIP_TIME,
  )
  const most = (reduced: boolean) => {
    let m = 0
    for (let t = 0; t <= DIG_TIME; t += 0.005) m = Math.max(m, swingOf(digPose(targets[0], t, reduced)))
    return m
  }
  const full = most(false)
  const dip = most(true)
  check('under reduced motion a scoop is a dip: under half the swing', dip > 0 && dip < full / 2, `${dip.toFixed(2)} against ${full.toFixed(2)}`)
  const under = thrustPose({ x: 0, y: 0, z: 0 })
  check('a face under the feet is met at the front of the body, not through the legs', under.tip.z <= -0.31, `tip at z ${under.tip.z.toFixed(2)}`)
}

if (!ok) {
  console.log('\nMODEL CHECKS FAILED')
  process.exit(1)
}
console.log('\nALL MODEL CHECKS PASS')
