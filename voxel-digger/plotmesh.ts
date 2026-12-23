// The plot's soil as one mesh (#217), drawn in one call.
//
// It was one instance of a square for each face (#210). A face's square is
// now a small grid of points, moved to where `surface.ts` puts them, so each
// has a run of its own in the mesh's arrays. `faces.ts` still says which
// faces are drawn and in which slot, and a slot is still what is rewritten:
// a scoop writes the faces it uncovers and the ones round it, and no others.
//
// What the shader colours a point by is where it was on the cube (`home`),
// not where it is drawn. So the turf goes over a hole's rim with the ground
// it grows on, and a stone keeps its shape in a rounded side.
import * as THREE from 'three'
import type { Block } from './block'
import { cellOfFace, faceOf, sideOfFace } from './faces'
import { CORNERS, POINTS, cellsAtEdges, facePoints, fanCorners, gridCorners, shapeFace, stirred, touchedBy, type SolidAt, type SurfaceOptions } from './surface'

/** What a face is drawn as: the kind of rock, its hole's tint and how much of it, and whether it is cracked or a section. */
export interface Look {
  kind: number
  tint: number
  share: number
  cracked: boolean
  section: boolean
}

export interface PlotMesh {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>
  /** Draws a face in a slot. */
  write(slot: number, face: number, look: Look): void
  /** Ground has changed in these cells: the shapes round them are worked out again when next written. Returns the cells whose faces may move. */
  changed(cells: Iterable<number>): Set<number>
  /** Every shape is out of date: a new round. */
  forget(): void
  /** How many slots are drawn. Call it after writing, once. */
  show(count: number): void
  /** Shapes the soil some other way, once it is next written: what the checks compare with. */
  reshape(surface?: SurfaceOptions): void
  /** A face's points as they are drawn, in the plot's cells, and the triangles between them. */
  shapeOf(face: number): Float32Array
}

/** Nothing in the game passes these; `surface_test.ts` uses them to watch its checks go red. */
export interface PlotOptions {
  surface?: SurfaceOptions
  /** Off, a flat face has no points for the rounded ones it meets, and a crack opens between them. */
  join?: boolean
}

/** Slots made at first: more than a round's faces and a cut's come to. They grow if it is ever not enough. */
const SLOTS = 900

export function createPlotMesh(block: Block, solid: SolidAt, material: THREE.Material, options: PlotOptions = {}): PlotMesh {
  const { join = true } = options
  let surface = options.surface
  const grid = gridCorners()
  /** A flat face's triangles, by which of its edges are fine, as four bits. */
  const fans = Array.from({ length: 16 }, (_, m) => fanCorners([0, 1, 2, 3].map((e) => (m & (1 << e)) !== 0)))
  const geometry = new THREE.BufferGeometry()
  const mesh = new THREE.Mesh(geometry, material)
  // Always in view when the plot is, and its bounds would have to be kept.
  mesh.frustumCulled = false
  const shapes = new Map<number, { home: Float32Array; places: Float32Array; normals: Float32Array }>()

  const names = ['position', 'normal', 'home', 'rockLook', 'color'] as const
  const sizes = { position: 3, normal: 3, home: 3, rockLook: 2, color: 3 }
  let slots = 0
  let corners = new Uint32Array(0)
  /** The face in each slot. */
  const faces: number[] = []
  let arrays = {} as Record<(typeof names)[number], Float32Array>

  function grow(to: number) {
    // The old arrays' buffers go with them.
    geometry.dispose()
    const old = arrays
    arrays = {} as typeof arrays
    for (const name of names) {
      arrays[name] = new Float32Array(to * POINTS * sizes[name])
      if (old[name]) arrays[name].set(old[name])
      const attribute = new THREE.BufferAttribute(arrays[name], sizes[name])
      attribute.setUsage(THREE.DynamicDrawUsage)
      geometry.setAttribute(name, attribute)
    }
    corners = new Uint32Array(to * CORNERS)
    const index = new THREE.BufferAttribute(corners, 1)
    index.setUsage(THREE.DynamicDrawUsage)
    geometry.setIndex(index)
    faces.length = Math.min(faces.length, to)
    slots = to
  }
  grow(SLOTS)

  function shape(face: number) {
    let s = shapes.get(face)
    if (!s) {
      const home = new Float32Array(POINTS * 3)
      facePoints(block, face, home)
      s = { home, places: home.slice(), normals: new Float32Array(POINTS * 3) }
      shapeFace(block, solid, face, s.places, s.normals, 0, surface)
      shapes.set(face, s)
    }
    return s
  }

  /** Which cells have something dug beside them, as far as has been asked. */
  const known = new Map<number, boolean>()
  const isStirred = (cell: number): boolean => {
    let s = known.get(cell)
    if (s === undefined) known.set(cell, (s = stirred(block, solid, cell)))
    return s
  }
  const edgesOf = new Map<number, number[][]>()

  /** The triangles of every face drawn, for the shapes they have now. */
  function trianglesOf(count: number): number {
    let at = 0
    for (let slot = 0; slot < count; slot++) {
      const face = faces[slot]
      let list = grid
      if (!isStirred(cellOfFace(face))) {
        let edges = edgesOf.get(face)
        if (!edges) edgesOf.set(face, (edges = cellsAtEdges(block, face)))
        let fine = 0
        for (let e = 0; e < 4; e++) if (join && edges[e].some(isStirred)) fine |= 1 << e
        list = fans[fine]
      }
      const from = slot * POINTS
      for (let i = 0; i < list.length; i++) corners[at++] = from + list[i]
    }
    return at
  }

  const colour = new THREE.Color()
  let first = Infinity
  let last = -1

  return {
    mesh,
    write(slot, face, look) {
      if (slot >= slots) grow(Math.ceil(slot * 1.5) + 1)
      const at = slot * POINTS
      const s = shape(face)
      faces[slot] = face
      arrays.position.set(s.places, at * 3)
      arrays.normal.set(s.normals, at * 3)
      arrays.home.set(s.home, at * 3)
      // Unpacked again by the shader (`soil.ts`).
      const code = look.kind + (look.cracked ? 4 : 0) + (look.section ? 8 : 0) + sideOfFace(face) * 16
      const { r, g, b } = colour.setHex(look.tint)
      const { color, rockLook } = arrays
      for (let i = at; i < at + POINTS; i++) {
        color[i * 3] = r
        color[i * 3 + 1] = g
        color[i * 3 + 2] = b
        rockLook[i * 2] = code
        rockLook[i * 2 + 1] = look.share
      }
      first = Math.min(first, slot)
      last = Math.max(last, slot)
    },
    changed(cells) {
      const touched = touchedBy(block, cells)
      for (const cell of touched) for (let side = 0; side < 6; side++) shapes.delete(faceOf(cell, side))
      for (const cell of touched) known.delete(cell)
      return touched
    },
    forget() {
      shapes.clear()
      known.clear()
    },
    reshape(next) {
      surface = next
      shapes.clear()
    },
    show(count) {
      const index = geometry.getIndex()!
      const drawn = trianglesOf(count)
      index.addUpdateRange(0, drawn)
      index.needsUpdate = true
      geometry.setDrawRange(0, drawn)
      if (last < 0) return
      for (const name of names) {
        const attribute = geometry.getAttribute(name) as THREE.BufferAttribute
        // Only the slots between the first and last written go to the GPU.
        attribute.addUpdateRange(first * POINTS * sizes[name], (last - first + 1) * POINTS * sizes[name])
        attribute.needsUpdate = true
      }
      first = Infinity
      last = -1
    },
    shapeOf: (face) => shape(face).places,
  }
}
