// The glass is drawn inner faces first, and three is never asked to look its
// program up again for it.
//
//   npx tsx potion-sort/flasks_test.ts
//
// three draws a material that is transparent and `DoubleSide` in two passes,
// inner faces then outer, and sets `needsUpdate` before each. That works the
// material's program out afresh, twice for every mesh, every frame. Nothing
// looks wrong: the picture is right and no shader is compiled again. The
// glass was one such material on two meshes a flask, and a pour's ripple was
// another.
//
// Control: `side: THREE.DoubleSide` put back on either fails the first check
// of the game, and the glass's two materials swapped round fails the order.
import * as THREE from 'three'

// The liquid's patterns are painted on a canvas, which node has none of. No
// context is a case the code already allows for.
;(globalThis as { document?: unknown }).document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => null }),
}
const { createFlaskAssets, createFlaskRig, createPourEffects, disposeFlaskRig } =
  await import('./flasks')

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

type Drawn = THREE.Mesh<THREE.BufferGeometry, THREE.Material>
const meshesIn = (root: THREE.Object3D): Drawn[] => {
  const out: Drawn[] = []
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as Drawn)
  })
  return out
}
/** What `renderObject` in three's WebGLRenderer draws twice, asking afresh. */
const asksTwice = (m: THREE.Material) =>
  m.transparent && m.side === THREE.DoubleSide && !m.forceSinglePass

{
  const old = new THREE.MeshPhongMaterial({ transparent: true, side: THREE.DoubleSide })
  const opaque = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
  check(
    'the check knows the material the glass used to have, and lets an opaque ring be',
    asksTwice(old) && !asksTwice(opaque),
  )
}

const assets = createFlaskAssets()
const rig = createFlaskRig(0, assets)
const pour = createPourEffects(assets)
const flask = meshesIn(rig.group)
const effects = meshesIn(pour.group)

const seeThrough = [...flask, ...effects].filter((m) => m.material.transparent)
const twice = seeThrough.filter((m) => asksTwice(m.material))
check(
  'nothing see-through in a flask or a pour is double-sided',
  seeThrough.length > 0 && twice.length === 0,
  `${twice.length} of ${seeThrough.length}`,
)

// Meshes at one depth are drawn in the order they were made, which is `id`.
// Every flask is at one depth with itself, so this is the glass's own order.
const SIDE = { [THREE.BackSide]: 'inner', [THREE.FrontSide]: 'outer', [THREE.DoubleSide]: 'both' }
const glass = flask
  .filter((m) => m.geometry === assets.glassBaseGeo || m.geometry === assets.glassWallGeo)
  .sort((a, b) => a.id - b.id)
const order = glass.map(
  (m) => `${m.geometry === assets.glassBaseGeo ? 'base' : 'wall'} ${SIDE[m.material.side]}`,
)
check(
  "each part's inner faces are drawn before its outer ones",
  order.join(', ') === 'base inner, base outer, wall inner, wall outer' &&
    glass.every((m) => m.renderOrder === 2 && m.position.lengthSq() === 0),
  order.join(', '),
)

{
  // One side is enough for the ripple while its triangles face up. Culling
  // goes by the order of a triangle's corners, not by its normals.
  const ripple = effects.find((m) => m.material.transparent)
  const at = ripple?.geometry.getAttribute('position')
  const index = ripple?.geometry.index
  let up = 0
  const [a, b, c] = [0, 1, 2].map(() => new THREE.Vector3())
  for (let i = 0; at && index && i < index.count; i += 3) {
    a.fromBufferAttribute(at, index.getX(i))
    b.fromBufferAttribute(at, index.getX(i + 1)).sub(a)
    c.fromBufferAttribute(at, index.getX(i + 2)).sub(a)
    if (b.cross(c).normalize().y > 0.999) up++
  }
  const all = (index?.count ?? 0) / 3
  check("the pour's ripple faces up, where the camera is", all > 0 && up === all, `${up} of ${all} triangles`)
}

{
  const held = new Set<THREE.Material>([...flask, ...effects].map((m) => m.material))
  const total = held.size
  for (const m of [...held]) m.addEventListener('dispose', () => held.delete(m))
  disposeFlaskRig(rig)
  pour.dispose()
  const kept = held.size
  assets.dispose()
  check(
    'and every material is given back',
    held.size === 0 && kept > 0,
    `${total} in use, ${held.size} left`,
  )
}

console.log(ok ? '\nALL FLASK CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
