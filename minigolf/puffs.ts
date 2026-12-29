// Non-turf surface spray (snow puffs, sand grains, ice shavings) kicked up
// behind a rolling ball on Alpine and Desert courses.
//
// Kept separate from `clippings.ts` and `underfoot.ts` (`clippingRate` holds
// turf-only grass blades for `underfoot_test.ts` and `qa:motion`). Pre-allocates
// one InstancedMesh with instanceColor initialized before the first render so
// `stage3d`'s shader precompile catches it before draw 0.
import * as THREE from 'three'
import type { Ground, Hole } from './holes'
import { underfoot } from './underfoot'

const COUNT = 64
const GRAVITY = 7.2
const AIR_DRAG = 2.6

interface Puff {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  rx: number
  ry: number
  rz: number
  spin: number
  scale: number
  age: number
  life: number
  floorY: number
  landed: boolean
}

const PALETTES: Record<Exclude<Ground, 'turf'>, readonly number[]> = {
  snow: [0xf7fafc, 0xe2ecf5, 0xd4e6f5],
  sand: [0xe6ba7c, 0xdcaa6a, 0xc89250],
  ice: [0xcceaff, 0x99d6ff, 0xe8f6ff],
}

export interface SurfacePuffs {
  clear(): void
  update(
    dt: number,
    hole: Hole,
    ball: { x: number; y: number; z: number; vx: number; vy: number; vz: number } | null,
    reduced: boolean,
  ): void
  dispose(): void
}

export function createPuffs(scene: THREE.Scene): SurfacePuffs {
  const geometry = new THREE.BoxGeometry(0.06, 0.06, 0.06)
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff })
  const mesh = new THREE.InstancedMesh(geometry, material, COUNT)
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  mesh.frustumCulled = false
  // Initialize the instanceColor attribute before the first render so the
  // shader compiles in the upfront `renderer.compile()` pass.
  mesh.setColorAt(0, new THREE.Color(0xffffff))
  mesh.count = 0
  scene.add(mesh)

  const pool: Puff[] = Array.from({ length: COUNT }, () => ({
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    spin: 0,
    scale: 1,
    age: 0,
    life: 0,
    floorY: 0,
    landed: false,
  }))

  let live = 0
  let owed = 0
  let colourIndex = 0
  const dummy = new THREE.Object3D()
  const colour = new THREE.Color()

  function clear() {
    live = 0
    owed = 0
    mesh.count = 0
  }

  function spawn(
    ground: Exclude<Ground, 'turf'>,
    ball: { x: number; y: number; z: number; vx: number; vz: number },
    speed: number,
  ) {
    if (live >= COUNT) return
    const p = pool[live]
    const ux = ball.vx / speed
    const uz = ball.vz / speed
    const side = (Math.random() - 0.5) * 0.2
    const r = 0.16
    p.x = ball.x - ux * 0.09 - uz * side
    p.y = ball.y - r + 0.025
    p.z = ball.z - uz * 0.09 + ux * side

    const k = 0.4 + Math.min(1, speed / 6)
    const back = (0.35 + Math.random() * 0.7) * k
    const spread = (Math.random() - 0.5) * 1.15 * k
    p.vx = ball.vx * 0.1 - ux * back - uz * spread
    p.vz = ball.vz * 0.1 - uz * back + ux * spread
    p.vy = (ground === 'ice' ? 0.55 + Math.random() * 0.55 : 0.85 + Math.random() * 1.05) * k
    p.rx = Math.random() * Math.PI * 2
    p.ry = Math.random() * Math.PI * 2
    p.rz = Math.random() * Math.PI * 2
    p.spin = (Math.random() - 0.5) * 18
    p.scale = ground === 'ice' ? 0.55 + Math.random() * 0.35 : 0.75 + Math.random() * 0.55
    p.age = 0
    p.life = ground === 'ice' ? 0.35 + Math.random() * 0.2 : 0.55 + Math.random() * 0.35
    p.floorY = ball.y - r + 0.02
    p.landed = false

    const palette = PALETTES[ground]
    colour.setHex(palette[colourIndex++ % palette.length])
    mesh.setColorAt(live, colour)
    live++
  }

  function update(
    dt: number,
    hole: Hole,
    ball: { x: number; y: number; z: number; vx: number; vy: number; vz: number } | null,
    reduced: boolean,
  ) {
    if (reduced) {
      if (live > 0) clear()
      return
    }

    if (ball) {
      const speed = Math.hypot(ball.vx, ball.vz)
      const under = underfoot(hole, ball.x, ball.y, ball.z)
      if (under && under.ground !== 'turf') {
        const minSpeed = under.ground === 'ice' ? 2.4 : 0.7
        if (speed >= minSpeed) {
          const rate = under.ground === 'ice' ? Math.min(24, speed * 3.2) : Math.min(54, speed * 11)
          owed += rate * dt
          while (owed >= 1) {
            owed -= 1
            spawn(under.ground, ball, speed)
          }
        } else {
          owed = 0
        }
      } else {
        owed = 0
      }
    } else {
      owed = 0
    }

    if (live === 0) {
      mesh.count = 0
      return
    }

    const drag = Math.exp(-AIR_DRAG * dt)
    for (let i = 0; i < live; ) {
      const p = pool[i]
      p.age += dt
      if (p.age >= p.life) {
        live--
        if (i !== live) {
          pool[i] = pool[live]
          pool[live] = p
          mesh.getColorAt(live, colour)
          mesh.setColorAt(i, colour)
        }
        continue
      }
      if (!p.landed) {
        p.vy -= GRAVITY * dt
        p.vx *= drag
        p.vz *= drag
        p.x += p.vx * dt
        p.y += p.vy * dt
        p.z += p.vz * dt
        p.rx += p.spin * dt
        p.rz += p.spin * dt
        if (p.vy < 0 && p.y <= p.floorY) {
          p.y = p.floorY
          p.landed = true
        }
      }
      const fade = Math.min(1, (p.life - p.age) / (p.life * 0.4))
      dummy.position.set(p.x, p.y, p.z)
      dummy.rotation.set(p.rx, p.ry, p.rz)
      dummy.scale.setScalar(p.scale * fade)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
      i++
    }
    mesh.count = live
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }

  return {
    clear,
    update,
    dispose() {
      scene.remove(mesh)
      geometry.dispose()
      material.dispose()
    },
  }
}
