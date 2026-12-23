// What stands in the backyard (#216): a picket fence round the lawn, a shed
// in one far corner, a tree in the other, and a string on pegs round the plot.
//
// Each is one geometry with its colours in its vertices, so all of them share
// a material and a program, and the whole yard is a handful of draws. In the
// plot's cells, with the lawn's top at y = 0; `game.ts` scales and places
// them. No DOM here, so `yard_test.ts` can build them under tsx.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { mulberry32 } from './generate'
import { PROPS } from './palette'
import { SHED, YARD, trunkOf } from './walk'

/** How high the fence is, in cubes: to the digger's chest. */
export const FENCE_HEIGHT = 1.15
/** How thick it is drawn, outside the lawn's last cube. */
export const FENCE_DEPTH = 0.16

function painted(geometry: THREE.BufferGeometry, colour: number): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry
  g.deleteAttribute('uv')
  const c = new THREE.Color(colour)
  const count = g.getAttribute('position').count
  const colours = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) c.toArray(colours, i * 3)
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3))
  return g
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, colour: number) =>
  painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), colour)

function joined(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const geometry = mergeGeometries(parts)
  for (const p of parts) p.dispose()
  if (!geometry) throw new Error('the yard has parts that do not join')
  return geometry
}

/** A shade of a colour, so a row of boards is not one board. */
const shade = (colour: number, by: number) => new THREE.Color(colour).multiplyScalar(by).getHex()

/**
 * One side of the fence, along x at z = 0 with its outside toward +z:
 * pickets with pointed tops on two rails between posts.
 */
export function fenceSide(size: number): THREE.BufferGeometry {
  const rand = mulberry32(2160)
  const long = size + YARD * 2
  const parts: THREE.BufferGeometry[] = []
  const mid = FENCE_DEPTH / 2
  for (const y of [0.32, 0.84]) parts.push(box(long, 0.1, 0.05, 0, y, mid, PROPS.post))
  const pickets = long * 2
  for (let i = 0; i < pickets; i++) {
    const x = -long / 2 + (i + 0.5) * (long / pickets)
    const colour = shade(PROPS.fence, 0.92 + rand() * 0.14)
    parts.push(box(0.3, FENCE_HEIGHT - 0.17, 0.05, x, (FENCE_HEIGHT - 0.17) / 2, mid + 0.05, colour))
    // The point: a square on its corner, its lower half behind the picket.
    parts.push(painted(new THREE.CylinderGeometry(0, 0.212, 0.15, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.17).translate(x, FENCE_HEIGHT - 0.095, mid + 0.05), colour))
  }
  for (let i = 0; i <= 5; i++) parts.push(box(0.16, FENCE_HEIGHT - 0.12, 0.1, -long / 2 + 0.08 + (i * (long - 0.16)) / 5, (FENCE_HEIGHT - 0.12) / 2, mid - 0.02, PROPS.post))
  return joined(parts)
}

/** The shed, in the plot's cells across and the lawn's top up: boards, a door toward the plot, and a pitched roof. */
export function shed(): THREE.BufferGeometry {
  const rand = mulberry32(2161)
  const w = SHED.hi[0] - SHED.lo[0] + 1
  const cx = (SHED.lo[0] + SHED.hi[0]) / 2
  const cz = (SHED.lo[1] + SHED.hi[1]) / 2
  const wide = w - 0.3
  const wall = 2.05
  const parts: THREE.BufferGeometry[] = [box(wide, wall, wide, cx, wall / 2, cz, PROPS.shed)]
  // Boards, each a shade of its own, standing just proud of the walls.
  const boards = 9
  for (let i = 0; i < boards; i++) {
    const at = -wide / 2 + (i + 0.5) * (wide / boards)
    const colour = shade(PROPS.shed, 0.9 + rand() * 0.18)
    parts.push(box(wide / boards - 0.03, wall, wide + 0.04, cx + at, wall / 2, cz, colour))
    parts.push(box(wide + 0.04, wall, wide / boards - 0.03, cx, wall / 2, cz + at, colour))
  }
  // The door, on the side toward the plot's near end, with its frame and handle.
  const front = cz + wide / 2 + 0.03
  parts.push(
    box(1.16, 1.86, 0.05, cx, 0.93, front, PROPS.shedTrim),
    box(0.96, 1.76, 0.07, cx, 0.88, front + 0.01, PROPS.door),
    box(0.07, 0.07, 0.07, cx + 0.34, 0.9, front + 0.06, PROPS.shedTrim),
  )
  // And a window on the side that faces the plot.
  const side = cx + wide / 2 + 0.03
  parts.push(box(0.05, 0.8, 0.9, side, 1.3, cz, PROPS.shedTrim), box(0.07, 0.62, 0.72, side + 0.005, 1.3, cz, PROPS.roof))
  // The gable ends, then the roof's two leaves.
  const rise = SHED.high - wall - 0.12
  const gable = new THREE.Shape([new THREE.Vector2(-wide / 2, 0), new THREE.Vector2(wide / 2, 0), new THREE.Vector2(0, rise)])
  parts.push(painted(new THREE.ExtrudeGeometry(gable, { depth: wide, bevelEnabled: false }).translate(cx, wall, cz - wide / 2), PROPS.shed))
  const lean = Math.atan2(rise, wide / 2)
  const leaf = wide / 2 / Math.cos(lean) + 0.12
  for (const s of [-1, 1]) {
    parts.push(
      painted(
        new THREE.BoxGeometry(leaf, 0.09, wide + 0.26).translate((s * leaf) / 2, 0, 0).rotateZ(-s * lean).translate(cx, wall + rise + 0.03, cz),
        shade(PROPS.roof, s > 0 ? 1.08 : 0.94),
      ),
    )
  }
  return joined(parts)
}

/** How high the tree's crown starts and ends over the lawn, and how far it spreads from the trunk, in cubes. */
export const CROWN = { from: 2.2, to: 5, spread: 1.9 } as const

/** The tree: a trunk inside its cell, and a crown of rounded lumps over the digger's reach. */
export function tree(size: number): THREE.BufferGeometry {
  const { x, z } = trunkOf(size)
  const parts: THREE.BufferGeometry[] = [
    painted(new THREE.CylinderGeometry(0.2, 0.36, 2.9, 8).translate(x, 1.45, z), PROPS.trunk),
    painted(new THREE.CylinderGeometry(0.08, 0.12, 1.1, 6).rotateZ(0.8).translate(x - 0.4, 2.5, z), PROPS.trunk),
  ]
  const lumps: [number, number, number, number, number][] = [
    [0, 3.55, 0, 1.25, PROPS.leaf],
    [-0.8, 3.15, 0.35, 0.88, PROPS.leafLight],
    [0.75, 3.2, 0.45, 0.9, PROPS.leaf],
    [0.3, 3.1, -0.8, 0.88, PROPS.leafLight],
    [-0.35, 4.05, -0.3, 0.88, PROPS.leafLight],
    [0.45, 4.1, 0.25, 0.8, PROPS.leaf],
  ]
  for (const [dx, y, dz, r, colour] of lumps) parts.push(painted(new THREE.IcosahedronGeometry(r, 1).translate(x + dx, y, z + dz), colour))
  return joined(parts)
}

/** A string round the plot on a peg at each corner, with a knot at every cube, so a distance can be counted along it. */
export function plotString(size: number): THREE.BufferGeometry {
  const half = size / 2
  const mid = (size - 1) / 2
  const parts: THREE.BufferGeometry[] = []
  const y = 0.17
  for (const s of [-1, 1]) {
    parts.push(box(size, 0.035, 0.035, mid, y, mid + s * half, PROPS.string), box(0.035, 0.035, size, mid + s * half, y, mid, PROPS.string))
    for (const t of [-1, 1]) parts.push(box(0.11, 0.42, 0.11, mid + s * half, 0.19, mid + t * half, PROPS.post))
    for (let i = 1; i < size; i++) {
      parts.push(box(0.07, 0.07, 0.07, i - 0.5, y, mid + s * half, PROPS.post), box(0.07, 0.07, 0.07, mid + s * half, y, i - 0.5, PROPS.post))
    }
  }
  return joined(parts)
}

/** What is past the fence, about the yard's middle: a field, and a hedge round it that hides where it ends. */
export function beyond(size: number): THREE.BufferGeometry {
  const near = size / 2 + YARD
  const far = near + 11
  const wide = far - near
  const at = (near + far) / 2
  const parts: THREE.BufferGeometry[] = []
  for (const s of [-1, 1]) {
    parts.push(
      box(far * 2, 0.1, wide, 0, -0.06, s * at, PROPS.field),
      box(wide, 0.1, near * 2, s * at, -0.06, 0, PROPS.field),
      box(far * 2 + 2, 3.4, 1.4, 0, 1.6, s * far, PROPS.hedge),
      box(1.4, 3.4, far * 2, s * far, 1.6, 0, PROPS.hedge),
    )
  }
  return joined(parts)
}
