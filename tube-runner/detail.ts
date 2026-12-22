// The drawn half of Deck Runner's road detail (#201).
//
// `roadgen.ts` deals the marks from absolute distance. This file draws them in
// pooled meshes that are rebuilt only when their base cell changes: 32 deck
// cells every 2 m, 24 wall cells every 4 m, 32 kerb cells every 3 m and four
// lamps. Nothing is allocated after load, and no state is kept per mark: a
// recycled chunk cannot carry a detail with it.
//
// Every piece is instanced (one mesh drawn many times), and every instance
// gets its colour from the zone at its own `s`, blended through the zone's
// 20 m crossfade. That is the one thing a global material colour would get
// wrong: a mark twenty metres ahead can be in the next place while the deck
// under it is still changing.
//
// Shapes stay flat and shallow on purpose. A raised tile on the deck would be
// a thing the player expects to jump; a hoop or a gate on the wall is the one
// shape the game has taught as a demand. The lamp pools are the only
// transparent pieces, and a pool is kept clear of every demand so it cannot
// wash the pit's dark or the gate's red.
import * as THREE from 'three'
import { DECK_HALF } from './course'
import {
  DECK_BEHIND,
  DECK_CELL,
  DECK_DEMAND_CLEAR,
  DECK_POOL,
  DECK_TONE,
  KERB_BEHIND,
  KERB_CELL,
  KERB_POOL,
  KERB_TONE,
  LAMP_BASE,
  LAMP_FIRST,
  LAMP_POOL,
  LANDMARK_BASE,
  LANDMARK_FIRST,
  ROAD_SEED,
  WALL_BEHIND,
  WALL_CELL,
  WALL_POOL,
  WALL_TONE,
  deckWearAt,
  kerbDetailAt,
  lampAt,
  landmarkAt,
  wallDetailAt,
  type DeckKind,
  type LandmarkKind,
} from './roadgen'
import {
  ZONES,
  zoneDeck,
  zoneKerb,
  zoneProp,
  zoneWall,
  type Rgb,
  type Zone,
} from './zones'

/** The tunnel's radius and axis, the same figures `game.ts` and `scenery.ts` use. */
const TUBE_RADIUS = 2.2
const TUBE_AXIS = Math.sqrt(TUBE_RADIUS * TUBE_RADIUS - DECK_HALF * DECK_HALF)

/** The surface heights, under the lane dashes (0.012) and the best band (0.017). */
const DECK_DECAL_Y = 0.006
const KERB_TOP_Y = 0.03
const LAMP_POOL_Y = 0.008

/** Where a landmark or wall detail sits, for the twice-repeated placement. */
interface Pose {
  x: number
  z: number
  heading: number
}

/** What `game.ts` gives the detail: the current course's own answers. */
export interface RoadDetailHost {
  poseAt(s: number): Pose
  /** The demand span containing `s`, if any. */
  demandAt(s: number): { start: number; end: number } | null
  /** The zone at `s`, and how far into the crossfade to the next one. */
  zoneAt(s: number): { index: number; blend: number }
}

export interface RoadDetailCounts {
  deck: number
  wall: number
  lamps: number
  landmarks: number
  kerb: number
}

export interface RoadDetail {
  /** Rebuild a pool only when its base cell moves. */
  update(playerS: number): void
  /** Forget every slot, for a new track or a reset. */
  reset(): void
  /** The QA switch: draw or hide the whole decoration without moving it. */
  setVisible(visible: boolean): void
  /** Live pieces, for the touch check. */
  counts(): RoadDetailCounts
}

/** A seeded canvas as a texture. White RGB, alpha is the shape. */
function canvasTexture(draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 64
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas is unavailable for the road detail')
  ctx.clearRect(0, 0, 64, 64)
  draw(ctx)
  const texture = new THREE.CanvasTexture(canvas)
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.anisotropy = 4
  return texture
}

/** A soft, ragged patch. The plane's aspect gives it its final shape. */
function patchTexture(): THREE.CanvasTexture {
  return canvasTexture((ctx) => {
    ctx.fillStyle = '#fff'
    const blobs = [
      [32, 32, 24, 10],
      [24, 29, 15, 7],
      [41, 35, 13, 6],
      [29, 38, 9, 4],
    ] as const
    for (const [x, y, rx, ry] of blobs) {
      ctx.globalAlpha = 0.7 + ((x + y) % 3) * 0.1
      ctx.beginPath()
      ctx.ellipse(x, y, rx, ry, 0.2, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  })
}

/** A thin, broken line down the plane's length. */
function seamTexture(): THREE.CanvasTexture {
  return canvasTexture((ctx) => {
    ctx.fillStyle = '#fff'
    ctx.fillRect(29, 0, 6, 20)
    ctx.fillRect(30, 24, 5, 16)
    ctx.fillRect(29, 44, 6, 20)
    ctx.fillRect(25, 18, 4, 3)
    ctx.fillRect(35, 41, 3, 2)
  })
}

/** A pale centre that fades to clear, for a lamp's pool on the deck. */
function poolTexture(): THREE.CanvasTexture {
  return canvasTexture((ctx) => {
    const gradient = ctx.createRadialGradient(32, 32, 2, 32, 32, 31)
    gradient.addColorStop(0, 'rgba(255,255,255,0.95)')
    gradient.addColorStop(0.45, 'rgba(255,255,255,0.5)')
    gradient.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 64, 64)
  })
}

/** The same pool, elongated down the road. */
const POOL_GEOMETRY = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
const MARK_GEOMETRY = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
const PLATE_GEOMETRY = new THREE.BoxGeometry(1, 0.01, 1)
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1)

function instance(mesh: THREE.InstancedMesh): THREE.InstancedMesh {
  mesh.frustumCulled = false
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  return mesh
}

export function createRoadDetail(scene: THREE.Scene, host: RoadDetailHost): RoadDetail {
  const root = new THREE.Group()
  scene.add(root)

  const scratch = new THREE.Color()
  const dummy = new THREE.Object3D()
  dummy.rotation.order = 'YXZ'

  /** The zone's surface at `s`, blended into the next place over the boundary. */
  function mixed(s: number, pick: (zone: Zone) => Rgb, scale: number): THREE.Color {
    const { index: i, blend: t } = host.zoneAt(s)
    const a = pick(ZONES[i])
    const b = pick(ZONES[(i + 1) % ZONES.length])
    return scratch.setRGB((a.r + (b.r - a.r) * t) * scale, (a.g + (b.g - a.g) * t) * scale, (a.b + (b.b - a.b) * t) * scale)
  }

  /**
   * Whether a point is within `margin` of any demand.
   *
   * The samples are half a margin apart, and the shortest demand span is 1.6 m,
   * so a span cannot sit between two samples unseen.
   */
  function nearDemand(s: number, margin: number): boolean {
    const step = margin / 2
    for (let d = -margin; d <= margin + 1e-9; d += step) {
      if (host.demandAt(s + d)) return true
    }
    return false
  }

  const softTexture = patchTexture()
  const seamTextureMap = seamTexture()
  const poolMap = poolTexture()

  const softMesh = instance(
    new THREE.InstancedMesh(
      MARK_GEOMETRY,
      new THREE.MeshLambertMaterial({
        map: softTexture,
        color: 0xffffff,
        alphaTest: 0.42,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      DECK_POOL,
    ),
  )
  const seamMesh = instance(
    new THREE.InstancedMesh(
      MARK_GEOMETRY,
      new THREE.MeshLambertMaterial({
        map: seamTextureMap,
        color: 0xffffff,
        alphaTest: 0.42,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      DECK_POOL,
    ),
  )
  const plateMesh = instance(
    new THREE.InstancedMesh(
      PLATE_GEOMETRY,
      new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }),
      DECK_POOL,
    ),
  )
  const wallMesh = instance(
    new THREE.InstancedMesh(
      UNIT_BOX,
      new THREE.MeshLambertMaterial({
        color: 0xffffff,
        emissive: 0x10161a,
        flatShading: true,
      }),
      WALL_POOL,
    ),
  )
  const kerbMesh = instance(
    new THREE.InstancedMesh(
      UNIT_BOX,
      new THREE.MeshLambertMaterial({
        color: 0xffffff,
        emissive: 0x0c1114,
        flatShading: true,
      }),
      KERB_POOL,
    ),
  )
  // A strip light in a dark housing: the frame is what stops the pale lens
  // from reading as a loose white card on the tunnel wall.
  const lampFrameMesh = instance(
    new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.58, 0.13, 0.86),
      new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x0c1114, flatShading: true }),
      LAMP_POOL,
    ),
  )
  const lampLensMesh = instance(
    new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.42, 0.055, 0.64),
      new THREE.MeshBasicMaterial({ color: 0xd7e1e8 }),
      LAMP_POOL,
    ),
  )
  const lampPoolMesh = instance(
    new THREE.InstancedMesh(
      POOL_GEOMETRY,
      new THREE.MeshBasicMaterial({
        map: poolMap,
        color: 0xbcd2e0,
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      LAMP_POOL,
    ),
  )

  for (const mesh of [softMesh, seamMesh, plateMesh, wallMesh, kerbMesh, lampFrameMesh, lampLensMesh, lampPoolMesh]) {
    mesh.count = 0
    // Creating `instanceColor` once keeps the first rebuild from allocating it.
    const white = new THREE.Color(1, 1, 1)
    for (let i = 0; i < mesh.instanceMatrix.count; i++) mesh.setColorAt(i, white)
    root.add(mesh)
  }

  // -------------------------------------------------------------- landmarks
  //
  // Four wall pieces, built once. Only one is visible at a time, and its
  // materials are recoloured to the place it stands in. They are mounted high
  // on the wall: no piece reaches over the deck, and none is a hoop.

  const landmarkMetal = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    emissive: 0x0c1114,
    flatShading: true,
  })
  const landmarkDark = new THREE.MeshLambertMaterial({
    color: 0x333a3f,
    emissive: 0x05080a,
    flatShading: true,
  })
  const landmarkGroups = new Map<LandmarkKind, THREE.Group>()

  function addPart(
    group: THREE.Group,
    material: THREE.Material,
    scale: [number, number, number],
    position: [number, number, number],
  ): void {
    const mesh = new THREE.Mesh(UNIT_BOX, material)
    mesh.scale.set(...scale)
    mesh.position.set(...position)
    group.add(mesh)
  }

  function makeVent(): THREE.Group {
    const group = new THREE.Group()
    addPart(group, landmarkMetal, [0.9, 0.16, 0.9], [0, 0, 0])
    for (let i = 0; i < 4; i++) {
      addPart(group, landmarkDark, [0.7, 0.04, 0.07], [0, 0.1, -0.3 + i * 0.2])
    }
    return group
  }

  function makeDoor(): THREE.Group {
    const group = new THREE.Group()
    addPart(group, landmarkMetal, [0.95, 0.08, 0.12], [0, 0.04, 0.62])
    addPart(group, landmarkMetal, [0.95, 0.08, 0.12], [0, 0.04, -0.62])
    addPart(group, landmarkMetal, [0.08, 0.08, 1.36], [-0.44, 0.04, 0])
    addPart(group, landmarkMetal, [0.08, 0.08, 1.36], [0.44, 0.04, 0])
    addPart(group, landmarkDark, [0.8, 0.05, 1.2], [0, 0.01, 0])
    addPart(group, landmarkMetal, [0.06, 0.06, 0.12], [0.3, 0.08, 0])
    return group
  }

  function makeJunction(): THREE.Group {
    const group = new THREE.Group()
    addPart(group, landmarkMetal, [0.75, 0.22, 0.55], [0, 0, 0])
    addPart(group, landmarkDark, [0.55, 0.02, 0.03], [0, 0.12, -0.15])
    addPart(group, landmarkMetal, [0.06, 0.06, 1.4], [-0.25, 0.08, 0.75])
    addPart(group, landmarkMetal, [0.06, 0.06, 1.4], [0.25, 0.08, 0.75])
    return group
  }

  function makeSpool(): THREE.Group {
    const group = new THREE.Group()
    addPart(group, landmarkMetal, [0.2, 0.18, 0.2], [0, 0, 0])
    const disc = new THREE.CylinderGeometry(0.35, 0.35, 0.08, 12)
    for (const x of [-0.34, 0.34]) {
      const mesh = new THREE.Mesh(disc, landmarkDark)
      mesh.rotation.z = Math.PI / 2
      mesh.position.set(x, 0.02, 0)
      group.add(mesh)
    }
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.8, 8), landmarkMetal)
    axle.rotation.z = Math.PI / 2
    axle.position.set(0, 0.02, 0)
    group.add(axle)
    return group
  }

  for (const [kind, build] of [
    ['vent', makeVent],
    ['door', makeDoor],
    ['junction', makeJunction],
    ['spool', makeSpool],
  ] as const) {
    const group = build()
    group.visible = false
    group.rotation.order = 'YXZ'
    landmarkGroups.set(kind, group)
    root.add(group)
  }

  // ------------------------------------------------------------------ state

  let deckBase = NaN
  let wallBase = NaN
  let kerbBase = NaN
  let lampBase = NaN
  let landmarkShown = 0

  function setCount(mesh: THREE.InstancedMesh, count: number): void {
    mesh.count = count
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }

  function rebuildDeck(base: number): void {
    let soft = 0
    let seam = 0
    let plate = 0
    for (let i = 0; i < DECK_POOL; i++) {
      const cell = base + i - DECK_BEHIND
      const mark = deckWearAt(cell, ROAD_SEED, (s) => nearDemand(s, DECK_DEMAND_CLEAR))
      if (!mark) continue
      const pose = host.poseAt(mark.s)
      const x = pose.x + Math.cos(pose.heading) * mark.x
      const z = pose.z - Math.sin(pose.heading) * mark.x
      dummy.rotation.set(0, pose.heading + mark.yaw, 0)
      dummy.scale.set(mark.width, 1, mark.length)
      const kind: DeckKind = mark.kind
      if (kind === 'plate') {
        dummy.position.set(x, 0.005, z)
        dummy.updateMatrix()
        plateMesh.setMatrixAt(plate, dummy.matrix)
        plateMesh.setColorAt(plate, mixed(mark.s, zoneDeck, DECK_TONE[kind]))
        plate++
        continue
      }
      const mesh = kind === 'seam' ? seamMesh : softMesh
      const slot = kind === 'seam' ? seam++ : soft++
      dummy.position.set(x, DECK_DECAL_Y, z)
      dummy.updateMatrix()
      mesh.setMatrixAt(slot, dummy.matrix)
      mesh.setColorAt(slot, mixed(mark.s, zoneDeck, DECK_TONE[kind]))
    }
    setCount(softMesh, soft)
    setCount(seamMesh, seam)
    setCount(plateMesh, plate)
  }

  function rebuildWall(base: number): void {
    let count = 0
    for (let i = 0; i < WALL_POOL; i++) {
      const detail = wallDetailAt(base + i - WALL_BEHIND, ROAD_SEED)
      if (!detail) continue
      const pose = host.poseAt(detail.s)
      // The box's local +y is inward, so its outward face is at centre +
      // half-height. Put that face on the wall: a plate centred on the old
      // inset radius floated 6 cm off the tunnel, which a screenshot showed.
      const radius = TUBE_RADIUS - detail.height / 2
      const lx = Math.cos(detail.theta) * radius
      dummy.position.set(
        pose.x + Math.cos(pose.heading) * lx,
        TUBE_AXIS + Math.sin(detail.theta) * radius,
        pose.z - Math.sin(pose.heading) * lx,
      )
      dummy.rotation.set(0, pose.heading, detail.theta + Math.PI / 2)
      dummy.scale.set(detail.width, detail.height, detail.length)
      dummy.updateMatrix()
      wallMesh.setMatrixAt(count, dummy.matrix)
      wallMesh.setColorAt(count, mixed(detail.s, zoneWall, WALL_TONE[detail.kind]))
      count++
    }
    setCount(wallMesh, count)
  }

  function rebuildKerb(base: number): void {
    let count = 0
    for (let i = 0; i < KERB_POOL; i++) {
      const stud = kerbDetailAt(base + i - KERB_BEHIND, ROAD_SEED)
      if (!stud) continue
      const pose = host.poseAt(stud.s)
      const x = stud.side * (DECK_HALF - 0.05)
      dummy.position.set(
        pose.x + Math.cos(pose.heading) * x,
        KERB_TOP_Y + stud.height / 2,
        pose.z - Math.sin(pose.heading) * x,
      )
      dummy.rotation.set(0, pose.heading, 0)
      dummy.scale.set(stud.width, stud.height, stud.length)
      dummy.updateMatrix()
      kerbMesh.setMatrixAt(count, dummy.matrix)
      kerbMesh.setColorAt(count, mixed(stud.s, zoneKerb, KERB_TONE))
      count++
    }
    setCount(kerbMesh, count)
  }

  function rebuildLamps(playerS: number, base: number): void {
    let houses = 0
    let pools = 0
    // The frame is 0.13 deep; its back sits on the wall, and the lens is on
    // the frame's inner face.
    const radius = TUBE_RADIUS - 0.13 / 2
    for (let i = 0; i < LAMP_POOL; i++) {
      const lamp = lampAt(base + i, ROAD_SEED)
      if (lamp.s < playerS - 12 || lamp.s > playerS + 34) continue

      const pose = host.poseAt(lamp.s)
      const lx = Math.cos(lamp.theta) * radius
      dummy.rotation.set(0, pose.heading, lamp.theta + Math.PI / 2)
      dummy.scale.set(1, 1, 1)
      dummy.position.set(
        pose.x + Math.cos(pose.heading) * lx,
        TUBE_AXIS + Math.sin(lamp.theta) * radius,
        pose.z - Math.sin(pose.heading) * lx,
      )
      dummy.updateMatrix()
      lampFrameMesh.setMatrixAt(houses, dummy.matrix)
      lampFrameMesh.setColorAt(houses, mixed(lamp.s, zoneWall, 0.7))

      // The lens sits on the frame's inner face, toward the deck.
      const lensRadius = TUBE_RADIUS - 0.13 - 0.055 / 2
      const lensX = Math.cos(lamp.theta) * lensRadius
      dummy.position.set(
        pose.x + Math.cos(pose.heading) * lensX,
        TUBE_AXIS + Math.sin(lamp.theta) * lensRadius,
        pose.z - Math.sin(pose.heading) * lensX,
      )
      dummy.updateMatrix()
      lampLensMesh.setMatrixAt(houses, dummy.matrix)
      houses++

      // A pool near a demand is left out: an additive quad over a pit or a
      // gate would lift the dark that tells the player what is there.
      if (nearDemand(lamp.s + 1.2, 4)) continue
      const pool = host.poseAt(lamp.s + 1.2)
      dummy.position.set(pool.x, LAMP_POOL_Y, pool.z)
      dummy.rotation.set(0, pool.heading, 0)
      dummy.scale.set(2.6, 1, 6)
      dummy.updateMatrix()
      lampPoolMesh.setMatrixAt(pools, dummy.matrix)
      pools++
    }
    setCount(lampFrameMesh, houses)
    setCount(lampLensMesh, houses)
    setCount(lampPoolMesh, pools)
  }

  function updateLandmarks(playerS: number): void {
    for (const group of landmarkGroups.values()) group.visible = false
    landmarkShown = 0

    const base = Math.floor((playerS - LANDMARK_FIRST) / LANDMARK_BASE)
    for (const index of [base, base + 1]) {
      const landmark = landmarkAt(index, ROAD_SEED)
      if (landmark.s < playerS - 14 || landmark.s > playerS + 34) continue
      if (nearDemand(landmark.s, 8)) continue
      const group = landmarkGroups.get(landmark.kind)
      if (!group) continue

      const pose = host.poseAt(landmark.s)
      // The group's origin is on the wall; its parts grow inward from there.
      const radius = TUBE_RADIUS
      const lx = Math.cos(landmark.theta) * radius
      group.position.set(
        pose.x + Math.cos(pose.heading) * lx,
        TUBE_AXIS + Math.sin(landmark.theta) * radius,
        pose.z - Math.sin(pose.heading) * lx,
      )
      group.rotation.set(0, pose.heading, landmark.theta + Math.PI / 2)
      landmarkMetal.color.copy(mixed(landmark.s, zoneProp, 1))
      landmarkDark.color.copy(mixed(landmark.s, zoneWall, 0.48))
      group.visible = true
      landmarkShown++
    }
  }

  function update(playerS: number): void {
    const base = Math.floor(playerS / DECK_CELL)
    if (base !== deckBase) {
      deckBase = base
      rebuildDeck(base)
    }

    const wall = Math.floor(playerS / WALL_CELL)
    if (wall !== wallBase) {
      wallBase = wall
      rebuildWall(wall)
    }

    const kerb = Math.floor(playerS / KERB_CELL)
    if (kerb !== kerbBase) {
      kerbBase = kerb
      rebuildKerb(kerb)
    }

    const lamps = Math.max(-1, Math.floor((playerS - LAMP_FIRST) / LAMP_BASE) - 1)
    if (lamps !== lampBase) {
      lampBase = lamps
      rebuildLamps(playerS, lamps)
    }

    // The pool's own positions are fixed, but the visible landmark window is
    // a distance and can change without any base cell changing.
    updateLandmarks(playerS)
  }

  function reset(): void {
    deckBase = NaN
    wallBase = NaN
    kerbBase = NaN
    lampBase = NaN
    landmarkShown = 0
    for (const group of landmarkGroups.values()) group.visible = false
  }

  return {
    update,
    reset,
    setVisible(visible) {
      root.visible = visible
    },
    counts() {
      return {
        deck: softMesh.count + seamMesh.count + plateMesh.count,
        wall: wallMesh.count,
        lamps: lampFrameMesh.count,
        landmarks: landmarkShown,
        kerb: kerbMesh.count,
      }
    },
  }
}
