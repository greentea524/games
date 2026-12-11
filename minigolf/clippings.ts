// Grass clippings kicked up behind a ball rolling on turf.
//
// One InstancedMesh of small blades, so the whole spray is one draw call and
// nothing is allocated a frame. Each clipping is flicked up and back from the
// ball's contact, tumbles, lands on the green it came from and lies there for
// a moment before it shrinks away. `underfoot.ts` says when and in what
// colour: on turf only, faster than a creep, and in the turf's blade colours.
//
// Decoration, so under reduced motion nothing is kicked up at all, and what
// was in the air is gone. The frames the ball spent rolling on turf are still
// counted, which is what `qa:motion` holds the pair to.
import * as THREE from 'three'
import type { Ground, Hole } from './holes'
import type { Terrain } from './terrain'
import { KICK_SPEED, clippingColours, clippingRate, underfoot } from './underfoot'

const COUNT = 128
/** A blade: long and thin, in world units. The ball is 0.32 across. */
const BLADE_W = 0.045
const BLADE_L = 0.13
const GRAVITY = 7
const AIR_DRAG = 2.2

interface Clipping {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  rx: number
  ry: number
  rz: number
  spinX: number
  spinZ: number
  age: number
  life: number
  /** The green's plane it came from, `n·p = k`, so it lands on a ramp too. */
  nx: number
  ny: number
  nz: number
  k: number
  landed: boolean
}

export interface ClippingsState {
  /** Clippings in the air or lying on the green now. */
  live: number
  /** Kicked up since the hole was loaded. */
  emitted: number
  /** Frames the ball spent rolling fast enough to kick, on each ground. */
  frames: Partial<Record<Ground, number>>
  /** And clippings kicked up on each. */
  kicked: Partial<Record<Ground, number>>
  /** The first clipping's height, which changes every frame it is moving. */
  sample: number | null
}

export interface Clippings {
  /** Use a course's colours. */
  dress(t: Terrain): void
  /** Forget everything: a new hole. */
  clear(): void
  update(
    dt: number,
    hole: Hole,
    ball: { x: number; y: number; z: number; vx: number; vy: number; vz: number } | null,
    reduced: boolean,
  ): void
  state(): ClippingsState
  /** The mesh, so a check can draw a frame without it. */
  mesh: THREE.InstancedMesh
  dispose(): void
}

export function createClippings(scene: THREE.Scene): Clippings {
  // The blade's root at the origin, so it pivots at the end it was cut from.
  const geometry = new THREE.PlaneGeometry(BLADE_W, BLADE_L)
  geometry.translate(0, BLADE_L / 2, 0)
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide })
  const mesh = new THREE.InstancedMesh(geometry, material, COUNT)
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  mesh.frustumCulled = false
  // The colour attribute exists from the start, so the first clipping does
  // not change the material's program in the middle of a roll.
  mesh.setColorAt(0, new THREE.Color(0xffffff))
  mesh.count = 0
  scene.add(mesh)

  const pool: Clipping[] = Array.from({ length: COUNT }, () => ({
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, spinX: 0, spinZ: 0,
    age: 0, life: 0, nx: 0, ny: 1, nz: 0, k: 0, landed: false,
  }))
  /** Live clippings are `pool[0..live)`; a dead one is swapped to the end. */
  let live = 0
  let emitted = 0
  /** The fraction of a clipping owed from last frame, so a slow roll still kicks. */
  let owed = 0
  let frames: Partial<Record<Ground, number>> = {}
  let kicked: Partial<Record<Ground, number>> = {}
  let colours = [0xffffff]
  /** Which colour the next clipping takes, round the course's few. */
  let next = 0

  const dummy = new THREE.Object3D()
  const colour = new THREE.Color()

  function dress(t: Terrain) {
    colours = clippingColours(t)
  }

  function clear() {
    live = 0
    emitted = 0
    owed = 0
    frames = {}
    kicked = {}
    mesh.count = 0
  }

  function kick(
    ball: { x: number; y: number; z: number; vx: number; vz: number },
    speed: number,
    n: { x: number; y: number; z: number },
  ) {
    if (live >= COUNT) return
    const c = pool[live]
    // From the contact patch, a little behind the ball and to either side.
    const ux = ball.vx / speed
    const uz = ball.vz / speed
    const side = (Math.random() - 0.5) * 0.18
    const r = 0.16
    c.x = ball.x - n.x * r - ux * 0.08 - uz * side
    c.y = ball.y - n.y * r + 0.01
    c.z = ball.z - n.z * r - uz * 0.08 + ux * side
    // Flicked up, and back the way the ball came, harder the faster it rolls.
    const k = 0.45 + Math.min(1, speed / 6)
    const back = (0.3 + Math.random() * 0.7) * k
    const spread = (Math.random() - 0.5) * 1.1 * k
    c.vx = ball.vx * 0.12 - ux * back - uz * spread
    c.vz = ball.vz * 0.12 - uz * back + ux * spread
    c.vy = (0.9 + Math.random() * 1.1) * k
    c.rx = Math.random() * Math.PI * 2
    c.ry = Math.random() * Math.PI * 2
    c.rz = Math.random() * Math.PI * 2
    c.spinX = (Math.random() - 0.5) * 26
    c.spinZ = (Math.random() - 0.5) * 26
    c.age = 0
    c.life = 0.7 + Math.random() * 0.5
    c.nx = n.x
    c.ny = n.y
    c.nz = n.z
    c.k = n.x * c.x + n.y * c.y + n.z * c.z
    c.landed = false
    colour.setHex(colours[next++ % colours.length])
    mesh.setColorAt(live, colour)
    live++
    emitted++
  }

  function update(
    dt: number,
    hole: Hole,
    ball: { x: number; y: number; z: number; vx: number; vy: number; vz: number } | null,
    reduced: boolean,
  ) {
    if (ball) {
      const speed = Math.hypot(ball.vx, ball.vz)
      const under = underfoot(hole, ball.x, ball.y, ball.z)
      const rate = under ? clippingRate(under.ground, speed) : 0
      if (under && speed >= KICK_SPEED) frames[under.ground] = (frames[under.ground] ?? 0) + 1
      if (rate > 0 && under && !reduced) {
        owed += rate * dt
        while (owed >= 1) {
          owed -= 1
          const before = emitted
          kick(ball, speed, under.normal)
          if (emitted > before) kicked[under.ground] = (kicked[under.ground] ?? 0) + 1
        }
      } else {
        owed = 0
      }
    } else {
      owed = 0
    }
    // Nothing stays in the air, or on the grass, under the preference.
    if (reduced) live = 0

    const drag = Math.exp(-AIR_DRAG * dt)
    for (let i = 0; i < live; ) {
      const c = pool[i]
      c.age += dt
      if (c.age >= c.life) {
        // Swap the last live one into this slot, with its colour.
        live--
        if (i !== live) {
          pool[i] = pool[live]
          pool[live] = c
          mesh.getColorAt(live, colour)
          mesh.setColorAt(i, colour)
        }
        continue
      }
      if (!c.landed) {
        c.vy -= GRAVITY * dt
        c.vx *= drag
        c.vz *= drag
        c.x += c.vx * dt
        c.y += c.vy * dt
        c.z += c.vz * dt
        c.rx += c.spinX * dt
        c.rz += c.spinZ * dt
        // On the green's plane, a hair above it so it does not flicker in.
        const floor = (c.k - c.nx * c.x - c.nz * c.z) / c.ny + 0.006
        if (c.vy < 0 && c.y <= floor) {
          c.y = floor
          c.landed = true
          // Lies along the green, as a cut blade does.
          c.rx = -Math.PI / 2
          c.rz = 0
        }
      }
      // Shrinks away over its last third.
      const fade = Math.min(1, (c.life - c.age) / (c.life / 3))
      dummy.position.set(c.x, c.y, c.z)
      dummy.rotation.set(c.rx, c.ry, c.rz)
      dummy.scale.setScalar(fade)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
      i++
    }
    mesh.count = live
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }

  return {
    dress,
    clear,
    update,
    state: () => ({
      live,
      emitted,
      frames: { ...frames },
      kicked: { ...kicked },
      sample: live > 0 ? pool[0].y : null,
    }),
    mesh,
    dispose() {
      scene.remove(mesh)
      geometry.dispose()
      material.dispose()
    },
  }
}
