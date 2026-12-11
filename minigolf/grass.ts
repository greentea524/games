// Procedural turf textures, materials, and world-space UV mapping for Minigolf.
//
// Everything is generated onto offscreen canvases at startup so the game keeps
// its zero-asset footprint while replacing the flat green slabs with mowed
// putting-green turf: alternating lawnmower stripes, directional grass-blade
// grain, organic colour mottling, a matching bump map, and a subtle sheen
// difference between stripes.
import * as THREE from 'three'
import type { Box, Ground } from './holes'
import type { Terrain, TurfColours } from './terrain'

/** Size of one full texture tile in world units (two mower stripes wide). */
const TILE_SIZE = 2.4
/** Resolution of the procedural turf textures, in pixels. */
const TEX_SIZE = 512

/** Deterministic PRNG (Mulberry32) so turf looks identical across runs. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Smooth periodic value noise on a [0, period) grid for seamless mottling. */
function makePeriodicNoise(period: number, seed: number): (u: number, v: number) => number {
  const rand = mulberry32(seed)
  const grid = new Float32Array(period * period)
  for (let i = 0; i < grid.length; i++) grid[i] = rand()

  const fade = (t: number) => t * t * (3 - 2 * t)
  const sample = (x: number, y: number) => {
    const gx = ((x % period) + period) % period
    const gy = ((y % period) + period) % period
    return grid[gy * period + gx]
  }

  return (u: number, v: number) => {
    const fx = u * period
    const fy = v * period
    const x0 = Math.floor(fx)
    const y0 = Math.floor(fy)
    const tx = fade(fx - x0)
    const ty = fade(fy - y0)
    const n00 = sample(x0, y0)
    const n10 = sample(x0 + 1, y0)
    const n01 = sample(x0, y0 + 1)
    const n11 = sample(x0 + 1, y0 + 1)
    const nx0 = n00 + (n10 - n00) * tx
    const nx1 = n01 + (n11 - n01) * tx
    return nx0 + (nx1 - nx0) * ty
  }
}

/** Draws a stroke wrapped across all 9 toroidal offsets so edges tile cleanly. */
function drawWrappedBlade(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dx: number,
  dy: number,
  size: number,
) {
  for (let ox = -size; ox <= size; ox += size) {
    for (let oy = -size; oy <= size; oy += size) {
      const sx = x + ox
      const sy = y + oy
      if (sx < -12 || sx > size + 12 || sy < -12 || sy > size + 12) continue
      ctx.beginPath()
      ctx.moveTo(sx, sy)
      ctx.lineTo(sx + dx, sy + dy)
      ctx.stroke()
    }
  }
}

interface TurfTextureSet {
  color: THREE.CanvasTexture
  bump: THREE.CanvasTexture
  roughness: THREE.CanvasTexture
}

interface TurfPalette {
  /** Base RGB for the lighter mowed stripe. */
  light: readonly [number, number, number]
  /** Base RGB for the darker mowed stripe. */
  dark: readonly [number, number, number]
  /** Stripe orientation: 'x' runs lengthwise along Z; 'z' runs across the slope. */
  stripeAxis: 'x' | 'z'
  seed: number
  /** The blade strokes' colours (#197): the Parkland's, unless a course says. */
  blades: TurfColours['blades']
}

function buildTurfTextures(palette: TurfPalette, maxAnisotropy: number): TurfTextureSet {
  const size = TEX_SIZE
  const colorCanvas = document.createElement('canvas')
  colorCanvas.width = size
  colorCanvas.height = size
  const colorCtx = colorCanvas.getContext('2d')!

  const bumpCanvas = document.createElement('canvas')
  bumpCanvas.width = size
  bumpCanvas.height = size
  const bumpCtx = bumpCanvas.getContext('2d')!

  const roughCanvas = document.createElement('canvas')
  roughCanvas.width = size
  roughCanvas.height = size
  const roughCtx = roughCanvas.getContext('2d')!

  const colorImg = colorCtx.createImageData(size, size)
  const bumpImg = bumpCtx.createImageData(size, size)
  const roughImg = roughCtx.createImageData(size, size)

  const macroNoise = makePeriodicNoise(4, palette.seed + 11)
  const midNoise = makePeriodicNoise(12, palette.seed + 29)
  const microNoise = makePeriodicNoise(48, palette.seed + 53)
  const grainRand = mulberry32(palette.seed + 97)

  const [lr, lg, lb] = palette.light
  const [dr, dg, db] = palette.dark

  for (let y = 0; y < size; y++) {
    const v = y / size
    for (let x = 0; x < size; x++) {
      const u = x / size
      const idx = (y * size + x) * 4

      // Soft mower-roller stripe transition (2 stripes per tile).
      const stripeCoord = palette.stripeAxis === 'x' ? u : v
      const wave = Math.sin(stripeCoord * Math.PI * 2)
      // Gently sharpen the sine wave so stripes have broad flat bands with a
      // soft feathered transition at the roller edge.
      const stripeT = 0.5 + 0.5 * Math.tanh(wave * 3.8)

      // Multi-octave organic lawn mottling so large fairways feel alive.
      const mottle =
        (macroNoise(u, v) - 0.5) * 0.65 +
        (midNoise(u, v) - 0.5) * 0.35 +
        (microNoise(u, v) - 0.5) * 0.2
      const grain = (grainRand() - 0.5) * 14

      // Slight warm-sunlit shift on lighter patches, cooler-deep shift on darker.
      const baseR = dr + (lr - dr) * stripeT + mottle * 18 + grain * 0.7
      const baseG = dg + (lg - dg) * stripeT + mottle * 24 + grain
      const baseB = db + (lb - db) * stripeT + mottle * 10 + grain * 0.5

      colorImg.data[idx] = Math.max(0, Math.min(255, Math.round(baseR)))
      colorImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(baseG)))
      colorImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(baseB)))
      colorImg.data[idx + 3] = 255

      // Bump height: soft turf unevenness + fine micro-speckle.
      const height = 128 + mottle * 34 + grain * 1.9
      const hByte = Math.max(0, Math.min(255, Math.round(height)))
      bumpImg.data[idx] = hByte
      bumpImg.data[idx + 1] = hByte
      bumpImg.data[idx + 2] = hByte
      bumpImg.data[idx + 3] = 255

      // Roughness: blades bent toward the light (light stripe) catch a subtle
      // velvety sheen; blades bent away (dark stripe) read slightly more matte.
      const rough = 236 - stripeT * 24 - mottle * 14 + grain * 0.6
      const rByte = Math.max(185, Math.min(250, Math.round(rough)))
      roughImg.data[idx] = rByte
      roughImg.data[idx + 1] = rByte
      roughImg.data[idx + 2] = rByte
      roughImg.data[idx + 3] = 255
    }
  }

  colorCtx.putImageData(colorImg, 0, 0)
  bumpCtx.putImageData(bumpImg, 0, 0)
  roughCtx.putImageData(roughImg, 0, 0)

  // Overlay fine directional grass blades so the surface reads as lush cropped
  // turf up close and soft felt-like grass at distance.
  const bladeRand = mulberry32(palette.seed + 211)
  const bladeCount = 11000
  colorCtx.lineCap = 'round'
  bumpCtx.lineCap = 'round'

  for (let i = 0; i < bladeCount; i++) {
    const x = bladeRand() * size
    const y = bladeRand() * size
    const u = x / size
    const v = y / size

    const stripeCoord = palette.stripeAxis === 'x' ? u : v
    const inLightStripe = Math.sin(stripeCoord * Math.PI * 2) >= 0

    // Blades in alternating stripes lean in opposite directions, mimicking a
    // reel mower's roller pass.
    const baseAngle =
      palette.stripeAxis === 'x'
        ? inLightStripe
          ? -Math.PI * 0.42
          : Math.PI * 0.58
        : inLightStripe
          ? -Math.PI * 0.08
          : Math.PI * 0.92
    const angle = baseAngle + (bladeRand() - 0.5) * 0.85
    const len = 2.2 + bladeRand() * 3.8
    const dx = Math.cos(angle) * len
    const dy = Math.sin(angle) * len

    const tone = bladeRand()
    let stroke: string
    let bumpShade: number
    const blades = palette.blades
    if (tone < 0.34) {
      // Deep turf crevice / shadow blade.
      stroke = blades.shadow
      bumpShade = 84
    } else if (tone < 0.78) {
      // Mid-green healthy blade.
      stroke = inLightStripe ? blades.mid[0] : blades.mid[1]
      bumpShade = 152
    } else {
      // Sunlit warm yellow-green blade tip.
      stroke = inLightStripe ? blades.tip[0] : blades.tip[1]
      bumpShade = 212
    }

    const width = 0.8 + bladeRand() * 0.65
    colorCtx.strokeStyle = stroke
    colorCtx.lineWidth = width
    drawWrappedBlade(colorCtx, x, y, dx, dy, size)

    bumpCtx.strokeStyle = `rgba(${bumpShade}, ${bumpShade}, ${bumpShade}, 0.30)`
    bumpCtx.lineWidth = width
    drawWrappedBlade(bumpCtx, x, y, dx, dy, size)
  }

  const setup = (canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas)
    tex.wrapS = THREE.RepeatWrapping
    tex.wrapT = THREE.RepeatWrapping
    tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy))
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace
    tex.needsUpdate = true
    return tex
  }

  return {
    color: setup(colorCanvas, true),
    bump: setup(bumpCanvas, false),
    roughness: setup(roughCanvas, false),
  }
}

/**
 * Side-face texture for green slabs: a crisp turf lip along the top edge that
 * transitions into darker cut-turf / mossy earth below, so raised greens and
 * steps read as solid tiers rather than uniform blocks.
 */
function buildSideTexture(maxAnisotropy: number, stops: TurfColours['side']): THREE.CanvasTexture {
  const w = 256
  const h = 128
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!

  const grad = ctx.createLinearGradient(0, 0, 0, h)
  grad.addColorStop(0.0, stops[0])
  grad.addColorStop(0.16, stops[1])
  grad.addColorStop(0.35, stops[2])
  grad.addColorStop(1.0, stops[3])
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)

  const rand = mulberry32(409)
  // Subtle organic grain on the cut edge.
  for (let i = 0; i < 1600; i++) {
    const x = rand() * w
    const y = rand() * h
    const isTop = y < h * 0.24
    ctx.fillStyle = isTop
      ? rand() < 0.5
        ? 'rgba(76, 172, 96, 0.22)'
        : 'rgba(18, 64, 34, 0.25)'
      : rand() < 0.5
        ? 'rgba(42, 92, 58, 0.18)'
        : 'rgba(10, 32, 20, 0.24)'
    ctx.fillRect(x, y, 1 + rand() * 2, 2 + rand() * 4)
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy))
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

export interface CourseMaterials {
  /** Multi-material array for flat green BoxGeometry (sides + mowed top). */
  flat: THREE.Material[]
  /** Multi-material array for sloped ramp BoxGeometry (sides + cross-mowed top). */
  slope: THREE.Material[]
  /** Trimmed turf collar material around the cup. */
  cupCollar: THREE.MeshStandardMaterial
  /** Multi-material arrays for the course's other grounds, flat only (#197). */
  grounds: Partial<Record<Exclude<Ground, 'turf'>, THREE.Material[]>>
}

export interface GrassMaterials {
  /**
   * A course's materials, painted the first time it is played and kept
   * (#197). Potion Sort found the cost of the other way: repainting on every
   * change stalled a frame long enough for a check to hear nothing.
   */
  forCourse(terrain: Terrain): CourseMaterials
  dispose(): void
}

export function createGrassMaterials(renderer: THREE.WebGLRenderer): GrassMaterials {
  const maxAniso = renderer.capabilities.getMaxAnisotropy()
  const painted = new Map<Terrain, CourseMaterials>()
  const owned: { dispose(): void }[] = []

  function paint(terrain: Terrain): CourseMaterials {
    const turf = terrain.turf
    // The Parkland's seeds are the ones it shipped with, so its turf is the
    // same picture it always was.
    const flatSet = buildTurfTextures(
      { light: turf.light, dark: turf.dark, stripeAxis: 'x', seed: 101, blades: turf.blades },
      maxAniso,
    )
    // Ramps keep a slightly deeper, cooler green tone and cross-slope mower
    // stripes so every climb or drop reads immediately before the ball moves.
    const slopeSet = buildTurfTextures(
      { light: turf.slopeLight, dark: turf.slopeDark, stripeAxis: 'z', seed: 307, blades: turf.blades },
      maxAniso,
    )
    const sideTex = buildSideTexture(maxAniso, turf.side)

    const flatTop = new THREE.MeshStandardMaterial({
      map: flatSet.color,
      bumpMap: flatSet.bump,
      bumpScale: 0.032,
      roughnessMap: flatSet.roughness,
      roughness: 1.0,
      metalness: 0.0,
    })
    const slopeTop = new THREE.MeshStandardMaterial({
      map: slopeSet.color,
      bumpMap: slopeSet.bump,
      bumpScale: 0.032,
      roughnessMap: slopeSet.roughness,
      roughness: 1.0,
      metalness: 0.0,
    })
    const sideMat = new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.94, metalness: 0.0 })
    const bottomMat = new THREE.MeshLambertMaterial({ color: turf.bottom })
    const cupCollar = new THREE.MeshStandardMaterial({ color: turf.collar, roughness: 0.9, metalness: 0.0 })
    owned.push(
      flatSet.color, flatSet.bump, flatSet.roughness,
      slopeSet.color, slopeSet.bump, slopeSet.roughness,
      sideTex, flatTop, slopeTop, sideMat, bottomMat, cupCollar,
    )

    // The other grounds: a top painted for each, on the same sides. A drift
    // or a sheet of ice is laid on the course like the turf, not a different
    // kind of block.
    const grounds: CourseMaterials['grounds'] = {}
    for (const [ground, colour] of Object.entries(terrain.grounds) as [Exclude<Ground, 'turf'>, number][]) {
      const tex = buildGroundTexture(ground, colour, maxAniso)
      const top =
        ground === 'ice'
          ? // Glossy: it is the shine, as much as the colour, that says ice.
            new THREE.MeshStandardMaterial({ map: tex.color, bumpMap: tex.bump, bumpScale: 0.01, roughness: 0.18, metalness: 0.05 })
          : new THREE.MeshStandardMaterial({ map: tex.color, bumpMap: tex.bump, bumpScale: 0.05, roughness: 0.96, metalness: 0 })
      owned.push(tex.color, tex.bump, top)
      grounds[ground] = [sideMat, sideMat, top, bottomMat, sideMat, sideMat]
    }

    // BoxGeometry face group order: +X, -X, +Y (top), -Y (bottom), +Z, -Z.
    return {
      flat: [sideMat, sideMat, flatTop, bottomMat, sideMat, sideMat],
      slope: [sideMat, sideMat, slopeTop, bottomMat, sideMat, sideMat],
      cupCollar,
      grounds,
    }
  }

  return {
    forCourse(terrain) {
      let m = painted.get(terrain)
      if (!m) {
        m = paint(terrain)
        painted.set(terrain, m)
      }
      return m
    },
    dispose() {
      for (const o of owned) o.dispose()
      painted.clear()
    },
  }
}

/**
 * The top of a green of ice, snow or sand (#197), tiling at the turf's scale
 * so slabs of one ground meet without a seam. Greyscale detail over the
 * ground's colour, and a bump map from the same strokes.
 *
 * - Ice: long pale streaks where skates have been, and a few hairline cracks.
 * - Snow: soft drifts of light and shadow, and specks that catch the sun.
 * - Sand: wind ripples, wavy and roughly parallel, with grains between.
 */
function buildGroundTexture(
  ground: Exclude<Ground, 'turf'>,
  colour: number,
  maxAnisotropy: number,
): { color: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 256
  const make = () => {
    const c = document.createElement('canvas')
    c.width = size
    c.height = size
    return c
  }
  const colorCanvas = make()
  const bumpCanvas = make()
  const cc = colorCanvas.getContext('2d')!
  const bc = bumpCanvas.getContext('2d')!
  const rand = mulberry32(ground === 'ice' ? 601 : ground === 'snow' ? 613 : 631)
  const noise = makePeriodicNoise(6, ground.length * 97)
  const r = (colour >> 16) & 255
  const g = (colour >> 8) & 255
  const b = colour & 255

  // Base: the colour, mottled a little, and a grey bump to match.
  const img = cc.createImageData(size, size)
  const bimg = bc.createImageData(size, size)
  const amp = ground === 'ice' ? 22 : ground === 'snow' ? 10 : 16
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = noise(x / size, y / size) - 0.5
      const i = (y * size + x) * 4
      const grain = ground === 'sand' ? (rand() - 0.5) * 18 : ground === 'snow' ? (rand() - 0.5) * 6 : 0
      img.data[i] = Math.max(0, Math.min(255, r + n * amp + grain))
      img.data[i + 1] = Math.max(0, Math.min(255, g + n * amp + grain))
      img.data[i + 2] = Math.max(0, Math.min(255, b + n * amp * 0.8 + grain))
      img.data[i + 3] = 255
      const h = 128 + n * 60 + grain * 2
      bimg.data[i] = bimg.data[i + 1] = bimg.data[i + 2] = Math.max(0, Math.min(255, h))
      bimg.data[i + 3] = 255
    }
  }
  cc.putImageData(img, 0, 0)
  bc.putImageData(bimg, 0, 0)

  const wrapped = (ctx: CanvasRenderingContext2D, draw: (ox: number, oy: number) => void) => {
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) draw(ox, oy)
    void ctx
  }

  if (ground === 'ice') {
    // Skate streaks: long, faint, nearly parallel.
    for (let k = 0; k < 26; k++) {
      const x = rand() * size
      const y = rand() * size
      const a = -0.35 + rand() * 0.7
      const len = 60 + rand() * 120
      cc.strokeStyle = `rgba(235, 248, 255, ${0.12 + rand() * 0.18})`
      cc.lineWidth = 0.8 + rand() * 1.6
      wrapped(cc, (ox, oy) => {
        cc.beginPath()
        cc.moveTo(x + ox, y + oy)
        cc.lineTo(x + ox + Math.cos(a) * len, y + oy + Math.sin(a) * len)
        cc.stroke()
      })
    }
    // Hairline cracks, darker, in short jagged runs.
    for (let k = 0; k < 7; k++) {
      let x = rand() * size
      let y = rand() * size
      cc.strokeStyle = 'rgba(20, 60, 110, 0.35)'
      bc.strokeStyle = 'rgba(60, 60, 60, 0.6)'
      cc.lineWidth = bc.lineWidth = 0.8
      const pts: [number, number][] = [[x, y]]
      for (let s = 0; s < 6; s++) {
        x += (rand() - 0.5) * 34
        y += (rand() - 0.5) * 34
        pts.push([x, y])
      }
      for (const ctx of [cc, bc]) {
        wrapped(ctx, (ox, oy) => {
          ctx.beginPath()
          pts.forEach(([px, py], i) => (i ? ctx.lineTo(px + ox, py + oy) : ctx.moveTo(px + ox, py + oy)))
          ctx.stroke()
        })
      }
    }
  } else if (ground === 'snow') {
    // Soft drifts of shadow, then glints.
    for (let k = 0; k < 40; k++) {
      const x = rand() * size
      const y = rand() * size
      const rad = 10 + rand() * 30
      wrapped(cc, (ox, oy) => {
        const grad = cc.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad)
        grad.addColorStop(0, 'rgba(170, 190, 215, 0.16)')
        grad.addColorStop(1, 'rgba(170, 190, 215, 0)')
        cc.fillStyle = grad
        cc.fillRect(x + ox - rad, y + oy - rad, rad * 2, rad * 2)
      })
    }
    for (let k = 0; k < 500; k++) {
      cc.fillStyle = `rgba(255, 255, 255, ${0.5 + rand() * 0.5})`
      cc.fillRect(rand() * size, rand() * size, 1, 1)
    }
  } else {
    // Ripples: wavy bands across the tile, an even number of waves so it tiles.
    for (let k = 0; k < 14; k++) {
      const y0 = (k / 14) * size
      for (const [ctx, style, width] of [
        [cc, 'rgba(150, 100, 50, 0.22)', 2.2],
        [bc, 'rgba(70, 70, 70, 0.5)', 2.2],
      ] as const) {
        ctx.strokeStyle = style
        ctx.lineWidth = width
        for (const oy of [-size, 0, size]) {
          ctx.beginPath()
          for (let x = 0; x <= size; x += 4) {
            const y = y0 + oy + Math.sin((x / size) * Math.PI * 4 + k * 1.7) * 4
            if (x === 0) ctx.moveTo(x, y)
            else ctx.lineTo(x, y)
          }
          ctx.stroke()
        }
      }
      cc.strokeStyle = 'rgba(255, 236, 200, 0.22)'
      cc.lineWidth = 1.2
      for (const oy of [-size, 0, size]) {
        cc.beginPath()
        for (let x = 0; x <= size; x += 4) {
          const y = y0 + oy + 3 + Math.sin((x / size) * Math.PI * 4 + k * 1.7) * 4
          if (x === 0) cc.moveTo(x, y)
          else cc.lineTo(x, y)
        }
        cc.stroke()
      }
    }
  }

  const setup = (canvas: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(canvas)
    tex.wrapS = THREE.RepeatWrapping
    tex.wrapT = THREE.RepeatWrapping
    tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy))
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace
    tex.needsUpdate = true
    return tex
  }
  return { color: setup(colorCanvas, true), bump: setup(bumpCanvas, false) }
}

/**
 * Builds a BoxGeometry for a green slab with world-aligned UVs on its top face
 * and aspect-correct UVs on its side faces.
 *
 * Without this, a 4x12 corridor stretches the turf 3x along Z compared to X,
 * and adjacent slabs on L- and U-shaped holes (Elbow, Shelf, Summit) show a
 * hard texture seam where they meet.
 */
export function createGreenGeometry(box: Box): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(box.w, box.h, box.d)
  const pos = geo.attributes.position
  const norm = geo.attributes.normal
  const uv = geo.attributes.uv

  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i)
    const ly = pos.getY(i)
    const lz = pos.getZ(i)
    const nx = norm.getX(i)
    const ny = norm.getY(i)
    const nz = norm.getZ(i)

    if (ny > 0.5) {
      // Top playing surface: world-scaled UVs aligned across adjacent slabs.
      const u = (box.x + lx) / TILE_SIZE
      const v = (box.z + lz) / TILE_SIZE
      uv.setXY(i, u, v)
    } else if (ny < -0.5) {
      uv.setXY(i, (box.x + lx) / TILE_SIZE, (box.z + lz) / TILE_SIZE)
    } else if (Math.abs(nx) > 0.5) {
      // ±X side faces: horizontal distance along Z, vertical 0..1 bottom-to-top.
      const u = (box.z + lz) / TILE_SIZE
      const v = (ly + box.h / 2) / box.h
      uv.setXY(i, u, v)
    } else if (Math.abs(nz) > 0.5) {
      // ±Z side faces: horizontal distance along X, vertical 0..1 bottom-to-top.
      const u = (box.x + lx) / TILE_SIZE
      const v = (ly + box.h / 2) / box.h
      uv.setXY(i, u, v)
    }
  }

  uv.needsUpdate = true
  return geo
}

/**
 * The top of the green the cup is cut into: the same world-scaled turf, with
 * a round hole where the cup is. `createGreenGeometry`'s own top is dropped
 * for this green (`withoutTop`), so the ball can be seen going down.
 *
 * `cupX`/`cupZ` are in world space; the result is in the box's own space,
 * like the box's geometry, so the two share a mesh position.
 */
export function createHoledTop(box: Box, cupX: number, cupZ: number, radius: number): THREE.ShapeGeometry {
  // Drawn in the shape's own plane, x across and y = -z, then laid flat.
  const shape = new THREE.Shape()
  shape.moveTo(-box.w / 2, -box.d / 2)
  shape.lineTo(box.w / 2, -box.d / 2)
  shape.lineTo(box.w / 2, box.d / 2)
  shape.lineTo(-box.w / 2, box.d / 2)
  shape.closePath()
  const hole = new THREE.Path()
  hole.absarc(cupX - box.x, -(cupZ - box.z), radius, 0, Math.PI * 2, true)
  shape.holes.push(hole)

  const geo = new THREE.ShapeGeometry(shape, 48)
  geo.rotateX(-Math.PI / 2)
  geo.translate(0, box.h / 2, 0)
  const pos = geo.attributes.position
  const uv = geo.attributes.uv
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (box.x + pos.getX(i)) / TILE_SIZE, (box.z + pos.getZ(i)) / TILE_SIZE)
  }
  uv.needsUpdate = true
  return geo
}

/** Takes the top face off a green's box, for the green a cup is cut into. */
export function withoutTop(geo: THREE.BoxGeometry): THREE.BoxGeometry {
  // BoxGeometry face group order: +X, -X, +Y (top), -Y (bottom), +Z, -Z.
  geo.groups[2].count = 0
  return geo
}

/**
 * A course's rails (#197). The Parkland's are painted, a plain colour as
 * they always were; the Alpine's are timber planks and the Desert's adobe,
 * each a texture over the course's rail colour. Draw them with
 * `createGreenGeometry`, whose world-scaled UVs carry the grain along a rail
 * without stretching it.
 */
export function createRailMaterial(kind: Terrain['railKind'], colour: number, renderer: THREE.WebGLRenderer): THREE.Material {
  if (kind === 'painted') return new THREE.MeshLambertMaterial({ color: colour })
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const rand = mulberry32(kind === 'timber' ? 911 : 937)
  const r = (colour >> 16) & 255
  const g = (colour >> 8) & 255
  const b = colour & 255
  const shade = (k: number, a = 1) =>
    `rgba(${Math.round(Math.min(255, r * k))}, ${Math.round(Math.min(255, g * k))}, ${Math.round(Math.min(255, b * k))}, ${a})`
  ctx.fillStyle = shade(1)
  ctx.fillRect(0, 0, size, size)
  if (kind === 'timber') {
    // Two planks a rail high, grain running along them, and a butt joint
    // every so often with a nail head either side.
    for (let y = 0; y < size; y++) {
      const k = 0.9 + Math.sin(y * 0.9 + rand() * 0.6) * 0.06 + rand() * 0.06
      ctx.fillStyle = shade(k, 0.55)
      ctx.fillRect(0, y, size, 1)
    }
    for (let k = 0; k < 40; k++) {
      ctx.fillStyle = shade(0.72, 0.5)
      ctx.fillRect(rand() * size, rand() * size, 6 + rand() * 30, 1)
    }
    ctx.fillStyle = shade(0.55)
    ctx.fillRect(0, size / 2 - 1, size, 2)
    ctx.fillRect(0, 0, size, 1)
    for (const x of [size * 0.3, size * 0.8]) {
      ctx.fillRect(x, 0, 2, size)
      ctx.fillStyle = shade(1.5)
      for (const y of [size * 0.25, size * 0.75]) ctx.fillRect(x - 4, y, 2, 2)
      ctx.fillStyle = shade(0.55)
    }
  } else {
    // Mud brick under a rough plaster: mottled, with the courses showing
    // faintly through and a few chips of a paler skim.
    for (let k = 0; k < 900; k++) {
      ctx.fillStyle = shade(0.85 + rand() * 0.3, 0.35)
      ctx.fillRect(rand() * size, rand() * size, 2 + rand() * 3, 2 + rand() * 3)
    }
    ctx.fillStyle = shade(0.78, 0.6)
    for (let row = 1; row < 4; row++) ctx.fillRect(0, (row * size) / 4, size, 1)
    for (let row = 0; row < 4; row++) {
      const off = row % 2 ? size / 4 : 0
      for (let x = off; x < size; x += size / 2) ctx.fillRect(x, (row * size) / 4, 1, size / 4)
    }
    for (let k = 0; k < 12; k++) {
      ctx.fillStyle = shade(1.22, 0.5)
      ctx.beginPath()
      ctx.ellipse(rand() * size, rand() * size, 3 + rand() * 6, 2 + rand() * 4, rand() * 3, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  const material = new THREE.MeshLambertMaterial({ map: tex })
  material.userData.texture = tex
  return material
}
