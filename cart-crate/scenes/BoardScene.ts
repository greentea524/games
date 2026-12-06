import Phaser from 'phaser'
import { playerKey, type Facing } from '../sprites'
import { BAR_HEIGHT } from '../hud'
import { DECOR, levelView, placeDecor, surround } from '../decor'
import { cornerFrames, floorFrame, isVoid, sealUnreachable, wallFrame } from '../tiles'
import { TILE, GBC_WIDTH, GBC_HEIGHT, FONT, PAL, sx } from '../constants'
import { GameState } from '../state'
import { CAMPAIGN_LEVELS } from '../levels'
import { SaveSystem, recordHighestUnlocked } from '../save'
import { MoveCommand } from '../commands'
import type { StepRecord } from '../commands'
import type { UIScene } from './UIScene'
import { showRunSummary } from '../../shared/runSummary'
import { shakeFor } from '../../shared/juice'


export interface CrateInstance {
  id: number
  sprite: Phaser.GameObjects.Sprite
  tx: number
  ty: number
  docked: boolean
  destroyed?: boolean
}

/** How much of the screen the HUD's two bars cover. */
const HUD_TOP = BAR_HEIGHT
const HUD_BOTTOM = BAR_HEIGHT

export class BoardScene extends Phaser.Scene {
  private player!: Phaser.GameObjects.Sprite
  private playerTX = 2
  private playerTY = 2
  private facing: Facing = 'down'
  private isMoving = false
  private isHintMode = false
  /**
   * True while the end-of-level summary is up (#66).
   *
   * The board has two long-standing "advance on any input" paths that trigger
   * on `uiBlocking` — a pointerup handler and an update() branch. Both would
   * fire on the same press that dismisses the panel, advancing two levels at
   * once, so while the panel is up it owns the input and they stand down.
   */
  private summaryOpen = false
  private mapWidth = 10
  private mapHeight = 9

  private floorGrid: string[][] = []
  private floorSprites: Phaser.GameObjects.Image[][] = []
  private targetSprites: (Phaser.GameObjects.Image | null)[][] = []
  private targetPulses = new Map<string, Phaser.Tweens.Tween>()
  private targetDitherEvents = new Map<string, Phaser.Time.TimerEvent>()
  private crates: CrateInstance[] = []
  private undoStack: MoveCommand[] = []

  private undoKey!: Phaser.Input.Keyboard.Key
  private undoKeyAlt!: Phaser.Input.Keyboard.Key
  private resetKey!: Phaser.Input.Keyboard.Key
  private escKey!: Phaser.Input.Keyboard.Key
  private hintKey!: Phaser.Input.Keyboard.Key

  constructor() {
    super('board')
  }

  create() {
    this.cameras.main.setBackgroundColor('#0b0f0c')
    this.cameras.main.fadeIn(400, 0, 0, 0)

    this.setupLevelLayout()
    this.renderBoard()

    this.input.keyboard!.createCursorKeys()
    this.input.keyboard!.addKeys('W,A,S,D')

    this.undoKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.Z)
    this.undoKeyAlt = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.X)
    this.resetKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.R)
    this.escKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.ESC)
    this.hintKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.H)

    // Touch Swipe Gestures
    let touchStartX = 0
    let touchStartY = 0
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      touchStartX = pointer.x
      touchStartY = pointer.y
    })
    this.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
      if (this.summaryOpen) return
      if (GameState.uiBlocking) {
        const uiScene = this.scene.get('ui') as UIScene
        if (uiScene && uiScene.isPauseOpen()) return
        this.nextLevel()
        return
      }
      if (this.isMoving) return
      const dx = pointer.x - touchStartX
      const dy = pointer.y - touchStartY
      const minDistance = 15

      if (Math.abs(dx) > Math.abs(dy)) {
        if (Math.abs(dx) > minDistance) {
          if (dx > 0) {
            this.facing = 'right'
            this.tryMovePlayer(1, 0)
          } else {
            this.facing = 'left'
            this.tryMovePlayer(-1, 0)
          }
        }
      } else {
        if (Math.abs(dy) > minDistance) {
          if (dy > 0) {
            this.facing = 'down'
            this.tryMovePlayer(0, 1)
          } else {
            this.facing = 'up'
            this.tryMovePlayer(0, -1)
          }
        }
      }
    })

    if (!this.scene.isActive('ui')) {
      this.scene.launch('ui')
    }
  }

  setupLevelLayout() {
    const levelConfig = CAMPAIGN_LEVELS[GameState.currentLevelIndex] || CAMPAIGN_LEVELS[0]
    this.facing = 'down'
    this.isMoving = false
    this.isHintMode = false
    this.summaryOpen = false
    this.undoStack = []
    GameState.resetStats()

    this.floorGrid = levelConfig.grid.map((row) => row.split(''))
    this.mapHeight = this.floorGrid.length
    this.mapWidth = this.floorGrid[0].length

    for (let y = 0; y < this.mapHeight; y++) {
      for (let x = 0; x < this.mapWidth; x++) {
        if (this.floorGrid[y][x] === 'P') {
          this.playerTX = x
          this.playerTY = y
          this.floorGrid[y][x] = '.'
        } else if (this.floorGrid[y][x] === '+') {
          this.playerTX = x
          this.playerTY = y
          this.floorGrid[y][x] = 'T'
        }
      }
    }
    // Floor outside the walls that nothing can reach is the outside (#165).
    sealUnreachable(this.floorGrid, this.playerTX, this.playerTY)
  }

  getTextureKey(base: string) {
    const mode = GameState.paletteMode
    const world = CAMPAIGN_LEVELS[GameState.currentLevelIndex]?.world || 1
    return mode === 'gbc' ? `${base}_${mode}_w${world}` : `${base}_${mode}`
  }

  renderBoard() {
    const tKey = this.getTextureKey.bind(this)
    const mode = GameState.paletteMode
    this.crates = []
    this.floorSprites = Array(this.mapHeight).fill(null).map(() => Array(this.mapWidth).fill(null))
    this.targetSprites = Array(this.mapHeight).fill(null).map(() => Array(this.mapWidth).fill(null))
    this.targetPulses.clear()
    this.targetDitherEvents.clear()
    let crateIdCounter = 1

    for (let y = 0; y < this.mapHeight; y++) {
      for (let x = 0; x < this.mapWidth; x++) {
        const char = this.floorGrid[y][x]
        const px = x * TILE + TILE / 2
        const py = y * TILE + TILE / 2

        // A wall above puts the floor under it in shade.
        const floor = floorFrame(x, y, y > 0 && this.floorGrid[y - 1][x] === '#')

        if (char === '#') {
          // A wall with no floor beside it is not the edge of anything: left
          // undrawn, so the room sits in the dark instead of in a slab of wall.
          if (!isVoid(this.floorGrid, x, y)) {
            this.floorSprites[y][x] = this.add.image(px, py, tKey('wall'), wallFrame(this.floorGrid, x, y))
            for (const corner of cornerFrames(this.floorGrid, x, y)) {
              this.add.image(px, py, tKey('wallcorner'), corner)
            }
          }
        } else if (char === 'T') {
          this.floorSprites[y][x] = this.add.image(px, py, tKey('floor'), floor)
          // Above the floor of the cells round it: a filled target's glow
          // reaches past its own tile.
          const targetSprite = this.add.image(px, py, tKey('target')).setDepth(1)
          this.targetSprites[y][x] = targetSprite
          this.setTargetEmpty(x, y)
        } else if (char === 'I') {
          this.floorSprites[y][x] = this.add.image(px, py, tKey('ice'))
        } else if (char === 'X') {
          this.floorSprites[y][x] = this.add.image(px, py, tKey('cracked'))
        } else if (char === 'O') {
          this.floorSprites[y][x] = this.add.image(px, py, tKey('hole'))
        } else {
          this.floorSprites[y][x] = this.add.image(px, py, tKey('floor'), floor)
        }

        if (char === 'C' || char === '*') {
          const isTarget = (char === '*')
          this.floorGrid[y][x] = isTarget ? 'T' : '.'
          
          if (isTarget) {
            const targetSprite = this.add.image(px, py, tKey('target')).setDepth(1)
            this.targetSprites[y][x] = targetSprite
            this.setTargetLit(x, y, false, false)
          }
          
          const crateSprite = this.add.sprite(px, py, tKey(isTarget ? 'crate_on' : 'crate')).setDepth(5)
          this.crates.push({
            tx: x,
            ty: y,
            sprite: crateSprite,
            docked: isTarget,
            id: crateIdCounter++,
            destroyed: false,
          })
        }
      }
    }

    this.player = this.add.sprite(
      this.playerTX * TILE + TILE / 2,
      this.playerTY * TILE + TILE / 2,
      playerKey(mode, this.facing)
    ).setDepth(10)

    this.renderSurround()
    this.updateCamera()
  }

  setTile(tx: number, ty: number, char: string) {
    this.floorGrid[ty][tx] = char
    const img = this.floorSprites[ty][tx]
    if (img) {
      if (char === 'O') img.setTexture(this.getTextureKey('hole'))
      else if (char === 'X') img.setTexture(this.getTextureKey('cracked'))
      else if (char === '.') {
        img.setTexture(this.getTextureKey('floor'), floorFrame(tx, ty, ty > 0 && this.floorGrid[ty - 1][tx] === '#'))
      }
    }
  }

  /**
   * Re-textures the board for the palette the player just chose.
   *
   * The chain below is a list of sprite kinds, which means a kind added later
   * and not added here keeps its old palette silently. That is how the decor
   * came to be missed: nothing on screen looked broken, because the floor and
   * the crates *did* switch. `qa:contrast` now asserts that no GBC-keyed art
   * remains on screen in DMG mode (#134), which is what catches the next one.
   */
  reloadPalette() {
    const mode = GameState.paletteMode
    const tKey = this.getTextureKey.bind(this)

    // Every texture here is `<kind>_dmg` or `<kind>_gbc_w<world>`, so the
    // kind is read off the key and the same frame is kept. A kind added later
    // switches without being named here, which is how the decor was missed
    // (#134).
    this.children.each((child: Phaser.GameObjects.GameObject) => {
      if (!(child instanceof Phaser.GameObjects.Image) && !(child instanceof Phaser.GameObjects.Sprite)) return
      const key = child.texture.key
      if (key.startsWith('player_')) {
        child.setTexture(playerKey(mode, this.facing))
        return
      }
      const kind = key.match(/^(.+?)_(?:dmg|gbc_w\d+)$/)?.[1]
      if (kind) child.setTexture(tKey(kind), child.frame.name)
    })

    // Re-apply each pad's glow state (empty pulse vs. satisfied lit).
    this.targetSprites.forEach((row, y) => {
      row.forEach((sprite, x) => {
        if (!sprite) return
        const docked = this.crates.some((c) => !c.destroyed && c.docked && c.tx === x && c.ty === y)
        this.refreshTargetState(x, y, docked)
      })
    })

    this.updateCamera()
    
    this.cameras.main.setBackgroundColor(mode === 'dmg' ? '#0f380f' : '#181818')
  }

  private targetKey(tx: number, ty: number) {
    return `${tx},${ty}`
  }

  private stopTargetEffects(tx: number, ty: number) {
    const key = this.targetKey(tx, ty)
    const pulse = this.targetPulses.get(key)
    if (pulse) {
      pulse.stop()
      this.targetPulses.delete(key)
    }
    const dither = this.targetDitherEvents.get(key)
    if (dither) {
      dither.remove()
      this.targetDitherEvents.delete(key)
    }
  }

  private clearTargetEffects() {
    this.targetPulses.forEach((pulse) => pulse.stop())
    this.targetPulses.clear()
    this.targetDitherEvents.forEach((dither) => dither.remove())
    this.targetDitherEvents.clear()
  }

  private reducedMotion() {
    return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  }

  private setTargetEmpty(tx: number, ty: number) {
    const sprite = this.targetSprites[ty]?.[tx]
    if (!sprite) return
    this.stopTargetEffects(tx, ty)
    sprite.setTexture(this.getTextureKey('target'))
    sprite.setAlpha(1)
    sprite.setScale(1)
    sprite.setFlipX(false)
    if (this.reducedMotion()) return
    const pulse = this.tweens.add({
      targets: sprite,
      alpha: 0.6,
      duration: 1500,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    })
    this.targetPulses.set(this.targetKey(tx, ty), pulse)
  }

  private setTargetLit(tx: number, ty: number, flash: boolean, isWin: boolean) {
    const sprite = this.targetSprites[ty]?.[tx]
    if (!sprite) return
    this.stopTargetEffects(tx, ty)
    sprite.setTexture(this.getTextureKey('target_lit'))
    sprite.setAlpha(1)
    sprite.setScale(1)
    sprite.setFlipX(false)

    if (GameState.paletteMode === 'dmg' && !this.reducedMotion()) {
      // DMG has no colour, so cycle the dither pattern to suggest glow.
      const dither = this.time.addEvent({
        delay: 450,
        loop: true,
        callback: () => sprite.setFlipX(!sprite.flipX),
      })
      this.targetDitherEvents.set(this.targetKey(tx, ty), dither)
    }

    if (flash && !this.reducedMotion()) {
      this.tweens.add({
        targets: sprite,
        scale: isWin ? 1.7 : 1.35,
        duration: isWin ? 320 : 150,
        yoyo: true,
        ease: 'Quad.easeOut',
        onComplete: () => sprite.setScale(1),
      })
    }
  }

  refreshTargetState(tx: number, ty: number, docked: boolean) {
    if (docked) this.setTargetLit(tx, ty, false, false)
    else this.setTargetEmpty(tx, ty)
  }

  private playWinFlourish(tx: number, ty: number) {
    const px = tx * TILE + TILE / 2
    const py = ty * TILE + TILE / 2
    const color = GameState.paletteMode === 'dmg' ? 0x9bbc0f : 0xffff88
    const ring = this.add.graphics().setDepth(20)
    const state = { radius: 2 }

    // Expanding shockwave ring, now sweeping across the whole board.
    this.tweens.add({
      targets: state,
      radius: 96,
      duration: 480,
      ease: 'Quad.easeOut',
      onUpdate: () => {
        ring.clear()
        ring.lineStyle(2, color, Math.max(0, 1 - state.radius / 96))
        ring.strokeCircle(px, py, state.radius)
      },
      onComplete: () => ring.destroy(),
    })

    if (!this.reducedMotion()) {
      // Double full-board flash.
      const { r, g, b } = Phaser.Display.Color.IntegerToRGB(color)
      this.cameras.main.flash(300, r, g, b)
      this.time.delayedCall(170, () => this.cameras.main.flash(180, r, g, b))

      // Confetti bursting out of every docked crate.
      this.spawnCrateConfetti()
    }

    this.crates.forEach((c) => {
      if (!c.destroyed && c.docked) {
        const sprite = this.targetSprites[c.ty]?.[c.tx]
        if (sprite) {
          this.tweens.add({
            targets: sprite,
            scale: 1.35,
            duration: 140,
            yoyo: true,
            ease: 'Sine.easeInOut',
          })
        }
      }
    })
  }

  private spawnCrateConfetti() {
    const texKey = 'confetti'
    if (!this.textures.exists(texKey)) {
      const g = this.make.graphics({ x: 0, y: 0 }, false)
      g.fillStyle(0xffffff, 1)
      g.fillRect(0, 0, 3, 3)
      g.generateTexture(texKey, 3, 3)
      g.destroy()
    }

    const colors = GameState.paletteMode === 'dmg'
      ? [0x9bbc0f, 0x8bac0f, 0x306230]
      : [0xff6b6b, 0xffd93d, 0x6bcb77, 0x4d96ff, 0xff9ff3, 0xffffff]

    const sources = this.crates.filter((c) => !c.destroyed && c.docked)

    sources.forEach((c, i) => {
      this.time.delayedCall(i * 40, () => {
        const cx = c.tx * TILE + TILE / 2
        const cy = c.ty * TILE + TILE / 2
        const emitter = this.add.particles(cx, cy, texKey, {
          speed: { min: sx(60), max: sx(150) },
          angle: { min: 0, max: 360 },
          gravityY: sx(260),
          lifespan: { min: 500, max: 900 },
          quantity: 16,
          scale: { start: 1, end: 0.3 },
          rotate: { min: 0, max: 360 },
          alpha: { start: 1, end: 0 },
          tint: colors,
          emitting: false,
        }).setDepth(30)
        emitter.explode(16)
        this.time.delayedCall(1100, () => emitter.destroy())
      })
    })
  }

  /**
   * Frames the level.
   *
   * What is framed is the part that is drawn, not the whole grid (#161):
   * levels are padded with rows of wall that are no longer drawn, and a room
   * centred as if they were sits against the top of the screen with its upper
   * wall under the HUD.
   *
   * A level that fits between the HUD's two bars is centred there. One that
   * fits the screen but not that gap is centred on the screen, its outer wall
   * under the bars as before: counting the bars against it would make eleven
   * more levels scroll. One larger than the screen scrolls with the fox, as
   * it always did.
   */
  private updateCamera() {
    const view = this.view()
    if (view.follows) {
      const mapPixelWidth = this.mapWidth * TILE
      const mapPixelHeight = this.mapHeight * TILE
      this.cameras.main.setBounds(0, 0, Math.max(GBC_WIDTH, mapPixelWidth), Math.max(GBC_HEIGHT, mapPixelHeight))
      this.cameras.main.startFollow(this.player, true, 0.1, 0.1)
      return
    }
    this.cameras.main.setBounds(view.scrollX, view.scrollY, GBC_WIDTH, GBC_HEIGHT)
    this.cameras.main.stopFollow()
    this.cameras.main.setScroll(view.scrollX, view.scrollY)
  }

  private view() {
    return levelView(this.floorGrid, { width: GBC_WIDTH, height: GBC_HEIGHT }, { top: HUD_TOP, bottom: HUD_BOTTOM })
  }

  /**
   * The warehouse outside the level (#163): a dim floor under every cell the
   * camera can show that is not part of the level, and shelves, a tool rack,
   * barrels and boxes on some of them. Chosen from the level's number, so a
   * level always looks the same. Below everything in the level.
   */
  private renderSurround() {
    const level = CAMPAIGN_LEVELS[GameState.currentLevelIndex] || CAMPAIGN_LEVELS[0]
    const cells = surround(this.floorGrid, this.view(), { width: GBC_WIDTH, height: GBC_HEIGHT })
    for (const { x, y } of cells) {
      this.add
        .image(x * TILE + TILE / 2, y * TILE + TILE / 2, this.getTextureKey('decorfloor'), (((x + y) % 2) + 2) % 2)
        .setDepth(-2)
    }
    for (const { x, y, kind } of placeDecor(this.floorGrid, cells, level.id)) {
      this.add.image(x * TILE + TILE / 2, y * TILE + TILE / 2, this.getTextureKey('decor'), DECOR[kind]).setDepth(-1)
    }
  }

  /**
   * Gives a crate the picture for where it stands (#162).
   *
   * A crate on its target used to be the same crate with a tint over it. It
   * is its own picture now — brass frame, green slats, a tick on the label —
   * so it differs in shape as well as colour, on the green screen too.
   */
  showCrateHome(crate: { sprite: Phaser.GameObjects.Sprite; docked: boolean }) {
    crate.sprite.setTexture(this.getTextureKey(crate.docked ? 'crate_on' : 'crate'))
  }

  setPlayerPos(tx: number, ty: number, facing: Facing) {
    const mode = GameState.paletteMode
    this.playerTX = tx
    this.playerTY = ty
    this.facing = facing
    this.player.setPosition(tx * TILE + TILE / 2, ty * TILE + TILE / 2)
    this.player.setTexture(playerKey(mode, facing))
  }

  undoMove() {
    if (this.isMoving || this.undoStack.length === 0) return
    const cmd = this.undoStack.pop()
    if (!cmd) return

    cmd.undo()
    if (cmd.record.crate) {
      GameState.pushesCount = Math.max(0, GameState.pushesCount - 1)
    }
    GameState.movesCount = Math.max(0, GameState.movesCount - 1)
    GameState.uiBlocking = false

    const uiScene = this.scene.get('ui') as UIScene
    if (uiScene) {
      // no-op, victory banner removed
    }
  }

  resetLevel() {
    if (this.isMoving) return
    this.clearTargetEffects()
    this.children.removeAll()
    this.setupLevelLayout()
    this.renderBoard()

    const uiScene = this.scene.get('ui') as UIScene
    if (uiScene) {
      // no-op
    }
  }

  nextLevel() {
    if (GameState.currentLevelIndex < CAMPAIGN_LEVELS.length - 1) {
      GameState.currentLevelIndex++
      this.resetLevel()
    } else {
      this.scene.start('levelselect')
    }
  }

  update() {
    if (Phaser.Input.Keyboard.JustDown(this.escKey)) {
      const uiScene = this.scene.get('ui') as UIScene
      if (uiScene) uiScene.togglePauseMenu()
      return
    }

    if (GameState.uiBlocking) {
      if (this.summaryOpen) return
      const uiScene = this.scene.get('ui') as UIScene
      if (uiScene && uiScene.isPauseOpen()) return

      const kb = this.input.keyboard!
      if (
        Phaser.Input.Keyboard.JustDown(this.undoKey) ||
        Phaser.Input.Keyboard.JustDown(this.undoKeyAlt) ||
        Phaser.Input.Keyboard.JustDown(this.resetKey) ||
        kb.addKey('SPACE').isDown ||
        kb.addKey('ENTER').isDown
      ) {
        this.nextLevel()
      }
      return
    }

    if (Phaser.Input.Keyboard.JustDown(this.undoKey) || Phaser.Input.Keyboard.JustDown(this.undoKeyAlt)) {
      this.undoMove()
      return
    }

    if (Phaser.Input.Keyboard.JustDown(this.resetKey)) {
      this.resetLevel()
      return
    }

    if (Phaser.Input.Keyboard.JustDown(this.hintKey)) {
      this.toggleHint()
      return
    }

    if (this.isMoving) return

    const kb = this.input.keyboard!
    let dx = 0
    let dy = 0
    let nextFacing = this.facing

    const left = kb.addKey('LEFT').isDown || kb.addKey('A').isDown
    const right = kb.addKey('RIGHT').isDown || kb.addKey('D').isDown
    const up = kb.addKey('UP').isDown || kb.addKey('W').isDown
    const down = kb.addKey('DOWN').isDown || kb.addKey('S').isDown

    if (left) {
      dx = -1
      nextFacing = 'left'
    } else if (right) {
      dx = 1
      nextFacing = 'right'
    } else if (up) {
      dy = -1
      nextFacing = 'up'
    } else if (down) {
      dy = 1
      nextFacing = 'down'
    }

    if (dx !== 0 || dy !== 0) {
      this.facing = nextFacing
      this.tryMovePlayer(dx, dy)
    }
  }

  private tryMovePlayer(dx: number, dy: number) {
    let finalPlayerTX = this.playerTX + dx
    let finalPlayerTY = this.playerTY + dy
    const mode = GameState.paletteMode

    if (finalPlayerTX < 0 || finalPlayerTX >= this.mapWidth || finalPlayerTY < 0 || finalPlayerTY >= this.mapHeight) {
      this.player.setTexture(playerKey(mode, this.facing))
      return
    }

    const destTile = this.floorGrid[finalPlayerTY][finalPlayerTX]
    if (destTile === '#' || destTile === 'O') {
      this.player.setTexture(playerKey(mode, this.facing))
      return
    }

    const crateAtTarget = this.crates.find((c) => !c.destroyed && c.tx === finalPlayerTX && c.ty === finalPlayerTY)
    
    let crateFell = false
    let pushTX = -1
    let pushTY = -1

    if (crateAtTarget) {
      pushTX = finalPlayerTX + dx
      pushTY = finalPlayerTY + dy

      if (pushTX < 0 || pushTX >= this.mapWidth || pushTY < 0 || pushTY >= this.mapHeight) {
        this.player.setTexture(playerKey(mode, this.facing))
        return
      }

      let pushTile = this.floorGrid[pushTY][pushTX]
      if (pushTile === '#') {
        this.player.setTexture(playerKey(mode, this.facing))
        return
      }

      while (pushTile === 'I') {
        const nextTX = pushTX + dx
        const nextTY = pushTY + dy
        if (nextTX < 0 || nextTX >= this.mapWidth || nextTY < 0 || nextTY >= this.mapHeight) break
        const nextTile = this.floorGrid[nextTY][nextTX]
        if (nextTile === '#' || this.crates.some((c) => !c.destroyed && c.tx === nextTX && c.ty === nextTY)) break
        pushTX = nextTX
        pushTY = nextTY
        pushTile = nextTile
        if (pushTile === 'O') break // Slide into hole
      }

      const crateAtPush = this.crates.find((c) => !c.destroyed && c.tx === pushTX && c.ty === pushTY)
      if (crateAtPush) {
        this.player.setTexture(playerKey(mode, this.facing))
        return
      }

      if (pushTile === 'O') {
        crateFell = true
      }
    }

    while (this.floorGrid[finalPlayerTY][finalPlayerTX] === 'I') {
      const nextTX = finalPlayerTX + dx
      const nextTY = finalPlayerTY + dy
      if (nextTX < 0 || nextTX >= this.mapWidth || nextTY < 0 || nextTY >= this.mapHeight) break
      if (crateAtTarget && nextTX === pushTX && nextTY === pushTY && !crateFell) break
      const nextTile = this.floorGrid[nextTY][nextTX]
      if (nextTile === '#' || nextTile === 'O' || this.crates.some(c => !c.destroyed && c.tx === nextTX && c.ty === nextTY)) break
      finalPlayerTX = nextTX
      finalPlayerTY = nextTY
    }

    const crackedTiles: { tx: number; ty: number }[] = []
    
    if (this.floorGrid[this.playerTY][this.playerTX] === 'X') {
      this.setTile(this.playerTX, this.playerTY, 'O')
      crackedTiles.push({ tx: this.playerTX, ty: this.playerTY })
    }

    if (crateAtTarget && this.floorGrid[crateAtTarget.ty][crateAtTarget.tx] === 'X') {
      this.setTile(crateAtTarget.tx, crateAtTarget.ty, 'O')
      crackedTiles.push({ tx: crateAtTarget.tx, ty: crateAtTarget.ty })
    }

    const record: StepRecord = {
      playerPrevTX: this.playerTX,
      playerPrevTY: this.playerTY,
      playerNextTX: finalPlayerTX,
      playerNextTY: finalPlayerTY,
      facing: this.facing,
      crate: crateAtTarget || null,
      cratePrevTX: crateAtTarget ? crateAtTarget.tx : null,
      cratePrevTY: crateAtTarget ? crateAtTarget.ty : null,
      crateNextTX: crateAtTarget ? pushTX : null,
      crateNextTY: crateAtTarget ? pushTY : null,
      cratePrevDocked: crateAtTarget ? crateAtTarget.docked : null,
      crateNextDocked: crateAtTarget ? (this.floorGrid[pushTY][pushTX] === 'T' && !crateFell) : null,
      crackedTiles,
      crateDestroyed: crateFell,
    }

    this.isMoving = true
    this.playerTX = finalPlayerTX
    this.playerTY = finalPlayerTY
    
    if (crateAtTarget) {
      crateAtTarget.tx = pushTX
      crateAtTarget.ty = pushTY

      if (!crateFell) {
        const isTarget = this.floorGrid[pushTY][pushTX] === 'T'
        crateAtTarget.docked = isTarget
        this.showCrateHome(crateAtTarget)
      }

      // If the crate was docked and is now pushed off, the pad reverts to pulsing.
      if (!crateFell && record.cratePrevDocked && !crateAtTarget.docked && record.cratePrevTX !== null && record.cratePrevTY !== null) {
        this.setTargetEmpty(record.cratePrevTX, record.cratePrevTY)
      }
    }

    // Leaning into the crate while it moves, mid-stride otherwise; `finishMove`
    // stands the fox up again.
    this.player.setTexture(playerKey(mode, this.facing, crateAtTarget ? 'push' : 'step'))

    const playerPX = finalPlayerTX * TILE + TILE / 2
    const playerPY = finalPlayerTY * TILE + TILE / 2

    import('../audio').then(a => crateAtTarget ? a.playPush() : a.playMove())

    this.tweens.add({
      targets: this.player,
      x: playerPX,
      y: playerPY,
      duration: 140,
      ease: 'Quad.easeOut',
    })

    if (crateAtTarget) {
      const cratePX = pushTX * TILE + TILE / 2
      const cratePY = pushTY * TILE + TILE / 2

      this.tweens.add({
        targets: crateAtTarget.sprite,
        x: cratePX,
        y: cratePY,
        duration: 140,
        ease: 'Quad.easeOut',
        onComplete: () => {
          if (crateFell) {
            import('../audio').then(a => a.playFall())
            const fallShake = shakeFor('hit', this.reducedMotion())
            if (fallShake.duration > 0) this.cameras.main.shake(fallShake.duration, fallShake.intensity)
            this.tweens.add({
              targets: crateAtTarget.sprite,
              scale: 0,
              duration: 200,
              onComplete: () => {
                crateAtTarget.sprite.setVisible(false)
                crateAtTarget.destroyed = true
                this.setTile(pushTX, pushTY, '.')
                this.finishMove(record)
              }
            })
          } else {
            if (crateAtTarget.docked) {
              import('../audio').then(a => a.playDock())
              // A crate coming down on its target is the closest thing this
              // puzzle has to an impact: the pop below already says so in
              // scale, and the jolt says it in the camera . Gated, since
              // it is movement the player did not ask for.
              const dockShake = shakeFor('hit', this.reducedMotion())
              if (dockShake.duration > 0) this.cameras.main.shake(dockShake.duration, dockShake.intensity)
              const totalTargets = this.floorGrid.flat().filter((t) => t === 'T').length
              const dockedCount = this.crates.filter((c) => !c.destroyed && c.docked).length
              const isWin = totalTargets > 0 && dockedCount === totalTargets
              this.setTargetLit(pushTX, pushTY, true, isWin)
              if (isWin) this.playWinFlourish(pushTX, pushTY)
              this.tweens.add({
                targets: crateAtTarget.sprite,
                scale: 1.2,
                duration: 80,
                yoyo: true,
                ease: 'Sine.easeInOut'
              })
            }
            this.finishMove(record)
          }
        },
      })
    } else {
      this.time.delayedCall(140, () => {
        this.finishMove(record)
      })
    }
  }

  private finishMove(record: StepRecord) {
    this.isMoving = false
    this.player.setTexture(playerKey(GameState.paletteMode, this.facing))
    GameState.movesCount++
    if (record.crate) GameState.pushesCount++
    this.undoStack.push(new MoveCommand(this, record))
    this.checkWinCondition()
    
    if (this.isHintMode && !this.isMoving) {
      this.showHint()
    }
  }

  private checkWinCondition() {
    const totalTargets = this.floorGrid.flat().filter((tile) => tile === 'T').length
    const dockedCrates = this.crates.filter((c) => !c.destroyed && c.docked).length

    if (totalTargets > 0 && dockedCrates === totalTargets) {
      GameState.uiBlocking = true
      // Claimed here, not when the panel opens ~900ms later at the end of the
      // victory bounce. The advance-on-any-input paths key off `uiBlocking`,
      // so that gap was a window in which a tap cleared the level immediately
      // *and* left the fade to clear the next one — two stages from one press.
      // A touch player taps during the bounce constantly; on a keyboard you
      // would have to press a key during the animation to see it (#97).
      this.summaryOpen = true
      const levelConfig = CAMPAIGN_LEVELS[GameState.currentLevelIndex] || CAMPAIGN_LEVELS[0]
      // Read before saving: afterwards `bestMoves` includes this attempt, and
      // every clear would look like a personal best.
      const previous = SaveSystem.getLevelData(levelConfig.id)
      const moves = GameState.movesCount
      const stars = SaveSystem.saveLevelCompletion(levelConfig.id, moves, levelConfig.parMoves)
      const isBest = !previous.completed || moves < previous.bestMoves

      const nextLevel = GameState.currentLevelIndex + 1
      if (nextLevel < CAMPAIGN_LEVELS.length) recordHighestUnlocked(nextLevel)

      import('../audio').then(a => a.playWin())

      // 3 bouncy jumps for joy
      this.tweens.add({
        targets: this.player,
        y: this.player.y - sx(8),
        yoyo: true,
        repeat: 2,
        duration: 150,
        ease: 'Sine.easeInOut',
        onComplete: () => {
          // The level used to fade straight into the next one, so the numbers
          // it already tracked — moves against par, stars, your best — were
          // never shown (#66).
          // The HUD is its own scene and renders above anything added here.
          this.scene.setVisible(false, 'ui')
          // Stars as a plain count, not glyphs: Press Start 2P has no U+2605,
          // so a row of them falls back to another face mid-panel.
          showRunSummary(this, {
            title: `LEVEL ${levelConfig.id} CLEAR`,
            palette: PAL,
            screen: { width: GBC_WIDTH, height: GBC_HEIGHT },
            stats: [
              { label: 'MOVES', value: `${moves}`, highlight: isBest },
              { label: 'PAR', value: `${levelConfig.parMoves}` },
              { label: 'STARS', value: `${stars}/3` },
              {
                label: 'BEST',
                value: `${isBest ? moves : previous.bestMoves}`,
              },
            ],
            onDismiss: () => {
              // `summaryOpen` deliberately stays true here; `setupLevelLayout`
              // clears it when the next level builds.
              //
              // The panel dismisses on pointerdown. Clearing the gate here left
              // the matching *pointerup* — same tap, milliseconds later — to
              // find it already false and run the advance-on-any-input path on
              // top of the fade, so a tap cleared two levels at once. Keyboard
              // never saw it, because Z produces no pointerup (#97).
              this.scene.setVisible(true, 'ui')
              this.cameras.main.fadeOut(400, 0, 0, 0)
            },
          })
        }
      })

      this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
        GameState.currentLevelIndex++
        if (GameState.currentLevelIndex >= CAMPAIGN_LEVELS.length) {
          GameState.currentLevelIndex = 0
          this.scene.start('mainmenu')
        } else {
          this.scene.restart()
        }
      })
    }
  }

  skipLevel() {
    if (GameState.uiBlocking) return
    GameState.uiBlocking = true

    const nextLevel = GameState.currentLevelIndex + 1
    if (nextLevel < CAMPAIGN_LEVELS.length) recordHighestUnlocked(nextLevel)

    this.cameras.main.fadeOut(400, 0, 0, 0)
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      GameState.currentLevelIndex++
      if (GameState.currentLevelIndex >= CAMPAIGN_LEVELS.length) {
        GameState.currentLevelIndex = 0
        this.scene.start('mainmenu')
      } else {
        this.scene.restart()
      }
    })
  }

  hintOn() {
    return this.isHintMode
  }

  /** H on a keyboard; the pause panel's HINT row on a phone (#164). */
  toggleHint() {
    this.isHintMode = !this.isHintMode
    if (this.isHintMode) this.showHint()
    else this.showToast('HINT MODE OFF')
  }

  showHint() {
    if (this.isMoving || GameState.uiBlocking) return
    const levelConfig = CAMPAIGN_LEVELS[GameState.currentLevelIndex]
    if (!levelConfig || !levelConfig.solution) {
      this.showToast('NO HINT AVAILABLE')
      this.isHintMode = false
      return
    }

    // Build the string of moves the player has made
    let path = ''
    for (const cmd of this.undoStack) {
      if (cmd.record.playerNextTX > cmd.record.playerPrevTX) path += 'R'
      else if (cmd.record.playerNextTX < cmd.record.playerPrevTX) path += 'L'
      else if (cmd.record.playerNextTY > cmd.record.playerPrevTY) path += 'D'
      else if (cmd.record.playerNextTY < cmd.record.playerPrevTY) path += 'U'
    }

    if (!levelConfig.solution.startsWith(path)) {
      this.showToast('UNDO TO GET BACK ON TRACK')
      return
    }

    if (path.length >= levelConfig.solution.length) {
      return // Already solved
    }

    const nextMove = levelConfig.solution[path.length]
    let arrowAngle = 0
    if (nextMove === 'R') arrowAngle = 0
    if (nextMove === 'D') arrowAngle = 90
    if (nextMove === 'L') arrowAngle = 180
    if (nextMove === 'U') arrowAngle = -90

    // Draw the glowing arrow on the player
    const arrow = this.add.graphics()
    arrow.fillStyle(0xffcc00, 1)
    
    // Draw a simple triangle arrow
    arrow.beginPath()
    arrow.moveTo(-6, -6)
    arrow.lineTo(6, 0)
    arrow.lineTo(-6, 6)
    arrow.closePath()
    arrow.fillPath()

    arrow.x = this.player.x
    arrow.y = this.player.y
    arrow.angle = arrowAngle
    arrow.setDepth(200)

    import('../audio').then(a => a.playMenuSelect())

    this.tweens.add({
      targets: arrow,
      alpha: 0,
      y: arrow.y + (nextMove === 'U' ? -9 : nextMove === 'D' ? 9 : 0),
      x: arrow.x + (nextMove === 'L' ? -9 : nextMove === 'R' ? 9 : 0),
      duration: 1000,
      ease: 'Quad.easeOut',
      onComplete: () => arrow.destroy()
    })
  }

  showToast(msg: string) {
    const toast = this.add.text(this.cameras.main.worldView.centerX, this.cameras.main.worldView.centerY - sx(20), msg, {
      fontFamily: FONT,
      fontSize: '8px',
      color: '#ffcc00',
      backgroundColor: '#0f380f',
      padding: { x: 4, y: 2 },
      resolution: 2,
    }).setOrigin(0.5).setDepth(300)

    this.tweens.add({
      targets: toast,
      alpha: 0,
      y: toast.y - sx(10),
      delay: 1000,
      duration: 500,
      onComplete: () => toast.destroy()
    })
  }
}
