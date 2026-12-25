/**
 * Procedural 3D glass flasks, colorblind-accessible liquid layer textures,
 * cork stoppers, selection/focus rings, and pour stream for Potion Sort (#190).
 *
 * Zero external assets and zero Three.js lights (all lighting lives in game.ts).
 */
import * as THREE from 'three'
import { FLASK_HEIGHT, FLASK_RADIUS, FLASK_RIM_RADIUS } from './framing'
import { POTION_PALETTE, type PaletteEntry } from './palette'
import { FLASK_CAPACITY, POTION_COLORS, type Flask, type PotionColor } from './puzzle'
import { LAYER_HEIGHT, LIQUID_BASE_Y, LIQUID_INNER_RADIUS, SLOSH_RAMP } from './slosh'

export { POTION_PALETTE, LAYER_HEIGHT, LIQUID_BASE_Y, LIQUID_INNER_RADIUS }

/**
 * The uniforms one liquid material carries. `slope` is the rig's, shared by
 * its five materials; the other two say where this mesh sits in the flask.
 */
interface LiquidUniforms {
  readonly slope: { value: THREE.Vector2 }
  readonly layerY: { value: number }
  readonly scaleY: { value: number }
}

/**
 * A liquid layer or surface whose vertices lean with the rig's slosh
 * (`slosh.ts`). Every boundary is moved by the same plane, so the layers stay
 * parallel and keep their colours apart; the floor stays flat through
 * `leanWeight`, which this repeats.
 *
 * Each rig has its own materials so each flask has its own slope. They share
 * one program: the cache key is fixed, and only the uniforms differ.
 */
function createLiquidMaterial(
  params: THREE.MeshLambertMaterialParameters,
  slope: { value: THREE.Vector2 },
): { material: THREE.MeshLambertMaterial; uniforms: LiquidUniforms } {
  const material = new THREE.MeshLambertMaterial(params)
  const uniforms: LiquidUniforms = {
    slope,
    layerY: { value: 0 },
    scaleY: { value: 1 },
  }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSlope = uniforms.slope
    shader.uniforms.uLayerY = uniforms.layerY
    shader.uniforms.uScaleY = uniforms.scaleY
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec2 uSlope;
uniform float uLayerY;
uniform float uScaleY;
float psLean(float y) {
  return clamp((uLayerY + y * uScaleY - ${LIQUID_BASE_Y.toFixed(5)}) / ${SLOSH_RAMP.toFixed(5)}, 0.0, 1.0);
}`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `vec3 objectNormal = vec3( normal );
if ( objectNormal.y > 0.5 ) {
  float psW = psLean( position.y ) / uScaleY;
  objectNormal = normalize( vec3( -uSlope.x * psW, 1.0, -uSlope.y * psW ) );
}
#ifdef USE_TANGENT
  vec3 objectTangent = vec3( tangent.xyz );
#endif`,
      )
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = vec3( position );
transformed.y += ( uSlope.x * position.x + uSlope.y * position.z ) * psLean( position.y ) / uScaleY;`,
      )
  }
  material.customProgramCacheKey = () => 'potion-liquid'
  return { material, uniforms }
}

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
      case 'chevron':
        // A tight row of sharp upward points: dense and angular where the
        // emerald's waves are two gentle curves.
        ctx.lineWidth = 5
        ctx.lineJoin = 'miter'
        ctx.beginPath()
        for (let x = 0; x <= size; x += 8) {
          const y = x % 16 === 0 ? 42 : 22
          if (x === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.stroke()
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
  readonly glassHitGeo: THREE.CylinderGeometry
  /** The glass's inner faces, then its outer ones: the order they are drawn. */
  readonly glassMats: readonly THREE.MeshPhongMaterial[]
  readonly glassRimMat: THREE.MeshPhongMaterial
  readonly glintMat: THREE.MeshBasicMaterial
  readonly corkMat: THREE.MeshLambertMaterial
  readonly selectRingMat: THREE.MeshBasicMaterial
  readonly focusRingMat: THREE.MeshBasicMaterial
  readonly hintFromRingMat: THREE.MeshBasicMaterial
  readonly hintToRingMat: THREE.MeshBasicMaterial
  readonly hitMat: THREE.MeshBasicMaterial
  readonly liquidTextures: Record<PotionColor, THREE.CanvasTexture>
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

  // The glass itself, rim to base. A tap is matched against this first, so a
  // back-row flask showing beside a front one is not taken by the front
  // one's wider `hitGeo` (#199). `hitGeo` still catches a near miss.
  const glassHitGeo = new THREE.CylinderGeometry(
    FLASK_RIM_RADIUS,
    FLASK_RIM_RADIUS,
    FLASK_HEIGHT,
    16,
  )
  glassHitGeo.translate(0, FLASK_HEIGHT / 2, 0)

  // Two one-sided materials, not one `DoubleSide`. three draws a transparent
  // double-sided material as these same two passes, but marks it changed
  // before each, so it worked out every flask's program and uniforms afresh
  // twice a part, every frame. `forceSinglePass` would stop that and lose the
  // order, inner faces first. `flasks_test.ts` holds this.
  const glassMats = [THREE.BackSide, THREE.FrontSide].map(
    (side) =>
      new THREE.MeshPhongMaterial({
        color: 0xdceeff,
        transparent: true,
        opacity: 0.22,
        shininess: 110,
        specular: 0xffffff,
        depthWrite: false,
        side,
      }),
  )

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
  const meniscusMats = {} as Record<PotionColor, THREE.MeshLambertMaterial>

  for (const color of POTION_COLORS) {
    const entry = POTION_PALETTE[color]
    const tex = drawPatternTexture(entry)
    liquidTextures[color] = tex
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
    glassHitGeo,
    glassMats,
    glassRimMat,
    glintMat,
    corkMat,
    selectRingMat,
    focusRingMat,
    hintFromRingMat,
    hintToRingMat,
    hitMat,
    liquidTextures,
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
      glassHitGeo.dispose()
      for (const mat of glassMats) mat.dispose()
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
  /** The glass's own outline, matched before `hitMesh`'s wider one. */
  readonly glassHitMesh: THREE.Mesh
  readonly selectRing: THREE.Mesh
  readonly focusRing: THREE.Mesh
  readonly hintFromRing: THREE.Mesh
  readonly hintToRing: THREE.Mesh
  readonly corkMesh: THREE.Mesh
  readonly layerMeshes: readonly THREE.Mesh[]
  readonly meniscusMesh: THREE.Mesh
  /** The liquid's lean, rise over run in the flask's frame (`slosh.ts`). */
  readonly slope: THREE.Vector2
  /** This rig's own liquid materials, one per layer and the surface's. */
  readonly layerLiquids: readonly LiquidSlot[]
  readonly meniscusLiquid: LiquidSlot
}

interface LiquidSlot {
  readonly material: THREE.MeshLambertMaterial
  readonly uniforms: LiquidUniforms
  color: PotionColor | null
}

export function createFlaskRig(index: number, assets: FlaskAssets): FlaskRig {
  const group = new THREE.Group()
  const bodyGroup = new THREE.Group()
  group.add(bodyGroup)

  const slope = new THREE.Vector2()
  const slopeUniform = { value: slope }
  const layerMeshes: THREE.Mesh[] = []
  const layerLiquids: LiquidSlot[] = []
  for (let i = 0; i < FLASK_CAPACITY; i++) {
    const liquid = createLiquidMaterial({ map: assets.liquidTextures.crimson }, slopeUniform)
    layerLiquids.push({ ...liquid, color: null })
    const layer = new THREE.Mesh(assets.liquidLayerGeo, liquid.material)
    layer.position.y = LIQUID_BASE_Y + i * LAYER_HEIGHT
    liquid.uniforms.layerY.value = layer.position.y
    layer.castShadow = true
    layer.visible = false
    bodyGroup.add(layer)
    layerMeshes.push(layer)
  }

  const meniscus = createLiquidMaterial(
    { color: POTION_PALETTE.crimson.hex },
    slopeUniform,
  )
  const meniscusLiquid: LiquidSlot = { ...meniscus, color: null }
  const meniscusMesh = new THREE.Mesh(assets.meniscusGeo, meniscus.material)
  meniscusMesh.visible = false
  bodyGroup.add(meniscusMesh)

  // Glass added after opaque liquids for clean transparent sorting. The two
  // meshes of a part stand at one depth, where three draws the older first.
  for (const geometry of [assets.glassBaseGeo, assets.glassWallGeo]) {
    for (const material of assets.glassMats) {
      const glass = new THREE.Mesh(geometry, material)
      glass.renderOrder = 2
      bodyGroup.add(glass)
    }
  }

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

  const glassHitMesh = new THREE.Mesh(assets.glassHitGeo, assets.hitMat)
  glassHitMesh.userData.flaskIndex = index
  group.add(glassHitMesh)

  return {
    index,
    group,
    bodyGroup,
    hitMesh,
    glassHitMesh,
    selectRing,
    focusRing,
    hintFromRing,
    hintToRing,
    corkMesh,
    layerMeshes,
    meniscusMesh,
    slope,
    layerLiquids,
    meniscusLiquid,
  }
}

/** Gives back the rig's own materials; the geometry is the assets'. */
export function disposeFlaskRig(rig: FlaskRig): void {
  for (const slot of rig.layerLiquids) slot.material.dispose()
  rig.meniscusLiquid.material.dispose()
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
      const slot = rig.layerLiquids[i]
      if (slot.color !== color) {
        slot.color = color
        slot.material.map = assets.liquidTextures[color]
      }
      const scale = i === count - 1 ? Math.max(0.01, topScale) : 1
      mesh.scale.set(1, scale, 1)
      slot.uniforms.scaleY.value = scale
      mesh.visible = scale > 0.01
      totalLiquidHeight += LAYER_HEIGHT * scale
    } else {
      mesh.visible = false
      mesh.scale.set(1, 1, 1)
      rig.layerLiquids[i].uniforms.scaleY.value = 1
    }
  }

  if (count > 0 && topColor && totalLiquidHeight > 0.02) {
    const surface = rig.meniscusLiquid
    if (surface.color !== topColor) {
      surface.color = topColor
      surface.material.color.setHex(POTION_PALETTE[topColor].hex)
    }
    rig.meniscusMesh.position.y = LIQUID_BASE_Y + totalLiquidHeight + 0.002
    surface.uniforms.layerY.value = rig.meniscusMesh.position.y
    rig.meniscusMesh.scale.setScalar(1)
    rig.meniscusMesh.visible = true
  } else {
    rig.meniscusMesh.visible = false
  }

  rig.corkMesh.visible = options.complete
}

export interface PourEffectsRig {
  readonly group: THREE.Group
  updateStream(opts: {
    readonly from: THREE.Vector3
    readonly to: THREE.Vector3
    readonly color: PotionColor
    readonly headT: number
    readonly tailT: number
    readonly flowScale: number
    readonly time: number
    readonly dt: number
  }): void
  tickIdle(dt: number): void
  reset(): void
  dispose(): void
}

interface SplashDroplet {
  readonly mesh: THREE.Mesh
  active: boolean
  vx: number
  vy: number
  vz: number
  life: number
  maxLife: number
  centerX: number
  centerZ: number
  floorY: number
}

const STREAM_SEGMENTS = 14
const STREAM_RADIAL = 10
const DROPLET_COUNT = 10
const GRAVITY = -9.5

/**
 * Reusable zero-allocation ballistic liquid stream, impact ripple ring, and
 * confined splash-droplet pool for pour animations.
 */
export function createPourEffects(assets: FlaskAssets): PourEffectsRig {
  const group = new THREE.Group()

  const vertCount = (STREAM_SEGMENTS + 1) * STREAM_RADIAL
  const positions = new Float32Array(vertCount * 3)
  const indices: number[] = []
  for (let i = 0; i < STREAM_SEGMENTS; i++) {
    for (let j = 0; j < STREAM_RADIAL; j++) {
      const nextJ = (j + 1) % STREAM_RADIAL
      const a = i * STREAM_RADIAL + j
      const b = i * STREAM_RADIAL + nextJ
      const c = (i + 1) * STREAM_RADIAL + j
      const d = (i + 1) * STREAM_RADIAL + nextJ
      indices.push(a, c, b, b, c, d)
    }
  }

  const streamGeo = new THREE.BufferGeometry()
  const posAttr = new THREE.BufferAttribute(positions, 3)
  posAttr.setUsage(THREE.DynamicDrawUsage)
  streamGeo.setAttribute('position', posAttr)
  streamGeo.setIndex(indices)

  const streamMesh = new THREE.Mesh(streamGeo, assets.meniscusMats.crimson)
  streamMesh.castShadow = true
  streamMesh.visible = false
  streamMesh.frustumCulled = false
  group.add(streamMesh)

  const rippleGeo = new THREE.RingGeometry(0.08, 0.24, 24)
  rippleGeo.rotateX(-Math.PI / 2)
  // One-sided: the ring lies flat and faces up, and the camera is above it.
  const rippleMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  })
  const rippleMesh = new THREE.Mesh(rippleGeo, rippleMat)
  rippleMesh.visible = false
  group.add(rippleMesh)

  const dropGeo = new THREE.SphereGeometry(0.036, 8, 6)
  const droplets: SplashDroplet[] = []
  for (let i = 0; i < DROPLET_COUNT; i++) {
    const mesh = new THREE.Mesh(dropGeo, assets.meniscusMats.crimson)
    mesh.visible = false
    group.add(mesh)
    droplets.push({
      mesh,
      active: false,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 0.35,
      centerX: 0,
      centerZ: 0,
      floorY: 0,
    })
  }

  const ringPoints: THREE.Vector3[] = Array.from(
    { length: STREAM_SEGMENTS + 1 },
    () => new THREE.Vector3(),
  )
  const tangent = new THREE.Vector3()
  const normal = new THREE.Vector3()
  const binormal = new THREE.Vector3()
  const fallbackRef = new THREE.Vector3()
  const tintWhite = new THREE.Color(0xffffff)
  const maxSplashRadius = FLASK_RADIUS * 0.68
  let spawnTimer = 0
  let dropletSeed = 1

  function nextRand(): number {
    dropletSeed = (dropletSeed * 1664525 + 1013904223) >>> 0
    return dropletSeed / 4294967296
  }

  function stepDroplets(dt: number): void {
    const clampedDt = Math.min(0.05, Math.max(0, dt))
    if (clampedDt <= 0) return
    for (const d of droplets) {
      if (!d.active) continue
      d.life += clampedDt
      d.vy += GRAVITY * clampedDt
      const p = d.mesh.position
      p.x += d.vx * clampedDt
      p.y += d.vy * clampedDt
      p.z += d.vz * clampedDt

      const dx = p.x - d.centerX
      const dz = p.z - d.centerZ
      const distSq = dx * dx + dz * dz
      if (distSq > maxSplashRadius * maxSplashRadius) {
        const dist = Math.sqrt(distSq)
        p.x = d.centerX + (dx / dist) * maxSplashRadius
        p.z = d.centerZ + (dz / dist) * maxSplashRadius
        d.vx *= -0.35
        d.vz *= -0.35
      }

      if (d.life >= d.maxLife || p.y < d.floorY) {
        d.active = false
        d.mesh.visible = false
      }
    }
  }

  function spawnDroplet(to: THREE.Vector3, color: PotionColor): void {
    const slot = droplets.find((d) => !d.active)
    if (!slot) return
    const angle = nextRand() * Math.PI * 2
    const radialSpeed = 0.45 + nextRand() * 0.5
    slot.active = true
    slot.life = 0
    slot.maxLife = 0.24 + nextRand() * 0.14
    slot.centerX = to.x
    slot.centerZ = to.z
    slot.floorY = to.y - 0.02
    slot.vx = Math.cos(angle) * radialSpeed
    slot.vy = 1.65 + nextRand() * 1.1
    slot.vz = Math.sin(angle) * radialSpeed
    slot.mesh.material = assets.meniscusMats[color]
    slot.mesh.position.set(
      to.x + Math.cos(angle) * 0.04,
      to.y + 0.02,
      to.z + Math.sin(angle) * 0.04,
    )
    const s = 0.75 + nextRand() * 0.45
    slot.mesh.scale.setScalar(s)
    slot.mesh.visible = true
  }

  return {
    group,
    updateStream({ from, to, color, headT, tailT, flowScale, time, dt }) {
      const clampedTail = Math.max(0, Math.min(1, tailT))
      const clampedHead = Math.max(0, Math.min(1, headT))

      if (clampedHead <= clampedTail + 0.015 || flowScale <= 0.02) {
        streamMesh.visible = false
        rippleMesh.visible = false
        stepDroplets(dt)
        return
      }

      for (let i = 0; i <= STREAM_SEGMENTS; i++) {
        const u = clampedTail + (clampedHead - clampedTail) * (i / STREAM_SEGMENTS)
        const hx = 1 - Math.pow(1 - u, 1.65)
        const hy = Math.pow(u, 1.85)
        ringPoints[i].set(
          from.x + (to.x - from.x) * hx,
          from.y + (to.y - from.y) * hy,
          from.z + (to.z - from.z) * hx,
        )
      }

      for (let i = 0; i <= STREAM_SEGMENTS; i++) {
        const prev = ringPoints[Math.max(0, i - 1)]
        const next = ringPoints[Math.min(STREAM_SEGMENTS, i + 1)]
        tangent.subVectors(next, prev)
        if (tangent.lengthSq() < 1e-8) {
          tangent.set(0, -1, 0)
        } else {
          tangent.normalize()
        }

        if (i === 0) {
          fallbackRef.set(
            Math.abs(tangent.y) < 0.94 ? 0 : 1,
            Math.abs(tangent.y) < 0.94 ? 1 : 0,
            0,
          )
          normal.crossVectors(fallbackRef, tangent).normalize()
        } else {
          // Parallel transport along the curve prevents sudden frame twists.
          normal.addScaledVector(tangent, -normal.dot(tangent))
          if (normal.lengthSq() < 1e-8) {
            fallbackRef.set(
              Math.abs(tangent.y) < 0.94 ? 0 : 1,
              Math.abs(tangent.y) < 0.94 ? 1 : 0,
              0,
            )
            normal.crossVectors(fallbackRef, tangent)
          }
          normal.normalize()
        }
        binormal.crossVectors(tangent, normal).normalize()

        const u = clampedTail + (clampedHead - clampedTail) * (i / STREAM_SEGMENTS)
        let r = (0.068 - 0.024 * u) * flowScale
        r *= 1 + 0.08 * Math.sin(u * 14 - time * 28)
        if (i === 0 && clampedTail > 0.02) r *= 0.65
        if (i === STREAM_SEGMENTS && clampedHead < 0.98) r *= 0.65

        const center = ringPoints[i]
        for (let j = 0; j < STREAM_RADIAL; j++) {
          const angle = (j / STREAM_RADIAL) * Math.PI * 2
          const ca = Math.cos(angle)
          const sa = Math.sin(angle)
          const idx = (i * STREAM_RADIAL + j) * 3
          positions[idx] = center.x + (normal.x * ca + binormal.x * sa) * r
          positions[idx + 1] = center.y + (normal.y * ca + binormal.y * sa) * r
          positions[idx + 2] = center.z + (normal.z * ca + binormal.z * sa) * r
        }
      }

      posAttr.needsUpdate = true
      streamGeo.computeVertexNormals()
      streamMesh.material = assets.meniscusMats[color]
      streamMesh.visible = true

      if (clampedHead >= 0.92 && clampedTail < 0.95) {
        const phase = (time * 3.8) % 1
        rippleMesh.position.set(to.x, to.y + 0.018, to.z)
        rippleMesh.scale.setScalar(0.55 + phase * 0.9)
        rippleMat.color
          .setHex(POTION_PALETTE[color].hex)
          .lerp(tintWhite, 0.45)
        rippleMat.opacity = (1 - phase) * 0.65
        rippleMesh.visible = true

        spawnTimer += dt
        if (spawnTimer >= 0.026) {
          spawnTimer %= 0.026
          spawnDroplet(to, color)
        }
      } else {
        rippleMesh.visible = false
      }

      stepDroplets(dt)
    },
    tickIdle(dt) {
      streamMesh.visible = false
      rippleMesh.visible = false
      stepDroplets(dt)
    },
    reset() {
      streamMesh.visible = false
      rippleMesh.visible = false
      spawnTimer = 0
      for (const d of droplets) {
        d.active = false
        d.mesh.visible = false
      }
    },
    dispose() {
      streamGeo.dispose()
      rippleGeo.dispose()
      rippleMat.dispose()
      dropGeo.dispose()
    },
  }
}
