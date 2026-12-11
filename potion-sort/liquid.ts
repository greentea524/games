/**
 * Drives the liquid's motion on screen: each flask's surface slosh and its
 * bubbles, worked out by `slosh.ts` and drawn here.
 *
 * Decoration: under reduced motion the surfaces are level and still, and
 * there are no bubbles. Nothing here touches the puzzle or the flasks' tap
 * targets; the bubbles are one instanced mesh outside every rig, and nothing
 * raycasts against it.
 */
import * as THREE from 'three'
import type { FlaskRig } from './flasks'
import { POTION_PALETTE } from './palette'
import type { Flask } from './puzzle'
import {
  AGITATION_RATE,
  BUBBLES_PER_FLASK,
  FIZZ_RATE,
  INFLOW_RATE,
  LAYER_HEIGHT,
  LIQUID_BASE_Y,
  MAX_SLOPE,
  bubblePosition,
  createBubbles,
  createSlosh,
  kickSlosh,
  sloshAmplitude,
  stepBubbles,
  stepSlosh,
  stillSlosh,
  type BubbleState,
  type SloshState,
} from './slosh'

/** Room for the largest board, 12 flasks and an extra one, with spare. */
const MAX_FLASKS = 16

export interface LiquidFrame {
  /** What each flask holds as drawn this frame, and how full in layers. */
  readonly contents: readonly Flask[]
  readonly levels: readonly number[]
  /** The flask being poured into, if any, while liquid lands in it. */
  readonly inflow: number | null
  readonly reduced: boolean
}

export interface LiquidSample {
  /** Bubbles on screen. */
  readonly bubbles: number
  /** The most any flask's surface is leaning, as a slope. */
  readonly lean: number
  /** Flasks with liquid in them: the denominator for the two above. */
  readonly filled: number
}

export interface LiquidMotion {
  readonly mesh: THREE.InstancedMesh
  /** Forgets every flask's motion: a new board, or a restart. */
  reset(count: number): void
  /** Rocks one flask's surface, as a lift or a refused tap does. */
  kick(index: number, strength: number): void
  update(dt: number, rigs: readonly FlaskRig[], frame: LiquidFrame): void
  sample(): LiquidSample
  dispose(): void
}

export function createLiquidMotion(): LiquidMotion {
  // A few pixels across on a phone: a coarse sphere is round enough.
  const geo = new THREE.SphereGeometry(1, 6, 4)
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  })
  const mesh = new THREE.InstancedMesh(geo, mat, MAX_FLASKS * BUBBLES_PER_FLASK)
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  // Every instance's colour is written before it is drawn; this makes the
  // attribute exist from the start, so the program never changes under it.
  mesh.setColorAt(0, new THREE.Color(0xffffff))
  mesh.instanceColor?.setUsage(THREE.DynamicDrawUsage)
  mesh.count = 0
  mesh.frustumCulled = false
  // Between the opaque liquid and the glass in front of it.
  mesh.renderOrder = 1

  let sloshes: SloshState[] = []
  let bubbles: BubbleState[] = []
  let filled = 0

  const m = new THREE.Matrix4()
  const local = new THREE.Vector3()
  const scale = new THREE.Vector3()
  const quat = new THREE.Quaternion()
  const tint = new THREE.Color()
  const white = new THREE.Color(0xffffff)

  function reset(count: number): void {
    sloshes = Array.from({ length: count }, createSlosh)
    bubbles = Array.from({ length: count }, (_, i) => createBubbles(i + 1))
    mesh.count = 0
  }

  function stillAll(rigs: readonly FlaskRig[]): void {
    for (const s of sloshes) stillSlosh(s)
    for (const b of bubbles) {
      b.list.length = 0
      b.owed = 0
    }
    for (const rig of rigs) rig.slope.set(0, 0)
    mesh.count = 0
  }

  return {
    mesh,
    reset,
    kick(index, strength) {
      const s = sloshes[index]
      if (s) kickSlosh(s, strength)
    },
    update(dt, rigs, frame) {
      if (sloshes.length !== rigs.length) reset(rigs.length)
      filled = 0
      for (const level of frame.levels) if (level > 0) filled++
      if (frame.reduced) {
        stillAll(rigs)
        return
      }

      let n = 0
      for (let i = 0; i < rigs.length; i++) {
        const rig = rigs[i]
        const s = sloshes[i]
        const body = rig.bodyGroup
        stepSlosh(s, dt, body.position.x, body.position.y, body.position.z, body.rotation.z)
        if (frame.inflow === i) kickSlosh(s, dt * 2.5)
        rig.slope.set(s.sx, s.sz)

        const level = frame.levels[i] ?? 0
        const top = LIQUID_BASE_Y + level * LAYER_HEIGHT
        const rate =
          FIZZ_RATE +
          (AGITATION_RATE * sloshAmplitude(s)) / MAX_SLOPE +
          (frame.inflow === i ? INFLOW_RATE : 0)
        const b = bubbles[i]
        stepBubbles(b, s, dt, top, rate)
        if (b.list.length === 0) continue

        const contents = frame.contents[i] ?? []
        body.updateWorldMatrix(true, false)
        for (const bubble of b.list) {
          if (n >= mesh.instanceMatrix.count) break
          const p = bubblePosition(bubble, s)
          local.set(p.x, p.y, p.z).applyMatrix4(body.matrixWorld)
          scale.setScalar(bubble.radius)
          m.compose(local, quat, scale)
          mesh.setMatrixAt(n, m)
          // A paler drop of the layer it is rising through.
          const layer = Math.max(0, Math.floor((bubble.y - LIQUID_BASE_Y) / LAYER_HEIGHT))
          const color = contents[Math.min(layer, contents.length - 1)]
          if (color) tint.setHex(POTION_PALETTE[color].hex).lerp(white, 0.6)
          else tint.copy(white)
          mesh.setColorAt(n, tint)
          n++
        }
      }
      mesh.count = n
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    },
    sample() {
      let lean = 0
      for (const s of sloshes) lean = Math.max(lean, Math.hypot(s.sx, s.sz))
      return { bubbles: mesh.count, lean, filled }
    },
    dispose() {
      geo.dispose()
      mat.dispose()
      mesh.dispose()
    },
  }
}
