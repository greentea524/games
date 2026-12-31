import Phaser from 'phaser'
import { sfx, music, isMuted, ownMute, setMuted } from '../audio'
import { playNow } from '../clock'
import {
  GBC_WIDTH,
  GBC_HEIGHT,
  VIEW_ZOOM,
  PLAY_TOP,
  PLAY_HEIGHT,
  VIEW_WIDTH,
  VIEW_HEIGHT,
  GLOW,
  FUEL,
  DASH,
  JUMP_ASSIST,
  WALL,
  DECO,
  FIREFLY,
  SIGNPOST,
  PAL,
} from '../constants'
import { Darkness, type Light } from '../../shared/lighting'
import { STAGE_KEYS, stageFor, stageIndex } from '../stages'
import {
  ART_SCALE, BIOMES, GLOOM_ALPHA, LIGHT_RINGS, PARALLAX, TILE_PX, WARM_GLOW, biomeFor, frameFor, neighbourMask,
  type ForestPalette, type Layer,
} from '../forest'
import { zoomInset } from '../../shared/darkness'
import { KEEPER_BODY, worldSize } from '../sprites'
import { prefersReducedMotion } from '../../shared/motion'
import { JUICE, hitStopMs, shakeFor, squashAt } from '../../shared/juice'
import { loadProgress, saveProgress } from '../progress'
import { flushSaves } from '../../shared/storage'
import { showRunSummary, formatRunTime } from '../../shared/runSummary'
import type { HudScene, HudToast } from './HudScene'

// Tuned to the KAN-110 movement budget: single jump ~2.8 tiles,
// double jump ~5.6 tiles, so the 5-tile cliff gate needs the Ember lantern.
const RUN_SPEED = 60
const JUMP_VELOCITY = -150
const LIGHT_TOUCH_DISTANCE = 10
const SPAWN_POINT = { x: 16, y: 120 }
// Was the size of the 'brushBig' texture, which lanterns stamped unscaled.
const LANTERN_GLOW_RADIUS = 28
/** What a picture is shown at: they are drawn at two pixels to a unit. */
const ART = 1 / ART_SCALE

interface Lantern {
  name: string
  sprite: Phaser.GameObjects.Image
  lit: boolean
}

export class PlayScene extends Phaser.Scene {
  private player!: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys
  private darkness!: Darkness
  private lanterns: Lantern[] = []
  /** Ambient fireflies (#65); rebuilt with each level. */
  /** The three layers of forest behind the level, and how far each follows. */
  private backdrop: { sprite: Phaser.GameObjects.TileSprite; follow: number }[] = []
  /** Hanging vines, each a chain that sways from where it is rooted (#172). */
  private vines: Phaser.GameObjects.Container[] = []
  /** The warm light the keeper carries; see `addGlow`. */
  private keeperGlow!: Phaser.GameObjects.Image
  private forest!: ForestPalette
  private fireflies: {
    sprite: Phaser.GameObjects.Image
    homeX: number
    homeY: number
    phase: number
    lantern: Lantern
  }[] = []
  private dashKey!: Phaser.Input.Keyboard.Key
  private jumpKey!: Phaser.Input.Keyboard.Key
  private enterKey!: Phaser.Input.Keyboard.Key
  private escKey!: Phaser.Input.Keyboard.Key
  private shiftKey!: Phaser.Input.Keyboard.Key
  private hasDoubleJump = false
  private hasDash = false
  private hasWallCling = false
  private totalLanternsLit = 0
  private jumpsLeft = 0
  private facing = 1
  private won = false
  private justResumed = false
  
  private levelKey = 'level1'
  
  init(data: any) {
    this.levelKey = data?.levelKey || 'level1'
    this.hasDoubleJump = data?.hasDoubleJump || false
    this.hasDash = data?.hasDash || false
    this.hasWallCling = data?.hasWallCling || false
    this.totalLanternsLit = data?.totalLanternsLit || 0
  }
  
  // Wall-cling state (KAN-115)
  private lastWallAt = -Infinity
  private lastWallDir = 0
  private wallJumpLockUntil = 0
  // Jump assist (coyote time + input buffer)
  private lastGroundedAt = 0
  private jumpBufferedUntil = 0
  // Dash state (KAN-114)
  private dashingUntil = 0
  private dashCooldownUntil = 0
  private dashBufferedUntil = 0
  private airDashUsed = false
  private respawnPoint = { ...SPAWN_POINT }
  /** When the keeper last landed hard enough to squash, in scene time. */
  private landedAt = -Infinity
  /** Fastest the keeper has fallen since leaving the ground, px/s. */
  private fallSpeed = 0
  /** Whether the keeper was on the ground last frame. */
  private wasGrounded = true
  /** 1 at rest, below 1 mid-squash. */
  private squashNow = 1
  /**
   * Lantern fuel remaining, in ms (#70). Drains on a timer rather than on
   * movement, so standing still is not a way to conserve it.
   */
  // Annotated: `FUEL.maxMs` is a literal type through `as const`, so an
  // inferred field would be typed `30000` and reject every later assignment.
  private fuelMs: number = FUEL.maxMs
  /** So the low-fuel cue sounds once per tank, not once per frame. */
  private lowFuelCued = false
  private flasks: { sprite: Phaser.GameObjects.Image; taken: boolean }[] = []
  /** Wall-clock start of this level's play segment, banked by persist() (#66). */
  private segmentStartedAt = 0
  private runElapsedMs = 0
  private deaths = 0
  
  private dashParticles!: Phaser.GameObjects.Particles.ParticleEmitter
  private sparkParticles!: Phaser.GameObjects.Particles.ParticleEmitter
  private groundLayer!: Phaser.Tilemaps.TilemapLayer
  private crumbleGroup!: Phaser.Physics.Arcade.StaticGroup
  /** The count, the gauge and the messages: a scene of their own (#171). */
  private hud!: HudScene
  private guidanceArrow!: Phaser.GameObjects.Image
  private introHint: HudToast | null = null

  constructor() {
    super('play')
  }

  create() {
    const saved = loadProgress()
    this.runElapsedMs = saved.elapsedMs
    this.deaths = saved.deaths
    this.segmentStartedAt = playNow()
    this.persist()
    music.play('adventure')
    // The forest is drawn at `VIEW_ZOOM`; nothing under the camera changes.
    // And between the HUD's two bars (#174), so nothing is laid over it.
    this.cameras.main.setViewport(0, PLAY_TOP, GBC_WIDTH, PLAY_HEIGHT).setZoom(VIEW_ZOOM)
    this.cameras.main.fadeIn(500, 0, 0, 0)
    // The HUD is not magnified with it. `prepare` first: on a level that
    // follows another, the last level's HUD is still up for one more frame.
    this.hud = this.scene.get('hud') as HudScene
    this.hud.prepare()
    this.scene.launch('hud')
    this.events.once('shutdown', () => this.scene.stop('hud'))
    
    this.won = false
    this.jumpsLeft = 0
    this.dashingUntil = 0
    this.dashCooldownUntil = 0
    this.airDashUsed = false

    const map = this.make.tilemap({ key: this.levelKey })
    const tileset = map.addTilesetImage('tiles', 'tiles')!
    const ground = map.createLayer('ground', tileset)!
    ground.setCollisionBetween(1, 8)
    this.groundLayer = ground
    // The map's own layer is what the keeper stands on and is not what is
    // drawn (#172): `drawStone` paints the level over it, piece by piece.
    ground.setVisible(false)
    const biome = biomeFor(this.levelKey)
    this.forest = BIOMES[biome]
    this.cameras.main.setBackgroundColor(this.forest.void)
    this.drawStone(map, ground, biome)

    // Title and spawn come from the shared stage list (#88); they used to be
    // an if-chain here, which is one of the five places a new stage had to be
    // registered.
    const stage = stageFor(this.levelKey)
    const spawnX = stage.spawnX
    const spawnY = stage.spawnY
    const title = stage.title

    // Dim, not black (#172): see `GLOOM_ALPHA`.
    const initialDarkness = GLOOM_ALPHA[this.levelKey] ?? 0.6

    this.createBackground(map)
    this.decorate(map, ground)
    this.placeSignposts(map, ground)

    this.player = this.physics.add.sprite(spawnX, spawnY, 'player_idle')
    // The keeper is drawn taller and wider than they are (#173). The box is
    // the six units square it always was, at the picture's foot; the picture
    // is at two pixels to a unit, as all the art is.
    this.player.setScale(ART)
    this.player.body.setSize(KEEPER_BODY.width, KEEPER_BODY.height).setOffset(KEEPER_BODY.offsetX, KEEPER_BODY.offsetY)
    // Placed by the box's middle, which is where the old picture's was: every
    // spawn and respawn point in the game is written for that.
    this.player.setOrigin(
      (KEEPER_BODY.offsetX + KEEPER_BODY.width / 2) / this.player.width,
      (KEEPER_BODY.offsetY + KEEPER_BODY.height / 2) / this.player.height,
    )
    this.player.setCollideWorldBounds(true)
    this.physics.add.collider(this.player, ground)

    if (!this.anims.exists('walk')) this.anims.create({
      key: 'walk',
      frames: [
        { key: 'player_walk1' },
        { key: 'player_idle' },
        { key: 'player_walk2' },
        { key: 'player_idle' },
      ],
      frameRate: 10,
      repeat: -1
    })

    this.dashParticles = this.add.particles(0, 0, 'particle', {
      lifespan: 200,
      alpha: { start: 1, end: 0 },
      scale: { start: 1, end: 0 },
      emitting: false
    })

    this.sparkParticles = this.add.particles(0, 0, 'spark', {
      lifespan: 300,
      speed: { min: 20, max: 50 },
      angle: { min: 0, max: 360 },
      alpha: { start: 1, end: 0 },
      emitting: false
    })

    // Default TILE_BIAS (16) lets a jump that peaks just below a ledge
    // corner-snap on top, breaking ability gates. 8 still covers our max
    // fall speed (~3.5px/frame) with margin.
    this.physics.world.TILE_BIAS = 8
    this.physics.world.setBounds(0, 0, map.widthInPixels, map.heightInPixels)
    this.cameras.main.setBounds(0, 0, map.widthInPixels, map.heightInPixels)
    const cameraOffsetY = this.levelKey === 'level3' ? -30 : 0
    this.cameras.main.startFollow(this.player, true, 0.1, 0.1, 0, cameraOffsetY)

    this.crumbleGroup = this.physics.add.staticGroup()
    this.lanterns = []
    const mapObjects = map.getObjectLayer('lanterns')?.objects ?? []
    
    for (const obj of mapObjects) {
      if (obj.name === 'mushroom') {
        const m = this.add.image(obj.x! + 6, obj.y! - 4, 'bouncy_shroom').setScale(ART)
        m.setDepth(-0.1) // drawn as decoration behind player but in front of background
      } else if (obj.name === 'crumble') {
        // Planks, end to end, the size of the box the map gives: it was a
        // brown rectangle.
        const c = this.add
          .tileSprite(obj.x!, obj.y!, obj.width!, obj.height!, 'crumble_plank')
          .setOrigin(0, 1)
          .setTileScale(ART)
        this.crumbleGroup.add(c)
      } else {
        const isHeartTree = obj.name === 'heart_tree'
        const texture = isHeartTree ? 'heart_tree_graphic' : 'lanternUnlit'
        const sprite = this.add.image(obj.x!, obj.y!, texture).setScale(ART)
        if (isHeartTree) {
          sprite.setOrigin(0.5, 1)
          sprite.setDepth(-0.5)
        }
        this.lanterns.push({
          name: obj.name,
          sprite: sprite,
          lit: false,
        })
        
        if (!isHeartTree) {
          this.tweens.add({
            targets: sprite,
            y: sprite.y - 3,
            yoyo: true,
            repeat: -1,
            duration: Phaser.Math.Between(1200, 1600),
            ease: 'Sine.easeInOut'
          })
        }
      }
    }

    // Oil flasks (#70) live in their own object layer rather than in
    this.spawnFireflies()

    // `lanterns`. Membership of that layer is decided by exclusion — anything
    // not a mushroom, a crumble or the heart tree is a lantern — so a flask
    // dropped in there would silently count toward the stage's lantern total
    // and the "all lanterns lit" gate.
    this.flasks = []
    for (const obj of map.getObjectLayer('flasks')?.objects ?? []) {
      const sprite = this.add.image(obj.x!, obj.y!, 'oil_flask').setScale(ART)
      this.tweens.add({
        targets: sprite,
        y: sprite.y - 2,
        yoyo: true,
        repeat: -1,
        duration: Phaser.Math.Between(1100, 1500),
        ease: 'Sine.easeInOut',
      })
      this.flasks.push({ sprite, taken: false })
    }

    this.physics.add.collider(this.player, this.crumbleGroup, this.onCrumbleTouch, undefined, this)

    this.cursors = this.input.keyboard!.createCursorKeys()
    this.dashKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.X)
    this.jumpKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.Z)
    this.enterKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.ENTER)

    if (ownMute) {
      const mKey = this.input.keyboard!.addKey('M')
      mKey.on('down', () => setMuted(!isMuted()))
    }
    // Not captured (#218). Phaser cancels the default of every key it
    // captures, and Playables forbids cancelling Esc: on Safari it is how a
    // player leaves full screen. The key is still read here every frame.
    this.escKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.ESC, false)
    this.shiftKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.SHIFT)

    // The same Enter/Esc/Shift press that resumes from the pause overlay
    // is still queued in Phaser and flushes as a JustDown on the first
    // update after resume — which would instantly re-open the overlay.
    // Swallow it (see the guard at the top of update()).
    this.events.on('resume', () => {
      this.justResumed = true
    })

    // Fuel gauge (#70), on the HUD. A gauge rather than the
    // carried-lantern-dimming the issue preferred: the player sprite is drawn
    // procedurally with no lantern in hand to dim, and inventing one would
    // change the character silhouette in every frame of the walk cycle to
    // serve a HUD readout.
    //
    // The shrinking light radius is the real feedback; this only answers "how
    // much is left", which the radius alone cannot at a glance.

    this.guidanceArrow = this.add.image(0, 0, 'guidance_arrow').setScale(ART)
    this.guidanceArrow.setOrigin(0.5, 0.5).setDepth(15).setVisible(false)

    this.updateHud()

    this.darkness = new Darkness(this, {
      // What the camera sees, which is less than the screen: see `Darkness`.
      width: VIEW_WIDTH,
      height: VIEW_HEIGHT,
      depth: 10,
      alpha: initialDarkness,
      // The forest's own dark, and a light with a soft edge.
      color: this.forest.gloom,
      rings: LIGHT_RINGS,
    })
    this.keeperGlow = this.addGlow(spawnX, spawnY, GLOW.maxRadius, WARM_GLOW.keeperAlpha)

    this.respawnPoint = { x: spawnX, y: spawnY }
    // Every level starts on a full tank. `create()` runs on level advance and
    // on restart alike, so this is the one place that needs to say so.
    this.refillFuel()
    this.lastGroundedAt = 0
    this.jumpBufferedUntil = 0
    this.dashingUntil = 0
    this.dashCooldownUntil = 0
    this.dashBufferedUntil = 0

    // At the top whatever the keeper is doing: they are dropped in from
    // above the ground, so where they will stand is not yet where they are.
    this.introHint = null
    this.toast(title, this.levelKey === 'level1' ? 1600 : 2400, true)

    // Brief first-60-seconds control cue on Stage 1, cleared as soon as the
    // first lantern ('hearth') is lit so players learn by doing without walls
    // of text.
    if (this.levelKey === 'level1') {
      this.time.delayedCall(1900, () => {
        if (this.won || this.lanterns.some((l) => l.lit)) return
        const touch = window.matchMedia('(pointer: coarse)').matches
        this.introHint = this.toast(
          touch ? 'PAD: MOVE  A: JUMP' : 'ARROWS: MOVE  Z/UP: JUMP',
          3600,
          true,
        )
      })
    }
  }

  /**
   * The forest behind the level, in three layers that follow the camera by
   * different amounts (#172).
   *
   * Each is one picture that repeats both ways, fixed to the camera and slid
   * under it, so a level of any size has forest behind all of it. The camera
   * magnifies what is fixed to it about its middle, so each is the size of
   * the view and inset, as the darkness is.
   */
  private createBackground(_map: Phaser.Tilemaps.Tilemap) {
    const cam = this.cameras.main
    const [ox, oy] = zoomInset(cam.width, cam.height, cam.zoom)
    const biome = biomeFor(this.levelKey)
    const depth: Record<Layer, number> = { far: -3, mid: -2.5, near: -2 }
    this.backdrop = (['far', 'mid', 'near'] as Layer[]).map((layer) => ({
      sprite: this.add
        .tileSprite(ox, oy, VIEW_WIDTH, VIEW_HEIGHT, `forest_${biome}_${layer}`)
        .setOrigin(0)
        .setScrollFactor(0)
        .setTileScale(1 / ART_SCALE)
        .setDepth(depth[layer]),
      follow: PARALLAX[layer],
    }))
    this.slideBackdrop()
  }

  /** Slides each layer by its share of where the camera is. */
  private slideBackdrop() {
    const cam = this.cameras.main
    const [ox, oy] = zoomInset(cam.width, cam.height, cam.zoom)
    for (const { sprite, follow } of this.backdrop) {
      // In the picture's own pixels, and whole ones, so it never shimmers.
      sprite.tilePositionX = Math.round((cam.scrollX + ox) * follow * ART_SCALE)
      sprite.tilePositionY = Math.round((cam.scrollY + oy) * follow * ART_SCALE)
    }
  }

  /**
   * The level as it is drawn: mossy stone, each piece chosen from which of
   * its neighbours are stone too (#172).
   *
   * A map of its own, with tiles of sixteen pixels shown at half size, laid
   * exactly over the map the keeper collides with. That one is unchanged, so
   * nothing about where the keeper can stand has moved.
   */
  private drawStone(map: Phaser.Tilemaps.Tilemap, ground: Phaser.Tilemaps.TilemapLayer, biome: string) {
    const solid = (x: number, y: number) => {
      // Past the edge of the map is more of the same: a floor does not get
      // a mossy end where the level stops.
      const cx = Phaser.Math.Clamp(x, 0, map.width - 1)
      const cy = Phaser.Math.Clamp(y, 0, map.height - 1)
      const t = ground.getTileAt(cx, cy)
      return !!t && t.index >= 1
    }
    const drawn = this.make.tilemap({ tileWidth: TILE_PX, tileHeight: TILE_PX, width: map.width, height: map.height })
    const tiles = drawn.addTilesetImage(`stone_${biome}`, `stone_${biome}`, TILE_PX, TILE_PX)!
    const layer = drawn.createBlankLayer('stone', tiles)!
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        if (!solid(x, y)) continue
        layer.putTileAt(frameFor(neighbourMask(solid, x, y), (x * 7 + y * 3) % 2), x, y)
      }
    }
    layer.setScale(1 / ART_SCALE).setDepth(0)
  }

  /**
   * A pool of warm light, over the darkness: what a lit lantern throws and
   * what the keeper carries. Added to what is under it, so it warms the
   * stone and the leaves and does not cover them.
   */
  private addGlow(x: number, y: number, radius: number, alpha: number): Phaser.GameObjects.Image {
    return this.add
      .image(x, y, 'warm_glow')
      .setDisplaySize(radius * 2, radius * 2)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(alpha)
      .setDepth(11)
  }

  // Stage decorations (issue #7): derived from the tilemap itself, so
  // every level gets dressed without touching the level JSONs. Seeded by
  // levelKey so the layout is stable between plays.
  private decorate(
    map: Phaser.Tilemaps.Tilemap,
    ground: Phaser.Tilemaps.TilemapLayer,
  ) {
    this.vines = []
    const rng = new Phaser.Math.RandomDataGenerator([this.levelKey])
    const solid = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false
      const t = ground.getTileAt(x, y)
      return !!t && t.index >= 1
    }
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        if (!solid(x, y)) continue
        const px = x * 8 + 4
        // exposed top surface: plant something
        if (!solid(x, y - 1) && rng.frac() < DECO.topDensity) {
          const r = rng.frac()
          const key =
            r < 0.5 ? 'deco_grass' : r < 0.8 ? 'deco_fern' : 'deco_shroom'
          // Standing on the tile: its foot on the top of the stone.
          const h = worldSize(key)[1]
          this.add.image(px + rng.between(-2, 2), y * 8 - h / 2, key).setScale(ART)
        }
        // exposed underside: hang a vine (1-2 segments)
        if (!solid(x, y + 1) && rng.frac() < DECO.vineDensity) {
          // A chain hung from where it is rooted, so it can sway from there.
          const vine = this.add.container(px, y * 8 + 8, [this.add.image(0, 4, 'deco_vine').setScale(ART)])
          if (rng.frac() < 0.4 && !solid(x, y + 2)) vine.add(this.add.image(0, 12, 'deco_vine').setScale(ART))
          this.vines.push(vine)
          // Decoration, so not under reduced motion (#172).
          if (!prefersReducedMotion()) {
            const lean = rng.between(3, 6)
            vine.setAngle(-lean)
            this.tweens.add({
              targets: vine,
              angle: lean,
              yoyo: true,
              repeat: -1,
              duration: rng.between(2200, 3400),
              delay: rng.between(0, 1500),
              ease: 'Sine.easeInOut',
            })
          }
        }
      }
    }
  }

  /**
   * DANGER signposts beside real drops (#65).
   *
   * Derived from the tilemap the same way `decorate` is, so no level JSON has
   * to be touched. A ledge qualifies when the tile beside it is empty and
   * stays empty for SIGNPOST.minDrop tiles down — this game's only hazard is
   * a fall, so that is what "before a hazard" means here.
   *
   * The sign goes on the ledge side, which is the side the player is standing
   * on when they need it. A sign on the far side of a gap is a sign you read
   * after you have already jumped.
   */
  private placeSignposts(
    map: Phaser.Tilemaps.Tilemap,
    ground: Phaser.Tilemaps.TilemapLayer,
  ) {
    const solid = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false
      const t = ground.getTileAt(x, y)
      return !!t && t.index >= 1
    }
    // A drop is only a hazard if it goes all the way down. This game has no
    // fall damage — landing six tiles lower costs nothing, and the only fall
    // that hurts is one that reaches the world-bounds floor and respawns you
    // (see the void-floor check in `update`). The first version of this signed
    // any drop of six tiles or more, which put warnings on ledges that are
    // completely safe to step off; a sign that cries wolf is worse than none.
    const isVoid = (x: number, y: number) => {
      // Out of bounds is not a void. `solid` returns false past the edge of
      // the map, so without this the outermost column of every level looks
      // like a bottomless drop and the map border gets signposted — which is
      // exactly what happened: level 1's only sign was on its right-hand wall,
      // and the Mossy Bridge put both of its signs on the cliff faces instead
      // of on the deck. The player cannot walk off the side of the world.
      if (x < 0 || x >= map.width) return false
      for (let d = y + 1; d < map.height; d++) {
        if (solid(x, d)) return false
      }
      return map.height - y >= SIGNPOST.minDrop
    }
    let lastX = -Infinity
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        if (!solid(x, y) || solid(x, y - 1)) continue // needs an exposed top
        // A ledge: open air to one side, with a long fall under it.
        const leftEdge = !solid(x - 1, y) && isVoid(x - 1, y)
        const rightEdge = !solid(x + 1, y) && isVoid(x + 1, y)
        if (!leftEdge && !rightEdge) continue
        if (x - lastX < SIGNPOST.minSpacing) continue
        lastX = x
        // Stand it a little back from the lip, on the solid side.
        const sign = this.add.image(x * 8 + 4, y * 8 - 6, 'signpost').setScale(ART)
        // Not turned to face the drop, as the old one was: it has a word on
        // it now, and a mirrored word is no warning.
        // Behind the player, in front of the parallax — the same band the
        // other world decorations use. No physics body: it is scenery, and a
        // sign you can stand on is a platform.
        sign.setDepth(-0.1)
      }
    }
  }

  /**
   * Fireflies drifting around the lanterns (#65).
   *
   * Spawned near lanterns rather than uniformly, which is what makes their
   * density track the light, and drawn *below* the darkness overlay so an
   * unlit corner dims its own fireflies for free — no per-firefly lighting
   * maths, and it stays correct when a lantern is lit mid-level.
   *
   * Capped hard. Every one of these is moved every frame, and a density that
   * looks right on level 1 puts hundreds on level 4.
   */
  private spawnFireflies() {
    for (const f of this.fireflies) f.sprite.destroy()
    this.fireflies = []
    if (this.lanterns.length === 0) return

    const rng = new Phaser.Math.RandomDataGenerator([`${this.levelKey}-fireflies`])
    for (const lantern of this.lanterns) {
      for (let i = 0; i < FIREFLY.perLantern; i++) {
        if (this.fireflies.length >= FIREFLY.max) return
        const homeX = lantern.sprite.x + rng.between(-FIREFLY.spread, FIREFLY.spread)
        const homeY = lantern.sprite.y + rng.between(-FIREFLY.spread, FIREFLY.spread)
        const sprite = this.add
          .image(homeX, homeY, 'particle')
          .setDepth(5)
          .setAlpha(FIREFLY.alpha)
        this.fireflies.push({
          sprite,
          homeX,
          homeY,
          phase: rng.frac() * Math.PI * 2,
          lantern,
        })
      }
    }
  }

  /**
   * Drifts the fireflies and tracks their lantern's state (#65).
   *
   * Reduced motion stops the drift but keeps the fireflies: they are part of
   * the scene's light, and removing them would take away information about
   * where the lanterns are. Only the movement is decoration.
   */
  private updateFireflies(time: number) {
    if (this.fireflies.length === 0) return
    const still = prefersReducedMotion()
    for (const f of this.fireflies) {
      const target = f.lantern.lit ? FIREFLY.alphaLit : FIREFLY.alpha
      f.sprite.setAlpha(target)
      if (still) continue
      const t = (time / FIREFLY.periodMs) * Math.PI * 2 + f.phase
      f.sprite.x = f.homeX + Math.sin(t) * FIREFLY.driftX
      // A different multiple on each axis, so the path is a slow figure
      // rather than a circle — a circle reads as a mechanism, not an insect.
      f.sprite.y = f.homeY + Math.sin(t * 1.7) * FIREFLY.driftY
    }
  }

  private lightLantern(lantern: Lantern) {
    if (lantern.lit) return
    lantern.lit = true
    if (lantern.name !== 'heart_tree') {
      lantern.sprite.setTexture('lanternLit')
      this.totalLanternsLit++
    }
    // A lit lantern throws warm light, as far as it clears the dark (#172).
    this.addGlow(lantern.sprite.x, lantern.sprite.y, LANTERN_GLOW_RADIUS * 1.15, WARM_GLOW.alpha)
    this.respawnPoint = { x: lantern.sprite.x, y: lantern.sprite.y - 6 }
    // Lanterns are already the checkpoints; #70 makes them the supply too, so
    // running for the next one is a real decision rather than a guess.
    this.refillFuel()

    if (lantern.name !== 'crown') {
      sfx.lantern()
      this.sparkParticles.emitParticleAt(lantern.sprite.x, lantern.sprite.y, 10)
    }

    if (this.introHint) {
      this.introHint.destroy()
      this.introHint = null
    }

    if (lantern.name === 'hearth' && this.levelKey === 'level1') {
      this.toast('LANTERNS REFILL OIL!', 2400)
    } else if (lantern.name === 'ember') {
      const gained = !this.hasDoubleJump
      this.hasDoubleJump = true
      if (gained) this.toast('DOUBLE JUMP!\nJUMP AGAIN IN AIR', 2600)
    } else if (lantern.name === 'gale') {
      const gained = !this.hasDash
      this.hasDash = true
      if (gained) {
        const isMobile = window.matchMedia('(pointer: coarse)').matches
        this.toast(isMobile ? 'DASH! TAP B' : 'DASH! PRESS X', 2600)
      }
      
      if (this.levelKey === 'level2') {
        this.won = true
        sfx.win()
        this.sparkParticles.emitParticleAt(lantern.sprite.x, lantern.sprite.y, 50)
        this.toast('THE MARSH CLEARED', 0)
        this.tweens.add({ targets: this.darkness, alpha: 0, duration: 1400 })
        this.time.delayedCall(1800, () => {
          this.cameras.main.fadeOut(600, 0, 0, 0)
          this.cameras.main.once('camerafadeoutcomplete', () => {
            this.advanceTo('climb')
          })
        })
      }
    } else if (lantern.name === 'root') {
      const gained = !this.hasWallCling
      this.hasWallCling = true
      if (gained) this.toast('WALL CLING!\nHOLD WALL + JUMP', 2600)
    } else if (lantern.name === 'crown') {
      this.won = true
      sfx.win()
      this.sparkParticles.emitParticleAt(lantern.sprite.x, lantern.sprite.y, 50)
      this.toast('THE FOREST GLOWS AGAIN', 0)
      
      this.tweens.add({
        targets: this.darkness,
        alpha: 0,
        duration: 1400
      })
      
      this.time.delayedCall(1800, () => {
        this.cameras.main.fadeOut(600, 0, 0, 0)
        this.cameras.main.once('camerafadeoutcomplete', () => {
          this.advanceTo('grove')
        })
      })
    } else if (lantern.name === 'bridge_end') {
      // The far side of the Mossy Bridge (#92). The last stage before the
      // Hollow, so this one does not clear the darkness the way the earlier
      // breathers do — the approach should hand over to the finale still dim.
      this.won = true
      sfx.win()
      this.sparkParticles.emitParticleAt(lantern.sprite.x, lantern.sprite.y, 80)
      this.toast('THE FAR SIDE', 0)
      this.tweens.add({ targets: this.darkness, alpha: 0.4, duration: 1400 })
      this.time.delayedCall(1800, () => {
        this.cameras.main.fadeOut(600, 0, 0, 0)
        this.cameras.main.once('camerafadeoutcomplete', () => {
          this.advanceTo('level4')
        })
      })
    } else if (lantern.name === 'climb_summit') {
      // The Quiet Climb's summit (#91). Grants nothing, same as the Grove's
      // closer: this is a breather between the Marsh and the Canopy.
      this.won = true
      sfx.win()
      this.sparkParticles.emitParticleAt(lantern.sprite.x, lantern.sprite.y, 50)
      this.toast('THE CLIMB IS LIT', 0)
      this.tweens.add({ targets: this.darkness, alpha: 0, duration: 1400 })
      this.time.delayedCall(1800, () => {
        this.cameras.main.fadeOut(600, 0, 0, 0)
        this.cameras.main.once('camerafadeoutcomplete', () => {
          this.advanceTo('level3')
        })
      })
    } else if (lantern.name === 'grove_heart') {
      // The Firefly Grove's closing lantern (#90). It grants no ability:
      // every traversal upgrade is already in hand by the end of level 1, and
      // a breather stage is not where a new mechanic belongs.
      this.won = true
      sfx.win()
      this.sparkParticles.emitParticleAt(lantern.sprite.x, lantern.sprite.y, 50)
      this.toast('THE GROVE IS ALIGHT', 0)
      this.tweens.add({ targets: this.darkness, alpha: 0, duration: 1400 })
      this.time.delayedCall(1800, () => {
        this.cameras.main.fadeOut(600, 0, 0, 0)
        this.cameras.main.once('camerafadeoutcomplete', () => {
          this.advanceTo('level2')
        })
      })
    } else if (lantern.name === 'canopy_grand') {
      this.won = true
      sfx.win()
      this.sparkParticles.emitParticleAt(lantern.sprite.x, lantern.sprite.y, 100)
      this.toast('THE CANOPY GLOWS AGAIN', 2000)
      
      this.tweens.add({
        targets: this.darkness,
        alpha: 0,
        duration: 1600
      })
      
      this.time.delayedCall(500, () => {
        // Spawn bridge across bottomless pit
        for (let x = 90; x <= 99; x++) {
          this.time.delayedCall((x - 90) * 80, () => {
            this.groundLayer.putTileAt(5, x, 16)
            this.sparkParticles.emitParticleAt(x * 8 + 4, 16 * 8 + 4, 10)
            sfx.lantern()
          })
        }
      })
      
      this.time.delayedCall(2400, () => {
        this.cameras.main.fadeOut(600, 0, 0, 0)
        this.cameras.main.once('camerafadeoutcomplete', () => {
          this.advanceTo('bridge')
        })
      })
    } else if (lantern.name === 'heart_tree') {
      this.won = true
      this.persist(true)
      void flushSaves()
      sfx.win()
      this.sparkParticles.emitParticleAt(lantern.sprite.x, lantern.sprite.y, 500)
      const treeToast = this.toast('THE HEART TREE IS RESTORED', 0)
      
      // Spawn hanging lanterns in the canopy
      for (let i = 0; i < this.totalLanternsLit; i++) {
        const lx = lantern.sprite.x + Phaser.Math.Between(-26, 26)
        const ly = lantern.sprite.y + Phaser.Math.Between(-28, 4)
        const l = this.add.image(lx, ly, 'lanternLit').setScale(ART).setDepth(lantern.sprite.depth + 1)
        this.tweens.add({
          targets: l,
          y: ly - 2,
          yoyo: true,
          repeat: -1,
          duration: Phaser.Math.Between(1000, 2000),
          ease: 'Sine.easeInOut',
          delay: Phaser.Math.Between(0, 1000)
        })
      }
      
      this.tweens.add({
        targets: this.darkness,
        alpha: 0,
        duration: 4000
      })
      
      this.time.delayedCall(5000, () => {
        treeToast.destroy()
        this.hud.setCountsVisible(false)

        // Replaces a static GAME CLEARED card that reported nothing about the
        // run it had just ended (#66).
        const total = this.countAllLanterns()
        // On the HUD's scene, so the panel is the screen's size and not the
        // camera's.
        showRunSummary(this.hud, {
          screen: { width: GBC_WIDTH, height: GBC_HEIGHT },
          title: 'GAME CLEARED',
          palette: PAL,
          subtitle: 'The tree burns',
          stats: [
            { label: 'TIME', value: formatRunTime(this.runElapsedMs) },
            {
              label: 'LANTERNS',
              value: total > 0 ? `${this.totalLanternsLit}/${total}` : `${this.totalLanternsLit}`,
              highlight: total > 0 && this.totalLanternsLit >= total,
            },
            { label: 'DEATHS', value: `${this.deaths}` },
          ],
          // No `prompt` override: the panel picks 'Z: continue' or 'Tap to
          // continue' from the pointer type. Hardcoding the key spelled out an
          // input a phone does not have, on the last screen of the game (#97).
          // To the end, which says there is no more to play (#220). It
          // went to the title, and Continue replayed The Hollow.
          onDismiss: () => this.scene.start('end'),
        })
      })
    }
    
    this.updateHud()
  }

  /**
   * Every lightable lantern in the game, across all four levels.
   *
   * All four maps are preloaded in BootScene, so this counts from the tilemap
   * cache rather than hardcoding a number that would drift the moment a level
   * was edited.
   *
   * The rule has to match how `create()` reads the same layer, which is by
   * exclusion: anything in `lanterns` that is not a mushroom, a crumbling
   * platform or the Heart Tree becomes a lantern. There is no `name: lantern`
   * to look for — most are named for what they are ('ember', 'gale',
   * 'canopy_grand') and several have no name at all.
   *
   * Returns 0 if the cache is not shaped as expected, and the summary then
   * shows a bare count rather than a wrong denominator.
   */
  private countAllLanterns(): number {
    const notLanterns = new Set(['mushroom', 'crumble', 'heart_tree'])
    let total = 0
    for (const key of STAGE_KEYS) {
      const data = this.cache.tilemap.get(key)?.data as
        | { layers?: { name?: string; objects?: { name?: string }[] }[] }
        | undefined
      for (const layer of data?.layers ?? []) {
        if (layer.name !== 'lanterns') continue
        for (const obj of layer.objects ?? []) {
          if (!notLanterns.has(obj.name ?? '')) total++
        }
      }
    }
    return total
  }

  /**
   * Writes the run's progress. `completed` is sticky: once the Heart Tree has
   * been reached it stays set, because it records that this player finished
   * the game rather than the state of the current run.
   */
  private persist(completed = false) {
    // Bank the segment as we write, so `elapsedMs` is always the total played
    // and never double-counts: the marker resets on every call.
    const now = playNow()
    if (this.segmentStartedAt > 0) {
      this.runElapsedMs += now - this.segmentStartedAt
      this.segmentStartedAt = now
    }
    saveProgress({
      levelKey: this.levelKey,
      hasDoubleJump: this.hasDoubleJump,
      hasDash: this.hasDash,
      hasWallCling: this.hasWallCling,
      totalLanternsLit: this.totalLanternsLit,
      elapsedMs: this.runElapsedMs,
      deaths: this.deaths,
      completed: completed || loadProgress().completed,
      // Only the Heart Tree ends a run (#220).
      runOver: completed,
    })
  }

  /** Saves, then moves to the next level. */
  private advanceTo(levelKey: string) {
    const from = this.levelKey
    this.levelKey = levelKey
    this.persist()
    // A stage cleared is sent to YouTube's cloud at once, not when it next
    // gathers its changes (#223).
    void flushSaves()
    // Through the world map (#88) rather than straight into the next stage,
    // so the player sees the move they just earned.
    this.scene.start('map', {
      from,
      levelKey,
      hasDoubleJump: this.hasDoubleJump,
      hasDash: this.hasDash,
      hasWallCling: this.hasWallCling,
      totalLanternsLit: this.totalLanternsLit,
    })
  }

  private updateHud() {
    const regularLanterns = this.lanterns.filter(l => l.name !== 'heart_tree')
    // What the stage holds, not the run's total: that is on the run's
    // summary, and two lantern counts on one bar was one too many (#174).
    this.hud.setValues({
      lit: regularLanterns.filter(l => l.lit).length,
      lanterns: regularLanterns.length,
      stage: stageIndex(this.levelKey) + 1,
      stages: STAGE_KEYS.length,
    })
  }

  private onCrumbleTouch(player: any, platform: any) {
    if (player.body.bottom <= platform.body.top && player.body.velocity.y >= 0) {
      if (!platform.getData('crumbling')) {
        platform.setData('crumbling', true)
        
        this.tweens.add({
          targets: platform,
          alpha: 0.2,
          duration: 100,
          yoyo: true,
          repeat: 4,
          onComplete: () => {
            platform.body.enable = false
            platform.setVisible(false)
            this.sparkParticles.emitParticleAt(platform.x + platform.width/2, platform.y - platform.height/2, 20)
            
            this.time.delayedCall(3000, () => {
              platform.body.enable = true
              platform.setVisible(true)
              platform.alpha = 1
              platform.setData('crumbling', false)
            })
          }
        })
      }
    }
  }

  /**
   * Turns a landing into a squash.
   *
   * `blocked.down` is set on the frame the collider resolves, and by then the
   * velocity is gone — so the speed is kept from the frames still in the air.
   * A step down a single tile does not reach `landSpeed` and gets no squash.
   */
  private trackLanding(time: number, body: Phaser.Physics.Arcade.Body) {
    if (body.blocked.down) {
      if (!this.wasGrounded && this.fallSpeed >= JUICE.landSpeed) this.landedAt = time
      this.fallSpeed = 0
    } else {
      this.fallSpeed = Math.max(this.fallSpeed, body.velocity.y)
    }
    this.wasGrounded = body.blocked.down
  }

  /**
   * Holds the world still for `ms`. The arcade world is paused rather than the
   * scene, because the scene's clock is what releases it again.
   */
  private freeze(ms: number) {
    if (ms <= 0) return
    this.physics.world.pause()
    this.time.delayedCall(ms, () => {
      if (this.physics.world.isPaused) this.physics.world.resume()
    })
  }

  /**
   * The keeper blinks to the brightest thing in the forest that is not a
   * light of its own, so the flash stays inside the palette.
   */
  private flash() {
    this.player.setTintFill(this.forest.mossLight)
    this.time.delayedCall(JUICE.flashMs, () => {
      if (this.player.active) this.player.clearTint()
    })
  }

  /** How far the keeper is squashed, 0 at rest. Read by `qa:motion`. */
  squash(): number {
    return Math.round((1 - this.squashNow) * 1000) / 1000
  }

  /**
   * A fall into the dark, as `qa:motion` reads it: the hold, the jolt and the
   * flash.
   *
   * `respawn()` is the whole of what a death does, and falling off a ledge on
   * purpose is not something a check can stage, so it takes the path directly.
   * The flash is colour and plays under the preference; the hold and the jolt
   * do not, which is the pair the check asserts.
   */
  takeRespawnForQA(): { hold: number; shake: number; flash: number } {
    const reduced = prefersReducedMotion()
    this.respawn()
    const shake = this.cameras.main.shakeEffect
    return {
      hold: hitStopMs(reduced),
      shake: shake.isRunning ? shake.intensity.x : 0,
      flash: this.player.isTinted ? 1 : 0,
    }
  }

  private toast(message: string, duration = 2000, atTop = false): HudToast {
    // Away from the keeper: on the ground floor of a level they stand in the
    // bottom of the screen, which is where the message used to go over them.
    // Worked out from where the camera settles and not where it is, which
    // lags the keeper.
    const top = Phaser.Math.Clamp(
      this.player.y - VIEW_HEIGHT / 2,
      0,
      Math.max(0, this.groundLayer.tilemap.heightInPixels - VIEW_HEIGHT),
    )
    const below = this.player.y - top > VIEW_HEIGHT / 2
    return this.hud.toast(message, duration, atTop || below)
  }

  private respawn() {
    this.deaths++
    // Falling into the dark is the game's only damage : hold, jolt, and
    // light the keeper up before the respawn is read as a teleport. The hold
    // and the jolt are motion and stop under the preference; the flash is
    // colour and stays.
    const reduced = prefersReducedMotion()
    const shake = shakeFor('hard', reduced)
    if (shake.duration > 0) this.cameras.main.shake(shake.duration, shake.intensity)
    this.freeze(hitStopMs(reduced))
    this.flash()
    this.player.setPosition(this.respawnPoint.x, this.respawnPoint.y)
    this.player.setVelocity(0, 0)
    // Respawning puts you back at a lantern, so the tank comes back with you.
    // Without this, dying on a low tank would hand the player a fresh attempt
    // they had no light to make.
    this.refillFuel()
    sfx.die()
    this.toast('THE DARK CLOSES IN...', 1500)
  }

  update(time: number, delta: number) {
    // Ambience first, and unguarded by the pause checks below: fireflies
    // should keep drifting while the info overlay is up, the same way the
    // parallax does.
    this.updateFireflies(time)

    if (this.justResumed) {
      this.justResumed = false
      // Consume the stale pause/info keys queued during the pause so they
      // don't immediately re-trigger the overlay on this first frame.
      Phaser.Input.Keyboard.JustDown(this.enterKey)
      Phaser.Input.Keyboard.JustDown(this.escKey)
      Phaser.Input.Keyboard.JustDown(this.shiftKey)
      this.redrawDarkness()
      return
    }
    if (Phaser.Input.Keyboard.JustDown(this.enterKey) || Phaser.Input.Keyboard.JustDown(this.escKey)) {
      if (typeof (window as any).toggleOverlay === 'function') {
        (window as any).toggleOverlay('pause')
      }
      return
    }
    if (Phaser.Input.Keyboard.JustDown(this.shiftKey)) {
      if (typeof (window as any).toggleOverlay === 'function') {
        (window as any).toggleOverlay('info')
      }
      return
    }

    const body = this.player.body

    // A landing compresses the keeper and lets them spring back . The
    // sprite's feet are the body's bottom, so the box shrinks upward and
    // stays on the floor; the squash never lifts them off it.
    this.trackLanding(time, body)
    this.squashNow = squashAt(time - this.landedAt, prefersReducedMotion())
    this.player.setScale(ART, ART * this.squashNow)

    const tileInside = this.groundLayer.getTileAtWorldXY(body.center.x, body.center.y, true)
    const tileBelow = this.groundLayer.getTileAtWorldXY(body.center.x, body.bottom - 1, true)
    const inMud = (tileInside && (tileInside.index === 7 || tileInside.index === 8)) ||
                  (tileBelow && (tileBelow.index === 7 || tileBelow.index === 8))

    if (inMud && body.velocity.y > 20) {
      this.player.setVelocityY(20)
    }

    if (this.won) {
      this.player.setVelocityX(0)
      this.redrawDarkness()
      return
    }

    // Burn fuel (#70). On the clock, not on distance — draining per-pixel
    // would make standing still a conserving strategy, and a game about
    // pushing on into the dark should never reward waiting.
    if (this.fuelMs > 0) {
      this.fuelMs = Math.max(0, this.fuelMs - delta)
      if (!this.lowFuelCued && this.fuelRatio() <= FUEL.lowRatio) {
        this.lowFuelCued = true
        sfx.lowFuel()
      }
    }
    this.collectFlasks()
    this.drawFuelGauge()

    // Instant hazard respawn (replaces the old 30s glow-timeout death —
    // no more waiting in the dark): landing on the bare world-bounds
    // floor after falling past all terrain, or the Hollow's mud pit.
    const onVoidFloor =
      body.blocked.down && body.bottom >= this.physics.world.bounds.bottom
    if (onVoidFloor || (inMud && this.levelKey === 'level4')) {
      this.respawn()
      this.redrawDarkness()
      return
    }

    const dashing = time < this.dashingUntil
    if (!dashing && !body.allowGravity) {
      body.setAllowGravity(true) // dash just ended
    }

    if (!dashing && time >= this.wallJumpLockUntil) {
      if (this.cursors.left.isDown) {
        this.player.setVelocityX(-RUN_SPEED)
        this.facing = -1
      } else if (this.cursors.right.isDown) {
        this.player.setVelocityX(RUN_SPEED)
        this.facing = 1
      } else {
        this.player.setVelocityX(0)
      }
    }

    const maxJumps = this.hasDoubleJump ? 2 : 1
    if (body.blocked.down || inMud) {
      if (this.jumpsLeft !== maxJumps && body.velocity.y > 0 && !inMud) {
        sfx.land()
      }
      this.jumpsLeft = maxJumps
      this.lastGroundedAt = time
      this.airDashUsed = false
    } else if (
      this.jumpsLeft === maxJumps &&
      time - this.lastGroundedAt > JUMP_ASSIST.coyoteMs
    ) {
      this.jumpsLeft = maxJumps - 1 // walked off a ledge past coyote time
    }
    if (Phaser.Input.Keyboard.JustDown(this.cursors.up) || Phaser.Input.Keyboard.JustDown(this.jumpKey)) {
      this.jumpBufferedUntil = time + JUMP_ASSIST.bufferMs
    }

    // Wall cling (KAN-115): hold toward a wall while airborne to slide
    // slowly; jump kicks away from the wall (with a short input lockout
    // so the kick isn't immediately overridden by the held arrow).
    const clinging =
      this.hasWallCling &&
      !body.blocked.down &&
      ((body.blocked.left && this.cursors.left.isDown) ||
        (body.blocked.right && this.cursors.right.isDown))
    if (clinging) {
      this.lastWallAt = time
      this.lastWallDir = body.blocked.left ? -1 : 1
      this.facing = this.lastWallDir
      if (body.velocity.y > WALL.slideSpeed) {
        this.player.setVelocityY(WALL.slideSpeed)
      }
    }
    const wallJumpReady =
      this.hasWallCling &&
      !body.blocked.down &&
      time - this.lastWallAt <= WALL.coyoteMs
    if (!dashing && time < this.jumpBufferedUntil && wallJumpReady) {
      this.player.setVelocity(-this.lastWallDir * WALL.jumpVx, WALL.jumpVy)
      this.facing = -this.lastWallDir
      this.wallJumpLockUntil = time + WALL.jumpLockMs
      this.jumpBufferedUntil = 0
      sfx.wallKick()
      this.dashParticles.emitParticleAt(this.player.x, this.player.y, 5)
    } else if (!dashing && time < this.jumpBufferedUntil && this.jumpsLeft > 0) {
      this.player.setVelocityY(inMud ? -110 : JUMP_VELOCITY)
      this.jumpsLeft === maxJumps ? sfx.jump() : sfx.doubleJump()
      this.jumpsLeft--
      this.jumpBufferedUntil = 0
    }

    // Dash (KAN-114): fixed distance burst, buffered input, cooldown,
    // one air dash per airtime, vertical velocity frozen while dashing.
    if (Phaser.Input.Keyboard.JustDown(this.dashKey)) {
      this.dashBufferedUntil = time + DASH.bufferMs
    }
    if (
      this.hasDash &&
      !dashing &&
      time < this.dashBufferedUntil &&
      time >= this.dashCooldownUntil &&
      (body.blocked.down || !this.airDashUsed)
    ) {
      this.dashingUntil = time + DASH.durationMs
      this.dashCooldownUntil = time + DASH.durationMs + DASH.cooldownMs
      this.dashBufferedUntil = 0
      if (!body.blocked.down) {
        this.airDashUsed = true
      }
      body.setAllowGravity(false)
      this.player.setVelocity(this.facing * DASH.speed, 0)
      sfx.dash()
      this.dashParticles.startFollow(this.player)
      this.dashParticles.start()
      this.time.delayedCall(DASH.durationMs, () => this.dashParticles.stop())
    }

    this.player.setFlipX(this.facing === -1)
    if (clinging) {
      this.player.setTexture('player_cling')
      this.player.stop()
    } else if (!body.blocked.down) {
      this.player.setTexture('player_idle')
      this.player.stop()
    } else if (body.velocity.x !== 0) {
      this.player.play('walk', true)
    } else {
      this.player.setTexture('player_idle')
      this.player.stop()
    }

    for (const lantern of this.lanterns) {
      if (
        !lantern.lit &&
        Phaser.Math.Distance.Between(
          this.player.x,
          this.player.y,
          lantern.sprite.x,
          lantern.sprite.y,
        ) < LIGHT_TOUCH_DISTANCE
      ) {
        this.lightLantern(lantern)
      }
    }

    // Guidance logic
    let target = null
    let minDistSq = Infinity
    const regularLanterns = this.lanterns.filter(l => l.name !== 'heart_tree')
    const allRegularLit = regularLanterns.length > 0 && regularLanterns.every(l => l.lit)

    if (allRegularLit || regularLanterns.length === 0) {
      const exit = this.lanterns.find(l => l.name === 'heart_tree')
      if (exit) {
        target = exit
      }
    } else {
      for (const l of regularLanterns) {
        if (!l.lit) {
          const distSq = Phaser.Math.Distance.Squared(this.player.x, this.player.y, l.sprite.x, l.sprite.y)
          if (distSq < minDistSq) {
            minDistSq = distSq
            target = l
          }
        }
      }
    }

    if (target && !this.won) {
      const dist = Math.sqrt(minDistSq)
      if (dist > 60) {
        this.guidanceArrow.setVisible(true)
        const angle = Phaser.Math.Angle.Between(this.player.x, this.player.y - 8, target.sprite.x, target.sprite.y - 8)
        this.guidanceArrow.setPosition(this.player.x + Math.cos(angle) * 28, this.player.y - 8 + Math.sin(angle) * 28)
        this.guidanceArrow.setRotation(angle)
      } else {
        this.guidanceArrow.setVisible(false)
      }
    } else {
      this.guidanceArrow.setVisible(false)
    }

    this.slideBackdrop()
    this.keeperGlow.setPosition(this.player.x, this.player.y)
    const reach = this.playerLightRadius() * 2
    this.keeperGlow.setDisplaySize(reach, reach)
    this.redrawDarkness()
  }

  /** Fuel remaining as a fraction of a tank, 1 full and 0 empty. */
  private fuelRatio(): number {
    return Phaser.Math.Clamp(this.fuelMs / FUEL.maxMs, 0, 1)
  }

  private playerLightRadius(): number {
    // Empty is `GLOW.minRadius` — under a tile, so near-blind — but never
    // zero, and never a death. The level darkness tops out at 0.82 alpha, so
    // terrain outlines stay faintly readable and a dry player can still feel
    // their way back to a lit lantern, which keeps its own glow forever.
    return GLOW.minRadius + (GLOW.maxRadius - GLOW.minRadius) * this.fuelRatio()
  }

  /** Fills the tank and re-arms the low-fuel cue. */
  private refillFuel(): void {
    this.fuelMs = FUEL.maxMs
    this.lowFuelCued = false
  }

  /** Sends the tank's level to the gauge on the HUD. */
  private drawFuelGauge(): void {
    const ratio = this.fuelRatio()
    // Rounded to the gauge's own pixels, so the HUD redraws when it changes
    // and not every frame.
    this.hud.setFuel(Math.round(ratio * 44) / 44, ratio <= FUEL.lowRatio)
  }

  /** Oil flasks top the tank up between lanterns. */
  private collectFlasks(): void {
    for (const flask of this.flasks) {
      if (flask.taken) continue
      const d = Phaser.Math.Distance.Between(
        this.player.x,
        this.player.y,
        flask.sprite.x,
        flask.sprite.y,
      )
      if (d > LIGHT_TOUCH_DISTANCE) continue
      flask.taken = true
      flask.sprite.setVisible(false)
      this.fuelMs = Math.min(FUEL.maxMs, this.fuelMs + FUEL.maxMs * FUEL.flaskRatio)
      if (this.fuelRatio() > FUEL.lowRatio) this.lowFuelCued = false
      sfx.flask()
      this.sparkParticles.emitParticleAt(flask.sprite.x, flask.sprite.y, 4)
    }
  }

  private redrawDarkness() {
    const lights: Light[] = [
      { x: this.player.x, y: this.player.y, radius: this.playerLightRadius() },
    ]
    for (const lantern of this.lanterns) {
      if (lantern.lit) {
        lights.push({
          x: lantern.sprite.x,
          y: lantern.sprite.y,
          radius: LANTERN_GLOW_RADIUS,
        })
      }
    }
    this.darkness.redraw(lights)
  }
}
