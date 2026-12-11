// How a board's cells are drawn in each chapter (#198).
//
// The colours are `terrain.ts`'s, where `terrain_test.ts` can hold them to
// their rules. This file only paints over them: each texture is drawn in
// greys on white, and the material's colour tints it, so the colour the test
// measured is the colour the eye gets with a little texture on top.
//
// The Workshop's floor and walls are plain colours, as they shipped. Ice is
// glossy, with cracks and streaks of light; snow is matte and speckled; glazed
// tile has a bevelled rim and a star; sand has ripples. The two surfaces with
// grip are matte and the two without shine, so even a reader who cannot tell
// the colours apart sees which cells are slick.
import * as THREE from 'three'
import { TERRAINS, dusting } from './terrain'
import type { Theme } from './levels'

export interface CellMaterials {
  floor: THREE.Material
  floorAlt: THREE.Material
  wall: THREE.Material
  /** The slab on a wall's top, or null where the chapter has none. */
  cap: THREE.Material | null
  ice: THREE.Material
  iceAlt: THREE.Material
  snow: THREE.Material
  snowAlt: THREE.Material
}

/** A seeded generator, so a texture is the same every time it is painted. */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, size, size)
  return [c, ctx]
}

function texture(c: HTMLCanvasElement, maxAniso: number): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = Math.min(8, Math.max(1, maxAniso))
  return tex
}

/** Ice: streaks of light across it, and a few hairline cracks. */
function paintIce(maxAniso: number): THREE.CanvasTexture {
  const size = 128
  const [c, ctx] = canvas(size)
  const rand = seeded(9801)
  // A faint cloudiness, darker in patches, so the sheet is not one flat tone.
  for (let i = 0; i < 14; i++) {
    const g = ctx.createRadialGradient(rand() * size, rand() * size, 0, rand() * size, rand() * size, 20 + rand() * 30)
    g.addColorStop(0, 'rgba(150, 175, 200, 0.18)')
    g.addColorStop(1, 'rgba(150, 175, 200, 0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, size, size)
  }
  // Streaks of reflected light, all one way, as on a polished sheet.
  for (let i = 0; i < 5; i++) {
    const y = rand() * size
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.35 + rand() * 0.3})`
    ctx.lineWidth = 2 + rand() * 4
    ctx.beginPath()
    ctx.moveTo(-10, y + 20)
    ctx.lineTo(size + 10, y - 20)
    ctx.stroke()
  }
  // Hairline cracks: short jagged runs from a point.
  ctx.strokeStyle = 'rgba(30, 60, 95, 0.45)'
  ctx.lineWidth = 1
  for (let i = 0; i < 3; i++) {
    let x = rand() * size
    let y = rand() * size
    ctx.beginPath()
    ctx.moveTo(x, y)
    for (let k = 0; k < 6; k++) {
      x += (rand() - 0.5) * 30
      y += (rand() - 0.5) * 30
      ctx.lineTo(x, y)
    }
    ctx.stroke()
  }
  return texture(c, maxAniso)
}

/** Snow: soft hollows and a scatter of glints. */
function paintSnow(maxAniso: number): THREE.CanvasTexture {
  const size = 128
  const [c, ctx] = canvas(size)
  const rand = seeded(4417)
  for (let i = 0; i < 18; i++) {
    const x = rand() * size
    const y = rand() * size
    const g = ctx.createRadialGradient(x, y, 0, x, y, 10 + rand() * 18)
    g.addColorStop(0, 'rgba(170, 190, 210, 0.22)')
    g.addColorStop(1, 'rgba(170, 190, 210, 0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, size, size)
  }
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = rand() < 0.5 ? 'rgba(150, 170, 195, 0.35)' : 'rgba(255, 255, 255, 1)'
    ctx.fillRect(Math.floor(rand() * size), Math.floor(rand() * size), 1, 1)
  }
  return texture(c, maxAniso)
}

/** Glazed tile: a bevelled rim, an eight-pointed star, a gloss across it. */
function paintGlaze(maxAniso: number): THREE.CanvasTexture {
  const size = 128
  const [c, ctx] = canvas(size)
  // The rim: darker at the edge, a light line inside it, like a raised bevel.
  ctx.strokeStyle = 'rgba(20, 25, 60, 0.45)'
  ctx.lineWidth = 8
  ctx.strokeRect(4, 4, size - 8, size - 8)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)'
  ctx.lineWidth = 2
  ctx.strokeRect(10, 10, size - 20, size - 20)
  // Two squares turned against each other make the star.
  const mid = size / 2
  const r = size * 0.26
  ctx.fillStyle = 'rgba(255, 255, 255, 0.4)'
  for (const turn of [0, Math.PI / 4]) {
    ctx.beginPath()
    for (let k = 0; k < 4; k++) {
      const a = turn + (k * Math.PI) / 2
      ctx[k === 0 ? 'moveTo' : 'lineTo'](mid + Math.cos(a) * r, mid + Math.sin(a) * r)
    }
    ctx.closePath()
    ctx.fill()
  }
  ctx.fillStyle = 'rgba(20, 25, 60, 0.35)'
  ctx.beginPath()
  ctx.arc(mid, mid, r * 0.32, 0, Math.PI * 2)
  ctx.fill()
  // The glaze's gloss.
  const g = ctx.createLinearGradient(0, 0, size, size)
  g.addColorStop(0.2, 'rgba(255, 255, 255, 0)')
  g.addColorStop(0.32, 'rgba(255, 255, 255, 0.3)')
  g.addColorStop(0.42, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  return texture(c, maxAniso)
}

/** Sand: wind ripples, each a dark trough under a lit crest. */
function paintSand(maxAniso: number): THREE.CanvasTexture {
  const size = 128
  const [c, ctx] = canvas(size)
  const rand = seeded(7121)
  for (let y = 6; y < size; y += 11 + rand() * 4) {
    const amp = 3 + rand() * 3
    const phase = rand() * Math.PI * 2
    for (const [dy, style, w] of [
      [0, 'rgba(110, 50, 20, 0.28)', 2.2],
      [-2.5, 'rgba(255, 240, 220, 0.45)', 1.4],
    ] as const) {
      ctx.strokeStyle = style
      ctx.lineWidth = w
      ctx.beginPath()
      for (let x = 0; x <= size; x += 4) {
        const yy = y + dy + Math.sin(phase + (x / size) * Math.PI * 2) * amp
        if (x === 0) ctx.moveTo(x, yy)
        else ctx.lineTo(x, yy)
      }
      ctx.stroke()
    }
  }
  for (let i = 0; i < 120; i++) {
    ctx.fillStyle = rand() < 0.5 ? 'rgba(120, 60, 25, 0.3)' : 'rgba(255, 245, 230, 0.5)'
    ctx.fillRect(Math.floor(rand() * size), Math.floor(rand() * size), 1, 1)
  }
  return texture(c, maxAniso)
}

/**
 * Snow lying on a wall's top: the patches `dusting()` places, opaque, and
 * nothing between them, so the stone shows through.
 */
function paintDusting(maxAniso: number): THREE.CanvasTexture {
  const size = 128
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  for (const p of dusting()) {
    ctx.beginPath()
    ctx.arc(p.x * size, p.y * size, p.r * size, 0, Math.PI * 2)
    ctx.fill()
  }
  return texture(c, maxAniso)
}

export interface CellArt {
  /** A chapter's materials, made the first time it is asked for and kept. */
  materials(theme: Theme): CellMaterials
  dispose(): void
}

export function createCellArt(maxAniso: number): CellArt {
  const made = new Map<Theme, CellMaterials>()
  const textures: THREE.Texture[] = []
  let iceMap: THREE.Texture | null = null
  let snowMap: THREE.Texture | null = null
  let glazeMap: THREE.Texture | null = null
  let sandMap: THREE.Texture | null = null
  let dustMap: THREE.Texture | null = null
  const keep = <T extends THREE.Texture>(t: T) => (textures.push(t), t)

  function materials(theme: Theme): CellMaterials {
    const have = made.get(theme)
    if (have) return have
    const b = TERRAINS[theme].board
    const desert = theme === 'desert'
    const slickMap = desert ? (glazeMap ??= keep(paintGlaze(maxAniso))) : (iceMap ??= keep(paintIce(maxAniso)))
    const dragMap = desert ? (sandMap ??= keep(paintSand(maxAniso))) : (snowMap ??= keep(paintSnow(maxAniso)))
    // Slick surfaces shine and grippy ones do not, so the difference does not
    // rest on colour alone.
    const slick = (color: number) => new THREE.MeshStandardMaterial({ color, map: slickMap, roughness: 0.16, metalness: 0.05 })
    const drag = (color: number) => new THREE.MeshLambertMaterial({ color, map: dragMap })
    const set: CellMaterials = {
      floor: new THREE.MeshLambertMaterial({ color: b.floor }),
      floorAlt: new THREE.MeshLambertMaterial({ color: b.floorAlt }),
      wall: new THREE.MeshLambertMaterial({ color: b.wall }),
      cap:
        b.wallCap === null
          ? null
          : b.capPattern === 'dusting'
            ? new THREE.MeshLambertMaterial({ color: b.wallCap, map: (dustMap ??= keep(paintDusting(maxAniso))), alphaTest: 0.5 })
            : new THREE.MeshLambertMaterial({ color: b.wallCap }),
      ice: slick(b.ice),
      iceAlt: slick(b.iceAlt),
      snow: drag(b.snow),
      snowAlt: drag(b.snowAlt),
    }
    made.set(theme, set)
    return set
  }

  return {
    materials,
    dispose() {
      for (const set of made.values()) {
        for (const m of Object.values(set)) (m as THREE.Material | null)?.dispose()
      }
      for (const t of textures) t.dispose()
    },
  }
}
