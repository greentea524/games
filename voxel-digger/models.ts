// The three caches, as models (#203), and the digger with its spade (#215).
//
// Each is built from three.js primitives inside the box of the cells it
// fills, centred on the origin: one cube for the coin pouch and the gem, two
// by one by two for the chest. `models_test.ts` holds every part inside that
// box, as Anomaly Room's are held inside theirs (#147). A model that poked
// out of its cells would be drawn over rock the rules say is still there.
//
// No DOM here, so the test can build them under tsx.
import * as THREE from 'three'
import type { CacheKind } from './hunt'
import { CACHE, DIGGER } from './palette'
import { HALF_WIDTH, STAND_HEIGHT } from './walk'

/** A cache's extent in cubes along x, y and z. */
export type Extent = readonly [number, number, number]

/** How far inside its box a model keeps, so no face lies on a cube's face. */
export const INSET = 0.04

function part(
  geometry: THREE.BufferGeometry,
  colour: number,
  at: [number, number, number],
  options: { rotate?: [number, number, number]; scale?: [number, number, number]; flat?: boolean; glint?: number } = {},
): THREE.Mesh {
  const material = new THREE.MeshLambertMaterial({ color: colour, flatShading: options.flat ?? false })
  if (options.glint !== undefined) material.emissive.setHex(options.glint)
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.set(...at)
  if (options.rotate) mesh.rotation.set(...options.rotate)
  if (options.scale) mesh.scale.set(...options.scale)
  return mesh
}

/** A velvet pouch tied with gold, a coin standing in its mouth. */
function pouch(): THREE.Group {
  const { body, trim } = CACHE.coin
  const group = new THREE.Group()
  group.add(
    part(new THREE.SphereGeometry(0.34, 18, 12), body, [0, -0.1, 0], { scale: [1, 0.92, 1] }),
    part(new THREE.CylinderGeometry(0.1, 0.19, 0.18, 14), body, [0, 0.25, 0]),
    part(new THREE.TorusGeometry(0.12, 0.035, 8, 18), trim, [0, 0.21, 0], { rotate: [Math.PI / 2, 0, 0] }),
    // Upright, face on to the front, as if half pulled out.
    part(new THREE.CylinderGeometry(0.12, 0.12, 0.04, 20), trim, [0, 0.33, 0], {
      rotate: [Math.PI / 2, 0, 0],
    }),
  )
  return group
}

/** A lacquered chest with a low rounded lid, banded and locked in brass. */
function chest(): THREE.Group {
  const { body, trim } = CACHE.chest
  const group = new THREE.Group()
  const length = 1.74
  const depth = 1.3
  // The lid is half a cylinder lying along the chest, squashed to keep the
  // whole chest inside one cube's height.
  const lid = (radius: number, len: number) =>
    new THREE.CylinderGeometry(radius, radius, len, 18, 1, false, 0, Math.PI)
  const lidAt: [number, number, number] = [0, 0.06, 0]
  // A cylinder's axis is y, and the half it keeps is on its +x side. A
  // quarter turn about z lays the axis along the chest and the half on top;
  // the squash is along that same local x, which is now height.
  const lidTurn: [number, number, number] = [0, 0, Math.PI / 2]
  const lidScale: [number, number, number] = [0.5, 1, 1]
  group.add(
    part(new THREE.BoxGeometry(length, 0.5, depth), body, [0, -0.19, 0]),
    part(lid(depth / 2, length), body, lidAt, { rotate: lidTurn, scale: lidScale }),
  )
  for (const x of [-0.6, 0, 0.6]) {
    group.add(
      part(new THREE.BoxGeometry(0.1, 0.52, depth + 0.04), trim, [x, -0.19, 0]),
      part(lid(depth / 2 + 0.02, 0.1), trim, [x, lidAt[1], 0], { rotate: lidTurn, scale: lidScale }),
    )
  }
  group.add(part(new THREE.BoxGeometry(0.22, 0.24, 0.05), trim, [0, -0.02, depth / 2 + 0.03]))
  return group
}

/** A cut gem, faceted, lit a little from within. */
function gem(): THREE.Group {
  const { body, trim } = CACHE.gem
  const group = new THREE.Group()
  group.add(
    part(new THREE.OctahedronGeometry(0.34, 0), body, [0, 0, 0], {
      scale: [1, 1.32, 1],
      flat: true,
      glint: new THREE.Color(trim).multiplyScalar(0.18).getHex(),
    }),
  )
  return group
}

const BUILD: Record<CacheKind, () => THREE.Group> = { coin: pouch, chest, gem }

/** The model of a cache, centred on the origin, inside a box of `extent` cubes. */
export function buildCache(kind: CacheKind): THREE.Group {
  const group = BUILD[kind]()
  group.name = kind
  return group
}

/** The spade's length, from the middle of its grip to the tip of its blade, in cubes. */
export const SPADE_LENGTH = 1.1
/** How long an arm is from the shoulder to the middle of the hand, at rest. */
export const ARM_LENGTH = 0.42
/** Where the shoulders are on a digger standing with its feet at the origin and facing −z. */
export const SHOULDERS: readonly [number, number, number][] = [
  [-0.2, 1.33, 0],
  [0.2, 1.33, 0],
]
/** Where the hips are, which the legs swing from. */
export const HIPS: readonly [number, number, number][] = [
  [-0.09, 0.8, 0],
  [0.09, 0.8, 0],
]

/** A blade: a square of steel with its lower corners rounded, thin, its top edge at the origin. */
function bladeGeometry(): THREE.BufferGeometry {
  const w = 0.1
  const h = 0.26
  const r = 0.07
  const shape = new THREE.Shape()
  shape.moveTo(-w, 0)
  shape.lineTo(w, 0)
  shape.lineTo(w, -h + r)
  shape.quadraticCurveTo(w, -h, w - r, -h)
  shape.lineTo(-w + r, -h)
  shape.quadraticCurveTo(-w, -h, -w, -h + r)
  shape.closePath()
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.024, bevelEnabled: false, curveSegments: 6 })
  geometry.translate(0, 0, -0.012)
  return geometry
}

/**
 * The spade, its origin at the middle of the grip and the rest of it down
 * its own −y: a D-handle, an ash shaft, and a steel blade with a rounded
 * foot, `SPADE_LENGTH` from grip to tip.
 */
export function buildSpade(): THREE.Group {
  const { handle, blade } = DIGGER
  const spade = new THREE.Group()
  spade.name = 'spade'
  spade.add(
    part(new THREE.TorusGeometry(0.045, 0.014, 6, 14), handle, [0, 0.0, 0]),
    part(new THREE.CapsuleGeometry(0.022, 0.8, 3, 8), handle, [0, -0.44, 0]),
    part(new THREE.CylinderGeometry(0.03, 0.04, 0.06, 10), blade, [0, -0.83, 0]),
  )
  const plate = part(bladeGeometry(), blade, [0, -SPADE_LENGTH + 0.26, 0])
  spade.add(plate)
  return spade
}

/**
 * The digger (#215): feet at the origin, facing −z as a yaw of 0 does, a
 * gardener in lilac overalls and a straw hat, built of rounded parts with a
 * spade in the right hand. At rest it stands inside the box `walk.ts` moves,
 * 0.6 across and 1.7 tall, spade and hat brim included, so it is never drawn
 * into soil it is not in; `models_test.ts` holds it there.
 *
 * Its joints are named for `pose.ts`, which moves them: `leg-0` and `leg-1`
 * swing from the hips, `arm-0` and `arm-1` point from the shoulders to the
 * hands, `hand-0` and `hand-1` go where the hands hold, and `spade` is
 * placed by its grip.
 */
export function buildDigger(): THREE.Group {
  const { overalls, shirt, skin, hat, band, boots } = DIGGER
  const group = new THREE.Group()
  group.name = 'digger'
  HIPS.forEach(([x, y, z], i) => {
    const leg = new THREE.Group()
    leg.name = `leg-${i}`
    leg.position.set(x, y, z)
    leg.add(
      part(new THREE.CapsuleGeometry(0.075, 0.5, 4, 10), overalls, [0, -0.36, 0]),
      part(new THREE.SphereGeometry(1, 12, 8), boots, [0, -0.73, -0.035], { scale: [0.085, 0.07, 0.13] }),
    )
    group.add(leg)
  })
  group.add(
    // The seat of the overalls, across the hips.
    part(new THREE.CapsuleGeometry(0.12, 0.1, 4, 10), overalls, [0, 0.84, 0], { rotate: [0, 0, Math.PI / 2] }),
    part(new THREE.CapsuleGeometry(0.165, 0.28, 4, 12), overalls, [0, 1.12, 0]),
    // The shirt at the collar, between the overalls' straps.
    part(new THREE.SphereGeometry(0.12, 12, 8), shirt, [0, 1.36, -0.02], { scale: [1.1, 0.6, 1] }),
    part(new THREE.SphereGeometry(0.13, 16, 12), skin, [0, 1.5, -0.01]),
    part(new THREE.CylinderGeometry(0.11, 0.13, 0.1, 16), hat, [0, 1.6, 0]),
    part(new THREE.CylinderGeometry(0.131, 0.131, 0.03, 16), band, [0, 1.57, 0]),
    part(new THREE.CylinderGeometry(0.24, 0.24, 0.02, 20), hat, [0, 1.555, 0]),
  )
  SHOULDERS.forEach(([x, y, z], i) => {
    const arm = new THREE.Group()
    arm.name = `arm-${i}`
    arm.position.set(x, y, z)
    // Along the arm's own −y, so a scale along y stretches it to the hand.
    arm.add(part(new THREE.CapsuleGeometry(0.05, ARM_LENGTH - 0.1, 4, 8), shirt, [0, -ARM_LENGTH / 2, 0]))
    group.add(arm)
    const hand = part(new THREE.SphereGeometry(0.055, 10, 8), skin, [x, y - ARM_LENGTH, z])
    hand.name = `hand-${i}`
    group.add(hand)
  })
  const spade = buildSpade()
  group.add(spade)
  return group
}

/** The digger's box, in cubes: across, high, and deep. */
export const DIGGER_BOX: Extent = [HALF_WIDTH * 2, STAND_HEIGHT, HALF_WIDTH * 2]
