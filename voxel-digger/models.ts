// The three caches, as models (#203), and the miner (#212).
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
import { CACHE, MINER } from './palette'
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

/**
 * The miner, as seen in the survey (#212): feet at the origin, facing −z as
 * a yaw of 0 does, inside the box `walk.ts` moves, 0.6 across and 1.7 tall,
 * so it is never drawn into rock it is not in. `models_test.ts` holds it
 * there. A hi-vis suit with a pale band, a pack, a pale helmet with a lamp
 * at its brow: a figure of the game's own, built like the caches from
 * plain shapes. Ducking, it is squashed to the ducking box.
 */
export function buildMiner(): THREE.Group {
  const { suit, helmet, dark, lamp, stripe } = MINER
  const group = new THREE.Group()
  group.name = 'miner'
  for (const x of [-0.09, 0.09]) {
    group.add(
      part(new THREE.BoxGeometry(0.14, 0.14, 0.24), dark, [x, 0.07, -0.03]),
      part(new THREE.BoxGeometry(0.13, 0.62, 0.15), suit, [x, 0.45, 0]),
    )
  }
  group.add(
    part(new THREE.BoxGeometry(0.38, 0.52, 0.24), suit, [0, 1.0, 0]),
    part(new THREE.BoxGeometry(0.385, 0.06, 0.245), stripe, [0, 0.94, 0]),
    part(new THREE.BoxGeometry(0.3, 0.36, 0.12), dark, [0, 1.03, 0.18]),
  )
  for (const x of [-0.245, 0.245]) {
    group.add(
      part(new THREE.BoxGeometry(0.1, 0.46, 0.12), suit, [x, 1.0, -0.02]),
      part(new THREE.BoxGeometry(0.1, 0.1, 0.12), dark, [x, 0.72, -0.02]),
    )
  }
  group.add(
    part(new THREE.SphereGeometry(0.12, 14, 10), dark, [0, 1.36, 0]),
    part(new THREE.SphereGeometry(0.16, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), helmet, [0, 1.41, 0]),
    part(new THREE.CylinderGeometry(0.19, 0.19, 0.03, 18), helmet, [0, 1.42, 0]),
    part(new THREE.CylinderGeometry(0.045, 0.045, 0.05, 12), lamp, [0, 1.49, -0.15], {
      rotate: [Math.PI / 2, 0, 0],
      glint: lamp,
    }),
  )
  return group
}

/** The miner's box, in cubes: across, high, and deep. */
export const MINER_BOX: Extent = [HALF_WIDTH * 2, STAND_HEIGHT, HALF_WIDTH * 2]
