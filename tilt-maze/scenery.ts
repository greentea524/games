// Craftsman's wooden tabletop gimbal housing, per-level desk scenery, and goal
// win sparkle burst for Tilt Maze (#188).
//
// The tilting maze sits inside a stationary outer wooden labyrinth box with
// brass corner plates, axis pivot pins, rotating control knobs, and a deep
// recessed dark-felt catch well beneath the board so every hole (`o`) reads as
// an unmistakable dark drop. Around the housing lies a dark walnut workbench
// with deterministically seeded per-level tabletop props.
//
// Each chapter has its own (#198), from `terrain.ts`: the Workshop as it
// shipped, a frosted birch box on a pine bench under falling snow, and a
// carved sandstone box on a woven rug with dust in the air. A chapter's desk
// and housing are painted the first time it is shown and kept: Potion Sort
// found that repainting on every board change stalls the frame it happens in
// (#201).
import * as THREE from 'three'
import { CELL, FLOOR_THICKNESS, MAX_TILT } from './physics'
import { TERRAINS, type PropKind } from './terrain'
import type { Theme } from './levels'
import { prefersReducedMotion } from '../shared/motion'

/** Mulberry32 PRNG for deterministic per-level desk layouts. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hashSeed(index: number, name: string): number {
  let h = (index + 1) * 2654435761
  for (let i = 0; i < name.length; i++) {
    h = Math.imul(h ^ name.charCodeAt(i), 2246822519)
  }
  return h >>> 0
}

/** `rgba(r, g, b, A)` with the alpha filled in. */
const alpha = (template: string, a: number) => template.replace('A', a.toFixed(3))

/** The rgb of a `#rrggbb`, nudged a little lighter: a plank's tone sits above the base. */
function plankBase(hex: string, lift: [number, number, number]): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [((n >> 16) & 255) + lift[0], ((n >> 8) & 255) + lift[1], (n & 255) + lift[2]]
}

/**
 * A plank workbench with joints and a soft vignette: the walnut as it shipped,
 * and the Alpine chapter's pine in the same hand.
 */
function buildPlankDeskTexture(maxAniso: number, theme: Theme): THREE.CanvasTexture {
  const bench = TERRAINS[theme].bench
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = bench.desk
  ctx.fillRect(0, 0, size, size)

  const rand = mulberry32(18801)
  const plankCount = 6
  const plankH = size / plankCount
  // The walnut's planks were drawn at (42, 27, 19), a little above its base.
  const [br, bg, bb] = plankBase(bench.desk, [4, 2, 1])

  for (let p = 0; p < plankCount; p++) {
    const y0 = p * plankH
    const toneShift = (rand() - 0.5) * 14
    const r = Math.round(br + toneShift)
    const g = Math.round(bg + toneShift * 0.72)
    const b = Math.round(bb + toneShift * 0.55)
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`
    ctx.fillRect(0, y0, size, plankH)

    // Fine organic wood-grain fibers along each plank.
    for (let i = 0; i < 150; i++) {
      const gy = y0 + rand() * plankH
      const dark = rand() < 0.55
      ctx.strokeStyle = dark
        ? alpha(bench.deskDark, 0.14 + rand() * 0.2)
        : alpha(bench.deskLight, 0.08 + rand() * 0.14)
      ctx.lineWidth = 0.8 + rand() * 2.2
      ctx.beginPath()
      ctx.moveTo(0, gy)
      const waveAmp = (rand() - 0.5) * 5
      ctx.bezierCurveTo(
        size * 0.33,
        gy + waveAmp,
        size * 0.66,
        gy - waveAmp,
        size,
        gy + (rand() - 0.5) * 2,
      )
      ctx.stroke()
    }

    // Subtle dark plank seam.
    ctx.fillStyle = 'rgba(8, 5, 3, 0.55)'
    ctx.fillRect(0, y0, size, 2)
  }

  // Frost on the Alpine pine: a scatter of pale crystals, thicker at the edges.
  if (theme === 'alpine') {
    for (let i = 0; i < 2600; i++) {
      const x = rand() * size
      const y = rand() * size
      const edge = Math.max(Math.abs(x / size - 0.5), Math.abs(y / size - 0.5)) * 2
      if (rand() > 0.25 + edge * 0.75) continue
      ctx.fillStyle = `rgba(225, 236, 246, ${0.12 + rand() * 0.3})`
      ctx.fillRect(x, y, 1 + rand() * 1.5, 1 + rand() * 1.5)
    }
  }

  // Soft overhead workbench lamp falloff so the labyrinth stays the focal point.
  const vig = ctx.createRadialGradient(size / 2, size / 2, size * 0.14, size / 2, size / 2, size * 0.62)
  vig.addColorStop(0.0, 'rgba(255, 224, 180, 0.08)')
  vig.addColorStop(0.6, 'rgba(0, 0, 0, 0.0)')
  vig.addColorStop(1.0, 'rgba(8, 5, 4, 0.52)')
  ctx.fillStyle = vig
  ctx.fillRect(0, 0, size, size)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = Math.min(8, Math.max(1, maxAniso))
  tex.needsUpdate = true
  return tex
}

/**
 * The Desert's bench: a woven rug, indigo with bands of red and ochre and a
 * diamond border, worn at the edges by the same vignette as the planks.
 */
function buildRugTexture(maxAniso: number): THREE.CanvasTexture {
  const bench = TERRAINS.desert.bench
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = bench.desk
  ctx.fillRect(0, 0, size, size)

  const rand = mulberry32(31337)
  // Bands across the weave, in pairs about the middle so the rug is symmetric.
  const bands: [number, number, string][] = [
    [0.08, 0.05, 'rgba(150, 52, 36, 0.85)'],
    [0.15, 0.02, 'rgba(204, 150, 70, 0.8)'],
    [0.3, 0.035, 'rgba(150, 52, 36, 0.7)'],
    [0.42, 0.015, 'rgba(204, 150, 70, 0.7)'],
  ]
  for (const [at, w, colour] of bands) {
    ctx.fillStyle = colour
    for (const y of [at, 1 - at - w]) ctx.fillRect(0, y * size, size, w * size)
  }
  // A row of diamonds in the middle band.
  ctx.fillStyle = 'rgba(204, 150, 70, 0.65)'
  for (let x = 16; x < size; x += 32) {
    ctx.beginPath()
    ctx.moveTo(x, size / 2 - 12)
    ctx.lineTo(x + 10, size / 2)
    ctx.lineTo(x, size / 2 + 12)
    ctx.lineTo(x - 10, size / 2)
    ctx.closePath()
    ctx.fill()
  }
  // The weave: fine threads one way, and flecks of every colour in it.
  for (let i = 0; i < 900; i++) {
    const y = rand() * size
    ctx.strokeStyle = rand() < 0.6 ? alpha(bench.deskDark, 0.08 + rand() * 0.12) : alpha(bench.deskLight, 0.05 + rand() * 0.08)
    ctx.lineWidth = 0.8
    ctx.beginPath()
    ctx.moveTo(rand() * size, y)
    ctx.lineTo(rand() * size, y + (rand() - 0.5) * 2)
    ctx.stroke()
  }
  const vig = ctx.createRadialGradient(size / 2, size / 2, size * 0.14, size / 2, size / 2, size * 0.62)
  vig.addColorStop(0.0, 'rgba(255, 224, 180, 0.06)')
  vig.addColorStop(0.6, 'rgba(0, 0, 0, 0.0)')
  vig.addColorStop(1.0, 'rgba(6, 4, 10, 0.55)')
  ctx.fillStyle = vig
  ctx.fillRect(0, 0, size, size)

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = Math.min(8, Math.max(1, maxAniso))
  return tex
}

/**
 * The gimbal housing's material. The Workshop's warm hardwood as it shipped;
 * frosted birch, pale with the bark's dark dashes and frost along the top
 * edge; carved sandstone in strata, with a band of chevrons cut near the top.
 */
function buildHousingTexture(maxAniso: number, theme: Theme): THREE.CanvasTexture {
  const bench = TERRAINS[theme].bench
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = bench.housing
  ctx.fillRect(0, 0, size, size)

  const rand = mulberry32(18827)
  if (theme === 'desert') {
    // Strata: bands of slightly different stone, then grit.
    for (let y = 0; y < size; ) {
      const h = 6 + rand() * 18
      ctx.fillStyle = rand() < 0.5 ? alpha(bench.housingDark, 0.08 + rand() * 0.14) : alpha(bench.housingLight, 0.08 + rand() * 0.16)
      ctx.fillRect(0, y, size, h)
      y += h
    }
    for (let i = 0; i < 1400; i++) {
      ctx.fillStyle = rand() < 0.5 ? alpha(bench.housingDark, 0.3) : alpha(bench.housingLight, 0.35)
      ctx.fillRect(rand() * size, rand() * size, 1, 1)
    }
    // The carved band: chevrons in shadow with a lit upper edge.
    const top = size * 0.14
    for (let x = 0; x < size; x += 16) {
      for (const [dy, colour] of [[1.5, alpha(bench.housingDark, 0.55)], [-1, alpha(bench.housingLight, 0.5)]] as const) {
        ctx.strokeStyle = colour
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(x, top + 8 + dy)
        ctx.lineTo(x + 8, top + dy)
        ctx.lineTo(x + 16, top + 8 + dy)
        ctx.stroke()
      }
    }
  } else {
    for (let i = 0; i < 240; i++) {
      const y = rand() * size
      const dark = rand() < 0.52
      ctx.strokeStyle = dark
        ? alpha(bench.housingDark, 0.14 + rand() * 0.22)
        : alpha(bench.housingLight, 0.1 + rand() * 0.16)
      ctx.lineWidth = 0.8 + rand() * 1.9
      ctx.beginPath()
      ctx.moveTo(0, y)
      const amp = (rand() - 0.5) * 4
      ctx.bezierCurveTo(size * 0.35, y + amp, size * 0.7, y - amp, size, y)
      ctx.stroke()
    }
  }
  if (theme === 'alpine') {
    // Birch bark's lenticels: short dark dashes, lying along the grain.
    for (let i = 0; i < 70; i++) {
      ctx.fillStyle = `rgba(48, 40, 34, ${0.45 + rand() * 0.4})`
      ctx.fillRect(rand() * size, rand() * size, 5 + rand() * 16, 1.5 + rand() * 2)
    }
    // Frost along the top edge, where a box left out in the cold collects it.
    const frost = ctx.createLinearGradient(0, 0, 0, size * 0.3)
    frost.addColorStop(0, 'rgba(250, 252, 255, 0.85)')
    frost.addColorStop(1, 'rgba(250, 252, 255, 0)')
    ctx.fillStyle = frost
    ctx.fillRect(0, 0, size, size * 0.3)
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = Math.min(8, Math.max(1, maxAniso))
  tex.needsUpdate = true
  return tex
}

/** Procedural brass compass face texture. */
function buildCompassFaceTexture(): THREE.CanvasTexture {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const c = size / 2

  ctx.fillStyle = '#e8dfc9'
  ctx.beginPath()
  ctx.arc(c, c, c - 4, 0, Math.PI * 2)
  ctx.fill()

  ctx.strokeStyle = '#3a3328'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.arc(c, c, c - 10, 0, Math.PI * 2)
  ctx.stroke()

  // Cardinal tick marks.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    const inner = i % 2 === 0 ? c - 26 : c - 19
    ctx.strokeStyle = i === 0 ? '#b93b2c' : '#3a3328'
    ctx.lineWidth = i % 2 === 0 ? 3 : 2
    ctx.beginPath()
    ctx.moveTo(c + Math.sin(a) * inner, c - Math.cos(a) * inner)
    ctx.lineTo(c + Math.sin(a) * (c - 10), c - Math.cos(a) * (c - 10))
    ctx.stroke()
  }

  // Compass needle (north red, south dark steel).
  ctx.fillStyle = '#c23f32'
  ctx.beginPath()
  ctx.moveTo(c, c - 34)
  ctx.lineTo(c + 7, c)
  ctx.lineTo(c - 7, c)
  ctx.closePath()
  ctx.fill()

  ctx.fillStyle = '#2d343d'
  ctx.beginPath()
  ctx.moveTo(c, c + 34)
  ctx.lineTo(c + 7, c)
  ctx.lineTo(c - 7, c)
  ctx.closePath()
  ctx.fill()

  ctx.fillStyle = '#c8a45c'
  ctx.beginPath()
  ctx.arc(c, c, 5, 0, Math.PI * 2)
  ctx.fill()

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

interface Sparkle {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  rx: number
  ry: number
  rz: number
  vr: number
  age: number
  life: number
  scale: number
}

const SPARKLE_COUNT = 64
const SPARKLE_COLORS = [0x35d6a4, 0x7ff5cf, 0xffd166, 0xfff5d6]

export interface TiltScenery {
  rebuild(cols: number, rows: number, levelIndex: number, levelName: string, theme: Theme): void
  /** Launch a celebratory sparkle burst over the goal tile. */
  burstWin(x: number, y: number, z: number): void
  clearWin(): void
  /** Syncs the wooden housing control knobs to the live tilt and steps win sparkles. */
  update(dt: number, tiltX: number, tiltZ: number): void
  /** The drifting specks: how many, and a number that changes when any moves. */
  motes(): { count: number; sample: number }
  dispose(): void
}

export function createTiltScenery(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
): TiltScenery {
  const root = new THREE.Group()
  scene.add(root)

  const maxAniso = renderer.capabilities.getMaxAnisotropy()
  const compassTex = buildCompassFaceTexture()
  // Each chapter's desk and housing, painted the first time it is shown.
  const painted = new Map<Theme, { desk: THREE.Texture; housing: THREE.Texture }>()
  const texturesFor = (theme: Theme) => {
    let have = painted.get(theme)
    if (!have) {
      have = {
        desk: theme === 'desert' ? buildRugTexture(maxAniso) : buildPlankDeskTexture(maxAniso, theme),
        housing: buildHousingTexture(maxAniso, theme),
      }
      // Only the first: a material given its first map recompiles once, and a
      // map swapped for another needs nothing. Flagging every texture on every
      // change recompiled the shaders each time in Potion Sort (#201).
      painted.set(theme, have)
    }
    return have
  }
  const firstTextures = texturesFor('workshop')

  const mats = {
    desk: new THREE.MeshStandardMaterial({
      map: firstTextures.desk,
      roughness: 0.82,
      metalness: 0.04,
    }),
    wood: new THREE.MeshStandardMaterial({
      map: firstTextures.housing,
      roughness: 0.68,
      metalness: 0.05,
    }),
    woodDark: new THREE.MeshStandardMaterial({
      color: 0x472d1b,
      roughness: 0.76,
      metalness: 0.04,
    }),
    brass: new THREE.MeshStandardMaterial({
      color: 0xc9a55b,
      roughness: 0.36,
      metalness: 0.48,
    }),
    steel: new THREE.MeshStandardMaterial({
      color: 0x8e99a6,
      roughness: 0.38,
      metalness: 0.45,
    }),
    // Deep velvet-dark catch well directly beneath the tilting maze so holes
    // (`o`) remain crisp, unmistakable dark drops.
    well: new THREE.MeshBasicMaterial({ color: 0x06080c }),
    compassFace: new THREE.MeshLambertMaterial({ map: compassTex }),
    marbleGold: new THREE.MeshStandardMaterial({ color: 0xffc94a, roughness: 0.25, metalness: 0.2 }),
    marbleMint: new THREE.MeshStandardMaterial({ color: 0x35d6a4, roughness: 0.25, metalness: 0.15 }),
    marbleSteel: new THREE.MeshStandardMaterial({ color: 0xaab7c8, roughness: 0.22, metalness: 0.45 }),
    marbleAmber: new THREE.MeshStandardMaterial({ color: 0xd97a4a, roughness: 0.28, metalness: 0.15 }),
    // The lantern is brass in every chapter: the Alpine one asks for a brass
    // lantern beside a silver compass.
    lanternBrass: new THREE.MeshStandardMaterial({ color: 0xc9a55b, roughness: 0.36, metalness: 0.48 }),
    // Glows by itself rather than lighting anything: a light here would be one
    // more for every material to compute, for a prop.
    lanternGlass: new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffb45a, emissiveIntensity: 0.9, roughness: 0.3 }),
    snow: new THREE.MeshLambertMaterial({ color: 0xf4f7fa }),
    glass: new THREE.MeshStandardMaterial({ color: 0xdfeaf0, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.4 }),
    sand: new THREE.MeshLambertMaterial({ color: 0xd8a560 }),
    clay: new THREE.MeshStandardMaterial({ color: 0xa9583a, roughness: 0.85, metalness: 0 }),
    clayBand: new THREE.MeshStandardMaterial({ color: 0xe6c79a, roughness: 0.85, metalness: 0 }),
  }
  /** The tray's marbles, recoloured for each chapter. */
  const trayMarbles = [mats.marbleGold, mats.marbleMint, mats.marbleSteel, mats.marbleAmber]
  const shippedMarbles = trayMarbles.map((m) => ({ color: m.color.getHex(), roughness: m.roughness, metalness: m.metalness }))

  // Shared prop geometries.
  const geos = {
    desk: new THREE.PlaneGeometry(76, 76),
    pin: new THREE.CylinderGeometry(0.08, 0.08, 0.5, 10),
    knobStem: new THREE.CylinderGeometry(0.11, 0.11, 0.42, 10),
    knobGrip: new THREE.CylinderGeometry(0.32, 0.34, 0.34, 14),
    knobRing: new THREE.CylinderGeometry(0.345, 0.345, 0.06, 14),
    knobNotch: new THREE.BoxGeometry(0.08, 0.36, 0.12),
    compassBody: new THREE.CylinderGeometry(0.62, 0.66, 0.2, 20),
    compassFace: new THREE.CircleGeometry(0.54, 20),
    compassRing: new THREE.TorusGeometry(0.14, 0.035, 8, 16),
    marble: new THREE.SphereGeometry(0.22, 16, 12),
    weight: new THREE.CylinderGeometry(0.26, 0.3, 0.48, 12),
    weightCap: new THREE.SphereGeometry(0.11, 10, 8),
    ruler: new THREE.BoxGeometry(3.8, 0.07, 0.56),
    rulerEdge: new THREE.BoxGeometry(3.8, 0.075, 0.08),
    block: new THREE.BoxGeometry(0.85, 0.42, 0.62),
    lanternBase: new THREE.CylinderGeometry(0.3, 0.34, 0.1, 12),
    lanternGlass: new THREE.CylinderGeometry(0.22, 0.22, 0.52, 12),
    lanternPost: new THREE.BoxGeometry(0.05, 0.56, 0.05),
    lanternCap: new THREE.ConeGeometry(0.32, 0.24, 12),
    lanternRing: new THREE.TorusGeometry(0.12, 0.025, 6, 14),
    drift: new THREE.SphereGeometry(0.5, 14, 8),
    hourglassCap: new THREE.CylinderGeometry(0.3, 0.3, 0.07, 14),
    hourglassBulb: new THREE.CylinderGeometry(0.05, 0.24, 0.36, 14),
    hourglassSand: new THREE.CylinderGeometry(0.03, 0.17, 0.16, 12),
    hourglassPost: new THREE.CylinderGeometry(0.025, 0.025, 0.8, 6),
    jar: new THREE.LatheGeometry(
      [
        [0.0, 0.0],
        [0.2, 0.0],
        [0.3, 0.12],
        [0.34, 0.3],
        [0.3, 0.48],
        [0.17, 0.6],
        [0.13, 0.66],
        [0.16, 0.72],
        [0.14, 0.74],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      16,
    ),
    jarBand: new THREE.CylinderGeometry(0.343, 0.343, 0.05, 16, 1, true),
    mote: new THREE.OctahedronGeometry(0.035, 0),
  }
  geos.desk.rotateX(-Math.PI / 2)
  geos.compassFace.rotateX(-Math.PI / 2)

  // Sparkle burst InstancedMesh for level completion.
  const sparkleGeo = new THREE.OctahedronGeometry(0.1, 0)
  const sparkleMat = new THREE.MeshBasicMaterial({ color: 0xffffff })
  const sparkleMesh = new THREE.InstancedMesh(sparkleGeo, sparkleMat, SPARKLE_COUNT)
  sparkleMesh.visible = false
  sparkleMesh.frustumCulled = false
  root.add(sparkleMesh)

  const tmpColor = new THREE.Color()
  for (let i = 0; i < SPARKLE_COUNT; i++) {
    tmpColor.setHex(SPARKLE_COLORS[i % SPARKLE_COLORS.length])
    sparkleMesh.setColorAt(i, tmpColor)
  }
  if (sparkleMesh.instanceColor) sparkleMesh.instanceColor.needsUpdate = true

  const sparkles: Sparkle[] = Array.from({ length: SPARKLE_COUNT }, () => ({
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    vr: 0,
    age: 0,
    life: 1.5,
    scale: 1,
  }))
  let sparklesActive = false
  let sparklesStatic = false

  const dummy = new THREE.Object3D()

  function writeSparkles() {
    for (let i = 0; i < SPARKLE_COUNT; i++) {
      const s = sparkles[i]
      if (s.age < 0 || s.age >= s.life) {
        dummy.position.set(0, -100, 0)
        dummy.scale.setScalar(0)
      } else {
        const t = s.age / s.life
        const fade = t > 0.65 ? Math.max(0, 1 - (t - 0.65) / 0.35) : 1
        dummy.position.set(s.x, s.y, s.z)
        dummy.rotation.set(s.rx, s.ry, s.rz)
        dummy.scale.setScalar(s.scale * fade)
      }
      dummy.updateMatrix()
      sparkleMesh.setMatrixAt(i, dummy.matrix)
    }
    sparkleMesh.instanceMatrix.needsUpdate = true
  }

  function burstWin(x: number, y: number, z: number) {
    sparklesStatic = prefersReducedMotion()
    sparklesActive = true
    sparkleMesh.visible = true

    for (let i = 0; i < SPARKLE_COUNT; i++) {
      const s = sparkles[i]
      const a = (i / SPARKLE_COUNT) * Math.PI * 2 + Math.random() * 0.4
      const spd = 0.8 + Math.random() * 2.1
      s.x = x + Math.cos(a) * 0.14
      s.y = y + 0.18
      s.z = z + Math.sin(a) * 0.14
      s.vx = Math.cos(a) * spd
      s.vy = 2.4 + Math.random() * 3.0
      s.vz = Math.sin(a) * spd
      s.rx = Math.random() * Math.PI
      s.ry = Math.random() * Math.PI
      s.rz = Math.random() * Math.PI
      s.vr = (Math.random() - 0.5) * 9
      s.age = 0
      s.life = 1.4 + Math.random() * 0.8
      s.scale = 0.75 + Math.random() * 0.7

      if (sparklesStatic) {
        const rad = 0.45 + Math.random() * 0.9
        s.x = x + Math.cos(a) * rad
        s.y = y + 0.4 + Math.random() * 0.85
        s.z = z + Math.sin(a) * rad
        s.age = 0.3
        s.life = 999
      }
    }
    writeSparkles()
  }

  function clearWin() {
    sparklesActive = false
    sparkleMesh.visible = false
  }

  // Specks drifting over the bench (#198): snow in the Alpine chapter, dust
  // in the Desert. Decoration, so under reduced motion they hold still where
  // they are: still there, and not moving.
  const MOTE_CAPACITY = Math.max(...Object.values(TERRAINS).map((t) => t.motes?.count ?? 0))
  const moteMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 })
  const moteMesh = new THREE.InstancedMesh(geos.mote, moteMat, MOTE_CAPACITY)
  moteMesh.visible = false
  moteMesh.frustumCulled = false
  root.add(moteMesh)
  interface Mote { x: number; y: number; z: number; speed: number; phase: number }
  let motes: Mote[] = []
  let moteFall = 0
  let moteDrift = 0
  let moteClock = 0
  const moteBox = { x: 0, zNear: 0, zFar: 0, floor: 0, height: 9 }

  function writeMotes() {
    for (let i = 0; i < motes.length; i++) {
      const m = motes[i]
      dummy.position.set(m.x, m.y, m.z)
      dummy.rotation.set(m.phase, m.phase * 1.7, 0)
      dummy.scale.setScalar(1)
      dummy.updateMatrix()
      moteMesh.setMatrixAt(i, dummy.matrix)
    }
    moteMesh.instanceMatrix.needsUpdate = true
  }

  function stepMotes(dt: number) {
    if (!motes.length || prefersReducedMotion()) return
    moteClock += dt
    const span = moteBox.x * 2
    for (const m of motes) {
      m.y -= moteFall * m.speed * dt
      m.x += Math.sin(moteClock * 0.8 + m.phase) * moteDrift * dt + moteDrift * 0.3 * dt
      m.z += Math.cos(moteClock * 0.5 + m.phase) * moteDrift * 0.4 * dt
      if (m.y < moteBox.floor) m.y += moteBox.height
      if (m.x > moteBox.x) m.x -= span
    }
    writeMotes()
  }

  // Stationary per-level housing + desk props group.
  const levelGroup = new THREE.Group()
  root.add(levelGroup)

  const dynamicGeos: THREE.BufferGeometry[] = []
  let knobXSpin: THREE.Group | null = null
  let knobZSpin: THREE.Group | null = null

  function clearLevel() {
    while (levelGroup.children.length > 0) {
      levelGroup.remove(levelGroup.children[0])
    }
    for (const g of dynamicGeos) g.dispose()
    dynamicGeos.length = 0
    knobXSpin = null
    knobZSpin = null
  }

  function makeKnob(): { mount: THREE.Group; spin: THREE.Group } {
    const mount = new THREE.Group()
    const spin = new THREE.Group()
    mount.add(spin)
    const stem = new THREE.Mesh(geos.knobStem, mats.brass)
    stem.position.y = 0.21
    const grip = new THREE.Mesh(geos.knobGrip, mats.woodDark)
    grip.position.y = 0.52
    grip.castShadow = true
    const ring = new THREE.Mesh(geos.knobRing, mats.brass)
    ring.position.y = 0.52
    const notch = new THREE.Mesh(geos.knobNotch, mats.brass)
    notch.position.set(0.28, 0.52, 0)
    spin.add(stem, grip, ring, notch)
    return { mount, spin }
  }

  function makeCompass(): THREE.Group {
    const g = new THREE.Group()
    const body = new THREE.Mesh(geos.compassBody, mats.brass)
    body.position.y = 0.1
    body.castShadow = true
    body.receiveShadow = true
    const face = new THREE.Mesh(geos.compassFace, mats.compassFace)
    face.position.y = 0.205
    const ring = new THREE.Mesh(geos.compassRing, mats.brass)
    ring.rotation.x = Math.PI / 2
    ring.position.set(0, 0.1, -0.74)
    g.add(body, face, ring)
    return g
  }

  function makeMarbleTray(rand: () => number): THREE.Group {
    const g = new THREE.Group()
    const baseGeo = new THREE.BoxGeometry(2.3, 0.16, 1.1)
    const rimLongGeo = new THREE.BoxGeometry(2.3, 0.18, 0.12)
    const rimShortGeo = new THREE.BoxGeometry(0.12, 0.18, 0.86)
    dynamicGeos.push(baseGeo, rimLongGeo, rimShortGeo)

    const base = new THREE.Mesh(baseGeo, mats.woodDark)
    base.position.y = 0.08
    base.castShadow = true
    base.receiveShadow = true
    g.add(base)

    for (const sz of [-0.49, 0.49]) {
      const r = new THREE.Mesh(rimLongGeo, mats.wood)
      r.position.set(0, 0.22, sz)
      r.castShadow = true
      g.add(r)
    }
    for (const sx of [-1.09, 1.09]) {
      const r = new THREE.Mesh(rimShortGeo, mats.wood)
      r.position.set(sx, 0.22, 0)
      r.castShadow = true
      g.add(r)
    }

    const marbleMats = trayMarbles
    const count = 3 + (rand() < 0.5 ? 1 : 0)
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geos.marble, marbleMats[i % marbleMats.length])
      m.position.set(-0.68 + i * 0.46 + (rand() - 0.5) * 0.08, 0.38, (rand() - 0.5) * 0.24)
      m.castShadow = true
      g.add(m)
    }
    return g
  }

  function makeRuler(): THREE.Group {
    const g = new THREE.Group()
    const body = new THREE.Mesh(geos.ruler, mats.wood)
    body.position.y = 0.035
    body.castShadow = true
    body.receiveShadow = true
    const edge = new THREE.Mesh(geos.rulerEdge, mats.brass)
    edge.position.set(0, 0.038, 0.24)
    g.add(body, edge)
    return g
  }

  function makeBrassWeight(): THREE.Group {
    const g = new THREE.Group()
    const body = new THREE.Mesh(geos.weight, mats.brass)
    body.position.y = 0.24
    body.castShadow = true
    const cap = new THREE.Mesh(geos.weightCap, mats.brass)
    cap.position.y = 0.54
    cap.castShadow = true
    g.add(body, cap)
    return g
  }

  function makeLantern(): THREE.Group {
    const g = new THREE.Group()
    const base = new THREE.Mesh(geos.lanternBase, mats.lanternBrass)
    base.position.y = 0.05
    const glass = new THREE.Mesh(geos.lanternGlass, mats.lanternGlass)
    glass.position.y = 0.36
    const cap = new THREE.Mesh(geos.lanternCap, mats.lanternBrass)
    cap.position.y = 0.74
    const ring = new THREE.Mesh(geos.lanternRing, mats.lanternBrass)
    ring.position.y = 0.92
    g.add(base, glass, cap, ring)
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4
      const post = new THREE.Mesh(geos.lanternPost, mats.lanternBrass)
      post.position.set(Math.cos(a) * 0.22, 0.38, Math.sin(a) * 0.22)
      g.add(post)
    }
    for (const m of g.children) m.castShadow = true
    return g
  }

  function makeSnowbank(rand: () => number): THREE.Group {
    const g = new THREE.Group()
    const heaps = 2 + (rand() < 0.5 ? 1 : 0)
    for (let i = 0; i < heaps; i++) {
      const heap = new THREE.Mesh(geos.drift, mats.snow)
      const size = 0.7 + rand() * 0.6
      heap.scale.set(1.2 * size, 0.34 * size, 0.85 * size)
      heap.position.set((i - (heaps - 1) / 2) * 0.62 + (rand() - 0.5) * 0.2, 0, (rand() - 0.5) * 0.4)
      heap.receiveShadow = true
      heap.castShadow = true
      g.add(heap)
    }
    return g
  }

  function makeHourglass(): THREE.Group {
    const g = new THREE.Group()
    for (const y of [0.035, 0.825]) {
      const cap = new THREE.Mesh(geos.hourglassCap, mats.brass)
      cap.position.y = y
      cap.castShadow = true
      g.add(cap)
    }
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2
      const post = new THREE.Mesh(geos.hourglassPost, mats.woodDark)
      post.scale.y = 0.9
      post.position.set(Math.cos(a) * 0.26, 0.43, Math.sin(a) * 0.26)
      post.castShadow = true
      g.add(post)
    }
    const lower = new THREE.Mesh(geos.hourglassBulb, mats.glass)
    lower.position.y = 0.25
    const upper = new THREE.Mesh(geos.hourglassBulb, mats.glass)
    upper.rotation.x = Math.PI
    upper.position.y = 0.61
    const pile = new THREE.Mesh(geos.hourglassSand, mats.sand)
    pile.position.y = 0.15
    const left = new THREE.Mesh(geos.hourglassSand, mats.sand)
    left.rotation.x = Math.PI
    left.scale.setScalar(0.7)
    left.position.y = 0.58
    g.add(pile, left, lower, upper)
    return g
  }

  function makeJar(): THREE.Group {
    const g = new THREE.Group()
    const jar = new THREE.Mesh(geos.jar, mats.clay)
    jar.castShadow = true
    jar.receiveShadow = true
    const band = new THREE.Mesh(geos.jarBand, mats.clayBand)
    band.position.y = 0.3
    g.add(jar, band)
    g.scale.setScalar(1.25)
    return g
  }

  function makeProp(kind: PropKind, rand: () => number, flipX: number): THREE.Object3D {
    switch (kind) {
      case 'tray':
        return makeMarbleTray(rand)
      case 'compass':
        return makeCompass()
      case 'ruler':
        return makeRuler()
      case 'lantern':
        return makeLantern()
      case 'snowbank':
        return makeSnowbank(rand)
      case 'hourglass':
        return makeHourglass()
      case 'jar':
        return makeJar()
      case 'weights': {
        // A pair, the second smaller and beside it, as shipped.
        const g = new THREE.Group()
        const w1 = makeBrassWeight()
        const w2 = makeBrassWeight()
        w2.scale.setScalar(0.76)
        w2.position.set(flipX * 0.62, 0, -0.2)
        g.add(w1, w2)
        return g
      }
      case 'block': {
        const g = new THREE.Group()
        const woodBlock = new THREE.Mesh(geos.block, mats.wood)
        woodBlock.position.y = 0.21
        woodBlock.castShadow = true
        woodBlock.receiveShadow = true
        g.add(woodBlock)
        return g
      }
    }
  }

  /** Puts the chapter's materials on the shared ones. */
  function dress(theme: Theme) {
    const terrain = TERRAINS[theme]
    const textures = texturesFor(theme)
    mats.desk.map = textures.desk
    mats.wood.map = textures.housing
    mats.woodDark.color.setHex(terrain.bench.trim)
    mats.brass.color.setHex(terrain.bench.metal)
    mats.steel.color.setHex(terrain.bench.pins)
    // The Alpine marbles are frosted: no shine. The others are as shipped.
    trayMarbles.forEach((m, i) => {
      const shipped = shippedMarbles[i]
      m.color.setHex(theme === 'workshop' ? shipped.color : terrain.marbles[i])
      m.roughness = theme === 'alpine' ? 0.75 : shipped.roughness
      m.metalness = theme === 'alpine' ? 0 : shipped.metalness
    })
    moteMat.color.setHex(terrain.motes?.colour ?? 0xffffff)
  }

  function rebuild(cols: number, rows: number, levelIndex: number, levelName: string, theme: Theme) {
    clearLevel()
    clearWin()
    dress(theme)
    const terrain = TERRAINS[theme]

    const rand = mulberry32(hashSeed(levelIndex, levelName))

    const wide = cols * CELL
    const deep = rows * CELL
    const hx = wide / 2
    const hz = deep / 2

    // Keep the dark catch well safely below the board's lowest possible corner
    // at simultaneous max tilt on both axes.
    const maxDrop = (hx + hz) * Math.sin(MAX_TILT) + FLOOR_THICKNESS
    const wellY = -(maxDrop + 0.45)
    const deskY = wellY - 0.16

    // Outer wooden gimbal box dimensions hugging the board with clear tilt gap.
    const gap = 0.38
    const frameThick = 0.56
    const innerW = wide + gap * 2
    const innerD = deep + gap * 2
    const outerW = innerW + frameThick * 2
    const outerD = innerD + frameThick * 2
    const boxTopY = 0.24
    const boxHeight = boxTopY - deskY
    const boxMidY = (boxTopY + deskY) / 2

    // 1. Dark walnut workbench surface.
    const desk = new THREE.Mesh(geos.desk, mats.desk)
    desk.position.set(0, deskY, 0)
    desk.receiveShadow = true
    levelGroup.add(desk)

    // 2. Deep recessed dark-felt catch well directly under the tilting board.
    const wellGeo = new THREE.PlaneGeometry(innerW + 0.1, innerD + 0.1)
    wellGeo.rotateX(-Math.PI / 2)
    dynamicGeos.push(wellGeo)
    const well = new THREE.Mesh(wellGeo, mats.well)
    well.position.set(0, wellY, 0)
    levelGroup.add(well)

    // The well's sides, lining the housing's inner faces in the same felt
    // (#198). Through a hole in a far row the view runs down and back past the
    // floor of the well onto the far wall's inside. In walnut that read as
    // dark; in pale birch or sandstone, a hole there showed wood and stopped
    // reading as a hole. The lining stops a little under the housing's top, so
    // the rim is still wood.
    const liningTop = boxTopY - 0.06
    const liningH = liningTop - wellY
    const liningNS = new THREE.PlaneGeometry(innerW, liningH)
    const liningEW = new THREE.PlaneGeometry(innerD, liningH)
    dynamicGeos.push(liningNS, liningEW)
    for (const sz of [-1, 1]) {
      const side = new THREE.Mesh(liningNS, mats.well)
      side.position.set(0, wellY + liningH / 2, sz * (innerD / 2 - 0.001))
      side.rotation.y = sz < 0 ? 0 : Math.PI
      levelGroup.add(side)
    }
    for (const sx of [-1, 1]) {
      const side = new THREE.Mesh(liningEW, mats.well)
      side.position.set(sx * (innerW / 2 - 0.001), wellY + liningH / 2, 0)
      side.rotation.y = sx < 0 ? Math.PI / 2 : -Math.PI / 2
      levelGroup.add(side)
    }

    // 3. Four stationary outer wooden gimbal box walls.
    const wallNSGeo = new THREE.BoxGeometry(outerW, boxHeight, frameThick)
    const wallEWGeo = new THREE.BoxGeometry(frameThick, boxHeight, innerD)
    const trimNSGeo = new THREE.BoxGeometry(outerW + 0.04, 0.08, frameThick + 0.04)
    const trimEWGeo = new THREE.BoxGeometry(frameThick + 0.04, 0.08, innerD + 0.04)
    const cornerGeo = new THREE.BoxGeometry(frameThick + 0.08, 0.12, frameThick + 0.08)
    dynamicGeos.push(wallNSGeo, wallEWGeo, trimNSGeo, trimEWGeo, cornerGeo)

    for (const sz of [-1, 1]) {
      const z = sz * (innerD / 2 + frameThick / 2)
      const wall = new THREE.Mesh(wallNSGeo, mats.wood)
      wall.position.set(0, boxMidY, z)
      wall.castShadow = true
      wall.receiveShadow = true
      levelGroup.add(wall)

      const trim = new THREE.Mesh(trimNSGeo, mats.woodDark)
      trim.position.set(0, boxTopY + 0.04, z)
      trim.receiveShadow = true
      levelGroup.add(trim)
    }

    for (const sx of [-1, 1]) {
      const x = sx * (innerW / 2 + frameThick / 2)
      const wall = new THREE.Mesh(wallEWGeo, mats.wood)
      wall.position.set(x, boxMidY, 0)
      wall.castShadow = true
      wall.receiveShadow = true
      levelGroup.add(wall)

      const trim = new THREE.Mesh(trimEWGeo, mats.woodDark)
      trim.position.set(x, boxTopY + 0.04, 0)
      trim.receiveShadow = true
      levelGroup.add(trim)
    }

    // Brushed brass corner brackets on all four top corners.
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const bracket = new THREE.Mesh(cornerGeo, mats.brass)
        bracket.position.set(
          sx * (innerW / 2 + frameThick / 2),
          boxTopY + 0.05,
          sz * (innerD / 2 + frameThick / 2),
        )
        levelGroup.add(bracket)
      }
    }

    // 4. Axis pivot pins connecting housing walls toward the tilting board.
    for (const sx of [-1, 1]) {
      const pin = new THREE.Mesh(geos.pin, mats.steel)
      pin.rotation.z = Math.PI / 2
      pin.position.set(sx * (hx + gap * 0.65), -0.05, 0)
      levelGroup.add(pin)
    }
    for (const sz of [-1, 1]) {
      const pin = new THREE.Mesh(geos.pin, mats.steel)
      pin.rotation.x = Math.PI / 2
      pin.position.set(0, -0.05, sz * (hz + gap * 0.65))
      levelGroup.add(pin)
    }

    // 5. Classic wooden/brass labyrinth control knobs on the +X and +Z sides.
    const kx = makeKnob()
    kx.mount.rotation.z = -Math.PI / 2
    kx.mount.position.set(outerW / 2, boxTopY - 0.52, 0)
    levelGroup.add(kx.mount)
    knobXSpin = kx.spin

    const kz = makeKnob()
    kz.mount.rotation.x = Math.PI / 2
    kz.mount.position.set(0, boxTopY - 0.52, outerD / 2)
    levelGroup.add(kz.mount)
    knobZSpin = kz.spin

    // 6. Per-level seeded craftsman tabletop props placed past the back wall's
    // sightline shadow (`boxHeight * 0.79`) so the compass, marble tray, ruler,
    // and weights sit clearly in view on the walnut desk behind the box.
    const halfOuterW = outerW / 2
    const halfOuterD = outerD / 2
    const farZ = -(halfOuterD + boxHeight * 0.82 + 1.05)
    const flipX = rand() < 0.5 ? 1 : -1

    // The chapter's props, in the five places `terrain.ts` names. The
    // Workshop's are drawn with the same random numbers in the same order as
    // they shipped, so its benches are unchanged.
    const [far1, far2, back, mid, near] = terrain.props
    const place = (kind: PropKind | null, put: (prop: THREE.Object3D) => void) => {
      if (!kind) return
      const prop = makeProp(kind, rand, flipX)
      put(prop)
      levelGroup.add(prop)
    }

    // Along one side of the far apron: the tray of spare marbles.
    place(far1, (p) => {
      p.position.set(flipX * (halfOuterW * 0.52 + rand() * 0.4), deskY, farZ - 0.15 - rand() * 0.45)
      p.rotation.y = (rand() - 0.5) * 0.24
    })
    // Opposite it: the compass.
    place(far2, (p) => {
      p.position.set(-flipX * (halfOuterW * 0.56 + rand() * 0.45), deskY, farZ - 0.1 - rand() * 0.4)
      p.rotation.y = (rand() - 0.5) * 0.5
    })
    // Further back, in the middle.
    place(back, (p) => {
      p.position.set((rand() - 0.5) * 1.4, deskY, farZ - 1.35 - rand() * 0.45)
      p.rotation.y = (rand() - 0.5) * 0.14
    })
    // The middle of the far apron.
    place(mid, (p) => {
      p.position.set(-flipX * (halfOuterW * 0.12 + rand() * 0.3), deskY, farZ - 0.35)
    })
    // On the near side, toward the player.
    place(near, (p) => {
      p.position.set(flipX * (halfOuterW * 0.62 + rand() * 0.3), deskY, halfOuterD + 1.35 + rand() * 0.4)
      p.rotation.y = 0.25 + rand() * 0.65
    })

    // The motes fill a box over the bench and the housing.
    motes = []
    moteMesh.visible = terrain.motes !== null
    if (terrain.motes) {
      moteFall = terrain.motes.fall
      moteDrift = terrain.motes.drift
      moteBox.x = halfOuterW + 3
      moteBox.zNear = halfOuterD + 2
      moteBox.zFar = -(halfOuterD + 5)
      moteBox.floor = deskY
      for (let i = 0; i < terrain.motes.count; i++) {
        motes.push({
          x: (rand() * 2 - 1) * moteBox.x,
          y: deskY + rand() * moteBox.height,
          z: moteBox.zFar + rand() * (moteBox.zNear - moteBox.zFar),
          speed: 0.6 + rand() * 0.8,
          phase: rand() * Math.PI * 2,
        })
      }
      moteMesh.count = motes.length
      writeMotes()
    }
  }

  function update(dt: number, tiltX: number, tiltZ: number) {
    // Spin the wooden labyrinth control knobs cleanly around their own shafts.
    if (knobXSpin) knobXSpin.rotation.y = tiltZ * 3.2
    if (knobZSpin) knobZSpin.rotation.y = -tiltX * 3.2

    stepMotes(dt)

    if (!sparklesActive || sparklesStatic) return

    let anyAlive = false
    const drag = Math.exp(-2.4 * dt)
    for (let i = 0; i < SPARKLE_COUNT; i++) {
      const s = sparkles[i]
      s.age += dt
      if (s.age >= s.life) continue
      anyAlive = true
      s.vy -= 5.8 * dt
      s.vx *= drag
      s.vz *= drag
      s.x += s.vx * dt
      s.y += s.vy * dt
      s.z += s.vz * dt
      s.rx += s.vr * dt
      s.ry += s.vr * 0.8 * dt
    }
    writeSparkles()
    if (!anyAlive) {
      sparklesActive = false
      sparkleMesh.visible = false
    }
  }

  function dispose() {
    clearLevel()
    clearWin()
    scene.remove(root)
    for (const t of painted.values()) {
      t.desk.dispose()
      t.housing.dispose()
    }
    compassTex.dispose()
    moteMat.dispose()
    for (const g of Object.values(geos)) g.dispose()
    for (const m of Object.values(mats)) m.dispose()
    sparkleGeo.dispose()
    sparkleMat.dispose()
  }

  return {
    rebuild,
    burstWin,
    clearWin,
    update,
    motes: () => ({
      count: moteMesh.visible ? motes.length : 0,
      sample: motes.reduce((sum, m) => sum + m.x + m.y + m.z, 0),
    }),
    dispose,
  }
}
