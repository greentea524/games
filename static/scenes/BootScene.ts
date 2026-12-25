import Phaser from 'phaser'
// Drawn on the old 16-pixel grid and enlarged afterwards; see `enlargeTextures`.
import { LEGACY_TILE as TILE, TILE as NEW_TILE, PAL, GBC_PAL } from '../constants'
import { enlargeTextures } from '../enlarge'
import { PROPS, propKey } from '../props'
import { SPRITES, pixels, textureKey } from '../sprites'
import { DMG_VILLAGE, FRAME_COUNT, TILE_PX, VILLAGE, drawTileset } from '../tiles'
import { scaleTiledMap, type TiledMap } from '../maps'
import { NPCS } from '../dialogue'
import townUrl from '../assets/town.json?url'
import houseUrl from '../assets/house.json?url'
import house2Url from '../assets/house2.json?url'
import townStaticUrl from '../assets/town_static.json?url'
import cellarUrl from '../assets/cellar.json?url'
import coreUrl from '../assets/core.json?url'
import renHouseUrl from '../assets/ren_house.json?url'

type Facing = 'down' | 'up' | 'left' | 'right'

export class BootScene extends Phaser.Scene {
  constructor() {
    super('boot')
  }

  preload() {
    this.load.tilemapTiledJSON('town', townUrl)
    this.load.tilemapTiledJSON('house', houseUrl)
    this.load.tilemapTiledJSON('house2', house2Url)
    this.load.tilemapTiledJSON('town_static', townStaticUrl)
    this.load.tilemapTiledJSON('cellar', cellarUrl)
    this.load.tilemapTiledJSON('core', coreUrl)
    this.load.tilemapTiledJSON('ren_house', renHouseUrl)
    // The bakery and Gus's hut reuse house2's layout under their own map
    // keys, so each can carry its own decorations and examine text.
    this.load.tilemapTiledJSON('bakery', house2Url)
    this.load.tilemapTiledJSON('gus_hut', house2Url)
  }

  create() {
    ;(['dmg', 'gbc'] as const).forEach((mode) => {
      this.buildTileset(mode)
      this.buildPlayer(mode)
      this.buildNpcs(mode)
      this.buildItems(mode)
      this.buildProps(mode)
    })
    enlargeTextures(this)
    // The people, the static and the items, drawn at 24 (#179). Before the
    // walks, which hold the kid's frames from the moment they are made.
    ;(['dmg', 'gbc'] as const).forEach((mode) => this.buildSprites(mode))
    ;(['dmg', 'gbc'] as const).forEach((mode) => this.buildWalks(mode))
    // After the enlarging, not before: these are drawn at 24 already.
    ;(['dmg', 'gbc'] as const).forEach((mode) => {
      this.buildVillage(mode)
      this.buildProps24(mode)
    })
    // The maps declare 16-pixel tiles; see `maps.ts`.
    for (const key of this.cache.tilemap.getKeys()) {
      scaleTiledMap(this.cache.tilemap.get(key).data as TiledMap, NEW_TILE)
    }
    this.scene.start('title')
  }

  // Phase 3 props: fountain (full/drained), cellar hatch, and the
  // crossover/payoff item icons.
  private buildProps(mode: 'dmg' | 'gbc') {
    const p = mode === 'dmg'
      ? { stone: PAL.dark, stoneDark: PAL.darkest, water: PAL.light, glint: PAL.lightest, wood: PAL.dark, accent: PAL.light }
      : { stone: GBC_PAL.wallBg, stoneDark: GBC_PAL.wallLine, water: GBC_PAL.waterBg, glint: GBC_PAL.waterWave, wood: GBC_PAL.doorBg, accent: GBC_PAL.knobGlow }
    const g = this.make.graphics({}, false)
    const tex = (key: string, w: number, h: number) => {
      if (!this.textures.exists(key)) g.generateTexture(key, w, h)
      g.clear()
    }

    // fountain 32x32 (2x2 tiles): stone ring, water center
    g.fillStyle(p.stone); g.fillCircle(16, 16, 14)
    g.fillStyle(p.stoneDark); g.fillCircle(16, 16, 11)
    g.fillStyle(p.water); g.fillCircle(16, 16, 8)
    g.fillStyle(p.glint); g.fillRect(11, 12, 5, 2); g.fillRect(17, 19, 4, 2)
    tex(`fountain_full_${mode}`, 32, 32)

    // drained: same basin, dry cracked bottom + valve wheel
    g.fillStyle(p.stone); g.fillCircle(16, 16, 14)
    g.fillStyle(p.stoneDark); g.fillCircle(16, 16, 11)
    g.fillStyle(p.wood); g.fillCircle(16, 16, 8)
    g.fillStyle(p.stoneDark); g.fillRect(10, 15, 12, 1); g.fillRect(15, 10, 1, 12)
    g.fillStyle(p.accent); g.fillCircle(24, 24, 3)
    tex(`fountain_drained_${mode}`, 32, 32)

    // hatch 16x16: wooden trapdoor with ring
    g.fillStyle(p.wood); g.fillRect(1, 1, 14, 14)
    g.fillStyle(p.stoneDark)
    g.fillRect(1, 1, 14, 1); g.fillRect(1, 14, 14, 1); g.fillRect(1, 1, 1, 14); g.fillRect(14, 1, 1, 14)
    g.fillRect(5, 5, 1, 1); g.fillRect(10, 5, 1, 1)
    g.fillStyle(p.accent); g.fillRect(6, 8, 4, 2)
    tex(`hatch_${mode}`, 16, 16)

    // item: fresh flower (upright, bright bloom)
    //
    // #107: in DMG the bloom was PAL.lightest and both leaves PAL.light —
    // the grass tile and one notch off it. Lying on grass, which is where a
    // flower is found, the entire bloom vanished and left a bare stem with
    // two specks. The bloom keeps its bright centre and gains a dark ring to
    // stand it off the ground; the leaves go dark and read against the stem
    // by position rather than tone.
    g.fillStyle(mode === 'dmg' ? PAL.dark : GBC_PAL.flowerStem); g.fillRect(7, 7, 2, 7)
    if (mode === 'dmg') {
      g.fillStyle(PAL.darkest); g.fillCircle(8, 4, 3)
      g.fillStyle(PAL.lightest); g.fillCircle(8, 4, 2)
      g.fillStyle(PAL.dark); g.fillRect(7, 3, 2, 2)
      g.fillStyle(PAL.darkest); g.fillRect(4, 9, 3, 1); g.fillRect(9, 10, 3, 1)
    } else {
      g.fillStyle(GBC_PAL.flowerBloom); g.fillCircle(8, 4, 3)
      g.fillStyle(GBC_PAL.knobGlow); g.fillRect(7, 3, 2, 2)
      g.fillStyle(GBC_PAL.grassBg); g.fillRect(4, 9, 3, 1); g.fillRect(9, 10, 3, 1)
    }
    tex(`item_${mode}_flower_fresh`, 16, 16)

    // item: keepsake photo (small framed picture)
    g.fillStyle(p.wood); g.fillRect(3, 3, 10, 10)
    g.fillStyle(mode === 'dmg' ? PAL.lightest : 0xf0f0e0); g.fillRect(5, 5, 6, 6)
    g.fillStyle(p.stoneDark); g.fillRect(6, 7, 2, 2); g.fillRect(9, 6, 1, 1)
    tex(`item_${mode}_photo`, 16, 16)

    // The whole photo (#74). Identical frame and mount to the one above —
    // only the picture inside changes, because a counterpart drawn as a
    // different object stops reading as the same thing seen from the other
    // side. Two figures where the damaged one has a scratched-out gap.
    g.fillStyle(p.wood); g.fillRect(3, 3, 10, 10)
    g.fillStyle(mode === 'dmg' ? PAL.lightest : 0xf0f0e0); g.fillRect(5, 5, 6, 6)
    g.fillStyle(p.stoneDark)
    g.fillRect(6, 7, 2, 2)
    g.fillRect(9, 7, 2, 2)
    tex(`item_${mode}_photo_intact`, 16, 16)

    // item: cellar ledger (worn book)
    g.fillStyle(p.stoneDark); g.fillRect(3, 4, 10, 9)
    g.fillStyle(mode === 'dmg' ? PAL.light : 0xb0a890); g.fillRect(4, 5, 8, 7)
    g.fillStyle(p.stoneDark); g.fillRect(5, 7, 6, 1); g.fillRect(5, 9, 4, 1)
    tex(`item_${mode}_ledger`, 16, 16)

    // The unstruck ledger (#74): same book, same rules of text, with the
    // struck-through line running unbroken instead of cut in half.
    g.fillStyle(p.stoneDark); g.fillRect(3, 4, 10, 9)
    g.fillStyle(mode === 'dmg' ? PAL.light : 0xb0a890); g.fillRect(4, 5, 8, 7)
    g.fillStyle(p.stoneDark)
    g.fillRect(5, 7, 6, 1)
    g.fillRect(5, 9, 6, 1)
    tex(`item_${mode}_ledger_unredacted`, 16, 16)

    // Corruption patch (#64): a jagged tear in the ground, drawn as broken
    // scanlines rather than a shape with an outline — it has to read as the
    // tilemap failing rather than as an object someone put there.
    //
    // Two forms. Sealed is what the normal town shows: dense, solid, and the
    // thing you cannot walk through. Open is the Static side: the same tear
    // with the fill gone, so it reads as a way through rather than a wall.
    const tear = (key: string, sealed: boolean) => {
      if (this.textures.exists(key)) return
      const gg = this.make.graphics({}, false)
      const edge = mode === 'dmg' ? PAL.darkest : 0x161a26
      const fill = mode === 'dmg' ? PAL.dark : 0x3b4463
      const spark = mode === 'dmg' ? PAL.lightest : 0xaab4cc
      // The tear outline: a ragged column, same silhouette in both forms.
      const rows: [number, number][] = [
        [5, 6], [3, 10], [2, 12], [4, 9], [3, 11], [5, 7], [6, 5], [4, 8],
        [3, 10], [5, 6], [6, 4], [7, 3],
      ]
      rows.forEach(([x, w], i) => {
        const y = 2 + i
        gg.fillStyle(edge)
        gg.fillRect(x, y, w, 1)
        if (sealed && i % 2 === 0) {
          gg.fillStyle(fill)
          gg.fillRect(x + 1, y, Math.max(1, w - 2), 1)
        }
      })
      // A few bright bits of signal, so it is alive rather than a stain.
      gg.fillStyle(spark)
      gg.fillRect(7, 4, 1, 1)
      gg.fillRect(5, 9, 1, 1)
      if (sealed) gg.fillRect(9, 12, 1, 1)
      gg.generateTexture(key, 16, 16)
      gg.destroy()
    }
    tear(`corruption_sealed_${mode}`, true)
    tear(`corruption_open_${mode}`, false)

    // Street furniture (#63). Fencing, hedges and flower beds already existed
    // — this is the rest of the set from the thumbnail.

    // prop_lamp 16x16: a wrought-iron post with a lit head.
    g.fillStyle(p.stoneDark); g.fillRect(7, 5, 2, 10)
    g.fillStyle(p.stone); g.fillRect(6, 14, 4, 2)
    g.fillStyle(p.stoneDark); g.fillRect(5, 2, 6, 4)
    g.fillStyle(mode === 'dmg' ? PAL.lightest : 0xffe9a0); g.fillRect(6, 3, 4, 2)
    tex(`prop_lamp_${mode}`, 16, 16)

    // prop_sign 16x16: a board on a post, angled edge so it reads as a sign
    // rather than a window. Deliberately not in the lamp's warm tone — a sign
    // that glows looks like something to collect.
    g.fillStyle(p.wood); g.fillRect(7, 8, 2, 8)
    g.fillStyle(p.stoneDark); g.fillRect(2, 2, 12, 7)
    g.fillStyle(mode === 'dmg' ? PAL.light : 0xc8a870); g.fillRect(3, 3, 10, 5)
    g.fillStyle(p.stoneDark)
    g.fillRect(4, 4, 6, 1)
    g.fillRect(4, 6, 8, 1)
    tex(`prop_sign_${mode}`, 16, 16)

    // prop_barrel 16x16: staves and two hoops.
    g.fillStyle(p.wood); g.fillRect(4, 4, 8, 11)
    g.fillStyle(p.stoneDark)
    g.fillRect(4, 6, 8, 1)
    g.fillRect(4, 12, 8, 1)
    g.fillRect(4, 4, 8, 1)
    g.fillStyle(mode === 'dmg' ? PAL.light : 0x8a6a3a); g.fillRect(6, 5, 4, 1)
    tex(`prop_barrel_${mode}`, 16, 16)

    // item: Ren's key (old brass key)
    //
    // Drawn in `keyMetal` rather than `p.accent` on DMG (#106). accent is
    // PAL.light and the grass this is dropped on is PAL.lightest — one step
    // apart, so the key had four pixels of real contrast and was effectively
    // invisible on the ground. It is a plot-critical item, which makes that
    // the worst place in the game for it to happen.
    const keyMetal = mode === 'dmg' ? PAL.darkest : p.accent
    g.fillStyle(keyMetal); g.fillCircle(5, 6, 3)
    g.fillStyle(mode === 'dmg' ? PAL.lightest : p.stoneDark); g.fillCircle(5, 6, 1)
    g.fillStyle(keyMetal); g.fillRect(7, 5, 6, 2)
    g.fillRect(11, 7, 1, 2); g.fillRect(9, 7, 1, 2)
    tex(`item_${mode}_ren_key`, 16, 16)

    // item: Signal Shard (#75) — a splinter of what the beacon writes with.
    // Angular and off-grid where every other item is drawn square, because it
    // is the one object in the inventory that does not belong to this world.
    // Dark body with a bright core in both palettes: it is picked up on the
    // Static side, where #47's duotone flattens everything toward one tone.
    g.fillStyle(mode === 'dmg' ? PAL.darkest : 0x2a2440)
    g.fillTriangle(8, 1, 13, 9, 8, 15)
    g.fillTriangle(8, 1, 3, 8, 8, 15)
    g.fillStyle(mode === 'dmg' ? PAL.lightest : 0xc8d8ff)
    g.fillTriangle(8, 4, 11, 9, 8, 12)
    g.fillStyle(mode === 'dmg' ? PAL.light : 0xffffff)
    g.fillRect(7, 7, 2, 3)
    tex(`item_${mode}_signal_shard`, 16, 16)

    // DECORATIONS
    // prop_bed 32x32
    g.fillStyle(p.wood); g.fillRect(2, 2, 28, 28) // bed frame
    g.fillStyle(mode === 'dmg' ? PAL.lightest : 0xf0f0f0); g.fillRect(4, 10, 24, 18) // mattress/sheets
    g.fillStyle(mode === 'dmg' ? PAL.light : 0xd0d0d0); g.fillRect(4, 4, 24, 6) // pillow
    tex(`prop_bed_${mode}`, 32, 32)

    // prop_rug 32x32
    g.fillStyle(mode === 'dmg' ? PAL.dark : 0x904040); g.fillRect(0, 0, 32, 32)
    g.fillStyle(mode === 'dmg' ? PAL.light : 0xc06060)
    for (let i = 2; i < 30; i += 4) { g.fillRect(i, 2, 2, 28); g.fillRect(2, i, 28, 2) }
    tex(`prop_rug_${mode}`, 32, 32)

    // prop_bookshelf 16x32
    g.fillStyle(p.wood); g.fillRect(0, 0, 16, 32)
    g.fillStyle(p.stoneDark); g.fillRect(2, 2, 12, 28)
    g.fillStyle(p.wood); g.fillRect(2, 10, 12, 2); g.fillRect(2, 20, 12, 2)
    g.fillStyle(mode === 'dmg' ? PAL.lightest : 0x404090); g.fillRect(3, 4, 2, 6); g.fillRect(10, 13, 3, 7) // books
    g.fillStyle(mode === 'dmg' ? PAL.light : 0x904040); g.fillRect(6, 5, 2, 5); g.fillRect(4, 15, 2, 5)
    g.fillStyle(mode === 'dmg' ? PAL.lightest : 0x409040); g.fillRect(7, 23, 2, 7)
    tex(`prop_bookshelf_${mode}`, 16, 32)

    // prop_plant 16x16
    g.fillStyle(p.wood); g.fillRect(4, 10, 8, 6)
    g.fillStyle(mode === 'dmg' ? PAL.darkest : GBC_PAL.treeDark); g.fillCircle(8, 6, 5)
    g.fillStyle(mode === 'dmg' ? PAL.dark : GBC_PAL.treeOutline); g.fillCircle(7, 5, 3)
    tex(`prop_plant_${mode}`, 16, 16)

    // prop_bush 16x16
    g.fillStyle(mode === 'dmg' ? PAL.darkest : GBC_PAL.treeDark); g.fillCircle(8, 8, 7)
    g.fillStyle(mode === 'dmg' ? PAL.dark : GBC_PAL.treeOutline); g.fillCircle(6, 6, 4); g.fillCircle(10, 10, 3)
    tex(`prop_bush_${mode}`, 16, 16)

    // prop_fence 16x16
    g.fillStyle(p.wood)
    g.fillRect(2, 4, 2, 12); g.fillRect(12, 4, 2, 12)
    g.fillRect(0, 8, 16, 2)
    tex(`prop_fence_${mode}`, 16, 16)

    // prop_flower 16x16
    //
    // The DMG bloom was PAL.lightest, which is exactly the grass tone it sits
    // on — the sprite scored zero contrasting pixels and was completely
    // invisible (#106). Dark stems with a light bloom instead, so it reads as
    // a flower rather than as nothing.
    if (mode === 'dmg') {
      g.fillStyle(PAL.dark)
      g.fillRect(4, 5, 1, 4); g.fillRect(12, 9, 1, 4); g.fillRect(6, 13, 1, 3)
      g.fillStyle(PAL.darkest)
      g.fillCircle(4, 4, 2); g.fillCircle(12, 8, 2); g.fillCircle(6, 12, 2)
      g.fillStyle(PAL.lightest)
      g.fillRect(4, 4, 1, 1); g.fillRect(12, 8, 1, 1); g.fillRect(6, 12, 1, 1)
    } else {
      g.fillStyle(GBC_PAL.flowerBloom)
      g.fillCircle(4, 4, 2); g.fillCircle(12, 8, 2); g.fillCircle(6, 12, 2)
    }
    tex(`prop_flower_${mode}`, 16, 16)

    g.destroy()
  }

  /**
   * The street furniture and the furniture, from `props.ts` (#178). Each takes
   * the place of the enlarged 16-pixel drawing `buildProps` made under the
   * same key, before anything has been given the old one.
   */
  /**
   * Every picture in `sprites.ts`, under the key the game has always asked
   * for. Each replaces the enlarged 16-pixel drawing made above, here at boot,
   * before anything holds the old one.
   */
  private buildSprites(mode: 'dmg' | 'gbc') {
    for (const name of Object.keys(SPRITES)) {
      const grid = pixels(name, mode)
      const canvas = document.createElement('canvas')
      canvas.width = grid[0].length
      canvas.height = grid.length
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) continue
      grid.forEach((row, y) =>
        row.forEach((colour, x) => {
          if (colour === null) return
          ctx.fillStyle = `#${colour.toString(16).padStart(6, '0')}`
          ctx.fillRect(x, y, 1, 1)
        }),
      )
      const key = textureKey(name, mode)
      if (this.textures.exists(key)) this.textures.remove(key)
      this.textures.addCanvas(key, canvas)
    }
  }

  private buildProps24(mode: 'dmg' | 'gbc') {
    const pal = mode === 'dmg' ? DMG_VILLAGE : VILLAGE
    for (const [name, prop] of Object.entries(PROPS)) {
      const key = propKey(name, mode)
      const canvas = document.createElement('canvas')
      canvas.width = prop.w * TILE_PX
      canvas.height = prop.h * TILE_PX
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) continue
      prop.draw((x, y, w, h, colour) => {
        ctx.fillStyle = `#${colour.toString(16).padStart(6, '0')}`
        ctx.fillRect(x, y, w, h)
      }, pal)
      if (this.textures.exists(key)) this.textures.remove(key)
      this.textures.addCanvas(key, canvas)
    }
  }

  /**
   * The village as it is drawn, from `tiles.ts` (#178): a strip of frames the
   * world scene chooses from, cell by cell. `buildTileset` below still makes
   * the twelve tiles the maps are written in, which is what collides.
   */
  private buildVillage(mode: 'dmg' | 'gbc') {
    const key = `village_${mode}`
    if (this.textures.exists(key)) return
    const canvas = document.createElement('canvas')
    canvas.width = FRAME_COUNT * TILE_PX
    canvas.height = TILE_PX
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return
    drawTileset((x, y, w, h, colour) => {
      ctx.fillStyle = `#${colour.toString(16).padStart(6, '0')}`
      ctx.fillRect(x, y, w, h)
    }, mode === 'dmg' ? DMG_VILLAGE : VILLAGE)
    this.textures.addCanvas(key, canvas)
  }

  private buildTileset(mode: 'dmg' | 'gbc') {
    const tileKey = `tiles_${mode}`
    if (this.textures.exists(tileKey)) return
    const g = this.make.graphics({}, false)
    const T = TILE
    const at = (i: number) => i * T

    if (mode === 'dmg') {
      // 1 GRASS
      g.fillStyle(PAL.lightest); g.fillRect(at(0), 0, T, T)
      g.fillStyle(PAL.light)
      g.fillRect(at(0) + 3, 4, 2, 1); g.fillRect(at(0) + 10, 9, 2, 1); g.fillRect(at(0) + 6, 12, 1, 1)

      // 2 PATH
      g.fillStyle(PAL.light); g.fillRect(at(1), 0, T, T)
      g.fillStyle(PAL.dark)
      g.fillRect(at(1) + 2, 3, 1, 1); g.fillRect(at(1) + 8, 6, 1, 1); g.fillRect(at(1) + 5, 11, 1, 1)

      // 3 TREE
      g.fillStyle(PAL.lightest); g.fillRect(at(2), 0, T, T)
      g.fillStyle(PAL.dark); g.fillCircle(at(2) + 8, 7, 7)
      g.fillStyle(PAL.darkest); g.fillCircle(at(2) + 8, 6, 4)
      g.fillStyle(PAL.darkest); g.fillRect(at(2) + 7, 12, 2, 4)

      // 4 WALL
      g.fillStyle(PAL.light); g.fillRect(at(3), 0, T, T)
      g.fillStyle(PAL.dark)
      for (let y = 0; y < T; y += 4) g.fillRect(at(3), y, T, 1)
      for (let x = 0; x < T; x += 8) g.fillRect(at(3) + x, 0, 1, T)

      // 5 ROOF
      g.fillStyle(PAL.dark); g.fillRect(at(4), 0, T, T)
      g.fillStyle(PAL.darkest)
      for (let y = 1; y < T; y += 3) g.fillRect(at(4), y, T, 1)

      // 6 DOOR
      g.fillStyle(PAL.light); g.fillRect(at(5), 0, T, T)
      g.fillStyle(PAL.darkest); g.fillRect(at(5) + 3, 2, 10, 14)
      g.fillStyle(PAL.light); g.fillRect(at(5) + 11, 9, 1, 2)

      // 7 WATER
      g.fillStyle(PAL.dark); g.fillRect(at(6), 0, T, T)
      g.fillStyle(PAL.light)
      g.fillRect(at(6) + 2, 4, 4, 1); g.fillRect(at(6) + 9, 8, 4, 1); g.fillRect(at(6) + 4, 12, 4, 1)

      // 8 FLOOR
      g.fillStyle(PAL.light); g.fillRect(at(7), 0, T, T)
      g.fillStyle(PAL.dark)
      for (let x = 0; x < T; x += 8) g.fillRect(at(7) + x, 0, 1, T)
    } else {
      // GBC COLOR
      g.fillStyle(GBC_PAL.grassBg); g.fillRect(at(0), 0, T, T)
      g.fillStyle(GBC_PAL.grassDetail)
      g.fillRect(at(0) + 3, 4, 2, 1); g.fillRect(at(0) + 10, 9, 2, 1); g.fillRect(at(0) + 6, 12, 1, 1)

      g.fillStyle(GBC_PAL.pathBg); g.fillRect(at(1), 0, T, T)
      g.fillStyle(GBC_PAL.pathDetail)
      g.fillRect(at(1) + 2, 3, 1, 1); g.fillRect(at(1) + 8, 6, 1, 1); g.fillRect(at(1) + 5, 11, 1, 1)

      g.fillStyle(GBC_PAL.grassBg); g.fillRect(at(2), 0, T, T)
      g.fillStyle(GBC_PAL.treeDark); g.fillCircle(at(2) + 8, 7, 7)
      g.fillStyle(GBC_PAL.treeOutline); g.fillCircle(at(2) + 8, 6, 4)
      g.fillStyle(GBC_PAL.trunk); g.fillRect(at(2) + 7, 12, 2, 4)

      g.fillStyle(GBC_PAL.wallBg); g.fillRect(at(3), 0, T, T)
      g.fillStyle(GBC_PAL.wallLine)
      for (let y = 0; y < T; y += 4) g.fillRect(at(3), y, T, 1)
      for (let x = 0; x < T; x += 8) g.fillRect(at(3) + x, 0, 1, T)

      g.fillStyle(GBC_PAL.roofBg); g.fillRect(at(4), 0, T, T)
      g.fillStyle(GBC_PAL.roofLine)
      for (let y = 1; y < T; y += 3) g.fillRect(at(4), y, T, 1)

      g.fillStyle(GBC_PAL.wallBg); g.fillRect(at(5), 0, T, T)
      g.fillStyle(GBC_PAL.doorBg); g.fillRect(at(5) + 3, 2, 10, 14)
      g.fillStyle(GBC_PAL.doorFrame); g.strokeRect(at(5) + 3, 2, 10, 14)
      g.fillStyle(GBC_PAL.knobGlow); g.fillRect(at(5) + 11, 9, 1, 2)

      g.fillStyle(GBC_PAL.waterBg); g.fillRect(at(6), 0, T, T)
      g.fillStyle(GBC_PAL.waterWave)
      g.fillRect(at(6) + 2, 4, 4, 1); g.fillRect(at(6) + 9, 8, 4, 1); g.fillRect(at(6) + 4, 12, 4, 1)
      g.fillStyle(GBC_PAL.waterDeep)
      g.fillRect(at(6) + 3, 5, 2, 1); g.fillRect(at(6) + 10, 9, 2, 1)

      g.fillStyle(GBC_PAL.floorBg); g.fillRect(at(7), 0, T, T)
      g.fillStyle(GBC_PAL.floorLine)
      for (let x = 0; x < T; x += 8) g.fillRect(at(7) + x, 0, 1, T)
    }

    // Worn Static-side variants (#15), columns 8-11 (GIDs 9-12).
    // Shape-level decay so it reads through the #47 duotone.
    const c =
      mode === 'dmg'
        ? { bg: PAL.lightest, mid: PAL.light, dark: PAL.dark, darkest: PAL.darkest, wall: PAL.light, floor: PAL.light }
        : { bg: GBC_PAL.grassBg, mid: GBC_PAL.grassDetail, dark: GBC_PAL.treeDark, darkest: GBC_PAL.treeOutline, wall: GBC_PAL.wallBg, floor: GBC_PAL.floorBg }

    // 9 DEAD_TREE: bare trunk + skeletal branches
    g.fillStyle(c.bg); g.fillRect(at(8), 0, T, T)
    g.fillStyle(c.darkest)
    g.fillRect(at(8) + 7, 4, 2, 12)
    g.fillRect(at(8) + 3, 5, 4, 1); g.fillRect(at(8) + 3, 3, 1, 3)
    g.fillRect(at(8) + 9, 7, 4, 1); g.fillRect(at(8) + 12, 4, 1, 4)
    g.fillRect(at(8) + 5, 9, 2, 1)

    // 10 CRACKED_WALL: wall with cracks + boarded window
    g.fillStyle(c.wall); g.fillRect(at(9), 0, T, T)
    g.fillStyle(mode === 'dmg' ? PAL.dark : GBC_PAL.wallLine)
    for (let y = 0; y < T; y += 4) g.fillRect(at(9), y, T, 1)
    g.fillStyle(c.darkest)
    g.fillRect(at(9) + 3, 1, 1, 6); g.fillRect(at(9) + 4, 6, 1, 4)
    g.fillRect(at(9) + 11, 8, 1, 7); g.fillRect(at(9) + 10, 3, 1, 3)
    g.fillRect(at(9) + 5, 11, 6, 3) // boarded hole
    g.fillStyle(c.mid)
    g.fillRect(at(9) + 5, 12, 6, 1)

    // 11 ROTTED_FLOOR: floorboards with holes and warps
    g.fillStyle(c.floor); g.fillRect(at(10), 0, T, T)
    g.fillStyle(mode === 'dmg' ? PAL.dark : GBC_PAL.floorLine)
    for (let x = 0; x < T; x += 8) g.fillRect(at(10) + x, 0, 1, T)
    g.fillStyle(c.darkest)
    g.fillRect(at(10) + 3, 3, 4, 2); g.fillRect(at(10) + 10, 9, 3, 3)
    g.fillRect(at(10) + 2, 12, 2, 1)

    // 12 CRACKED_GRASS: dying ground, fissures
    g.fillStyle(c.bg); g.fillRect(at(11), 0, T, T)
    g.fillStyle(c.darkest)
    g.fillRect(at(11) + 2, 4, 6, 1); g.fillRect(at(11) + 7, 5, 1, 4)
    g.fillRect(at(11) + 10, 10, 4, 1); g.fillRect(at(11) + 12, 7, 1, 3)
    g.fillStyle(c.mid)
    g.fillRect(at(11) + 4, 12, 2, 1)

    g.generateTexture(tileKey, T * 12, T)
    g.destroy()
  }

  /**
   * One body for the kid and every NPC.
   *
   * `outlineColor` is the fix from #107 and it is DMG-only. In DMG the skin
   * tone is `PAL.lightest`, which is the grass tile *exactly* — so every face
   * in the game was drawn in its own background's colour and every character
   * walked around as a hat, two eyes and a shirt with a hole between them.
   * Gus's hair and the Baker's hair and apron did the same thing one notch
   * further along the ramp.
   *
   * Retoning the skin was the obvious fix and the wrong one: there are four
   * tones, the shirt and hair already use two of the dark ones, and a face
   * drawn dark enough to survive the grass stops reading as a face. An
   * outline is what the hardware's own artists did — it costs one pixel of
   * silhouette and lets everything inside it stay light.
   *
   * GBC passes `undefined` and is untouched: its floors are dark, nothing
   * dissolves into them, and outlining a game that already reads would be
   * changing art for the benefit of a check rather than a player.
   */
  private drawCharacter(
    g: Phaser.GameObjects.Graphics,
    key: string,
    facing: Facing,
    step: number,
    shirtColor: number,
    pantsColor: number,
    hairColor: number,
    skinColor: number,
    outlineColor?: number,
  ) {
    if (this.textures.exists(key)) return
    g.clear()
    const cx = 8
    if (outlineColor !== undefined) {
      // Drawn first and one pixel proud of every limb, so the fills below
      // leave it showing as a border. Head and torso are one block because
      // they are flush; the legs need their own, and they shift with `step`.
      g.fillStyle(outlineColor)
      g.fillRect(cx - 4, 1, 8, 13)
      g.fillRect(cx - 4 + step, 13, 4, 3)
      g.fillRect(cx - step, 13, 4, 3)
    }
    g.fillStyle(pantsColor)
    g.fillRect(cx - 3 + step, 13, 2, 3)
    g.fillRect(cx + 1 - step, 13, 2, 3)
    g.fillStyle(shirtColor); g.fillRect(cx - 3, 7, 6, 6)
    g.fillStyle(skinColor); g.fillRect(cx - 3, 2, 6, 5)
    g.fillStyle(hairColor); g.fillRect(cx - 3, 2, 6, 2)
    g.fillStyle(0x101820)
    if (facing === 'down') { g.fillRect(cx - 2, 5, 1, 1); g.fillRect(cx + 1, 5, 1, 1) }
    else if (facing === 'up') { g.fillStyle(hairColor); g.fillRect(cx - 3, 2, 6, 3) }
    else if (facing === 'left') { g.fillRect(cx - 3, 5, 1, 1) }
    else { g.fillRect(cx + 2, 5, 1, 1) }
    g.generateTexture(key, 16, 16)
  }

  private buildPlayer(mode: 'dmg' | 'gbc') {
    const g = this.make.graphics({}, false)
    const shirt = mode === 'dmg' ? PAL.dark : GBC_PAL.shirtHero
    const pants = mode === 'dmg' ? PAL.darkest : GBC_PAL.pantsHero
    const hair = mode === 'dmg' ? PAL.darkest : GBC_PAL.hairDark
    const skin = mode === 'dmg' ? PAL.lightest : GBC_PAL.skin

    // #107: only DMG needs the outline — see drawCharacter.
    const outline = mode === 'dmg' ? PAL.darkest : undefined

    ;(['down', 'up', 'left', 'right'] as const).forEach((f) => {
      this.drawCharacter(g, `kid_${mode}_${f}_0`, f, 0, shirt, pants, hair, skin, outline)
      this.drawCharacter(g, `kid_${mode}_${f}_1`, f, 1, shirt, pants, hair, skin, outline)
    })
    g.destroy()
  }

  /**
   * The walk cycles. Made after the textures are enlarged, not with them: an
   * animation holds the frames it was given, and enlarging replaces each
   * texture, which left every walk pointing at a frame that no longer existed
   * and stopped the game at boot.
   */
  private buildWalks(mode: 'dmg' | 'gbc') {
    ;(['down', 'up', 'left', 'right'] as const).forEach((f) => {
      const animKey = `walk_${mode}_${f}`
      if (!this.anims.exists(animKey)) {
        this.anims.create({
          key: animKey,
          frames: [{ key: `kid_${mode}_${f}_0` }, { key: `kid_${mode}_${f}_1` }],
          frameRate: 6,
          repeat: -1,
        })
      }
    })
  }

  private buildNpcs(mode: 'dmg' | 'gbc') {
    const g = this.make.graphics({}, false)
    const npcConfigs =
      mode === 'dmg'
        ? {
            mom: { shirt: PAL.dark, pants: PAL.darkest, hair: PAL.darkest, skin: PAL.lightest },
            ren: { shirt: PAL.darkest, pants: PAL.darkest, hair: PAL.darkest, skin: PAL.lightest },
            gus: { shirt: PAL.dark, pants: PAL.darkest, hair: PAL.light, skin: PAL.lightest },
            // The outline (#107) saves the Baker's silhouette but not his
            // hairline: hair and skin were both PAL.lightest, so the head
            // read as one blank light block with two eyes in it. GBC gives
            // him grey hair over skin; PAL.dark is the DMG equivalent.
            baker: { shirt: PAL.light, pants: PAL.dark, hair: PAL.dark, skin: PAL.lightest },
          }
        : {
            mom: { shirt: GBC_PAL.shirtMom, pants: 0x403050, hair: GBC_PAL.hairDark, skin: GBC_PAL.skin },
            ren: { shirt: GBC_PAL.shirtRen, pants: 0x283850, hair: GBC_PAL.hairGold, skin: GBC_PAL.skin },
            gus: { shirt: GBC_PAL.shirtGus, pants: 0x384038, hair: GBC_PAL.hairGrey, skin: GBC_PAL.skin },
            baker: { shirt: 0xd8d8e0, pants: 0x685848, hair: GBC_PAL.hairGrey, skin: GBC_PAL.skin },
          }

    for (const npc of Object.values(NPCS)) {
      const cfg = npcConfigs[npc.id as keyof typeof npcConfigs] ?? {
        shirt: PAL.dark,
        pants: PAL.darkest,
        hair: PAL.darkest,
        skin: PAL.lightest,
      }
      ;(['down', 'up', 'left', 'right'] as const).forEach((f) => {
        this.drawCharacter(
          g,
          `npc_${mode}_${npc.id}_${f}`,
          f,
          0,
          cfg.shirt,
          cfg.pants,
          cfg.hair,
          cfg.skin,
          mode === 'dmg' ? PAL.darkest : undefined,
        )
      })
    }
    g.destroy()
  }

  private buildItems(mode: 'dmg' | 'gbc') {
    if (mode === 'dmg') {
      const keyFlash = 'item_dmg_flashlight'
      if (!this.textures.exists(keyFlash)) {
        // #107: the head was PAL.light and the lens PAL.lightest, both on the
        // outside of the silhouette and both the grass tone or a notch off
        // it, so the business end of the flashlight was missing. The lens is
        // still the brightest thing on the sprite — it is now boxed in by a
        // dark housing rather than touching the ground directly.
        const g1 = this.make.graphics({}, false)
        g1.fillStyle(PAL.darkest); g1.fillRect(2, 5, 8, 4)
        g1.fillStyle(PAL.dark); g1.fillRect(9, 4, 3, 6)
        g1.fillStyle(PAL.darkest); g1.fillRect(11, 3, 4, 8)
        g1.fillStyle(PAL.lightest); g1.fillRect(12, 5, 2, 4)
        g1.generateTexture(keyFlash, 16, 16)
        g1.destroy()
      }

      // Same silhouette as the flashlight with the lens unlit — the shape has
      // to read as the same object or the swap is illegible at 16x16.
      const keyFlashDead = 'item_dmg_flashlight_dead'
      if (!this.textures.exists(keyFlashDead)) {
        const g3 = this.make.graphics({}, false)
        g3.fillStyle(PAL.darkest); g3.fillRect(2, 5, 8, 4)
        g3.fillStyle(PAL.dark); g3.fillRect(9, 4, 3, 6)
        g3.fillStyle(PAL.darkest); g3.fillRect(11, 3, 4, 8)
        g3.fillStyle(PAL.dark); g3.fillRect(12, 5, 2, 4)
        g3.generateTexture(keyFlashDead, 16, 16)
        g3.destroy()
      }

      const keyFlower = 'item_dmg_flower'
      if (!this.textures.exists(keyFlower)) {
        const g2 = this.make.graphics({}, false)
        g2.fillStyle(PAL.dark); g2.fillRect(7, 6, 2, 8)
        g2.fillStyle(PAL.darkest); g2.fillCircle(8, 5, 3)
        g2.fillStyle(PAL.light); g2.fillRect(4, 9, 2, 1); g2.fillRect(10, 10, 2, 1)
        g2.generateTexture(keyFlower, 16, 16)
        g2.destroy()
      }
    } else {
      const keyFlash = 'item_gbc_flashlight'
      if (!this.textures.exists(keyFlash)) {
        const g1 = this.make.graphics({}, false)
        g1.fillStyle(GBC_PAL.flashlightBody); g1.fillRect(2, 5, 8, 4)
        g1.fillStyle(GBC_PAL.flashlightGlow); g1.fillRect(9, 4, 4, 6)
        g1.fillStyle(0xffffff); g1.fillRect(12, 5, 2, 4)
        g1.generateTexture(keyFlash, 16, 16)
        g1.destroy()
      }

      const keyFlashDead = 'item_gbc_flashlight_dead'
      if (!this.textures.exists(keyFlashDead)) {
        const g3 = this.make.graphics({}, false)
        g3.fillStyle(GBC_PAL.flashlightBody); g3.fillRect(2, 5, 8, 4)
        g3.fillStyle(0x2c3038); g3.fillRect(9, 4, 4, 6)
        g3.fillStyle(0x1a1d22); g3.fillRect(12, 5, 2, 4)
        g3.generateTexture(keyFlashDead, 16, 16)
        g3.destroy()
      }

      const keyFlower = 'item_gbc_flower'
      if (!this.textures.exists(keyFlower)) {
        const g2 = this.make.graphics({}, false)
        g2.fillStyle(GBC_PAL.flowerStem); g2.fillRect(7, 6, 2, 8)
        g2.fillStyle(GBC_PAL.flowerBloom); g2.fillCircle(8, 5, 3)
        g2.fillStyle(GBC_PAL.grassBg); g2.fillRect(4, 9, 2, 1); g2.fillRect(10, 10, 2, 1)
        g2.generateTexture(keyFlower, 16, 16)
        g2.destroy()
      }
    }
  }
}
