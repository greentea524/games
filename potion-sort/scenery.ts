/**
 * Procedural 3D apothecary workbench, stepped riser shelf, coasters, seeded
 * props, and cork/win sparkle bursts for Potion Sort (#193).
 *
 * Each chapter has a bench of its own (#201): what it is made of and which
 * props stand on it are `bench.ts`, which is pure so `bench_test.ts` can hold
 * them. This file only builds what that describes.
 *
 * Zero external assets and zero Three.js lights (all lighting stays in game.ts
 * using `lambertIntensity`).
 */
import * as THREE from 'three'
import { prefersReducedMotion } from '../shared/motion'
import {
  backRowZ,
  benchFor,
  mulberry32,
  propLayout,
  type BenchTheme,
  type PropKind,
} from './bench'
import {
  FLASK_HEIGHT,
  FLASK_RIM_RADIUS,
  ROW_STEP_Y,
  type FlaskSlot,
} from './framing'

export const WORKBENCH_BG_COLOR = 0x120e0c

type Rgb = readonly [number, number, number]

function rgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

const rgba = ([r, g, b]: Rgb, a: number): string => `rgba(${r}, ${g}, ${b}, ${a})`

function finishTexture(
  canvas: HTMLCanvasElement,
  maxAniso: number,
  repeat: boolean,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas)
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping
    tex.wrapT = THREE.RepeatWrapping
  }
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = Math.min(8, Math.max(1, maxAniso))
  tex.needsUpdate = true
  return tex
}

/** Planks with grain, as the apprentice's walnut always was. */
function paintPlanks(ctx: CanvasRenderingContext2D, size: number, desk: BenchTheme['desk']): void {
  const tone = rgb(desk.tone)
  const dark = rgb(desk.dark)
  const light = rgb(desk.light)
  const rand = mulberry32(19301)
  const plankCount = 6
  const plankH = size / plankCount

  for (let p = 0; p < plankCount; p++) {
    const y0 = p * plankH
    const shift = (rand() - 0.5) * 12
    const r = Math.round(tone[0] + shift)
    const g = Math.round(tone[1] + shift * 0.72)
    const b = Math.round(tone[2] + shift * 0.55)
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`
    ctx.fillRect(0, y0, size, plankH)

    for (let i = 0; i < 140; i++) {
      const gy = y0 + rand() * plankH
      const isDark = rand() < 0.55
      ctx.strokeStyle = isDark
        ? rgba(dark, 0.15 + rand() * 0.2)
        : rgba(light, 0.08 + rand() * 0.14)
      ctx.lineWidth = 0.8 + rand() * 2.0
      ctx.beginPath()
      ctx.moveTo(0, gy)
      const amp = (rand() - 0.5) * 5
      ctx.bezierCurveTo(
        size * 0.33,
        gy + amp,
        size * 0.66,
        gy - amp,
        size,
        gy + (rand() - 0.5) * 2,
      )
      ctx.stroke()
    }

    ctx.fillStyle = rgba(rgb(desk.joint), 0.55)
    ctx.fillRect(0, y0, size, 2)
  }
}

/**
 * Dressed slabs: mottled, veined, and on obsidian flecked with gold. The
 * joints are kept off the middle, which is where the rack stands.
 */
function paintSlabs(ctx: CanvasRenderingContext2D, size: number, desk: BenchTheme['desk']): void {
  const tone = rgb(desk.tone)
  const dark = rgb(desk.dark)
  const light = rgb(desk.light)
  const rand = mulberry32(28411)
  const cols = 3
  const rows = 3
  const w = size / cols
  const h = size / rows

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x0 = col * w
      const y0 = row * h
      const shift = (rand() - 0.5) * 10
      ctx.fillStyle = `rgb(${Math.round(tone[0] + shift)}, ${Math.round(tone[1] + shift)}, ${Math.round(tone[2] + shift)})`
      ctx.fillRect(x0, y0, w, h)

      for (let i = 0; i < 3600; i++) {
        ctx.fillStyle = rand() < 0.5 ? rgba(dark, 0.1 + rand() * 0.18) : rgba(light, 0.05 + rand() * 0.1)
        const d = 1 + rand() * 3
        ctx.fillRect(x0 + rand() * w, y0 + rand() * h, d, d)
      }

      for (let i = 0; i < 4; i++) {
        ctx.strokeStyle = rgba(light, 0.12 + rand() * 0.16)
        ctx.lineWidth = 0.6 + rand() * 1.2
        ctx.beginPath()
        const sx = x0 + rand() * w
        const sy = y0
        ctx.moveTo(sx, sy)
        ctx.bezierCurveTo(
          x0 + rand() * w,
          y0 + h * 0.35,
          x0 + rand() * w,
          y0 + h * 0.7,
          x0 + rand() * w,
          y0 + h,
        )
        ctx.stroke()
      }

      if (desk.fleck) {
        const fleck = rgb(desk.fleck)
        for (let i = 0; i < 90; i++) {
          ctx.fillStyle = rgba(fleck, 0.25 + rand() * 0.4)
          const d = 1 + rand()
          ctx.fillRect(x0 + rand() * w, y0 + rand() * h, d, d)
        }
      }
    }
  }

  ctx.fillStyle = rgba(rgb(desk.joint), 0.7)
  for (let i = 1; i < cols; i++) ctx.fillRect(i * w - 1, 0, 2, size)
  for (let i = 1; i < rows; i++) ctx.fillRect(0, i * h - 1, size, 2)
}

function buildDeskTexture(maxAniso: number, desk: BenchTheme['desk']): THREE.CanvasTexture {
  // Stone is drawn at twice the walnut's resolution: a fleck or speck one
  // pixel across at 512 is a tenth of a unit, and the near desk showed it as
  // a tile.
  const size = desk.surface === 'stone' ? 1024 : 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  if (desk.surface === 'wood') paintPlanks(ctx, size, desk)
  else paintSlabs(ctx, size, desk)

  const vig = ctx.createRadialGradient(
    size / 2,
    size * 0.54,
    size * 0.14,
    size / 2,
    size * 0.54,
    size * 0.62,
  )
  vig.addColorStop(0.0, 'rgba(255, 224, 180, 0.08)')
  vig.addColorStop(0.6, 'rgba(0, 0, 0, 0.0)')
  vig.addColorStop(1.0, 'rgba(8, 5, 4, 0.52)')
  ctx.fillStyle = vig
  ctx.fillRect(0, 0, size, size)

  return finishTexture(canvas, maxAniso, false)
}

function buildShelfWoodTexture(maxAniso: number, shelf: BenchTheme['shelf']): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = shelf.tone
  ctx.fillRect(0, 0, size, size)

  const dark = rgb(shelf.dark)
  const light = rgb(shelf.light)
  const rand = mulberry32(19327)
  for (let i = 0; i < 200; i++) {
    const y = rand() * size
    const isDark = rand() < 0.52
    ctx.strokeStyle = isDark
      ? rgba(dark, 0.15 + rand() * 0.22)
      : rgba(light, 0.1 + rand() * 0.16)
    ctx.lineWidth = 0.8 + rand() * 1.8
    ctx.beginPath()
    ctx.moveTo(0, y)
    const amp = (rand() - 0.5) * 4
    ctx.bezierCurveTo(size * 0.35, y + amp, size * 0.7, y - amp, size, y)
    ctx.stroke()
  }

  return finishTexture(canvas, maxAniso, true)
}

function buildParchmentTexture(): THREE.CanvasTexture {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = '#e6d8b9'
  ctx.fillRect(0, 0, size, size)

  ctx.strokeStyle = 'rgba(92, 68, 46, 0.42)'
  ctx.lineWidth = 2
  for (let y = 18; y < 112; y += 14) {
    ctx.beginPath()
    ctx.moveTo(14, y)
    ctx.lineTo(y % 28 === 0 ? 96 : 110, y)
    ctx.stroke()
  }

  // Tiny apothecary flask doodle in the corner of the open page.
  ctx.strokeStyle = 'rgba(130, 56, 44, 0.55)'
  ctx.lineWidth = 2.5
  ctx.strokeRect(86, 78, 22, 30)
  ctx.strokeRect(91, 70, 12, 8)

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
  colorHex: number
}

const SPARKLE_COUNT = 64
const MAX_COASTERS = 16
const WIN_COLORS = [0x35d6a4, 0xffd166, 0x7ff5cf, 0xfff3c4]

export interface PotionScenery {
  rebuild(
    slots: readonly FlaskSlot[],
    levelIndex: number,
    levelName: string,
  ): void
  /** The name of the bench now on screen, for the QA suites. */
  benchName(): string
  burstCork(x: number, y: number, z: number, colorHex: number): void
  burstWin(x: number, y: number, z: number): void
  clearBursts(): void
  update(dt: number): void
  dispose(): void
}

export function createPotionScenery(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
): PotionScenery {
  const root = new THREE.Group()
  scene.add(root)

  const maxAniso = renderer.capabilities.getMaxAnisotropy()
  const parchmentTex = buildParchmentTexture()

  const mats = {
    desk: new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.04 }),
    shelf: new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0.04 }),
    /** Back wall, coasters, the shelf's trim: the bench's frame. */
    woodDark: new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0.04 }),
    /** Every metal part, in the bench's own metal. */
    metal: new THREE.MeshStandardMaterial(),
    stone: new THREE.MeshStandardMaterial({
      color: 0x4b535d,
      roughness: 0.88,
      metalness: 0.06,
    }),
    stoneInner: new THREE.MeshStandardMaterial({
      color: 0x262b33,
      roughness: 0.92,
      metalness: 0.04,
    }),
    cork: new THREE.MeshLambertMaterial({ color: 0xb9824f }),
    leatherA: new THREE.MeshStandardMaterial({
      color: 0x5c2328,
      roughness: 0.76,
      metalness: 0.05,
    }),
    leatherB: new THREE.MeshStandardMaterial({
      color: 0x234436,
      roughness: 0.76,
      metalness: 0.05,
    }),
    leatherC: new THREE.MeshStandardMaterial({
      color: 0x2a3560,
      roughness: 0.76,
      metalness: 0.05,
    }),
    parchment: new THREE.MeshLambertMaterial({ map: parchmentTex }),
    wax: new THREE.MeshStandardMaterial({
      color: 0xf2e8d2,
      roughness: 0.65,
      metalness: 0.02,
    }),
    flame: new THREE.MeshBasicMaterial({ color: 0xffd27a }),
    flameHalo: new THREE.MeshBasicMaterial({
      color: 0xff9e3d,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    }),
    glass: new THREE.MeshStandardMaterial({
      color: 0xd8eef5,
      roughness: 0.08,
      metalness: 0.1,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    }),
    sand: new THREE.MeshLambertMaterial({ color: 0xe2c27a }),
    // Lit from within, which is emissive colour and not a light.
    crystal: new THREE.MeshStandardMaterial({
      color: 0xa58cff,
      emissive: 0x5a3cc0,
      emissiveIntensity: 0.7,
      roughness: 0.2,
      metalness: 0.1,
    }),
    planetA: new THREE.MeshStandardMaterial({ color: 0x2584f4, roughness: 0.5 }),
    planetB: new THREE.MeshStandardMaterial({ color: 0xd93644, roughness: 0.5 }),
  }

  const geos = {
    desk: new THREE.PlaneGeometry(46, 36),
    backWall: new THREE.BoxGeometry(46, 16, 0.5),
    wainscot: new THREE.BoxGeometry(46, 0.38, 0.68),
    coaster: new THREE.CylinderGeometry(
      FLASK_RIM_RADIUS * 1.0,
      FLASK_RIM_RADIUS * 1.08,
      0.06,
      20,
    ),
    coasterTrim: new THREE.TorusGeometry(FLASK_RIM_RADIUS * 1.01, 0.022, 8, 24),
    bowlOuter: new THREE.CylinderGeometry(0.62, 0.44, 0.28, 18),
    bowlInner: new THREE.CylinderGeometry(0.52, 0.4, 0.14, 18),
    spareCork: new THREE.CylinderGeometry(0.11, 0.085, 0.22, 10),
    mortarBody: new THREE.CylinderGeometry(0.48, 0.36, 0.44, 16),
    mortarCavity: new THREE.CylinderGeometry(0.38, 0.28, 0.16, 16),
    pestle: new THREE.CylinderGeometry(0.065, 0.1, 0.74, 10),
    bookCover: new THREE.BoxGeometry(1.18, 0.14, 0.88),
    bookPages: new THREE.BoxGeometry(1.08, 0.1, 0.8),
    bookClasp: new THREE.BoxGeometry(0.1, 0.15, 0.18),
    candlePlate: new THREE.CylinderGeometry(0.42, 0.46, 0.07, 18),
    candleWax: new THREE.CylinderGeometry(0.18, 0.2, 0.64, 14),
    candleFlame: new THREE.ConeGeometry(0.07, 0.2, 10),
    candleHalo: new THREE.SphereGeometry(0.16, 12, 10),
    weight: new THREE.CylinderGeometry(0.16, 0.19, 0.3, 12),
    weightKnob: new THREE.SphereGeometry(0.07, 8, 6),
    scrollRoll: new THREE.CylinderGeometry(0.1, 0.1, 0.9, 14),
    scrollKnob: new THREE.SphereGeometry(0.06, 8, 6),
    scrollRibbon: new THREE.CylinderGeometry(0.108, 0.108, 0.08, 14),
    retortBulb: new THREE.SphereGeometry(0.34, 18, 14),
    retortNeck: new THREE.CylinderGeometry(0.035, 0.1, 0.78, 10),
    retortRing: new THREE.TorusGeometry(0.26, 0.025, 8, 20),
    hourPlate: new THREE.CylinderGeometry(0.3, 0.3, 0.05, 16),
    hourBulb: new THREE.ConeGeometry(0.22, 0.38, 16, 1, true),
    hourSand: new THREE.ConeGeometry(0.17, 0.16, 14),
    hourPost: new THREE.CylinderGeometry(0.018, 0.018, 0.82, 6),
    crystal: new THREE.ConeGeometry(0.11, 0.6, 5),
    crystalRock: new THREE.DodecahedronGeometry(0.28, 0),
    orreryPost: new THREE.CylinderGeometry(0.03, 0.05, 0.62, 8),
    orreryRing: new THREE.TorusGeometry(0.42, 0.016, 6, 40),
    orrerySun: new THREE.SphereGeometry(0.11, 14, 10),
    orreryPlanet: new THREE.SphereGeometry(0.05, 10, 8),
  }
  geos.desk.rotateX(-Math.PI / 2)
  geos.coasterTrim.rotateX(Math.PI / 2)

  // Each bench's textures are painted the first time its chapter is shown and
  // kept, at most one pair per chapter, so going back and forth between
  // chapters paints and uploads nothing new. `dispose` gives them all back.
  let bench: BenchTheme | null = null
  const painted = new Map<BenchTheme, { desk: THREE.CanvasTexture; shelf: THREE.CanvasTexture }>()

  function applyBench(next: BenchTheme): void {
    if (bench === next) return
    // The first bench gives both materials a map they did not have, which
    // changes their shader. After that a chapter only swaps the texture, and
    // flagging the materials again would recompile them for nothing.
    const firstMap = bench === null
    bench = next
    let tex = painted.get(next)
    if (!tex) {
      tex = {
        desk: buildDeskTexture(maxAniso, next.desk),
        shelf: buildShelfWoodTexture(maxAniso, next.shelf),
      }
      painted.set(next, tex)
    }
    mats.desk.map = tex.desk
    mats.desk.roughness = next.desk.roughness
    mats.desk.metalness = next.desk.metalness
    mats.shelf.map = tex.shelf
    mats.woodDark.color.set(next.frame)
    mats.metal.color.set(next.metal.color)
    mats.metal.roughness = next.metal.roughness
    mats.metal.metalness = next.metal.metalness
    if (firstMap) {
      mats.desk.needsUpdate = true
      mats.shelf.needsUpdate = true
    }
  }

  // Static apothecary workbench surface & far back wainscot.
  const deskMesh = new THREE.Mesh(geos.desk, mats.desk)
  deskMesh.position.set(0, -0.02, 0)
  deskMesh.receiveShadow = true
  root.add(deskMesh)

  const backWall = new THREE.Mesh(geos.backWall, mats.woodDark)
  backWall.position.set(0, 6.2, -10.5)
  backWall.receiveShadow = true
  root.add(backWall)

  const wainscot = new THREE.Mesh(geos.wainscot, mats.shelf)
  wainscot.position.set(0, 1.15, -10.2)
  root.add(wainscot)

  // Batched InstancedMesh for coasters + metal rim rings under flasks.
  const coasterMesh = new THREE.InstancedMesh(
    geos.coaster,
    mats.woodDark,
    MAX_COASTERS,
  )
  coasterMesh.receiveShadow = true
  coasterMesh.count = 0
  root.add(coasterMesh)

  const coasterTrimMesh = new THREE.InstancedMesh(
    geos.coasterTrim,
    mats.metal,
    MAX_COASTERS,
  )
  coasterTrimMesh.count = 0
  root.add(coasterTrimMesh)

  // Sparkle bursts for flask completion and level clear.
  const sparkleGeo = new THREE.OctahedronGeometry(0.085, 0)
  const sparkleMat = new THREE.MeshBasicMaterial({ color: 0xffffff })
  const sparkleMesh = new THREE.InstancedMesh(
    sparkleGeo,
    sparkleMat,
    SPARKLE_COUNT,
  )
  sparkleMesh.visible = false
  sparkleMesh.frustumCulled = false
  root.add(sparkleMesh)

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
    age: 99,
    life: 1,
    scale: 1,
    colorHex: 0xffd166,
  }))
  let sparklesActive = false

  const dummy = new THREE.Object3D()
  const tmpColor = new THREE.Color()

  function writeSparkles(): void {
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

  function syncSparkleColors(): void {
    for (let i = 0; i < SPARKLE_COUNT; i++) {
      tmpColor.setHex(sparkles[i].colorHex)
      sparkleMesh.setColorAt(i, tmpColor)
    }
    if (sparkleMesh.instanceColor) sparkleMesh.instanceColor.needsUpdate = true
  }

  function burstCork(
    x: number,
    y: number,
    z: number,
    colorHex: number,
  ): void {
    if (prefersReducedMotion()) return
    sparklesActive = true
    sparkleMesh.visible = true

    const burstCount = 24
    for (let i = 0; i < burstCount; i++) {
      const s = sparkles[i]
      const a = (i / burstCount) * Math.PI * 2 + Math.random() * 0.4
      const spd = 0.6 + Math.random() * 1.4
      s.x = x + Math.cos(a) * 0.2
      s.y = y + FLASK_HEIGHT + 0.12
      s.z = z + Math.sin(a) * 0.2
      s.vx = Math.cos(a) * spd
      s.vy = 1.8 + Math.random() * 1.8
      s.vz = Math.sin(a) * spd
      s.rx = Math.random() * Math.PI
      s.ry = Math.random() * Math.PI
      s.rz = Math.random() * Math.PI
      s.vr = (Math.random() - 0.5) * 8
      s.age = 0
      s.life = 0.75 + Math.random() * 0.4
      s.scale = 0.65 + Math.random() * 0.45
      s.colorHex = i % 2 === 0 ? colorHex : 0xffd166
    }
    syncSparkleColors()
    writeSparkles()
  }

  function burstWin(x: number, y: number, z: number): void {
    if (prefersReducedMotion()) return
    sparklesActive = true
    sparkleMesh.visible = true

    for (let i = 0; i < SPARKLE_COUNT; i++) {
      const s = sparkles[i]
      const a = (i / SPARKLE_COUNT) * Math.PI * 2 + Math.random() * 0.4
      const spd = 1.0 + Math.random() * 2.4
      s.x = x + Math.cos(a) * 0.5
      s.y = y + Math.random() * 0.5
      s.z = z + Math.sin(a) * 0.4
      s.vx = Math.cos(a) * spd
      s.vy = 2.2 + Math.random() * 2.8
      s.vz = Math.sin(a) * spd
      s.rx = Math.random() * Math.PI
      s.ry = Math.random() * Math.PI
      s.rz = Math.random() * Math.PI
      s.vr = (Math.random() - 0.5) * 9
      s.age = 0
      s.life = 1.2 + Math.random() * 0.7
      s.scale = 0.75 + Math.random() * 0.65
      s.colorHex = WIN_COLORS[i % WIN_COLORS.length]
    }
    syncSparkleColors()
    writeSparkles()
  }

  function clearBursts(): void {
    sparklesActive = false
    sparkleMesh.visible = false
    for (const s of sparkles) s.age = 99
  }

  // Per-level shelf + apothecary prop container.
  const levelGroup = new THREE.Group()
  root.add(levelGroup)
  const dynamicGeos: THREE.BufferGeometry[] = []
  let candleHalos: THREE.Mesh[] = []
  let clockElapsed = 0

  function clearLevel(): void {
    while (levelGroup.children.length > 0) {
      levelGroup.remove(levelGroup.children[0])
    }
    for (const g of dynamicGeos) g.dispose()
    dynamicGeos.length = 0
    candleHalos = []
  }

  /** A mesh that casts and takes shadow, placed in its group. */
  function part(
    g: THREE.Group,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
  ): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z)
    m.castShadow = true
    m.receiveShadow = true
    g.add(m)
    return m
  }

  function makeCorkBowl(rand: () => number): THREE.Group {
    const g = new THREE.Group()
    part(g, geos.bowlOuter, mats.shelf, 0, 0.14, 0)
    part(g, geos.bowlInner, mats.woodDark, 0, 0.22, 0).castShadow = false
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + rand() * 0.4
      const r = i === 0 ? 0 : 0.22
      const cork = part(g, geos.spareCork, mats.cork, Math.cos(a) * r, 0.27, Math.sin(a) * r)
      cork.rotation.set(Math.PI / 2 + (rand() - 0.5) * 0.5, rand() * Math.PI, 0)
    }
    return g
  }

  function makeMortar(rand: () => number): THREE.Group {
    const g = new THREE.Group()
    part(g, geos.mortarBody, mats.stone, 0, 0.22, 0)
    part(g, geos.mortarCavity, mats.stoneInner, 0, 0.37, 0).castShadow = false
    const pestle = part(g, geos.pestle, mats.shelf, 0.14, 0.45, 0)
    pestle.rotation.z = -0.58 + (rand() - 0.5) * 0.12
    pestle.rotation.y = rand() * 0.8
    return g
  }

  function makeNotebook(leather: THREE.Material): THREE.Group {
    const g = new THREE.Group()
    part(g, geos.bookCover, leather, 0, 0.07, 0)
    part(g, geos.bookPages, mats.parchment, 0.02, 0.095, 0).castShadow = false
    part(g, geos.bookClasp, mats.metal, 0.57, 0.08, 0)
    return g
  }

  /** Three closed books, each a little smaller and turned on the last. */
  function makeBookStack(): THREE.Group {
    const g = new THREE.Group()
    const leathers = [mats.leatherC, mats.leatherA, mats.leatherB]
    let y = 0
    for (let i = 0; i < 3; i++) {
      const b = new THREE.Group()
      part(b, geos.bookCover, leathers[i], 0, 0.07, 0)
      part(b, geos.bookPages, mats.parchment, 0.05, 0.07, 0).castShadow = false
      b.scale.set(0.88 - i * 0.08, 1, 0.82 - i * 0.07)
      b.position.y = y
      b.rotation.y = (i - 1) * 0.22
      y += 0.14
      g.add(b)
    }
    return g
  }

  function makeScroll(): THREE.Group {
    const g = new THREE.Group()
    const roll = part(g, geos.scrollRoll, mats.parchment, 0, 0.1, 0)
    roll.rotation.z = Math.PI / 2
    const ribbon = part(g, geos.scrollRibbon, mats.leatherA, 0.12, 0.1, 0)
    ribbon.rotation.z = Math.PI / 2
    for (const sx of [-1, 1]) part(g, geos.scrollKnob, mats.woodDark, sx * 0.48, 0.1, 0)
    return g
  }

  /** A still's bulb on a ring stand, its neck reaching out to one side. */
  function makeRetort(): THREE.Group {
    const g = new THREE.Group()
    part(g, geos.candlePlate, mats.metal, 0, 0.035, 0)
    const ring = part(g, geos.retortRing, mats.metal, 0, 0.2, 0)
    ring.rotation.x = Math.PI / 2
    part(g, geos.retortBulb, mats.metal, 0, 0.44, 0)
    const neck = part(g, geos.retortNeck, mats.metal, 0.28, 0.86, 0)
    neck.rotation.z = -1.05
    return g
  }

  function makeHourglass(): THREE.Group {
    const g = new THREE.Group()
    part(g, geos.hourPlate, mats.metal, 0, 0.025, 0)
    part(g, geos.hourPlate, mats.metal, 0, 0.865, 0)
    const lower = part(g, geos.hourBulb, mats.glass, 0, 0.24, 0)
    lower.castShadow = false
    const upper = part(g, geos.hourBulb, mats.glass, 0, 0.65, 0)
    upper.rotation.x = Math.PI
    upper.castShadow = false
    part(g, geos.hourSand, mats.sand, 0, 0.13, 0)
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2
      part(g, geos.hourPost, mats.metal, Math.cos(a) * 0.25, 0.44, Math.sin(a) * 0.25)
    }
    return g
  }

  function makeCrystals(): THREE.Group {
    const g = new THREE.Group()
    const rock = part(g, geos.crystalRock, mats.stone, 0, 0.12, 0)
    rock.scale.set(1.1, 0.55, 1)
    const spikes = [
      { x: 0, z: 0, s: 1.15, lean: 0, turn: 0 },
      { x: 0.14, z: 0.06, s: 0.8, lean: 0.42, turn: 0.4 },
      { x: -0.13, z: 0.08, s: 0.7, lean: 0.48, turn: 2.6 },
      { x: 0.02, z: -0.15, s: 0.62, lean: 0.5, turn: 4.4 },
    ]
    for (const c of spikes) {
      const m = part(g, geos.crystal, mats.crystal, c.x, 0.2 + 0.3 * c.s, c.z)
      m.scale.setScalar(c.s)
      m.rotation.set(0, c.turn, c.lean)
    }
    return g
  }

  /** An armillary of the bench's metal: a sun, two rings and their planets. */
  function makeOrrery(): THREE.Group {
    const g = new THREE.Group()
    part(g, geos.candlePlate, mats.metal, 0, 0.035, 0).scale.set(0.7, 1, 0.7)
    part(g, geos.orreryPost, mats.metal, 0, 0.38, 0)
    const top = 0.84
    part(g, geos.orrerySun, mats.metal, 0, top, 0)
    const tilts = [
      { x: Math.PI / 2 - 0.35, z: 0.2, planet: mats.planetA, at: 0.6 },
      { x: Math.PI / 2 + 0.5, z: -0.4, planet: mats.planetB, at: 2.4 },
    ]
    for (const t of tilts) {
      const ring = new THREE.Group()
      ring.position.y = top
      ring.rotation.set(t.x, 0, t.z)
      part(ring, geos.orreryRing, mats.metal, 0, 0, 0).castShadow = false
      part(ring, geos.orreryPlanet, t.planet, Math.cos(t.at) * 0.42, Math.sin(t.at) * 0.42, 0)
      g.add(ring)
    }
    return g
  }

  function makeCandle(): THREE.Group {
    const g = new THREE.Group()
    part(g, geos.candlePlate, mats.metal, 0, 0.035, 0)
    part(g, geos.candleWax, mats.wax, 0, 0.38, 0).receiveShadow = false
    const flame = new THREE.Mesh(geos.candleFlame, mats.flame)
    flame.position.y = 0.82
    const halo = new THREE.Mesh(geos.candleHalo, mats.flameHalo)
    halo.position.y = 0.81
    candleHalos.push(halo)
    g.add(flame, halo)
    return g
  }

  /** A large and a small weight side by side. */
  function makeWeights(): THREE.Group {
    const g = new THREE.Group()
    for (let i = 0; i < 2; i++) {
      const w = new THREE.Group()
      part(w, geos.weight, mats.metal, 0, 0.15, 0)
      part(w, geos.weightKnob, mats.metal, 0, 0.33, 0)
      w.scale.setScalar(i === 0 ? 1 : 0.78)
      w.position.set(i === 0 ? -0.21 : 0.21, 0, 0)
      g.add(w)
    }
    return g
  }

  function makeProp(kind: PropKind, rand: () => number, levelIndex: number): THREE.Group {
    switch (kind) {
      case 'corkBowl':
        return makeCorkBowl(rand)
      case 'mortar':
        return makeMortar(rand)
      case 'notebook':
        return makeNotebook(levelIndex % 2 === 1 ? mats.leatherB : mats.leatherA)
      case 'candle':
        return makeCandle()
      case 'weights':
        return makeWeights()
      case 'bookStack':
        return makeBookStack()
      case 'scroll':
        return makeScroll()
      case 'retort':
        return makeRetort()
      case 'hourglass':
        return makeHourglass()
      case 'crystals':
        return makeCrystals()
      case 'orrery':
        return makeOrrery()
    }
  }

  function rebuild(
    slots: readonly FlaskSlot[],
    levelIndex: number,
    levelName: string,
  ): void {
    clearLevel()
    applyBench(benchFor(levelIndex))

    // Position coasters beneath every active flask slot.
    const count = Math.min(MAX_COASTERS, slots.length)
    coasterMesh.count = count
    coasterTrimMesh.count = count
    for (let i = 0; i < count; i++) {
      const slot = slots[i]
      dummy.position.set(slot.x, slot.y - 0.01, slot.z)
      dummy.rotation.set(0, 0, 0)
      dummy.scale.setScalar(1)
      dummy.updateMatrix()
      coasterMesh.setMatrixAt(i, dummy.matrix)

      dummy.position.set(slot.x, slot.y + 0.02, slot.z)
      dummy.updateMatrix()
      coasterTrimMesh.setMatrixAt(i, dummy.matrix)
    }
    coasterMesh.instanceMatrix.needsUpdate = true
    coasterTrimMesh.instanceMatrix.needsUpdate = true

    // Stepped riser shelf beneath elevated back-row flasks.
    const backSlots = slots.filter((s) => s.row === 0 && s.y > 0.05)
    if (backSlots.length > 0) {
      let minX = backSlots[0].x
      let maxX = backSlots[0].x
      for (const s of backSlots) {
        if (s.x < minX) minX = s.x
        if (s.x > maxX) maxX = s.x
      }
      const shelfW = maxX - minX + 1.9
      const shelfH = ROW_STEP_Y - 0.015
      const shelfD = 1.44
      const centerX = (minX + maxX) / 2
      const shelfY = shelfH / 2 - 0.02
      const shelfZ = backRowZ(slots)

      const shelfGeo = new THREE.BoxGeometry(shelfW, shelfH, shelfD)
      const trimGeo = new THREE.BoxGeometry(shelfW + 0.08, 0.07, shelfD + 0.08)
      const capGeo = new THREE.BoxGeometry(0.14, shelfH + 0.04, shelfD + 0.06)
      dynamicGeos.push(shelfGeo, trimGeo, capGeo)

      const shelf = new THREE.Mesh(shelfGeo, mats.shelf)
      shelf.position.set(centerX, shelfY, shelfZ)
      shelf.castShadow = true
      shelf.receiveShadow = true
      levelGroup.add(shelf)

      const trim = new THREE.Mesh(trimGeo, mats.woodDark)
      trim.position.set(centerX, shelfH - 0.035, shelfZ)
      trim.receiveShadow = true
      levelGroup.add(trim)

      for (const sx of [-1, 1]) {
        const cap = new THREE.Mesh(capGeo, mats.metal)
        cap.position.set(centerX + sx * (shelfW / 2), shelfY, shelfZ)
        levelGroup.add(cap)
      }
    }

    // Stationary props behind the rack, where `propLayout` puts them. The
    // cork bowl and mortar take their own small turns from a second stream,
    // so how a prop is made never moves where another one stands.
    const detail = mulberry32(levelIndex * 7919 + 13)
    for (const p of propLayout(slots, levelIndex, levelName)) {
      const g = makeProp(p.kind, detail, levelIndex)
      g.position.set(p.x, -0.02, p.z)
      g.rotation.y = p.turn
      levelGroup.add(g)
    }
  }

  function update(dt: number): void {
    clockElapsed += dt
    const reduced = prefersReducedMotion()

    if (!reduced && candleHalos.length > 0) {
      const pulse = 1 + Math.sin(clockElapsed * 6.5) * 0.08
      for (const halo of candleHalos) {
        halo.scale.setScalar(pulse)
      }
    } else if (reduced && candleHalos.length > 0) {
      for (const halo of candleHalos) {
        halo.scale.setScalar(1)
      }
    }

    if (!sparklesActive) return

    let anyAlive = false
    const drag = Math.exp(-2.4 * dt)
    for (let i = 0; i < SPARKLE_COUNT; i++) {
      const s = sparkles[i]
      if (s.age >= s.life) continue
      s.age += dt
      if (s.age >= s.life) continue
      anyAlive = true
      s.vy -= 5.6 * dt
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

  function dispose(): void {
    clearLevel()
    clearBursts()
    scene.remove(root)
    for (const tex of painted.values()) {
      tex.desk.dispose()
      tex.shelf.dispose()
    }
    painted.clear()
    parchmentTex.dispose()
    for (const g of Object.values(geos)) g.dispose()
    for (const m of Object.values(mats)) m.dispose()
    coasterMesh.dispose()
    coasterTrimMesh.dispose()
    sparkleGeo.dispose()
    sparkleMat.dispose()
  }

  return {
    rebuild,
    benchName: () => bench?.name ?? '',
    burstCork,
    burstWin,
    clearBursts,
    update,
    dispose,
  }
}
