/**
 * Procedural 3D apothecary workbench, stepped wooden shelf, coasters,
 * per-level seeded props, and cork/win sparkle bursts for Potion Sort (#193).
 *
 * Zero external assets and zero Three.js lights (all lighting stays in game.ts
 * using `lambertIntensity`).
 */
import * as THREE from 'three'
import { prefersReducedMotion } from '../shared/motion'
import {
  FLASK_HEIGHT,
  FLASK_RIM_RADIUS,
  ROW_SPACING_Z,
  ROW_STEP_Y,
  type FlaskSlot,
} from './framing'

export const WORKBENCH_BG_COLOR = 0x120e0c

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

function buildWalnutTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = '#241811'
  ctx.fillRect(0, 0, size, size)

  const rand = mulberry32(19301)
  const plankCount = 6
  const plankH = size / plankCount

  for (let p = 0; p < plankCount; p++) {
    const y0 = p * plankH
    const shift = (rand() - 0.5) * 12
    const r = Math.round(38 + shift)
    const g = Math.round(25 + shift * 0.72)
    const b = Math.round(18 + shift * 0.55)
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`
    ctx.fillRect(0, y0, size, plankH)

    for (let i = 0; i < 140; i++) {
      const gy = y0 + rand() * plankH
      const dark = rand() < 0.55
      ctx.strokeStyle = dark
        ? `rgba(12, 7, 4, ${0.15 + rand() * 0.2})`
        : `rgba(86, 56, 36, ${0.08 + rand() * 0.14})`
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

    ctx.fillStyle = 'rgba(7, 4, 3, 0.55)'
    ctx.fillRect(0, y0, size, 2)
  }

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

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = Math.min(8, Math.max(1, maxAniso))
  tex.needsUpdate = true
  return tex
}

function buildShelfWoodTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = '#5a3a24'
  ctx.fillRect(0, 0, size, size)

  const rand = mulberry32(19327)
  for (let i = 0; i < 200; i++) {
    const y = rand() * size
    const dark = rand() < 0.52
    ctx.strokeStyle = dark
      ? `rgba(34, 19, 10, ${0.15 + rand() * 0.22})`
      : `rgba(136, 94, 58, ${0.1 + rand() * 0.16})`
    ctx.lineWidth = 0.8 + rand() * 1.8
    ctx.beginPath()
    ctx.moveTo(0, y)
    const amp = (rand() - 0.5) * 4
    ctx.bezierCurveTo(size * 0.35, y + amp, size * 0.7, y - amp, size, y)
    ctx.stroke()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = Math.min(8, Math.max(1, maxAniso))
  tex.needsUpdate = true
  return tex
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
  const walnutTex = buildWalnutTexture(maxAniso)
  const shelfTex = buildShelfWoodTexture(maxAniso)
  const parchmentTex = buildParchmentTexture()

  const mats = {
    desk: new THREE.MeshStandardMaterial({
      map: walnutTex,
      roughness: 0.85,
      metalness: 0.04,
    }),
    shelf: new THREE.MeshStandardMaterial({
      map: shelfTex,
      roughness: 0.7,
      metalness: 0.04,
    }),
    woodDark: new THREE.MeshStandardMaterial({
      color: 0x3b2416,
      roughness: 0.78,
      metalness: 0.04,
    }),
    brass: new THREE.MeshStandardMaterial({
      color: 0xc9a55b,
      roughness: 0.36,
      metalness: 0.48,
    }),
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
  }
  geos.desk.rotateX(-Math.PI / 2)
  geos.coasterTrim.rotateX(Math.PI / 2)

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

  // Batched InstancedMesh for wooden coasters + brass rim rings under flasks.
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
    mats.brass,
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

  function makeCorkBowl(rand: () => number): THREE.Group {
    const g = new THREE.Group()
    const outer = new THREE.Mesh(geos.bowlOuter, mats.shelf)
    outer.position.y = 0.14
    outer.castShadow = true
    outer.receiveShadow = true
    const inner = new THREE.Mesh(geos.bowlInner, mats.woodDark)
    inner.position.y = 0.22
    g.add(outer, inner)

    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + rand() * 0.4
      const r = i === 0 ? 0 : 0.22
      const cork = new THREE.Mesh(geos.spareCork, mats.cork)
      cork.position.set(Math.cos(a) * r, 0.27, Math.sin(a) * r)
      cork.rotation.set(Math.PI / 2 + (rand() - 0.5) * 0.5, rand() * Math.PI, 0)
      cork.castShadow = true
      g.add(cork)
    }
    return g
  }

  function makeMortar(rand: () => number): THREE.Group {
    const g = new THREE.Group()
    const body = new THREE.Mesh(geos.mortarBody, mats.stone)
    body.position.y = 0.22
    body.castShadow = true
    body.receiveShadow = true
    const cavity = new THREE.Mesh(geos.mortarCavity, mats.stoneInner)
    cavity.position.y = 0.37
    const pestle = new THREE.Mesh(geos.pestle, mats.shelf)
    pestle.position.set(0.14, 0.45, 0)
    pestle.rotation.z = -0.58 + (rand() - 0.5) * 0.12
    pestle.rotation.y = rand() * 0.8
    pestle.castShadow = true
    g.add(body, cavity, pestle)
    return g
  }

  function makeNotebook(useAltLeather: boolean): THREE.Group {
    const g = new THREE.Group()
    const cover = new THREE.Mesh(
      geos.bookCover,
      useAltLeather ? mats.leatherB : mats.leatherA,
    )
    cover.position.y = 0.07
    cover.castShadow = true
    cover.receiveShadow = true
    const pages = new THREE.Mesh(geos.bookPages, mats.parchment)
    pages.position.set(0.02, 0.095, 0)
    const clasp = new THREE.Mesh(geos.bookClasp, mats.brass)
    clasp.position.set(0.57, 0.08, 0)
    g.add(cover, pages, clasp)
    return g
  }

  function makeCandle(): THREE.Group {
    const g = new THREE.Group()
    const plate = new THREE.Mesh(geos.candlePlate, mats.brass)
    plate.position.y = 0.035
    plate.castShadow = true
    plate.receiveShadow = true
    const wax = new THREE.Mesh(geos.candleWax, mats.wax)
    wax.position.y = 0.38
    wax.castShadow = true
    const flame = new THREE.Mesh(geos.candleFlame, mats.flame)
    flame.position.y = 0.82
    const halo = new THREE.Mesh(geos.candleHalo, mats.flameHalo)
    halo.position.y = 0.81
    candleHalos.push(halo)
    g.add(plate, wax, flame, halo)
    return g
  }

  function rebuild(
    slots: readonly FlaskSlot[],
    levelIndex: number,
    levelName: string,
  ): void {
    clearLevel()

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

    // Stepped wooden riser shelf beneath elevated back-row flasks.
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
      const shelfZ = -ROW_SPACING_Z / 2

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
        const cap = new THREE.Mesh(capGeo, mats.brass)
        cap.position.set(centerX + sx * (shelfW / 2), shelfY, shelfZ)
        levelGroup.add(cap)
      }
    }

    // Seeded stationary background props kept well behind the playable rack.
    const rand = mulberry32(hashSeed(levelIndex, levelName))
    const backZ = backSlots.length > 0 ? -ROW_SPACING_Z / 2 : 0
    const propZ = backZ - 2.35
    const flip = rand() < 0.5 ? 1 : -1

    const bowl = makeCorkBowl(rand)
    bowl.position.set(flip * (1.85 + rand() * 0.55), -0.02, propZ - rand() * 0.45)
    levelGroup.add(bowl)

    const mortar = makeMortar(rand)
    mortar.position.set(
      -flip * (1.85 + rand() * 0.55),
      -0.02,
      propZ - 0.1 - rand() * 0.4,
    )
    levelGroup.add(mortar)

    const book = makeNotebook(levelIndex % 2 === 1)
    book.position.set(
      (rand() - 0.5) * 1.1,
      -0.02,
      propZ - 0.95 - rand() * 0.35,
    )
    book.rotation.y = (rand() - 0.5) * 0.35
    levelGroup.add(book)

    if (levelIndex >= 4) {
      const candle = makeCandle()
      candle.position.set(
        flip * (3.05 + rand() * 0.4),
        -0.02,
        propZ - 0.65 - rand() * 0.4,
      )
      levelGroup.add(candle)
    }

    if (levelIndex >= 9) {
      for (let i = 0; i < 2; i++) {
        const w = new THREE.Group()
        const body = new THREE.Mesh(geos.weight, mats.brass)
        body.position.y = 0.15
        body.castShadow = true
        const knob = new THREE.Mesh(geos.weightKnob, mats.brass)
        knob.position.y = 0.33
        w.add(body, knob)
        w.scale.setScalar(i === 0 ? 1 : 0.78)
        w.position.set(
          -flip * (2.85 + i * 0.42),
          -0.02,
          propZ - 0.7 - i * 0.15,
        )
        levelGroup.add(w)
      }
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
    walnutTex.dispose()
    shelfTex.dispose()
    parchmentTex.dispose()
    for (const g of Object.values(geos)) g.dispose()
    for (const m of Object.values(mats)) m.dispose()
    coasterMesh.dispose()
    coasterTrimMesh.dispose()
    sparkleGeo.dispose()
    sparkleMat.dispose()
  }

  return { rebuild, burstCork, burstWin, clearBursts, update, dispose }
}
