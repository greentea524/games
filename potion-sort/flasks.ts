/**
 * Procedural 3D glass flasks, colorblind-accessible liquid layer textures,
 * cork stoppers, selection/focus rings, and pour stream for Potion Sort (#190).
 *
 * Zero external assets and zero Three.js lights (all lighting lives in game.ts).
 */
import * as THREE from 'three'
import { FLASK_HEIGHT, FLASK_RADIUS, FLASK_RIM_RADIUS } from './framing'
import { FLASK_CAPACITY, POTION_COLORS, type Flask, type PotionColor } from './puzzle'

type PatternKind =
  | 'bands'
  | 'diagonal'
  | 'dots'
  | 'waves'
  | 'diamonds'
  | 'vertical'
  | 'cross'
  | 'stars'

interface PaletteEntry {
  readonly base: string
  readonly accent: string
  readonly hex: number
  readonly pattern: PatternKind
}

export const POTION_PALETTE: Record<PotionColor, PaletteEntry> = {
  crimson: { base: '#d93644', accent: '#ffb3ba', hex: 0xd93644, pattern: 'bands' },
  azure: { base: '#2584f4', accent: '#a8d8ff', hex: 0x2584f4, pattern: 'diagonal' },
  amber: { base: '#eab324', accent: '#fff4b8', hex: 0xeab324, pattern: 'dots' },
  emerald: { base: '#20bf55', accent: '#b7f7cc', hex: 0x20bf55, pattern: 'waves' },
  violet: { base: '#9d4edd', accent: '#e7c6ff', hex: 0x9d4edd, pattern: 'diamonds' },
  coral: { base: '#f76b35', accent: '#ffd0ba', hex: 0xf76b35, pattern: 'vertical' },
  teal: { base: '#12b5a6', accent: '#a3f7ed', hex: 0x12b5a6, pattern: 'cross' },
  rose: { base: '#e84393', accent: '#ffc7e3', hex: 0xe84393, pattern: 'stars' },
}

export const LIQUID_BASE_Y = 0.16
export const LIQUID_INNER_RADIUS = FLASK_RADIUS * 0.84
export const LAYER_HEIGHT = (FLASK_HEIGHT - 0.36) / FLASK_CAPACITY

function drawPatternTexture(entry: PaletteEntry): THREE.CanvasTexture {
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = entry.base
    ctx.fillRect(0, 0, size, size)
    ctx.strokeStyle = entry.accent
    ctx.fillStyle = entry.accent
    ctx.globalAlpha = 0.34
    ctx.lineWidth = 4

    switch (entry.pattern) {
      case 'bands':
        ctx.fillRect(0, 12, size, 7)
        ctx.fillRect(0, 44, size, 7)
        break
      case 'diagonal':
        for (let x = -size; x < size * 2; x += 20) {
          ctx.beginPath()
          ctx.moveTo(x, 0)
          ctx.lineTo(x + size, size)
          ctx.stroke()
        }
        break
      case 'dots':
        for (const [cx, cy] of [
          [16, 16],
          [48, 16],
          [32, 32],
          [16, 48],
          [48, 48],
        ]) {
          ctx.beginPath()
          ctx.arc(cx, cy, 6, 0, Math.PI * 2)
          ctx.fill()
        }
        break
      case 'waves':
        for (const yBase of [18, 46]) {
          ctx.beginPath()
          for (let x = 0; x <= size; x += 8) {
            const y = yBase + Math.sin((x / size) * Math.PI * 2) * 6
            if (x === 0) ctx.moveTo(x, y)
            else ctx.lineTo(x, y)
          }
          ctx.stroke()
        }
        break
      case 'diamonds':
        for (const [cx, cy] of [
          [16, 16],
          [48, 16],
          [32, 48],
        ]) {
          ctx.beginPath()
          ctx.moveTo(cx, cy - 9)
          ctx.lineTo(cx + 9, cy)
          ctx.lineTo(cx, cy + 9)
          ctx.lineTo(cx - 9, cy)
          ctx.closePath()
          ctx.fill()
        }
        break
      case 'vertical':
        ctx.fillRect(10, 0, 7, size)
        ctx.fillRect(42, 0, 7, size)
        break
      case 'cross':
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.moveTo(0, 16)
        ctx.lineTo(size, 16)
        ctx.moveTo(0, 48)
        ctx.lineTo(size, 48)
        ctx.moveTo(16, 0)
        ctx.lineTo(16, size)
        ctx.moveTo(48, 0)
        ctx.lineTo(48, size)
        ctx.stroke()
        break
      case 'stars':
        for (const [cx, cy] of [
          [20, 20],
          [48, 44],
        ]) {
          ctx.fillRect(cx - 8, cy - 2, 16, 4)
          ctx.fillRect(cx - 2, cy - 8, 4, 16)
        }
        break
    }
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(2, 1)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export interface FlaskAssets {
  readonly glassWallGeo: THREE.CylinderGeometry
  readonly glassBaseGeo: THREE.CylinderGeometry
  readonly glassRimGeo: THREE.TorusGeometry
  readonly glintGeo: THREE.BoxGeometry
  readonly liquidLayerGeo: THREE.CylinderGeometry
  readonly meniscusGeo: THREE.CircleGeometry
  readonly corkGeo: THREE.CylinderGeometry
  readonly ringGeo: THREE.RingGeometry
  readonly hitGeo: THREE.CylinderGeometry
  readonly glassMat: THREE.MeshPhongMaterial
  readonly glassRimMat: THREE.MeshPhongMaterial
  readonly glintMat: THREE.MeshBasicMaterial
  readonly corkMat: THREE.MeshLambertMaterial
  readonly selectRingMat: THREE.MeshBasicMaterial
  readonly focusRingMat: THREE.MeshBasicMaterial
  readonly hintFromRingMat: THREE.MeshBasicMaterial
  readonly hintToRingMat: THREE.MeshBasicMaterial
  readonly hitMat: THREE.MeshBasicMaterial
  readonly liquidTextures: Record<PotionColor, THREE.CanvasTexture>
  readonly liquidMats: Record<PotionColor, THREE.MeshLambertMaterial>
  readonly meniscusMats: Record<PotionColor, THREE.MeshLambertMaterial>
  dispose(): void
}

export function createFlaskAssets(): FlaskAssets {
  const wallHeight = FLASK_HEIGHT - 0.14
  const glassWallGeo = new THREE.CylinderGeometry(
    FLASK_RADIUS,
    FLASK_RADIUS,
    wallHeight,
    24,
    1,
    true,
  )
  glassWallGeo.translate(0, 0.14 + wallHeight / 2, 0)

  const glassBaseGeo = new THREE.CylinderGeometry(
    FLASK_RADIUS,
    FLASK_RADIUS * 0.9,
    0.14,
    24,
  )
  glassBaseGeo.translate(0, 0.07, 0)

  const glassRimGeo = new THREE.TorusGeometry(
    FLASK_RIM_RADIUS * 0.92,
    0.055,
    10,
    28,
  )
  glassRimGeo.rotateX(Math.PI / 2)

  const glintGeo = new THREE.BoxGeometry(0.035, wallHeight * 0.78, 0.015)

  // Bottom-anchored cylinder so scaling Y in (0, 1] grows cleanly upward.
  const liquidLayerGeo = new THREE.CylinderGeometry(
    LIQUID_INNER_RADIUS,
    LIQUID_INNER_RADIUS,
    LAYER_HEIGHT,
    22,
  )
  liquidLayerGeo.translate(0, LAYER_HEIGHT / 2, 0)

  const meniscusGeo = new THREE.CircleGeometry(LIQUID_INNER_RADIUS, 22)
  meniscusGeo.rotateX(-Math.PI / 2)

  const corkGeo = new THREE.CylinderGeometry(
    FLASK_RADIUS * 0.88,
    FLASK_RADIUS * 0.72,
    0.34,
    18,
  )

  const ringGeo = new THREE.RingGeometry(
    FLASK_RIM_RADIUS * 1.06,
    FLASK_RIM_RADIUS * 1.24,
    32,
  )
  ringGeo.rotateX(-Math.PI / 2)

  const hitGeo = new THREE.CylinderGeometry(
    FLASK_RIM_RADIUS * 1.15,
    FLASK_RIM_RADIUS * 1.15,
    FLASK_HEIGHT + 0.35,
    12,
  )
  hitGeo.translate(0, (FLASK_HEIGHT + 0.35) / 2, 0)

  const glassMat = new THREE.MeshPhongMaterial({
    color: 0xdceeff,
    transparent: true,
    opacity: 0.22,
    shininess: 110,
    specular: 0xffffff,
    depthWrite: false,
    side: THREE.DoubleSide,
  })

  const glassRimMat = new THREE.MeshPhongMaterial({
    color: 0xeaf4ff,
    transparent: true,
    opacity: 0.45,
    shininess: 120,
    specular: 0xffffff,
  })

  const glintMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  })

  const corkMat = new THREE.MeshLambertMaterial({ color: 0xb9824f })

  const selectRingMat = new THREE.MeshBasicMaterial({
    color: 0x35d6a4,
    side: THREE.DoubleSide,
  })
  const focusRingMat = new THREE.MeshBasicMaterial({
    color: 0x67b7ff,
    side: THREE.DoubleSide,
  })
  const hintFromRingMat = new THREE.MeshBasicMaterial({
    color: 0xffd166,
    side: THREE.DoubleSide,
  })
  const hintToRingMat = new THREE.MeshBasicMaterial({
    color: 0x7ff5cf,
    side: THREE.DoubleSide,
  })

  const hitMat = new THREE.MeshBasicMaterial({ visible: false })

  const liquidTextures = {} as Record<PotionColor, THREE.CanvasTexture>
  const liquidMats = {} as Record<PotionColor, THREE.MeshLambertMaterial>
  const meniscusMats = {} as Record<PotionColor, THREE.MeshLambertMaterial>

  for (const color of POTION_COLORS) {
    const entry = POTION_PALETTE[color]
    const tex = drawPatternTexture(entry)
    liquidTextures[color] = tex
    liquidMats[color] = new THREE.MeshLambertMaterial({ map: tex })
    meniscusMats[color] = new THREE.MeshLambertMaterial({ color: entry.hex })
  }

  return {
    glassWallGeo,
    glassBaseGeo,
    glassRimGeo,
    glintGeo,
    liquidLayerGeo,
    meniscusGeo,
    corkGeo,
    ringGeo,
    hitGeo,
    glassMat,
    glassRimMat,
    glintMat,
    corkMat,
    selectRingMat,
    focusRingMat,
    hintFromRingMat,
    hintToRingMat,
    hitMat,
    liquidTextures,
    liquidMats,
    meniscusMats,
    dispose() {
      glassWallGeo.dispose()
      glassBaseGeo.dispose()
      glassRimGeo.dispose()
      glintGeo.dispose()
      liquidLayerGeo.dispose()
      meniscusGeo.dispose()
      corkGeo.dispose()
      ringGeo.dispose()
      hitGeo.dispose()
      glassMat.dispose()
      glassRimMat.dispose()
      glintMat.dispose()
      corkMat.dispose()
      selectRingMat.dispose()
      focusRingMat.dispose()
      hintFromRingMat.dispose()
      hintToRingMat.dispose()
      hitMat.dispose()
      for (const color of POTION_COLORS) {
        liquidTextures[color].dispose()
        liquidMats[color].dispose()
        meniscusMats[color].dispose()
      }
    },
  }
}

export interface FlaskRig {
  readonly index: number
  readonly group: THREE.Group
  readonly bodyGroup: THREE.Group
  readonly hitMesh: THREE.Mesh
  readonly selectRing: THREE.Mesh
  readonly focusRing: THREE.Mesh
  readonly hintFromRing: THREE.Mesh
  readonly hintToRing: THREE.Mesh
  readonly corkMesh: THREE.Mesh
  readonly layerMeshes: readonly THREE.Mesh[]
  readonly meniscusMesh: THREE.Mesh
}

export function createFlaskRig(index: number, assets: FlaskAssets): FlaskRig {
  const group = new THREE.Group()
  const bodyGroup = new THREE.Group()
  group.add(bodyGroup)

  const layerMeshes: THREE.Mesh[] = []
  for (let i = 0; i < FLASK_CAPACITY; i++) {
    const layer = new THREE.Mesh(
      assets.liquidLayerGeo,
      assets.liquidMats.crimson,
    )
    layer.position.y = LIQUID_BASE_Y + i * LAYER_HEIGHT
    layer.castShadow = true
    layer.visible = false
    bodyGroup.add(layer)
    layerMeshes.push(layer)
  }

  const meniscusMesh = new THREE.Mesh(
    assets.meniscusGeo,
    assets.meniscusMats.crimson,
  )
  meniscusMesh.visible = false
  bodyGroup.add(meniscusMesh)

  // Glass added after opaque liquids for clean transparent sorting.
  const glassBase = new THREE.Mesh(assets.glassBaseGeo, assets.glassMat)
  glassBase.renderOrder = 2
  bodyGroup.add(glassBase)

  const glassWall = new THREE.Mesh(assets.glassWallGeo, assets.glassMat)
  glassWall.renderOrder = 2
  bodyGroup.add(glassWall)

  const glassRim = new THREE.Mesh(assets.glassRimGeo, assets.glassRimMat)
  glassRim.position.y = FLASK_HEIGHT
  glassRim.renderOrder = 3
  bodyGroup.add(glassRim)

  const glint = new THREE.Mesh(assets.glintGeo, assets.glintMat)
  glint.position.set(-FLASK_RADIUS * 0.62, 0.14 + (FLASK_HEIGHT - 0.14) * 0.5, FLASK_RADIUS * 0.62)
  glint.rotation.y = -Math.PI / 4
  glint.renderOrder = 3
  bodyGroup.add(glint)

  const corkMesh = new THREE.Mesh(assets.corkGeo, assets.corkMat)
  corkMesh.position.y = FLASK_HEIGHT + 0.04
  corkMesh.castShadow = true
  corkMesh.visible = false
  bodyGroup.add(corkMesh)

  const selectRing = new THREE.Mesh(assets.ringGeo, assets.selectRingMat)
  selectRing.position.y = 0.02
  selectRing.visible = false
  group.add(selectRing)

  const focusRing = new THREE.Mesh(assets.ringGeo, assets.focusRingMat)
  focusRing.position.y = 0.015
  focusRing.scale.setScalar(1.12)
  focusRing.visible = false
  group.add(focusRing)

  const hintFromRing = new THREE.Mesh(assets.ringGeo, assets.hintFromRingMat)
  hintFromRing.position.y = 0.025
  hintFromRing.scale.setScalar(1.22)
  hintFromRing.visible = false
  group.add(hintFromRing)

  const hintToRing = new THREE.Mesh(assets.ringGeo, assets.hintToRingMat)
  hintToRing.position.y = 0.025
  hintToRing.scale.setScalar(1.22)
  hintToRing.visible = false
  group.add(hintToRing)

  const hitMesh = new THREE.Mesh(assets.hitGeo, assets.hitMat)
  hitMesh.userData.flaskIndex = index
  group.add(hitMesh)

  return {
    index,
    group,
    bodyGroup,
    hitMesh,
    selectRing,
    focusRing,
    hintFromRing,
    hintToRing,
    corkMesh,
    layerMeshes,
    meniscusMesh,
  }
}

/**
 * Updates a flask's liquid layers, optional partial top-layer fill scale
 * (0..1), meniscus height, and cork stopper visibility.
 */
export function syncFlaskRig(
  rig: FlaskRig,
  flask: Flask,
  assets: FlaskAssets,
  options: {
    readonly complete: boolean
    readonly topFillScale?: number
    readonly visibleCount?: number
  },
): void {
  const count = options.visibleCount ?? flask.length
  const topScale = options.topFillScale ?? 1

  let totalLiquidHeight = 0
  let topColor = flask[0]

  for (let i = 0; i < FLASK_CAPACITY; i++) {
    const mesh = rig.layerMeshes[i]
    if (i < count && i < flask.length) {
      const color = flask[i]
      topColor = color
      mesh.material = assets.liquidMats[color]
      const scale = i === count - 1 ? Math.max(0.01, topScale) : 1
      mesh.scale.set(1, scale, 1)
      mesh.visible = scale > 0.01
      totalLiquidHeight += LAYER_HEIGHT * scale
    } else {
      mesh.visible = false
      mesh.scale.set(1, 1, 1)
    }
  }

  if (count > 0 && topColor && totalLiquidHeight > 0.02) {
    rig.meniscusMesh.material = assets.meniscusMats[topColor]
    rig.meniscusMesh.position.y = LIQUID_BASE_Y + totalLiquidHeight + 0.002
    rig.meniscusMesh.visible = true
  } else {
    rig.meniscusMesh.visible = false
  }

  rig.corkMesh.visible = options.complete
}

/** Smoothly interpolates `streamMesh` between two world-space endpoints. */
export function updatePourStream(
  stream: THREE.Mesh,
  from: THREE.Vector3,
  to: THREE.Vector3,
  color: PotionColor,
  assets: FlaskAssets,
): void {
  stream.material = assets.meniscusMats[color]
  const delta = new THREE.Vector3().subVectors(to, from)
  const len = Math.max(0.05, delta.length())
  stream.position.copy(from).addScaledVector(delta, 0.5)
  stream.scale.set(1, len, 1)
  stream.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    delta.normalize(),
  )
  stream.visible = true
}
