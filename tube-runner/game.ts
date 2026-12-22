// Tube Runner's deck, runner and loop (#111, #120, #189).
//
// The rules are in `course.ts` and know nothing about three.js. This file is
// the presentation: it walks the course's chunks, builds a straight or a bend
// for each, places them from `poseAt`, and chases the runner along that path.
// A bend is path data here and nowhere else (DESIGN.md).
//
// Chunks are pooled exactly as the ring game pooled rings: eight meshes, two
// of each straight length and one of each bend, assigned by the chunk the
// player is in and placed ahead. A chunk never moves once placed except when
// it is recycled to the far end, where the fog is, and nothing is allocated
// after load. The deck's dashes are part of each chunk, phased by the chunk's
// own `s`, so they stay fixed in the world without the old counter-scrolling
// single mesh.
//
// This is milestone 6: a straight, a bend that demands the inside lane, a
// hurdle to jump, an arch to slide under, a pit to jump, a barrel to go round,
// and a fork. The obstacle schedule escalates its mix by period (course.ts)
// while the speed stays capped, so the course keeps teaching past the old
// 32-ring wall. A fork is a bend that splits the deck into two branches around
// the middle lane's gap; the outside branch is open, the inside one dead-ends.
// The ring pool, the gap walk and the rails are gone. The saved best is a
// band on the deck at that distance, placed from the path like everything else.
import * as THREE from 'three'
import {
  AIR_TIME,
  ARCH_CLEARANCE,
  ARCH_DEPTH,
  BARREL_HEIGHT,
  BARREL_RADIUS,
  BEND_GATE_LENGTH,
  BEND_RADIUS,
  COIN_HEIGHT,
  COIN_RADIUS,
  DECK_HALF,
  FORK_WALL_DEPTH,
  FORK_WALL_INSET,
  HURDLE_DEPTH,
  HURDLE_HEIGHT,
  LANE_WIDTH,
  OPENING,
  PIT_DEPTH,
  SLIDE_DUCK,
  SPEED_CAP,
  coinAngle,
  coinsCrossed,
  createCourse,
  runsBetween,
  createPlayer,
  hitsObstacle,
  requestLane,
  speedAt,
  stepPlayer,
  TRACKS,
  type ChunkSpec,
  type Lane,
  type NamedTrack,
  type Obstacle,
  type ObstacleKind,
  type Player,
  type TrackId,
} from './course'
import { LIVES, OUTLINE } from './constants'
import {
  buyOutfit,
  isStageOpen,
  loadTubeSave,
  recordRun,
  recordStage,
  stageRecord,
  wearOutfit,
  type TubeSave,
} from './save'
import { FIRST_OUTFIT, outfitById, type OutfitId } from './outfits'
import {
  STAGES,
  isFinished,
  stageCoinTotal,
  stageCourse,
  breakStreak,
  coinWorth,
  createStreak,
  runStreak,
  stageScore,
  stageStars,
  zoneOn,
  type Stage,
  type StageRun,
} from './stages'
import { createRoadDetail } from './detail'
import { createScenery } from './scenery'
import {
  HAZARD_COLOUR,
  MARK_COLOUR,
  WALL_LUMA,
  ZONES,
  zoneDeck,
  zoneKerb,
  zoneWall,
  type Rgb,
} from './zones'
import { createStage3D, lambertIntensity, type Stage3D } from '../shared/stage3d'
import type { Screen } from './hud'
import { playBest, playBlip, playCoin, playCrash, playJump, ensureCtx } from './audio'
import { prefersReducedMotion } from '../shared/motion'
import { RELAUNCH_TIME, relaunchShare, skidShare } from './pace'
import { BODY_DEPTH, crashFrame, feetOf, flailPose, MIDDLE, SPILL_MOST, spillCount, spilledCoin } from './crash'
import {
  createRunner,
  crouchPose,
  fallPose,
  hitPose,
  jumpPose,
  MESH_HEIGHT,
  mixPose,
  runPose,
  slidePose,
  standPose,
  type Pose,
} from './runner'

/**
 * The lighting, and the tone separation the deck is read by.
 *
 * The old rig pointed straight down the tube, because a ring's normal was the
 * axis and the wall's was radial. A deck faces up, so that argument does not
 * transfer; this one is built the other way round:
 *
 *   surface   base   n.l with the key   luma = base * (AMBIENT + KEY * n.l)
 *   deck      0.30   1.00               0.30 * 1.35 = 0.41
 *   wall      0.24   0.00               0.24 * 0.45–0.73 = 0.11–0.18
 *   kerb      0.14   1.00               0.14 * 1.35 = 0.19
 *   dashes    0.52   1.00               0.52 * 1.35 = 0.70
 *   hurdle    0.50   1.00 top           0.50 * 1.35 = 0.68 top, 0.26 face
 *   gate      the hurdle's colour, stood up
 *   fog       0.05   —                  the wall's own hue, unlit
 *
 * The deck is nearly twice the wall and the dashes are brighter than the
 * deck, which is the order a road needs: a surface to run on, an edge you can
 * see, and a lane marker that reads at speed. The kerb is the exception on
 * purpose — it is the dark lip between the two, and a kerb brighter than the
 * deck would read as another lane.
 *
 * The hurdle, the gate, the fork's wall and the barrel are the one warm red in
 * amber palette: the things that end the run should not be mistakable for the
 * road or the markings. Their front faces get only ambient, which is why their
 * bases are the brightest reds on the stage — the face, not the top, is what
 * the player sees at a distance. A gate is a wall rather than a bar, so its
 * top edge is the part the key finds; the face is the dark red square it
 * shows the player who is in the wrong lane. The pit and the fork's gap are
 * deliberately not in this table: they are an unlit near-black, because a gap
 * should not catch the key.
 *
 * The fill is off the axis so the tunnel's walls are not one flat value from
 * edge to edge. On a cylinder lit only from above, the whole upper wall has
 * the same normal to the key; the cool side light is what gives the bore a
 * curve, and it is dim enough that the wall stays under the deck.
 */
const AMBIENT = 0.45
const KEY = 0.9
const FILL = 0.34

/** Where the fog starts and ends, in units ahead of the camera. */
const FOG_NEAR = 4
const FOG_FAR = 30
/**
 * How bright the tunnel is where the fog closes it.
 *
 * The wall's own hue at a fifth of its luma: the far end recedes without
 * becoming a hole, the same rule the old tube fog was tuned to.
 */
const FOG_LUMA = 0.085

const DECK_THICKNESS = 0.16

/** One lane-dash cycle, in world units. */
const DASH_CYCLE = 3

/**
 * The saved best's band, flat on the deck.
 *
 * It sits above the lane dashes (0.012) and below the gap and pit planes
 * (0.02), so a band at a best inside a hole is covered by the hole instead of
 * bridging it. Cool white is the one surface colour no hazard or marking uses:
 * the creams are warning bands, the amber is the lane, and the runner is mint.
 */
const BEST_LINE_Y = 0.017
const BEST_LINE_DEPTH = 0.12
const BEST_LINE_COLOUR = 0xf4fbff

/**
 * A stage's finish: a chequered band on the deck, under a banner.
 *
 * The band alone is a sliver from the chase camera until the runner is nearly
 * on it. The banner hangs at `FINISH_CLEAR`, above the camera, so it is read
 * from as far as the fog allows and the camera passes under it. Both are the
 * lane marking's amber, and nothing that ends a run is.
 */
const FINISH_DEPTH = 1.2
const FINISH_CLEAR = 1.95
const FINISH_BANNER = 0.46
/** Seconds the runner takes to slow to a stand once over the line. */
const FINISH_TIME = 1.5

/**
 * Where the runner's feet and head are down the screen, as shares of its
 * height. The field of view is the vertical one, so these hold at any shape.
 */
const FEET_AT = 0.725
const HEAD_AT = 0.61
/** The highest the framing takes the runner's head, clear of the top row. */
const HEAD_TOP = 0.14
/** How quickly the picture moves up for a panel, per second. */
const CLEAR_RATE = 7

/** The tube's radius, and the deck's width as a chord: 2 * asin(1.8 / 2.2). */
const TUBE_RADIUS = 2.2
/**
 * The tube's axis, above the deck.
 *
 * The deck is a flat chord across the cylinder: its edges are where the wall
 * is at deck height, so the axis has to sit `sqrt(R^2 - halfWidth^2)` up —
 * 1.265, not the 2.2 that would put the whole road outside the tube.
 */
const TUBE_AXIS = Math.sqrt(TUBE_RADIUS * TUBE_RADIUS - DECK_HALF * DECK_HALF)

/** How far behind and above the runner the camera sits. */
const CAM_BACK = 4.4
const CAM_HEIGHT = 1.35
const CAM_LOOK_AHEAD = 12
const CAM_LOOK_HEIGHT = 0.55
/**
 * How much of the runner's lateral offset the camera takes with it.
 *
 * At 1 the camera is the player and steering shows only as the road sliding
 * under a fixed figure — the fault #145 fixed once. At 0 they run off the
 * side of a phone. At 0.75 the runner moves a quarter of their offset on
 * screen, which at a phone's 390x844 is about 0.4 of a lane.
 */
const CAM_LATERAL = 0.75

/**
 * The lane directions that move the runner left and right on screen.
 *
 * Forward is -z, so track `x` is screen-right and these are the plain signs
 * the input layer sends. They are named because the old tube game's screen
 * direction was not obvious and #145 got it wrong once.
 */
export const STEER_LEFT = -1 as const
export const STEER_RIGHT = 1 as const

/**
 * The gate's height: above the camera's eye and above the runner, so it is a
 * wall and not a bar to jump. At 1.1 the camera looked over its top and the
 * gate read as a crate on the deck; at 1.7 there is no top face in view, only
 * the face the wrong lane is shown.
 */
const GATE_HEIGHT = 1.7

/** The runner's own lamp: short range, warm, and it travels with them. */
const RUNNER_LAMP = 0xffc07a
const RUNNER_LAMP_INTENSITY = 0.18
const RUNNER_LAMP_RANGE = 9
const RUNNER_LAMP_DECAY = 1.6

/** How fast the stride runs, per unit of speed. */
const CADENCE = 1.15

/** The slowest pace that is still a run: under the title's drift. */
const JOG = 3
/** Seconds to ease from one stance to the next, and in and out of a slide. */
const STANCE_EASE = 0.09
const SLIDE_EASE = 0.045

/** What the figure is doing, which picks its pose. */
type Stance = 'run' | 'jump' | 'slide' | 'hit' | 'fall' | 'rise' | 'stand'

/** How quickly the runner leans into and out of a strafe, per second. */
const LEAN_RATE = 14

export { LIVES }

/** Why a run ended, for the over panel. */
export type CrashCause = 'hurdle' | 'arch' | 'pit' | 'barrel' | 'gate' | 'fork' | 'gap'

/**
 * How long the crash pose plays before the get-up, or the over panel.
 *
 * A fall is shorter than a hit: gravity does most of it, and the hole is
 * under the runner within a fifth of a second. Both are shorter than the
 * course's 0.8 s beat, so a crash reads as an event and not as a pause — and
 * the world is stopped for it, so no ground is credited while it plays.
 */
const HIT_CRASH_TIME = 0.62
const FALL_CRASH_TIME = 0.5

/**
 * How long the runner takes to get up once the crash has put them back.
 *
 * A crash used to cut to a standing figure further down the road. It is a
 * body pushing itself up off the deck now, so the run continues from someone
 * who has just fallen rather than from someone who was never off their feet.
 * The road is stopped for it, as for the pose.
 */
const RECOVER_TIME = 0.38

/**
 * How far below the deck a climb out of a hole starts.
 *
 * The placement after a fall is the hole's far lip, so the get-up is the
 * climb: the body rises this far as the push-up straightens. The deck hides
 * the start of it, which is what makes it a climb and not a pop.
 */
const CLIMB_DEPTH = 1.1

/** A crash that goes through the deck rather than across it. */
const isHole = (why: CrashCause | null): boolean => why === 'pit' || why === 'gap'

/**
 * The longest placement a get-up will walk to, in deck units.
 *
 * The score does not take the ground a placement skips, so a crash is put just
 * past its demand — or past the next one too where that is less than a beat
 * away, which the fork's exit can make a dozen units. A get-up that strolled
 * that far would cross half the course while the road stood still, so a step
 * longer than this is the old cut: the body is put at the placement and gets
 * up there.
 */
const RECOVER_STEP = 4.5

/** How a stage went, for the result card. */
export interface StageResult extends StageRun {
  number: number
  /** The most a coin was worth in it (#257). */
  bestWorth: number
  /** Every coin the stage holds. */
  coinTotal: number
  score: number
  stars: number
  /** The best score kept for the stage, this play included. Zero for none. */
  best: number
  /** Whether this play set that best. */
  isRecord: boolean
  /** Whether this is the first time the stage has been cleared. */
  isFirst: boolean
}

/** A box on the screen, in normalised device coordinates. */
export interface ScreenBox {
  left: number
  right: number
  top: number
  bottom: number
}

/** The handle `exposeForQA` publishes. */
export interface TubeGame {
  screen(): Screen
  /** The track the title's picker has selected. */
  track(): TrackId
  /** Switch tracks from the title or the over panel; refused during a run. */
  setTrack(id: TrackId): void
  /** The stage selected or being played, or null for Endless. */
  stageNumber(): number | null
  /**
   * Select a stage, or Endless with null, and go to its title. Refused during
   * a run, and for a stage that is not open yet.
   */
  setStage(number: number | null): void
  /** Back to the title of whatever was being played. */
  toTitle(): void
  /** How the last play of a stage went; null in Endless, or before one ends. */
  result(): StageResult | null
  /** The save as it stands, which is what says a stage is open. */
  progress(): TubeSave
  /** Where the finish line is, or Infinity in Endless. */
  finish(): number
  /**
   * How much of the screen's foot a panel covers, as a share of its height.
   * The picture is moved up so the runner stands above it. A run is always
   * framed whole, whatever this says.
   */
  setClearance(share: number): void
  /** Which of `ZONES` the runner is in. */
  zone(): number
  /** Metres down the deck: the furthest this run has reached. The score. */
  distance(): number
  /** Where the runner is on the deck, which a crash moves on without running. */
  position(): number
  /**
   * Where the body is drawn this frame, in world space.
   *
   * A crash pose and the get-up it hands over to can be away from
   * `position()`, which is the rule's own place: the touch suite reads this to
   * hold the hand-off to one frame's motion.
   */
  drawn(): { x: number; y: number; z: number }
  /** Lives left in this run, the one being played included. */
  lives(): number
  /** Coins taken this run. They never touch the distance score or best distance. */
  coins(): number
  /**
   * What the next coin is multiplied by, from the streak of demands passed
   * since the last crash (#257). Always 1 in Endless, which scores no coins.
   */
  worth(): number
  /**
   * The road's forward speed this frame, in units per second.
   *
   * This is the speed the runner is actually moving at: the course's pace on
   * the deck, nothing while they are down, and the build back up after a
   * crash (see `pace.ts`).
   */
  speed(): number
  /** Lateral offset from the deck's centre, positive to the right. */
  lateral(): number
  /** Height above the deck: zero on the ground, the jump's arc in the air. */
  height(): number
  /** The lane `lateral()` is nearest: -1, 0, 1. */
  lane(): Lane
  /** What ended the last run, or null while it has not. */
  cause(): CrashCause | null
  /** The saved best distance, in metres. */
  best(): number
  /** The most coins one run has taken, saved beside the best distance. */
  bestCoins(): number
  /** Runs finished, which tells "never played" from a genuine best of zero. */
  runs(): number
  /** Whether the run just finished set the best. */
  lastRecord(): boolean
  /** Whether this run has already reached the saved best. */
  passedBest(): boolean
  /**
   * The run cycle's phase, in radians. Advances with distance rather than
   * with time, so it is also the check that the legs are driven by the run.
   */
  stridePhase(): number
  /**
   * The drawn body's forward tilt, in radians. It is the get-up pose just
   * after a crash and 0 once the runner is on their feet; the touch suite
   * reads it to tell a recovering body from one put back standing.
   */
  bodyTilt(): number
  /** Seconds since load. */
  clock(): number
  stage: Stage3D
  /**
   * Resolves once the first frame is on the screen, with any stage or track set
   * before it already drawn. The Playables build signals `firstFrameReady`
   * from it (#243).
   */
  firstFrameDrawn(): Promise<void>
  onChange(fn: () => void): void
  /** Called once each run, when the runner reaches the saved best. */
  onBestCrossed(fn: () => void): void
  /**
   * Called each time a life is lost and the run carries on, with what did it.
   *
   * A run's end is reported by `cause()`; this is the same reason, said while
   * the road is still moving. The last life ends the run instead, and the over
   * panel names it there.
   */
  onLifeLost(fn: (cause: CrashCause) => void): void
  /** Start or retry. */
  press(): void
  /** Draws the runner in an outfit without wearing it. */
  tryOn(id: OutfitId): void
  /** Puts on an outfit that is owned, and keeps the choice. */
  wear(id: OutfitId): boolean
  /** Buys an outfit from the purse and puts it on. False, and nothing taken, if it cannot. */
  buy(id: OutfitId): boolean
  /** What the runner is drawn in. */
  dressed(): OutfitId
  /** Jump, if the runner is on the deck and the run is going. */
  jump(): void
  /** Ask for one lane left (-1) or right (1). */
  move(direction: -1 | 1): void
  /** Slide, if the runner is on the deck and not already sliding. */
  slide(): void
  /** True while a slide is running; the body is low from `SLIDE_DUCK`. */
  sliding(): boolean
  /** Where the runner is on screen, in normalised device coordinates. */
  runnerScreen(): { x: number; y: number }
  /**
   * The runner and the finish as boxes on the screen, for the touch suite to
   * hold the HUD clear of. The finish is null when it is not in view.
   */
  screenBoxes(): { runner: ScreenBox; finish: ScreenBox | null }
  /**
   * How many pieces of the generated road detail are live, for the touch
   * suite. It is a count of what is in the scene, not of what is on screen.
   */
  roadDetail(): { deck: number; wall: number; lamps: number; landmarks: number; kerb: number }
  /**
   * For the touch suite's picture check: hide or show the road detail without
   * moving it. The run, the collision and the framing are untouched.
   */
  roadDetailVisible(visible: boolean): void
  /**
   * Everything drawn here that is decoration, as `qa:motion` reads it: the
   * spin on the first visible coin, the runner's bob, and how many coins are
   * on the deck to be seen spinning at all.
   *
   * The three are read off the scene's own objects rather than through a
   * second copy of the maths, and they are the parts `prefersReducedMotion()`
   * removes — the run cycle, the jump and the slide stay whatever the
   * preference, because the player reads them.
   */
  motionSample(): { coin: number; bob: number; coins: number }
  /**
   * The coins flying out of a crash: how many there are now, how many the last
   * crash threw, and the furthest up the road from the hit any has been.
   */
  spill(): { live: number; thrown: number; ahead: number }
  /** For the picture check: draw a frame without them. */
  spillVisible(visible: boolean): void
}

export function createGame(
  parent: HTMLElement,
  options: { track?: NamedTrack; stage?: number | null } = {},
): TubeGame {
  /** Endless's track. A stage has its own, and leaves this one alone. */
  let currentTrack = options.track ?? OPENING
  let saved = loadTubeSave()
  /** The stage being played, or null for Endless. */
  let playing: Stage | null = options.stage ? STAGES[options.stage - 1] : null
  let course = playing ? stageCourse(playing) : createCourse(currentTrack)
  const stage = createStage3D({ parent })

  const scene = new THREE.Scene()
  // 62 degrees: at 4.4 back the deck's 3.6 width does not fit the frame, so
  // the road fills it and the walls are read at the edges. The lane dashes are
  // what carry the speed; a wider lens showed more road and less motion.
  const camera = new THREE.PerspectiveCamera(62, 1, 0.1, FOG_FAR + 8)
  stage.track(camera)

  // ------------------------------------------------------------- lighting

  // Straight down. A wall lit by a top key is one value on both sides at
  // every height, which is why the fill below exists; the deck, whose normal
  // is +Y, is the one surface the key reaches in full.
  const key = new THREE.DirectionalLight(0xfff4e2, lambertIntensity(KEY))
  key.position.set(0, 1, 0)
  key.target.position.set(0, 0, 0)
  scene.add(key)
  scene.add(key.target)
  scene.add(new THREE.AmbientLight(0xffffff, lambertIntensity(AMBIENT)))

  // Off the axis, so the tunnel's walls are not one flat value edge to edge.
  const fill = new THREE.DirectionalLight(0x8fc4ff, lambertIntensity(FILL))
  fill.position.set(-1, 0.65, 0.2)
  scene.add(fill)

  // The runner's own lamp, so turning slides a pool of light across the deck
  // and the player has a "here" on screen.
  const lamp = new THREE.PointLight(
    RUNNER_LAMP,
    lambertIntensity(RUNNER_LAMP_INTENSITY),
    RUNNER_LAMP_RANGE,
    RUNNER_LAMP_DECAY,
  )
  scene.add(lamp)

  /**
   * The zone table's colours, and the two fixed ones.
   *
   * A zone changes the wall, the deck and the kerb. The lane dashes and the
   * hazard red are built from constants and are never assigned a zone colour:
   * the marking is information, and the hazard is the thing a run is read by.
   * The table itself lives in `zones.ts`, where the tests can measure it.
   */
  const threeColour = (c: Rgb): THREE.Color => new THREE.Color(c.r, c.g, c.b)
  const wallColours = ZONES.map((zone) => threeColour(zoneWall(zone)))
  const deckColours = ZONES.map((zone) => threeColour(zoneDeck(zone)))
  const kerbColours = ZONES.map((zone) => threeColour(zoneKerb(zone)))
  const hazardColour = threeColour(HAZARD_COLOUR)
  const markColour = threeColour(MARK_COLOUR)

  // The fog is the wall's own colour, dimmed — see `FOG_LUMA`.
  const fogColour = wallColours[0].clone().multiplyScalar(FOG_LUMA / WALL_LUMA)
  const fog = new THREE.Fog(fogColour, FOG_NEAR, FOG_FAR)
  scene.background = fogColour
  scene.fog = fog
  stage.renderer.setClearColor(fogColour, 1)

  // --------------------------------------------------------------- material

  const wallMaterial = new THREE.MeshLambertMaterial({
    color: wallColours[0],
    side: THREE.BackSide,
    // Smooth: 32 flat facets read as wedges radiating from the vanishing
    // point, which is more polygonal than the wall it draws.
    flatShading: false,
  })
  const deckMaterial = new THREE.MeshLambertMaterial({
    color: deckColours[0],
    flatShading: true,
  })
  const kerbMaterial = new THREE.MeshLambertMaterial({
    color: kerbColours[0],
    flatShading: true,
  })
  const hurdleMaterial = new THREE.MeshLambertMaterial({
    color: hazardColour,
    flatShading: true,
  })
  const hurdleOutline = new THREE.LineBasicMaterial({ color: OUTLINE })
  /** The cream warning band on the gate and the arch. */
  const bandMaterial = new THREE.MeshBasicMaterial({ color: 0xf2e6c8 })
  /** The fork's gap: the pit's unlit near-black, so a hole does not catch the key. */
  const forkGapMaterial = new THREE.MeshBasicMaterial({ color: 0x05090e })

  /**
   * Paints the tunnel for a zone, with the crossfade's `t` toward the next.
   *
   * Only the wall, the deck, the kerb and the fog move. The dashes and the
   * hazards are deliberately absent: a zone may change the place, never what
   * the run is read by. The fog is recomputed from the mixed wall colour at
   * the same ratio the road's first fog used, so the far end always belongs to
   * the wall around it.
   */
  let appliedZone = -1
  let appliedT = -1
  const mixedWall = new THREE.Color()
  const mixedDeck = new THREE.Color()
  const mixedKerb = new THREE.Color()
  const mixedFog = new THREE.Color()

  function applyZone(index: number, t: number): void {
    if (index === appliedZone && Math.abs(t - appliedT) < 1e-4) return
    appliedZone = index
    appliedT = t
    const next = (index + 1) % ZONES.length
    mixedWall.copy(wallColours[index]).lerp(wallColours[next], t)
    mixedDeck.copy(deckColours[index]).lerp(deckColours[next], t)
    mixedKerb.copy(kerbColours[index]).lerp(kerbColours[next], t)
    wallMaterial.color.copy(mixedWall)
    deckMaterial.color.copy(mixedDeck)
    kerbMaterial.color.copy(mixedKerb)
    mixedFog.copy(mixedWall).multiplyScalar(FOG_LUMA / WALL_LUMA)
    fog.color.copy(mixedFog)
    scene.background = mixedFog
    stage.renderer.setClearColor(mixedFog, 1)
  }

  applyZone(0, 0)

  /**
   * The wall scenery, pooled and placed along the course's own path. It only
   * reads the player's distance; the zone at each prop's `s` decides what it
   * is, so the next place's structures arrive as the road reaches them.
   */
  const scenery = createScenery(
    scene,
    (s) => course.poseAt(s),
    (s) => zoneOn(playing, s).index,
  )

  /**
       * The generated road detail: wear, wall seams, lamp pools, kerb studs and
    * the rare wall landmark. It reads only the player's distance, so a crash
    * placement or a track switch cannot move a mark.
   */
  const roadDetail = createRoadDetail(scene, {
    poseAt: (s) => course.poseAt(s),
    demandAt: (s) => course.demandAt(s),
    zoneAt: (s) => zoneOn(playing, s),
  })

  /** The saved best: a band across the deck, under the hole planes. */
  const bestLine = new THREE.Mesh(
    // The flat rotation is baked in, so placing it only needs the path's yaw.
    new THREE.PlaneGeometry(DECK_HALF * 2 - 0.12, BEST_LINE_DEPTH).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: BEST_LINE_COLOUR }),
  )
  bestLine.visible = false
  scene.add(bestLine)

  const finishLine = makeFinish()
  scene.add(finishLine)

  /** Two rows of squares, `columns` across, amber and near-black. */
  function chequer(columns: number): THREE.CanvasTexture {
    const canvas = document.createElement('canvas')
    canvas.width = columns * 16
    canvas.height = 32
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('2D canvas is unavailable for the finish line')
    ctx.fillStyle = '#0a0f16'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#fff'
    for (let i = 0; i < columns; i++) ctx.fillRect(i * 16, (i % 2) * 16, 16, 16)
    const texture = new THREE.CanvasTexture(canvas)
    texture.minFilter = THREE.LinearMipmapLinearFilter
    texture.magFilter = THREE.LinearFilter
    texture.anisotropy = 4
    return texture
  }

  function makeFinish(): THREE.Group {
    const group = new THREE.Group()
    const width = DECK_HALF * 2 - 0.12
    const texture = chequer(12)
    // Unlit: the banner faces the runner, where only the ambient reaches, and
    // the band and the banner have to be the same amber.
    // At the brightness the key and the ambient give the lane dashes.
    const lit = markColour.clone().multiplyScalar(AMBIENT + KEY)
    const chequered = new THREE.MeshBasicMaterial({ color: lit, map: texture })
    const plain = new THREE.MeshBasicMaterial({ color: lit })
    const band = new THREE.Mesh(
      new THREE.PlaneGeometry(width, FINISH_DEPTH).rotateX(-Math.PI / 2),
      chequered,
    )
    // The band starts at the line, which is the metre the rule ends the run at.
    band.position.set(0, BEST_LINE_Y, -FINISH_DEPTH / 2)
    group.add(band)
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(width, FINISH_BANNER), chequered)
    banner.position.set(0, FINISH_CLEAR + FINISH_BANNER / 2, 0.03)
    group.add(banner)
    const postHeight = FINISH_CLEAR + FINISH_BANNER
    const postGeometry = new THREE.BoxGeometry(0.08, postHeight, 0.05)
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(postGeometry, plain)
      post.position.set(side * (DECK_HALF - 0.06), postHeight / 2, 0)
      group.add(post)
    }
    group.visible = false
    return group
  }

  /** Puts the finish where the stage ends. Endless has none. */
  function placeFinish(): void {
    finishLine.visible = playing !== null
    if (!playing) return
    const pose = course.poseAt(course.finish)
    finishLine.position.set(pose.x, 0, pose.z)
    finishLine.rotation.y = pose.heading
  }

  // -------------------------------------------------------------- geometry
  //
  // A chunk is built in its own frame: the origin is the chunk's start, the
  // path runs down -z, and `right` is the deck's screen-right at each point.
  // An arc is the same frame turned by `-side * phi / R` as it goes, which is
  // the same expression `course.ts` walks for the pose.

  interface Frame {
    x: number
    z: number
    /** The deck's screen-right at this point. */
    rx: number
    rz: number
  }

  type Side = 1 | -1

  const straightFrame = (u: number): Frame => ({ x: 0, z: -u, rx: 1, rz: 0 })

  function bendFrame(side: Side, u: number): Frame {
    const phi = u / BEND_RADIUS
    return {
      x: side * BEND_RADIUS * (1 - Math.cos(phi)),
      z: -BEND_RADIUS * Math.sin(phi),
      rx: Math.cos(phi),
      rz: side * Math.sin(phi),
    }
  }

  interface Strip {
    left: number
    right: number
    y: number
  }

  /**
   * A flat ribbon along the path, one or more strips in one geometry.
   *
   * The lane dashes are two strips and one draw call; the kerbs are two more
   * in theirs. UVs run along the arc in dash cycles, so the dash texture can
   * be phased once per chunk. Winding is chosen so the normal is +Y.
   */
  function stripGeometry(
    length: number,
    frameAt: (u: number) => Frame,
    strips: readonly Strip[],
    segments: number,
  ): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry()
    const positions: number[] = []
    const uvs: number[] = []
    const indices: number[] = []
    let base = 0
    for (const strip of strips) {
      for (let i = 0; i <= segments; i++) {
        const u = (i / segments) * length
        const f = frameAt(u)
        positions.push(f.x + f.rx * strip.left, strip.y, f.z + f.rz * strip.left)
        positions.push(f.x + f.rx * strip.right, strip.y, f.z + f.rz * strip.right)
        uvs.push(u / DASH_CYCLE, 0, u / DASH_CYCLE, 1)
      }
      for (let i = 0; i < segments; i++) {
        const a = base + i * 2
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
      }
      base += (segments + 1) * 2
    }
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return geometry
  }

  /**
   * A vertical ribbon along the path at one lateral offset.
   *
   * The normal is the inside face: it points toward the deck's centre, so the
   * gate's inner wall is lit and read from the lane the player is in.
   */
  function wallGeometry(
    length: number,
    frameAt: (u: number) => Frame,
    lateral: number,
    height: number,
    segments: number,
  ): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry()
    const positions: number[] = []
    const indices: number[] = []
    for (let i = 0; i <= segments; i++) {
      const u = (i / segments) * length
      const f = frameAt(u)
      const x = f.x + f.rx * lateral
      const z = f.z + f.rz * lateral
      positions.push(x, 0, z, x, height, z)
    }
    for (let i = 0; i < segments; i++) {
      const a = i * 2
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return geometry
  }

  /** The tunnel wall of a bend: a torus section, built in the chunk's frame. */
  function bendTubeGeometry(side: Side, angle: number): THREE.BufferGeometry {
    const length = angle * BEND_RADIUS
    const along = Math.max(4, Math.ceil(angle / (Math.PI / 48)))
    const around = 32
    const positions: number[] = []
    const indices: number[] = []
    for (let i = 0; i <= along; i++) {
      const f = bendFrame(side, (i / along) * length)
      for (let j = 0; j <= around; j++) {
        const v = (j / around) * Math.PI * 2
        const lateral = TUBE_RADIUS * Math.cos(v)
        const y = TUBE_AXIS + TUBE_RADIUS * Math.sin(v)
        positions.push(f.x + f.rx * lateral, y, f.z + f.rz * lateral)
      }
    }
    for (let i = 0; i < along; i++) {
      for (let j = 0; j < around; j++) {
        const a = i * (around + 1) + j
        const b = a + around + 1
        indices.push(a, b, a + 1, b, b + 1, a + 1)
      }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return geometry
  }

  /**
   * The lane dashes' texture: half the cycle white, half clear.
   *
   * One instance per chunk, because the phase lives in the texture's offset
   * and every chunk starts at a different `s`. Eight 64x4 canvases cost less
   * than a second draw call per lane.
   */
  function dashTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas')
    canvas.width = 64
    canvas.height = 4
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('2D canvas is unavailable for the lane dashes')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, 32, 4)
    const texture = new THREE.CanvasTexture(canvas)
    texture.wrapS = THREE.RepeatWrapping
    texture.wrapT = THREE.ClampToEdgeWrapping
    texture.minFilter = THREE.LinearMipmapLinearFilter
    texture.magFilter = THREE.LinearFilter
    texture.anisotropy = 4
    return texture
  }

  function markMaterial(texture: THREE.Texture): THREE.MeshLambertMaterial {
    return new THREE.MeshLambertMaterial({
      color: markColour,
      map: texture,
      // Hard-edged dashes: discard the gaps instead of blending them, so the
      // road shows through without the sorting a transparent material needs.
      alphaTest: 0.4,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  }

  const dashStrips: readonly Strip[] = [
    { left: -LANE_WIDTH / 2 - 0.025, right: -LANE_WIDTH / 2 + 0.025, y: 0.012 },
    { left: LANE_WIDTH / 2 - 0.025, right: LANE_WIDTH / 2 + 0.025, y: 0.012 },
  ]
  const kerbStrips: readonly Strip[] = [
    { left: -DECK_HALF, right: -DECK_HALF + 0.1, y: 0.03 },
    { left: DECK_HALF - 0.1, right: DECK_HALF, y: 0.03 },
  ]

  // ------------------------------------------------------------------ chunks

  interface ChunkMesh {
    group: THREE.Group
    /** The dash texture this chunk phases; null is never (kept for clarity). */
    texture: THREE.CanvasTexture | null
    /** The bend's gate; null on a straight. Hidden when the bend is a fork. */
    gate: THREE.Group | null
    /** The bend's fork pieces; null on a straight. Shown when it is a fork. */
    fork: THREE.Group | null
  }

  function makeStraight(length: number): ChunkMesh {
    const group = new THREE.Group()

    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(TUBE_RADIUS, TUBE_RADIUS, length, 32, 1, true),
      wallMaterial,
    )
    tube.rotation.x = Math.PI / 2
    tube.position.set(0, TUBE_AXIS, -length / 2)
    group.add(tube)

    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(DECK_HALF * 2, DECK_THICKNESS, length),
      deckMaterial,
    )
    deck.position.set(0, -DECK_THICKNESS / 2, -length / 2)
    group.add(deck)

    group.add(new THREE.Mesh(stripGeometry(length, straightFrame, kerbStrips, 8), kerbMaterial))

    const texture = dashTexture()
    group.add(
      new THREE.Mesh(
        stripGeometry(length, straightFrame, dashStrips, Math.max(4, Math.round(length / 2))),
        markMaterial(texture),
      ),
    )
    return { group, texture, gate: null, fork: null }
  }

  /**
   * The gate: the outside lane, walled for the bend's first three units.
   *
   * A front face square to the approach, an inner wall along the lane's edge
   * and a top between them. The face is what says which lane is closed; the
   * inner wall is what the player in the inside lane runs beside.
   */
  function makeGate(side: Side, frameAt: (u: number) => Frame): THREE.Group {
    const group = new THREE.Group()
    const lo = side === -1 ? 0.6 : -DECK_HALF
    const hi = side === -1 ? DECK_HALF : -0.6

    const front = new THREE.Mesh(new THREE.PlaneGeometry(hi - lo, GATE_HEIGHT), hurdleMaterial)
    front.position.set((lo + hi) / 2, GATE_HEIGHT / 2, 0)
    // The same dark edge every hurdle's face gets: a flat red rectangle on a
    // blue deck is a slab until it has an outline. The pale band near
    // the top is a barrier's reflective strip and breaks the face up at the
    // distance a player first reads it from.
    front.add(new THREE.LineSegments(new THREE.EdgesGeometry(front.geometry), hurdleOutline))
    group.add(front)

    const band = new THREE.Mesh(new THREE.PlaneGeometry(hi - lo, 0.14), bandMaterial)
    band.position.set((lo + hi) / 2, GATE_HEIGHT - 0.3, 0.006)
    group.add(band)

    const wall = new THREE.Mesh(
      wallGeometry(BEND_GATE_LENGTH, frameAt, side === -1 ? 0.6 : -0.6, GATE_HEIGHT, 8),
      hurdleMaterial,
    )
    group.add(wall)

    const top = new THREE.Mesh(
      stripGeometry(
        BEND_GATE_LENGTH,
        frameAt,
        [{ left: lo, right: hi, y: GATE_HEIGHT }],
        8,
      ),
      hurdleMaterial,
    )
    group.add(top)
    return group
  }

  /**
   * The fork: the middle lane is a gap, and the inside branch dead-ends.
   *
   * The gap is the same unlit near-black as the pit and runs the whole bend;
   * its pale lips are the pit's lips, turned along the road. The wall stands
   * in the inside lane just before the exit, tall enough that the jump cannot
   * be mistaken for an answer. The open branch is the outside lane, with no
   * gate at the entry: the normal gate is hidden when this piece is shown.
   */
  function makeFork(
    side: Side,
    frameAt: (u: number) => Frame,
    length: number,
    segments: number,
  ): THREE.Group {
    const group = new THREE.Group()

    group.add(
      new THREE.Mesh(
        stripGeometry(
          length,
          frameAt,
          [{ left: -LANE_WIDTH / 2, right: LANE_WIDTH / 2, y: 0.02 }],
          segments,
        ),
        forkGapMaterial,
      ),
    )
    group.add(
      new THREE.Mesh(
        stripGeometry(
          length,
          frameAt,
          [
            { left: -LANE_WIDTH / 2 - 0.04, right: -LANE_WIDTH / 2, y: 0.035 },
            { left: LANE_WIDTH / 2, right: LANE_WIDTH / 2 + 0.04, y: 0.035 },
          ],
          segments,
        ),
        bandMaterial,
      ),
    )

    const wallU = length - FORK_WALL_INSET
    const f = frameAt(wallU)
    const lateral = side * LANE_WIDTH
    const wallGeometry = new THREE.BoxGeometry(LANE_WIDTH, GATE_HEIGHT, FORK_WALL_DEPTH)
    const wall = new THREE.Mesh(wallGeometry, hurdleMaterial)
    wall.position.set(f.x + f.rx * lateral, GATE_HEIGHT / 2, f.z + f.rz * lateral)
    wall.rotation.y = -side * (wallU / BEND_RADIUS)
    wall.add(new THREE.LineSegments(new THREE.EdgesGeometry(wallGeometry), hurdleOutline))
    const band = new THREE.Mesh(
      new THREE.PlaneGeometry(LANE_WIDTH - 0.1, 0.14),
      bandMaterial,
    )
    // The band is a child of the wall, whose origin is its middle. The gate's
    // band is a child of its group at the deck, which is why its height is
    // written against the deck and this one against the wall.
    band.position.set(0, GATE_HEIGHT / 2 - 0.3, FORK_WALL_DEPTH / 2 + 0.006)
    wall.add(band)
    group.add(wall)

    group.visible = false
    return group
  }

  function makeBend(side: Side, angle: number): ChunkMesh {
    const group = new THREE.Group()
    const length = angle * BEND_RADIUS
    const frameAt = (u: number) => bendFrame(side, u)
    const segments = Math.max(8, Math.ceil(length))

    group.add(new THREE.Mesh(bendTubeGeometry(side, angle), wallMaterial))
    group.add(
      new THREE.Mesh(
        stripGeometry(length, frameAt, [{ left: -DECK_HALF, right: DECK_HALF, y: 0 }], segments),
        deckMaterial,
      ),
    )
    group.add(new THREE.Mesh(stripGeometry(length, frameAt, kerbStrips, segments), kerbMaterial))

    const texture = dashTexture()
    group.add(
      new THREE.Mesh(stripGeometry(length, frameAt, dashStrips, segments), markMaterial(texture)),
    )
    const gate = makeGate(side, frameAt)
    group.add(gate)
    const fork = makeFork(side, frameAt, length, segments)
    group.add(fork)
    return { group, texture, gate, fork }
  }

  /** The pool key: straights by length, bends by direction and angle. */
  const chunkKey = (spec: ChunkSpec): string =>
    spec.kind === 'straight'
      ? `s${spec.length.toFixed(4)}`
      : `b${spec.side}:${spec.angle.toFixed(4)}`

  /**
   * One pool for every track the title can switch between: two of each
   * straight (a run can see both of a length at once) and one of each bend (a
   * period has each once, and the fog reaches less than a period). The tracks
   * share their shapes, so a switch only re-places these; nothing is allocated
   * after load. A shape only one track uses is still made once, for that track.
   */
  const chunkPools = new Map<string, ChunkMesh[]>()
  const chunkSeen = new Set<string>()
  for (const track of [currentTrack, ...TRACKS]) {
    for (const spec of track.layout) {
      const key = chunkKey(spec)
      if (chunkSeen.has(key)) continue
      chunkSeen.add(key)
      const copies = spec.kind === 'straight' ? 2 : 1
      for (let i = 0; i < copies; i++) {
        const mesh =
          spec.kind === 'straight'
            ? makeStraight(spec.length)
            : makeBend(spec.side as Side, spec.angle)
        scene.add(mesh.group)
        const pool = chunkPools.get(key) ?? []
        pool.push(mesh)
        chunkPools.set(key, pool)
      }
    }
  }

  /**
   * Places the chunks around the player.
   *
   * One behind (so a chunk's far end is never in view) and six ahead, which
   * is more than the fog reaches even on the longest straight. A chunk is
   * placed at its own `s` from `poseAt`, so joins meet by construction: the
   * end of one is the start of the next, in position and heading.
   */
  function placeChunks() {
    for (const pool of chunkPools.values()) {
      for (const mesh of pool) mesh.group.visible = false
    }
    const base = course.chunkAt(player.s).index
    const used = new Map<string, number>()
    for (let index = base - 1; index <= base + 6; index++) {
      const ref = course.chunkFrom(index)
      const key = chunkKey(ref.spec)
      const n = used.get(key) ?? 0
      used.set(key, n + 1)
      const mesh = chunkPools.get(key)?.[n]
      if (!mesh) continue
      const pose = course.poseAt(ref.start)
      mesh.group.position.set(pose.x, 0, pose.z)
      mesh.group.rotation.y = pose.heading
      mesh.group.visible = true
      // One bend per period is a fork: its normal gate is hidden and the gap
      // and dead branch take its place. The same mesh serves both roles, so
      // the pool and the allocation count do not grow. A bend past a stage's
      // finish has neither.
      const fork = ref.spec.kind === 'bend' ? course.forkAt(ref) : null
      if (mesh.gate) mesh.gate.visible = course.gateAt(ref)
      if (mesh.fork) mesh.fork.visible = Boolean(fork)
      // The dash pattern is fixed in the world: its phase is the chunk's own
      // distance, so the dashes cross a join without a step.
      if (mesh.texture) mesh.texture.offset.x = ref.start / DASH_CYCLE
    }
  }

  // ---------------------------------------------------------------- hurdles

  /**
   * The hurdle: a low bar on two legs, the thing a jump answers.
   *
   * It spans the deck because it has no lane answer; its top is exactly
   * `HURDLE_HEIGHT`, so what the player sees is what the collision tests.
   */
  const barGeometry = new THREE.BoxGeometry(DECK_HALF * 2 - 0.28, 0.12, HURDLE_DEPTH)
  const barEdges = new THREE.EdgesGeometry(barGeometry)
  const legHeight = HURDLE_HEIGHT - 0.12
  const legGeometry = new THREE.BoxGeometry(0.12, legHeight, 0.14)
  const legEdges = new THREE.EdgesGeometry(legGeometry)

  /**
   * The arch: two rails over the whole deck, the thing a slide answers.
   *
   * The low rail's underside is at the collision's clearance, so the standing
   * figure visibly meets what `hitsArch` tests. The high rail is where a
   * jumping body would be: the rule refuses a jump because its beam reaches
   * above the apex, and the rail shows that rather than leaving the player to
   * learn it by dying. A solid slab between the two would say the same thing
   * and hide the runner at the distance they pass under it — the slide would
   * happen behind a wall of red, on a phone at the moment it matters. Two
   * rails leave the duck visible, and the legs stand at the deck's edges,
   * outside every lane, so no lane can go round the arch.
   */
  const ARCH_TOP = 1.1
  const ARCH_RAIL = 0.14
  const archRailGeometry = new THREE.BoxGeometry(DECK_HALF * 2, ARCH_RAIL, ARCH_DEPTH)
  const archRailEdges = new THREE.EdgesGeometry(archRailGeometry)
  const archPostGeometry = new THREE.BoxGeometry(0.12, ARCH_TOP, 0.14)
  const archPostEdges = new THREE.EdgesGeometry(archPostGeometry)

  function makeArch(): THREE.Group {
    const group = new THREE.Group()

    const low = new THREE.Mesh(archRailGeometry, hurdleMaterial)
    low.position.y = ARCH_CLEARANCE + ARCH_RAIL / 2
    low.add(new THREE.LineSegments(archRailEdges, hurdleOutline))
    group.add(low)

    const high = new THREE.Mesh(archRailGeometry, hurdleMaterial)
    high.position.y = ARCH_TOP - ARCH_RAIL / 2
    high.add(new THREE.LineSegments(archRailEdges, hurdleOutline))
    group.add(high)

    // The cream band marks the rail the player has to get under.
    const band = new THREE.Mesh(new THREE.PlaneGeometry(DECK_HALF * 2 - 0.1, 0.1), bandMaterial)
    band.position.set(0, ARCH_CLEARANCE + ARCH_RAIL / 2, ARCH_DEPTH / 2 + 0.006)
    group.add(band)

    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(archPostGeometry, hurdleMaterial)
      post.position.set(side * (DECK_HALF - 0.08), ARCH_TOP / 2, 0)
      post.add(new THREE.LineSegments(archPostEdges, hurdleOutline))
      group.add(post)
    }
    return group
  }

  function makeHurdle(): THREE.Group {
    const group = new THREE.Group()
    const bar = new THREE.Mesh(barGeometry, hurdleMaterial)
    bar.position.y = HURDLE_HEIGHT - 0.06
    bar.add(new THREE.LineSegments(barEdges, hurdleOutline))
    group.add(bar)
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(legGeometry, hurdleMaterial)
      // Inset from the bar's ends. At the jump the bar is wider than the
      // frame, and legs at its very ends would be off screen — the hurdle
      // would read as a stripe painted on the road until it was behind you.
      leg.position.set(side * (DECK_HALF - 0.5), legHeight / 2, 0)
      leg.add(new THREE.LineSegments(legEdges, hurdleOutline))
      group.add(leg)
    }
    return group
  }

  /**
   * The pit: a dark rectangle across the deck with a pale lip on its near and
   * far edges.
   *
   * It is drawn above the lane dashes (`y = 0.02`; the dashes are at 0.012),
   * so the markings stop at the hole, which is most of what makes it read as
   * one. The deck's geometry is not cut; this is the picture of a gap, and
   * `hitsPit` is what makes it real.
   */
  const pitMaterial = new THREE.MeshBasicMaterial({ color: 0x05090e })
  const pitLipGeometry = new THREE.BoxGeometry(DECK_HALF * 2 - 0.08, 0.05, 0.08)

  function makePit(): THREE.Group {
    const group = new THREE.Group()
    const hole = new THREE.Mesh(new THREE.PlaneGeometry(DECK_HALF * 2 - 0.08, PIT_DEPTH), pitMaterial)
    hole.rotation.x = -Math.PI / 2
    hole.position.y = 0.02
    group.add(hole)
    for (const side of [-1, 1]) {
      const lip = new THREE.Mesh(pitLipGeometry, bandMaterial)
      lip.position.set(0, 0.035, (side * (PIT_DEPTH - 0.08)) / 2)
      group.add(lip)
    }
    return group
  }

  /**
   * The barrel: one lane wide, and taller than a jump.
   *
   * Its height is the rule's: 1.4 u against the 1.32 u a jump reaches, so a
   * player who tries to hop it is stopped by something they can see is too
   * tall. The cream bands are a hazard's marking, the same material the arch
   * and gate use.
   */
  const barrelBodyGeometry = new THREE.CylinderGeometry(
    BARREL_RADIUS,
    BARREL_RADIUS * 0.9,
    BARREL_HEIGHT,
    14,
  )
  const barrelBandGeometry = new THREE.CylinderGeometry(
    BARREL_RADIUS + 0.015,
    BARREL_RADIUS + 0.015,
    0.08,
    14,
  )
  const barrelEdges = new THREE.EdgesGeometry(barrelBodyGeometry)

  function makeBarrel(): THREE.Group {
    const group = new THREE.Group()
    const body = new THREE.Mesh(barrelBodyGeometry, hurdleMaterial)
    body.position.y = BARREL_HEIGHT / 2
    body.add(new THREE.LineSegments(barrelEdges, hurdleOutline))
    group.add(body)
    for (const y of [0.32, 0.92]) {
      const band = new THREE.Mesh(barrelBandGeometry, bandMaterial)
      band.position.y = y
      group.add(band)
    }
    return group
  }

  /**
   * Three of each obstacle live at a time, reassigned by index as the player
   * passes one. A window of three obstacle indices can hold two of a kind but
   * never three, so three per kind is enough, and nothing is allocated after
   * load.
   *
   * Barrels carry their lane in the mesh's world position rather than in a
   * child, so the pool keeps no per-index state that could drift from the
   * rules.
   */
  const OBSTACLE_POOL = 3
  const obstaclePool: Record<ObstacleKind, THREE.Group[]> = {
    hurdle: [],
    arch: [],
    pit: [],
    barrel: [],
  }
  const obstacleMakers: Record<ObstacleKind, () => THREE.Group> = {
    hurdle: makeHurdle,
    arch: makeArch,
    pit: makePit,
    barrel: makeBarrel,
  }
  for (const kind of ['hurdle', 'arch', 'pit', 'barrel'] as const) {
    for (let i = 0; i < OBSTACLE_POOL; i++) {
      const mesh = obstacleMakers[kind]()
      mesh.visible = false
      scene.add(mesh)
      obstaclePool[kind].push(mesh)
    }
  }

  /**
   * The coins: three runs ahead, three coins each, recycled by index.
   *
   * A run is at most 2.4 u and runs are separated by a demand, so three
   * chunks' worth is more than the camera's sixteen units. Nine meshes is the
   * whole pool; nothing is allocated after load. A taken coin is hidden for
   * the rest of the run, which is why visibility reads `takenCoins` rather
   * than the pool hiding it.
   */
  const COIN_POOL = 9
  const coinGeometry = new THREE.CylinderGeometry(
    COIN_RADIUS,
    COIN_RADIUS,
    0.05,
    16,
  ).rotateX(Math.PI / 2)
  const coinEdges = new THREE.EdgesGeometry(coinGeometry)
  const coinMaterial = new THREE.MeshLambertMaterial({
    color: 0xffc94d,
    emissive: 0x2e1d00,
    flatShading: true,
  })
  const coinPool: THREE.Mesh[] = []
  for (let i = 0; i < COIN_POOL; i++) {
    const mesh = new THREE.Mesh(coinGeometry, coinMaterial)
    mesh.add(new THREE.LineSegments(coinEdges, hurdleOutline))
    mesh.visible = false
    scene.add(mesh)
    coinPool.push(mesh)
  }

  /**
   * The coins that fly out of the backpack in a crash (#259).
   *
   * A picture: the count, the score and the stars are the coins taken, and
   * nothing here reads or writes them. One instanced mesh in the coins' own
   * shape and metal, made here so nothing is built in the middle of a run.
   */
  const spill = new THREE.InstancedMesh(coinGeometry, coinMaterial, SPILL_MOST)
  spill.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  spill.frustumCulled = false
  spill.count = 0
  scene.add(spill)
  const spillDummy = new THREE.Object3D()
  /** How many flew out of the last crash, and how far up the road any got. */
  let spillThrown = 0
  let spillAhead = -Infinity
  /** Seconds since they did, or -1 with none in the air. */
  let spillAge = -1

  function updateSpill(dt: number, reduced: boolean): void {
    if (spillAge < 0) return
    let live = 0
    if (!reduced) {
      const from = course.poseAt(crashS)
      const [cos, sin] = [Math.cos(from.heading), Math.sin(from.heading)]
      for (let i = 0; i < spillThrown; i++) {
        const coin = spilledCoin(i, spillAge)
        if (!coin) continue
        const side = crashX + coin.side
        spillDummy.position.set(
          from.x + cos * side + sin * coin.back,
          coin.up,
          from.z - sin * side + cos * coin.back,
        )
        spillDummy.rotation.set(coin.turn * 0.7, from.heading + coin.turn, 0)
        spillDummy.scale.setScalar(coin.scale)
        spillDummy.updateMatrix()
        spill.setMatrixAt(live++, spillDummy.matrix)
        spillAhead = Math.max(spillAhead, -coin.back)
      }
    }
    spill.count = live
    spill.instanceMatrix.needsUpdate = true
    spillAge = live > 0 ? spillAge + dt : -1
  }

  /** What is currently in front of the player, for the collision loop. */
  const liveObstacles: Obstacle[] = []

  function placeObstacles() {
    for (const pool of Object.values(obstaclePool)) {
      for (const mesh of pool) mesh.visible = false
    }
    liveObstacles.length = 0
    const first = course.firstObstacleIndex(player.s, 6)
    const used: Record<ObstacleKind, number> = { hurdle: 0, arch: 0, pit: 0, barrel: 0 }
    // A stage runs out of obstacles before its finish, and `obstacleAt` throws
    // past the last one.
    const last = Math.min(first + OBSTACLE_POOL, course.obstacleCount)
    for (let i = first; i < last; i++) {
      const obstacle = course.obstacleAt(i)
      const mesh = obstaclePool[obstacle.kind][used[obstacle.kind]++]
      if (!mesh) continue
      const pose = course.poseAt(obstacle.s)
      const lateral = obstacle.kind === 'barrel' ? obstacle.lane * LANE_WIDTH : 0
      mesh.position.set(
        pose.x + Math.cos(pose.heading) * lateral,
        0,
        pose.z - Math.sin(pose.heading) * lateral,
      )
      mesh.rotation.y = pose.heading
      // Hidden on the title, and once it is under the runner's trailing edge.
      // There it is still four units in front of the camera, and a bar that
      // close fills the bottom of the frame with a slab of vermilion as the
      // player passes over it — a flash, not a cleared hurdle.
      mesh.visible = screen !== 'title' && obstacle.s > player.s - 1.6
      liveObstacles.push(obstacle)
    }
  }

  /**
   * Places the next three runs, hiding the coins already taken.
   *
   * Runs are read by index from the chunk the window hangs off, exactly as the
   * obstacle pool reads its schedule. A run is placed along the path, so a
   * bend carries its coins round the corner; the middle lane is no offset.
   */
  function placeCoins(reduced: boolean): void {
    for (const mesh of coinPool) mesh.visible = false
    const first = course.firstCoinRunIndex(player.s, 6)
    let used = 0
    for (let i = 0; i < 3; i++) {
      const run = course.coinRunAt(first + i)
      for (const coin of run.coins) {
        const mesh = coinPool[used]
        if (!mesh) return
        const pose = course.poseAt(coin.s)
        mesh.position.set(pose.x, COIN_HEIGHT, pose.z)
        mesh.rotation.y = coinAngle(elapsed, reduced, used * 0.7)
        mesh.visible =
          screen !== 'title' && coin.s > player.s - 1.6 && !takenCoins.has(coin.s)
        used++
      }
    }
  }

  /**
   * Whether the band at `s` would overlap a pit or the fork's gap.
   *
   * The hole surfaces are only a few millimetres above the band, and at the
   * far end of a run their depth order can put the band back on top: it then
   * reads as a line across the gap. A band over a hole is not a deck marking,
   * so it is omitted; the score label still gives the distance.
   */
  function bandOverHole(s: number): boolean {
    const half = BEST_LINE_DEPTH / 2
    for (let i = course.firstObstacleIndex(s - PIT_DEPTH / 2 - half); ; i++) {
      const obstacle = course.obstacleAt(i)
      if (obstacle.s > s + PIT_DEPTH / 2 + half) break
      if (obstacle.kind === 'pit' && Math.abs(s - obstacle.s) < PIT_DEPTH / 2 + half) {
        return true
      }
    }
    for (const edge of [s - half + 1e-6, s + half - 1e-6]) {
      const fork = course.forkAt(course.chunkAt(edge))
      if (fork && edge >= fork.entry && edge <= fork.exit) return true
    }
    return false
  }

  /**
   * Puts the saved best's band on the deck, once, at the start of a run.
   *
   * The band is static in the world; only its visibility changes, so it is not
   * worth a `poseAt` every frame. It is placed from the same `poseAt` the chunk
   * that carries it uses, so on a bend it is square to the road and meets the
   * deck rather than floating over the join. `crash`, the crossing and the
   * title hide it again.
   */
  function placeBestLine() {
    bestLine.visible = false
    if (playing || best <= 0 || bandOverHole(best)) return
    const pose = course.poseAt(best)
    bestLine.position.set(pose.x, BEST_LINE_Y, pose.z)
    bestLine.rotation.y = pose.heading
    bestLine.visible = true
  }

  // ----------------------------------------------------------------- runner

  // What it is made of, and how each pose bends it, is `runner.ts`'s.
  const figure = createRunner()
  const runner = figure.group
  // The figure hangs from one pivot, so a tumble turns it about its own feet
  // and not about the world's x axis: on a bend the two are 45 degrees apart.
  const body = figure.body
  scene.add(runner)

  // A contact shadow, so the figure sits on the deck rather than above it.
  const shadowMaterial = new THREE.MeshBasicMaterial({
    color: 0x05121c,
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  })
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.21, 24), shadowMaterial)
  shadow.rotation.x = -Math.PI / 2
  scene.add(shadow)

  // ---------------------------------------------------------- run effects
  //
  // A jump and a slide are read from the body; these are the marks they leave.
  // A jump leaves a puff of dust at take-off and a ring at the landing, and a
  // slide trails speed lines beside the low body. Everything is
  // drawn from a fixed pool made here, so a run allocates nothing: a spawn
  // takes the next dead slot and reuses it. They are decoration, like the
  // bob, so the reduced-motion preference skips them.

  const SPARK_MAX = 32
  const RING_MAX = 4
  /** Dim, because the quads are additive over a pale deck. */
  const DUST_COLOUR = 0x5f7580
  const DASH_COLOUR = 0x9fe8d8
  /** Seconds between the slide's speed lines. */
  const DASH_EVERY = 0.055

  /**
   * A soft round mark, white in the middle and clear at the edge.
   *
   * The quads are drawn additively, so the alpha is the shape and the colour
   * is the fade: one texture serves both the dust and the speed lines, which
   * are the same quad scaled long.
   */
  function effectTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas')
    canvas.width = 64
    canvas.height = 64
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('2D canvas is unavailable for the runner effects')
    const gradient = ctx.createRadialGradient(32, 32, 2, 32, 32, 30)
    gradient.addColorStop(0, 'rgba(255,255,255,0.95)')
    gradient.addColorStop(0.5, 'rgba(255,255,255,0.4)')
    gradient.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 64, 64)
    const texture = new THREE.CanvasTexture(canvas)
    texture.minFilter = THREE.LinearMipmapLinearFilter
    texture.magFilter = THREE.LinearFilter
    return texture
  }

  interface Spark {
    live: boolean
    age: number
    life: number
    x: number
    y: number
    z: number
    vx: number
    vy: number
    vz: number
    size: number
    grow: number
    long: number
    heading: number
    /** A speed line stands up beside the body; dust lies on the deck. */
    upright: boolean
    tint: number
  }

  const sparks: Spark[] = Array.from({ length: SPARK_MAX }, () => ({
    live: false,
    age: 0,
    life: 0,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    size: 0,
    grow: 0,
    long: 1,
    heading: 0,
    upright: false,
    tint: DUST_COLOUR,
  }))

  const sparkMesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: effectTexture(),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
    SPARK_MAX,
  )
  sparkMesh.frustumCulled = false
  sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  scene.add(sparkMesh)

  const effectDummy = new THREE.Object3D()
  const effectColour = new THREE.Color()
  {
    // Every slot starts dead, below the deck, and coloured white; creating
    // `instanceColor` here keeps the first spawn from allocating it.
    const white = new THREE.Color(1, 1, 1)
    for (let i = 0; i < SPARK_MAX; i++) {
      sparkMesh.setColorAt(i, white)
      effectDummy.position.set(0, -1000, 0)
      effectDummy.scale.setScalar(0.0001)
      effectDummy.updateMatrix()
      sparkMesh.setMatrixAt(i, effectDummy.matrix)
    }
    sparkMesh.instanceMatrix.needsUpdate = true
    if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true
  }

  interface Ring {
    mesh: THREE.Mesh
    material: THREE.MeshBasicMaterial
    age: number
    life: number
    from: number
    to: number
  }

  const effectRingGeometry = new THREE.RingGeometry(0.3, 0.37, 28).rotateX(-Math.PI / 2)
  const effectRings: Ring[] = Array.from({ length: RING_MAX }, () => {
    const material = new THREE.MeshBasicMaterial({
      color: 0x7fc8b6,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const mesh = new THREE.Mesh(effectRingGeometry, material)
    mesh.frustumCulled = false
    mesh.visible = false
    scene.add(mesh)
    return { mesh, material, age: 0, life: 0, from: 0, to: 0 }
  })

  let sparkCursor = 0
  let ringCursor = 0
  let effectSeed = 0x2f6e2b1
  /** A fixed scatter in [-1, 1): a recycled pool still draws a repeatable run. */
  function scatter(): number {
    effectSeed = (Math.imul(effectSeed, 1664525) + 1013904223) >>> 0
    return (effectSeed / 0xffffffff) * 2 - 1
  }

  /** The next dead spark, or the oldest one once the pool is full. */
  function takeSpark(): Spark {
    for (let i = 0; i < SPARK_MAX; i++) {
      const spark = sparks[(sparkCursor + i) % SPARK_MAX]
      if (!spark.live) {
        sparkCursor = (sparkCursor + i + 1) % SPARK_MAX
        return spark
      }
    }
    const spark = sparks[sparkCursor]
    sparkCursor = (sparkCursor + 1) % SPARK_MAX
    return spark
  }

  /** The next ring that has finished, or the oldest one once all four are out. */
  function takeRing(): Ring {
    for (let i = 0; i < RING_MAX; i++) {
      const ring = effectRings[(ringCursor + i) % RING_MAX]
      if (!ring.mesh.visible) {
        ringCursor = (ringCursor + i + 1) % RING_MAX
        return ring
      }
    }
    const ring = effectRings[ringCursor]
    ringCursor = (ringCursor + 1) % RING_MAX
    return ring
  }

  /**
   * A puff of dust at the runner's place on the deck.
   *
   * `spread` is how fast it goes out and `lift` how high it goes. The scatter
   * is taken in the path's own frame, so on a bend the puff leaves the deck
   * square to the road rather than square to the world.
   */
  function dustBurst(at: number, lateral: number, count: number, spread: number, lift: number): void {
    const pose = course.poseAt(at)
    const rightX = Math.cos(pose.heading)
    const rightZ = -Math.sin(pose.heading)
    const forwardX = -Math.sin(pose.heading)
    const forwardZ = -Math.cos(pose.heading)
    const x = pose.x + rightX * lateral
    const z = pose.z + rightZ * lateral
    for (let n = 0; n < count; n++) {
      const spark = takeSpark()
      const angle = scatter() * Math.PI
      const out = spread * (0.55 + Math.abs(scatter()) * 0.45)
      spark.live = true
      spark.age = 0
      spark.life = 0.26 + Math.abs(scatter()) * 0.18
      spark.x = x + rightX * scatter() * 0.09 + forwardX * scatter() * 0.09
      spark.z = z + rightZ * scatter() * 0.09 + forwardZ * scatter() * 0.09
      spark.y = 0.02
      spark.vx = (rightX * Math.cos(angle) + forwardX * Math.sin(angle)) * out
      spark.vz = (rightZ * Math.cos(angle) + forwardZ * Math.sin(angle)) * out
      spark.vy = lift * (0.5 + Math.abs(scatter()) * 0.5)
      spark.size = 0.1 + Math.abs(scatter()) * 0.06
      spark.grow = 0.18
      spark.long = 1
      spark.heading = scatter() * Math.PI
      spark.upright = false
      spark.tint = DUST_COLOUR
    }
  }

  /** A ring standing off the deck, for the eye to catch at a landing. */
  function ringBurst(at: number, lateral: number, from: number, to: number, life: number): void {
    const pose = course.poseAt(at)
    const ring = takeRing()
    ring.mesh.position.set(
      pose.x + Math.cos(pose.heading) * lateral,
      0.024,
      pose.z - Math.sin(pose.heading) * lateral,
    )
    ring.mesh.scale.setScalar(from)
    ring.mesh.visible = true
    ring.material.opacity = 0.55
    ring.age = 0
    ring.life = life
    ring.from = from
    ring.to = to
  }

  /**
   * A speed line beside the sliding body.
   *
   * It stands up across the road rather than lying on it: from a chase camera
   * a flat line is a foreshortened smear, and the line has to read at a glance
   * while the body is low.
   */
  function dashLine(at: number, side: number): void {
    const lateral = player.x + side
    const pose = course.poseAt(at)
    const spark = takeSpark()
    spark.live = true
    spark.age = 0
    spark.life = 0.14 + Math.abs(scatter()) * 0.06
    spark.x = pose.x + Math.cos(pose.heading) * lateral
    spark.z = pose.z - Math.sin(pose.heading) * lateral
    spark.y = 0.16 + Math.abs(scatter()) * 0.1
    spark.vx = 0
    spark.vy = 0.1
    spark.vz = 0
    spark.size = 0.03 + Math.abs(scatter()) * 0.015
    spark.grow = 0
    spark.long = 0.22 + Math.abs(scatter()) * 0.14
    spark.heading = pose.heading
    spark.upright = true
    spark.tint = DASH_COLOUR
  }

  /**
   * Taking off leaves a small puff at the feet, which the runner rises away
   * from. A ring there would be a hoop filling the bottom of the frame: the
   * chase camera is only a few units back, and a take-off is under it.
   */
  function jumpEffect(): void {
    dustBurst(player.s, player.x, 5, 0.8, 0.7)
  }

  /** The landing is in view, under the runner, so it takes the ring. */
  function landEffect(): void {
    dustBurst(player.s, player.x, 7, 1.1, 0.6)
    ringBurst(player.s, player.x, 0.4, 1.3, 0.24)
  }

  /** The duck's first frame: one small puff, then a pair of lines a beat. */
  function slideEffect(): void {
    dustBurst(player.s, player.x, 2, 0.45, 0.25)
    dashLine(player.s - 0.4, -0.24)
    dashLine(player.s - 0.4, 0.24)
  }

  function clearEffects(): void {
    for (let i = 0; i < SPARK_MAX; i++) {
      if (!sparks[i].live) continue
      sparks[i].live = false
      effectDummy.position.set(0, -1000, 0)
      effectDummy.scale.setScalar(0.0001)
      effectDummy.rotation.set(0, 0, 0)
      effectDummy.updateMatrix()
      sparkMesh.setMatrixAt(i, effectDummy.matrix)
    }
    sparkMesh.instanceMatrix.needsUpdate = true
    for (const ring of effectRings) {
      ring.age = ring.life
      ring.mesh.visible = false
      ring.material.opacity = 0
    }
  }

  function updateEffects(dt: number, reduced: boolean): void {
    let wrote = false
    for (let i = 0; i < SPARK_MAX; i++) {
      const spark = sparks[i]
      if (!spark.live) continue
      spark.age += dt
      if (reduced || spark.age >= spark.life) {
        spark.live = false
        effectDummy.position.set(0, -1000, 0)
        effectDummy.scale.setScalar(0.0001)
        effectDummy.rotation.set(0, 0, 0)
      } else {
        spark.x += spark.vx * dt
        spark.y += spark.vy * dt
        spark.z += spark.vz * dt
        spark.vy -= 1.3 * dt
        const t = spark.age / spark.life
        const fade = (1 - t) * (1 - t)
        const size = spark.size + spark.grow * t
        effectDummy.position.set(spark.x, Math.max(0.01, spark.y), spark.z)
        effectDummy.rotation.set(0, spark.heading, 0)
        if (spark.upright) effectDummy.scale.set(size, spark.long * (1 - t * 0.5), 1)
        else effectDummy.scale.set(size, 1, size * spark.long)
        effectColour.setHex(spark.tint).multiplyScalar(fade)
        sparkMesh.setColorAt(i, effectColour)
      }
      effectDummy.updateMatrix()
      sparkMesh.setMatrixAt(i, effectDummy.matrix)
      wrote = true
    }
    if (wrote) {
      sparkMesh.instanceMatrix.needsUpdate = true
      if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true
    }
    for (const ring of effectRings) {
      if (!ring.mesh.visible) continue
      ring.age += dt
      if (reduced || ring.age >= ring.life) {
        ring.mesh.visible = false
        ring.material.opacity = 0
        continue
      }
      const t = ring.age / ring.life
      const grow = 1 - (1 - t) * (1 - t)
      ring.mesh.scale.setScalar(ring.from + (ring.to - ring.from) * grow)
      ring.material.opacity = 0.55 * (1 - t)
    }
  }

  /**
   * Advances the run cycle and stands the runner on the deck at `pose`.
   *
   * The path's heading turns the whole figure, and its right vector is what
   * the lateral offset means; on a bend the runner leans with the road, not
   * with the world.
   */
  function poseRunner(
    phase: number,
    reduced: boolean,
    pose: { x: number; z: number; heading: number },
    dt: number,
  ) {
    const airborne = player.airborne
    // The rule keeps the body at 0.5 u for the first SLIDE_DUCK seconds of a
    // slide; the drawn slide waits for the same instant. Drawn low while the
    // collision is still tall would tell a player a late slide had worked.
    const low = player.slideTime >= SLIDE_DUCK
    const run = () => {
      const top = Math.min(1, Math.max(0, (paceNow - JOG) / (SPEED_CAP - JOG)))
      const stride = runPose(phase, 0.7 + 0.3 * top, reduced)
      // The eyes go to the lane a moment before the body is in it.
      if (!reduced) stride.headYaw -= lean * 0.35
      return stride
    }
    // The crash pose, if one is playing. The rules have already taken the
    // life; the drawn body is what waits for the get-up.
    const crashing = crashKind !== null
    const fall = isHole(crashKind)
    const crashT = crashing
      ? Math.min(1, Math.max(0, crashAge) / (fall ? FALL_CRASH_TIME : HIT_CRASH_TIME))
      : 0
    // The get-up after the crash: the same pivot, from the deck to standing.
    const recovering = recoverAge >= 0
    // Over the finish line and slowed to nothing.
    const standing = finishAge >= FINISH_TIME * 0.7
    const recoverT = recovering ? Math.min(1, recoverAge / RECOVER_TIME) : 0
    const recoverEase = 1 - (1 - recoverT) * (1 - recoverT)
    // A stride in mid-air reads as floating, so the jump has its own pose, and
    // a body on the deck has two: sliding under an arch and getting up.
    const stance: Stance = crashing
      ? fall
        ? 'fall'
        : 'hit'
      : recovering
        ? 'rise'
        : low
          ? 'slide'
          : airborne
            ? 'jump'
            : standing
              ? 'stand'
              : 'run'
    let target: Pose
    // A tumble for each thing hit, or the one plain pose under the preference.
    const tumble =
      crashing && !fall && !reduced ? crashFrame(crashKind ?? 'hurdle', crashT, lives === 0) : null
    if (stance === 'fall') target = reduced ? fallPose() : flailPose(crashT)
    else if (stance === 'hit') target = tumble ? tumble.pose : hitPose()
    // One knee up and both hands on the deck, straightening into the stride,
    // so the first step after a crash is the same cycle as every other.
    else if (stance === 'rise') target = mixPose(crouchPose(), run(), recoverEase)
    else if (stance === 'slide') target = slidePose()
    else if (stance === 'jump') target = jumpPose(Math.min(1, player.airTime / AIR_TIME))
    else if (stance === 'stand') target = standPose()
    else target = run()
    // A new stance is eased into over a few frames instead of cut to. In and
    // out of the slide it is quicker, because a body drawn low is a promise
    // that the rule is holding it low.
    if (stance !== worn.stance) {
      worn.from = worn.stance === null ? null : worn.pose
      worn.age = 0
      worn.time =
        stance === 'slide' || worn.stance === 'slide'
          ? SLIDE_EASE
          : stance === 'stand'
            ? FINISH_TIME * 0.2
            : STANCE_EASE
      worn.stance = stance
    }
    worn.age += dt
    const eased = worn.from ? Math.min(1, worn.age / worn.time) : 1
    worn.pose = worn.from && eased < 1 ? mixPose(worn.from, target, eased) : target
    figure.set(worn.pose)

    // The bob is the one part that is decoration: nothing is read from it, so
    // `shared/motion.ts` takes it and leaves the cycle. In the air the figure
    // is driven by the jump, and a bob on top of it would be a second lie; a
    // sliding figure is crouched, and a body getting up is not running.
    const bob = reduced || airborne || low || recovering || standing ? 0 : Math.abs(Math.cos(phase)) * 0.04
    const rightX = Math.cos(pose.heading)
    const rightZ = -Math.sin(pose.heading)
    // Forward is -z in the path's own frame, so the two offsets below move
    // the body along the road and not along the world's axes.
    const forwardX = -Math.sin(pose.heading)
    const forwardZ = -Math.cos(pose.heading)
    let x = pose.x + rightX * player.x
    let z = pose.z + rightZ * player.x
    let y = player.y + bob
    let pitch = 0
    let roll = 0
    let shadeX: number | null = null
    let shadeZ = 0
    let shadeY = 0
    if (crashing) {
      if (fall) {
        // Down through the hole: the body tips forward into it and the run's
        // speed carries it a little ahead. It is hidden by the deck as it
        // goes, which is what a hole in the road is for.
        y = player.y - 2.1 * crashT * crashT
        x += forwardX * 0.3 * crashT
        z += forwardZ * 0.3 * crashT
        pitch = reduced ? 0 : -0.55 * crashT
        roll = reduced ? 0 : 0.14 * crashT
      } else if (tumble) {
        // Over a hurdle, flat against a wall or backwards off an arch, about
        // the body's middle (`crash.ts`). It is placed from the hit and not
        // from the skidding road, or a body stopped by a barrel slid through
        // it. Its last frame is the get-up's first.
        const feet = feetOf(tumble)
        const spot = course.poseAt(crashS + feet.along)
        const side = crashX + feet.side
        x = spot.x + Math.cos(spot.heading) * side
        z = spot.z - Math.sin(spot.heading) * side
        // A hit in the air starts there, and is down by the first landing.
        y = feet.up + player.y * Math.max(0, 1 - crashT * 2)
        pitch = tumble.pitch
        roll = tumble.roll
        // Under the middle: the feet are out to one side, or on top.
        const under = course.poseAt(crashS + tumble.along)
        shadeX = under.x + Math.cos(under.heading) * crashX
        shadeZ = under.z - Math.sin(under.heading) * crashX
        shadeY = Math.max(0, y + tumble.up - feet.up - MIDDLE)
      } else {
        // Under the preference: knocked back and up, with no spin.
        const thrown = 1 - (1 - crashT) * (1 - crashT)
        y = player.y + 0.9 * Math.sin(Math.PI * crashT)
        x -= forwardX * 0.75 * thrown
        z -= forwardZ * 0.75 * thrown
        pitch = 0.3 * thrown
      }
    } else if (recovering) {
      // The get-up's own lean: the body starts over its knees and stands up.
      // The roll starts and ends at nothing, because the crash pose ends at
      // nothing: a lean that is already there on the first frame would be a
      // second cut inside the smoothing.
      pitch = (reduced ? 0.3 : 0.85) * (1 - recoverEase)
      roll = reduced ? 0 : 0.18 * Math.sin(Math.PI * recoverEase)
      // A fall comes back at the hole's far lip, and this is the climb: the
      // body rises out of the deck as the push-up straightens. Below the deck
      // it is hidden, so the first thing the player sees is a head and hands
      // coming over the edge — a climb, not a cut.
      if (climbOut) y -= CLIMB_DEPTH * (1 - recoverEase)
      // The get-up starts exactly where the crash pose left the body and
      // reaches the placement as it stands, so the placement is a move the
      // player watches rather than a cut to a new spot. The road is stopped
      // for the get-up, so one shift in world space serves all of it.
      x += recoverShift.x * (1 - recoverEase)
      y += recoverShift.y * (1 - recoverEase)
      z += recoverShift.z * (1 - recoverEase)
    }
    drawnAt.set(x, y, z)
    runner.position.set(x, y, z)
    runner.rotation.set(0, pose.heading, crashing || recovering || reduced ? 0 : -lean * 0.18)
    body.rotation.set(pitch, 0, roll)
    // The lean under the preference turns about the body's middle, and hands
    // back to the feet as it lands, where the get-up stands up from. A tumble
    // turns about the middle too, and `feetOf` has already allowed for it.
    const about = crashing && !fall && reduced ? (MESH_HEIGHT / 2) * (1 - crashT * crashT) : 0
    body.position.set(0, about * (1 - Math.cos(pitch)), -about * Math.sin(pitch))
    // The shadow stays on the deck while the runner leaves it: shrinking and
    // fading with height is what says how high the jump is. A body that has
    // gone below the deck has no shadow on it.
    if (shadeX === null) [shadeX, shadeZ, shadeY] = [x, z, y]
    shadow.position.set(shadeX, 0.004, shadeZ)
    const shrink = 1 / (1 + Math.max(0, shadeY) * 1.6)
    shadow.visible = shadeY > -0.05
    shadow.scale.setScalar(reduced ? shrink : shrink * (1 + bob * 1.2))
    shadowMaterial.opacity = 0.4 / (1 + Math.max(0, shadeY) * 2.5)
  }

  // ------------------------------------------------------------- run state

  let screen: Screen = 'title'
  let cause: CrashCause | null = null
  let player: Player = createPlayer()
  let lives = LIVES
  /** Coins taken this run, and the ones already credited. */
  let coins = 0
  const takenCoins = new Set<number>()
  /** A stage's demands passed without a crash, and what its coins came to. */
  let streak = createStreak()
  /**
   * The furthest this run has reached: the score.
   *
   * A death moves the runner just past what took it, so `player.s` is not the
   * distance any more — a run that gets to 300 and dies twice still ran 300.
   */
  let furthest = 0
  /**
   * Ground the crash placement moved the runner over without running it.
   *
   * The score is the furthest point reached, so a placement past the crash
   * would otherwise hand out free centimetres — and a death could set a best.
   * The credit is the position less this, so the skipped ground has to be run
   * before it counts.
   */
  let skipped = 0
  let lean = 0
  /** The pose on the figure, and the one it is being eased out of. */
  const worn: { stance: Stance | null; pose: Pose; from: Pose | null; age: number; time: number } = {
    stance: null,
    pose: standPose(),
    from: null,
    age: 0,
    time: STANCE_EASE,
  }
  let elapsed = 0
  let runPhase = 0
  // The active track's record is loaded once and kept in step by `recordRun`
  // or a switch; the HUD reads it every 120 ms, and a localStorage read on
  // that timer would be silly.
  let best = saved.tracks[currentTrack.id].best
  let bestCoins = saved.tracks[currentTrack.id].bestCoins
  let runs = saved.tracks[currentTrack.id].runs
  let lastRecord = false
  /** Whether this run has already reached the saved best. */
  let bestPassed = false
  /** Jump and slide requests from the input, consumed by the next frame. */
  let jumpQueued = false
  let slideQueued = false
  /**
   * The crash pose: seconds into it, and what it plays.
   *
   * The life is taken when the pose starts; what waits for it is the placement
   * back on the deck, or the over panel on the last one. `crashKind` is left
   * set on the over panel, so the runner stays where the crash put them until
   * the next run.
   */
  let crashAge = -1
  let crashKind: CrashCause | null = null
  /** Where the hit was: along the road, and across it. */
  let crashS = 0
  let crashX = 0
  /** Seconds into the get-up after the crash placement, or -1 when upright. */
  let recoverAge = -1
  /** Whether the get-up in progress is a climb out of a hole. */
  let climbOut = false
  /** The road's pace when the crash started, which the skid falls from. */
  let crashPace = 0
  /** Seconds into the build back to the course pace, or -1 when at it. */
  let launchAge = -1
  /** The road's real speed this frame, which the speedometer reads. */
  let paceNow = 0
  /** Where the last drawn frame of the crash put the body. */
  const drawnAt = new THREE.Vector3()
  /** How far the get-up's drawn body starts from its placement, eased to zero. */
  const recoverShift = new THREE.Vector3()
  /** Where the crash left the camera and its look point. */
  const camFrom = new THREE.Vector3()
  const lookFrom = new THREE.Vector3()
  const camBase = new THREE.Vector3()
  const lookBase = new THREE.Vector3()
  let camFromSet = false
  /** Seconds since the finish line, or -1 when it has not been crossed. */
  let finishAge = -1
  /** The road's pace as the runner crossed it, which the coast falls from. */
  let finishPace = 0
  /** What the panel covers, and how far up the picture has moved for it. */
  let clearance = 0
  let raised = 0
  /** How the stage went, once it is over. */
  let result: StageResult | null = null
  /** Seconds until the slide's next speed line. */
  let slideFx = 0

  const listeners: (() => void)[] = []
  const bestListeners: (() => void)[] = []
  const lossListeners: ((cause: CrashCause) => void)[] = []
  /** Told when the screen changes — not every frame. */
  const notify = () => listeners.forEach((fn) => fn())

  function reset() {
    player = createPlayer()
    lives = LIVES
    coins = 0
    takenCoins.clear()
    streak = createStreak()
    furthest = 0
    skipped = 0
    cause = null
    lean = 0
    worn.stance = null
    runPhase = 0
    jumpQueued = false
    slideQueued = false
    lastRecord = false
    bestPassed = false
    crashAge = -1
    crashKind = null
    spillAge = -1
    spillThrown = 0
    spill.count = 0
    recoverAge = -1
    climbOut = false
    crashPace = 0
    launchAge = -1
    paceNow = 0
    camFromSet = false
    slideFx = 0
    finishAge = -1
    finishPace = 0
    result = null
    clearEffects()
    placeFinish()
    const zone = zoneOn(playing, 0)
    applyZone(zone.index, zone.blend)
    scenery.reset()
    roadDetail.reset()
  }

  function showTitle() {
    reset()
    screen = 'title'
    // The title's slow drift is what the deck is doing, so the QA handle
    // reports it as the speed even though the gauge is hidden.
    paceNow = speedAt(0) * 0.45
    bestLine.visible = false
    notify()
  }

  function startRun() {
    reset()
    screen = 'run'
    // A fresh run starts on the deck and at the course's pace; only a crash
    // makes the road build back up.
    paceNow = speedAt(player.s)
    placeBestLine()
    notify()
  }

  /**
   * Switches the title's track and re-reads that track's record.
   *
   * Only the title and the over panel offer the picker, and a switch during a
   * run is refused rather than throwing the run away without recording it.
   * Both tracks share the pooled chunk shapes, so this only replaces the
   * course; the next frame re-places the deck. The band belongs to the old
   * layout, so `showTitle` hides it and `startRun` places it from the new one.
   */
  function setTrack(id: TrackId) {
    if (screen === 'run' || (id === currentTrack.id && !playing)) return
    const next = TRACKS.find((track) => track.id === id)
    if (!next) return
    currentTrack = next
    playing = null
    course = createCourse(next)
    saved = loadTubeSave()
    const record = saved.tracks[id]
    best = record.best
    bestCoins = record.bestCoins
    runs = record.runs
    showTitle()
  }

  /** Selects a stage or Endless, as `setTrack` does a track. */
  function setStage(number: number | null) {
    if (screen === 'run' || number === (playing?.number ?? null)) return
    if (number === null) {
      setTrack(currentTrack.id)
      return
    }
    saved = loadTubeSave()
    if (!isStageOpen(saved, number)) return
    playing = STAGES[number - 1]
    course = stageCourse(playing)
    showTitle()
  }

  /** Scores the stage that has just ended and keeps its bests. */
  function settleStage(stagePlayed: Stage, cleared: boolean): void {
    const run: StageRun = { coins, coinPoints: streak.coinPoints, livesLeft: lives, cleared }
    const coinTotal = stageCoinTotal(course)
    const score = stageScore(run)
    const stars = stageStars(run, coinTotal)
    const isFirst = cleared && !stageRecord(saved, stagePlayed.number).cleared
    const kept = recordStage(stagePlayed.number, { score, stars, cleared }, coins)
    saved = loadTubeSave()
    result = {
      ...run,
      number: stagePlayed.number,
      bestWorth: streak.bestWorth,
      coinTotal,
      score,
      stars,
      best: kept.score,
      isRecord: kept.isRecord,
      isFirst,
    }
  }

  /**
   * Over the line: the stage is scored on this frame and the card comes up.
   * Nothing more is asked of the runner, who coasts to a stand behind it.
   */
  function finishStage(stagePlayed: Stage): void {
    furthest = Math.min(furthest, course.finish)
    finishAge = 0
    finishPace = paceNow
    settleStage(stagePlayed, true)
    screen = 'over'
    playBest()
    notify()
  }

  function press() {
    if (screen === 'run') return
    playBlip()
    startRun()
  }

  function jump() {
    if (screen !== 'run' || player.airborne || jumpQueued) return
    jumpQueued = true
    playJump()
  }

  function slide() {
    if (screen !== 'run' || player.airborne || player.slideTime >= 0 || slideQueued) return
    slideQueued = true
  }

  /**
   * Puts the runner back on their feet, in the lane they died in.
   *
   * A crash is answered on the spot: the placement is just past the demand
   * that took the life, half a unit of clear road at any speed, so the run
   * carries on from where it happened instead of being carried down the
   * course. The get-up plays there, and the score does not take the step the
   * placement skips (see `skipped`). A fall's placement is the hole's far
   * lip, which the get-up climbs out of.
   */
  function respawn() {
    const lane = player.lane
    const s = course.respawnAt(player.s)
    skipped = Math.max(skipped, s - furthest)
    player = { ...createPlayer(), s, x: lane * LANE_WIDTH, lane, goal: lane }
    jumpQueued = false
    slideQueued = false
  }

  /**
   * Credits the coins this frame crossed, before a crash can move the runner.
   *
   * Called with the distance the frame started at, so a crash later in the
   * same frame cannot credit a run it skipped — the `skipped` rule, applied to
   * pickups. `takenCoins` keeps a run's coins to one credit each, and a step
   * that does not move (the crash pose and the get-up) takes nothing. A stage's
   * streak takes the same step for the same reason: the demand a placement
   * skips was not passed.
   */
  function collectCoins(from: number, to: number, lane: Lane): void {
    const crossed = runsBetween(course, from, to).flatMap((run) =>
      coinsCrossed(run.coins, from, to, lane, takenCoins).map((coin) => ({
        ...coin,
        step: run.coins.indexOf(coin),
      })),
    )
    if (playing) runStreak(streak, course, from, to, crossed)
    for (const coin of crossed) {
      takenCoins.add(coin.s)
      coins++
      playCoin(coin.step, coinWorth(streak.count))
    }
  }

  /**
   * Ends the crash pose: back onto the deck for another go, or the over panel.
   *
   * The life was taken when the pose started; this is only what waited for
   * it. With no lives left the last frame is kept, so the panel comes up over
   * a road the runner is no longer standing on. The next run's `reset` clears
   * it, and the title's slow drift starts from an upright figure again.
   */
  function endCrash() {
    const why = crashKind ?? 'hurdle'
    if (lives > 0) {
      respawn()
      crashAge = -1
      crashKind = null
      // The placement is where the get-up plays; the run starts moving again
      // when the runner is on their feet, not on the frame they land. A hole
      // starts the get-up under the deck, so it reads as a climb out.
      climbOut = isHole(why)
      // The get-up starts at the crash pose's last drawn spot and arrives at
      // the placement as it stands. The offset is measured against the pose
      // the get-up begins from — the placement, less the climb's own start —
      // so the first frame is the last crash frame and not a step off it.
      const pose = course.poseAt(player.s)
      recoverShift.set(
        drawnAt.x - (pose.x + Math.cos(pose.heading) * player.x),
        drawnAt.y - (climbOut ? -CLIMB_DEPTH : 0),
        drawnAt.z - (pose.z - Math.sin(pose.heading) * player.x),
      )
      // A placement further than a step is a cut, as it was before; see
      // RECOVER_STEP. The camera cuts with it instead of sailing across the
      // course to catch up.
      const step = Math.hypot(recoverShift.x, recoverShift.z)
      if (step > RECOVER_STEP) recoverShift.set(0, 0, 0)
      // The camera travels the same road, from where the crash left it to
      // where the placement puts it: the body's own move then reads as a
      // stumble in frame, and the road does not jump under it.
      camFromSet = step <= RECOVER_STEP
      if (camFromSet) {
        camFrom.copy(camera.position)
        lookFrom.copy(lookAt)
      }
      recoverAge = 0
      notify()
      return
    }
    crashAge = isHole(why) ? FALL_CRASH_TIME : HIT_CRASH_TIME
    screen = 'over'
    cause = why
    notify()
  }

  /**
   * Where the body is stopped, which is the face of what it hit.
   *
   * The rule finds a hit on the first frame past it, which at 14 u/s and 20
   * frames a second is 0.7 u inside. A runner spread flat against a gate was
   * drawn behind it.
   */
  function stoppedAt(why: CrashCause): { s: number; x: number } {
    const { s, x } = player
    const near = liveObstacles
      .filter((o) => o.kind === why)
      .sort((a, b) => Math.abs(a.s - s) - Math.abs(b.s - s))[0]
    if (why === 'arch' && near) return { s: Math.min(s, near.s), x }
    if (why === 'barrel' && near) {
      const across = x - near.lane * LANE_WIDTH
      const reach = BARREL_RADIUS + BODY_DEPTH
      const out = Math.sqrt(Math.max(0, reach * reach - across * across))
      return { s: Math.min(s, near.s - out), x }
    }
    if (why === 'gate') {
      const { start, spec } = course.chunkAt(s)
      if (s - start < 1) return { s: start - BODY_DEPTH, x }
      // Stepped into from the side: against the wall that runs along the lane.
      if (spec.kind === 'bend') return { s, x: spec.outside * (LANE_WIDTH / 2 - BODY_DEPTH) }
    }
    const fork = why === 'fork' ? course.forkAt(course.chunkAt(s)) : null
    if (fork) return { s: Math.min(s, fork.wall - FORK_WALL_DEPTH / 2 - BODY_DEPTH), x }
    return { s, x }
  }

  function crash(why: CrashCause) {
    if (screen !== 'run' || crashAge >= 0) return
    spillThrown = spillCount(coins)
    spillAge = spillThrown > 0 ? 0 : -1
    spillAhead = -Infinity
    ;({ s: crashS, x: crashX } = stoppedAt(why))
    playCrash(prefersReducedMotion() ? 0 : spillThrown)
    breakStreak(streak)
    // The pose plays at the point of the hit, with the runner's own place and
    // lane frozen: a crash is the one moment the runner does not run on. The
    // road skids to a stop from the speed it had at the hit (see `pace.ts`).
    crashPace = paceNow
    launchAge = -1
    crashKind = why
    crashAge = 0
    if (lives > 1) {
      lives--
      // The HUD says what this was, briefly: the pip going out and the crash
      // pose are the other signs a life cost anything.
      lossListeners.forEach((fn) => fn(why))
      notify()
      return
    }
    lives = 0
    cause = why
    bestLine.visible = false
    if (playing) {
      settleStage(playing, false)
      notify()
      return
    }
    // The run's distance is what it reached, not where the last life ended.
    const record = recordRun(currentTrack.id, furthest, coins)
    saved = loadTubeSave()
    best = record.best
    bestCoins = record.bestCoins
    runs = record.runs
    lastRecord = record.isRecord
    notify()
  }

  /** Moves the picture up the screen until the runner is clear of the panel. */
  function raise(dt: number, reduced: boolean): void {
    const wanted =
      screen === 'run'
        ? 0
        : Math.min(Math.max(0, FEET_AT + clearance - 1), HEAD_AT - HEAD_TOP)
    // A run starts framed whole. A panel coming up is eased to, unless the
    // player asked for less motion or this is the title, which is a new place.
    if (screen !== 'over' || reduced) raised = wanted
    else raised += (wanted - raised) * (1 - Math.exp(-CLEAR_RATE * dt))
    if (raised < 1e-4) {
      if (camera.view) camera.clearViewOffset()
      return
    }
    camera.setViewOffset(camera.aspect, 1, 0, raised, camera.aspect, 1)
  }

  // ---------------------------------------------------------------- the loop

  const lookAt = new THREE.Vector3()
  let markFirstFrame: (() => void) | null = null
  const firstFrame = new Promise<void>((resolve) => {
    markFirstFrame = resolve
  })

  /**
   * One frame of the stage's loop, which hands over the time clamped: a
   * backgrounded tab's delta of seconds would teleport the player down the
   * deck between two frames. The loop stops while YouTube has the Playable
   * paused, and the first frame after it is given no time to catch up on.
   */
  function frame(dt: number) {
    elapsed += dt

    const reduced = prefersReducedMotion()
    // The road's real pace this frame. Normally the course's own rate at the
    // runner's place; a crash skids it to a stop, and the get-up and the first
    // steps after it build it back (see `pace.ts`).
    let pace = speedAt(player.s)

    if (screen === 'run') {
      if (crashAge >= 0) {
        // The road skids to a stop while the pose plays. The body moves on,
        // but nothing is collected or credited while it is not running.
        pace = crashPace * skidShare(crashAge)
        if (pace > 0) player.s += pace * dt
        crashAge += dt
        if (crashAge >= (isHole(crashKind) ? FALL_CRASH_TIME : HIT_CRASH_TIME)) endCrash()
      } else if (recoverAge >= 0) {
        // The run resumes the frame the runner is upright again; a body still
        // pushing itself up must not be carried down the road.
        pace = 0
        recoverAge += dt
        if (recoverAge >= RECOVER_TIME) {
          recoverAge = -1
          climbOut = false
          // On their feet: the road builds back from nothing.
          launchAge = 0
        }
      } else {
        if (launchAge >= 0) {
          launchAge += dt
          if (launchAge >= RELAUNCH_TIME) launchAge = -1
          else pace *= relaunchShare(launchAge)
        }
        const before = player.s
        const wasAirborne = player.airborne
        const wasLow = player.slideTime >= SLIDE_DUCK
        stepPlayer(player, pace, dt, jumpQueued, slideQueued)
        // The body's own state is the trigger: a take-off, a landing and the
        // frame the slide ducks each leave their mark. Under the preference
        // the marks are skipped, as the bob is.
        if (!reduced) {
          if (player.airborne && !wasAirborne) jumpEffect()
          else if (!player.airborne && wasAirborne) landEffect()
          if (player.slideTime >= SLIDE_DUCK) {
            if (!wasLow) slideEffect()
            slideFx -= dt
            if (slideFx <= 0) {
              dashLine(player.s - 0.4 - Math.abs(scatter()) * 0.45, -0.24)
              dashLine(player.s - 0.4 - Math.abs(scatter()) * 0.45, 0.24)
              slideFx = DASH_EVERY
            }
          } else {
            slideFx = 0
          }
        }
        // Before the collision: a crash moves the runner after this step, and
        // a pickup must not credit the ground the placement skips.
        collectCoins(before, player.s, player.lane)
        const credit = player.s - skipped
        if (credit > furthest) furthest = credit
        jumpQueued = false
        slideQueued = false
        runPhase += pace * CADENCE * dt
      }
    } else if (screen === 'title') {
      // The title's slow drift, so the deck is alive behind the panel.
      pace = speedAt(0) * 0.45
      player.s += pace * dt
      runPhase += pace * CADENCE * dt
    } else if (finishAge >= 0) {
      // The coast after a finish. The body still steps, so a jump or a lane
      // move taken over the line is finished and not frozen.
      finishAge += dt
      pace = finishPace * Math.max(0, 1 - finishAge / FINISH_TIME)
      stepPlayer(player, pace, dt)
      runPhase += pace * CADENCE * dt
    } else {
      pace = 0
    }
    paceNow = pace

    // The palette follows the runner's own place on the road, including the
    // title's slow drift. A crash moves them a step past the hazard, and the
    // wall follows them: the world is where they are, not the score.
    const zone = zoneOn(playing, player.s)
    applyZone(zone.index, zone.blend)
    scenery.update(player.s)
    roadDetail.update(player.s)

    // The chunks and the obstacles follow the player; the collision is then
    // tested against what is actually in front of them, not a second copy of
    // the schedule. The gate is read from the chunk the player is inside.
    placeChunks()
    placeObstacles()
    placeCoins(reduced)
    if (screen === 'run' && crashAge < 0) {
      let hit: CrashCause | null = null
      for (const obstacle of liveObstacles) {
        if (hitsObstacle(player, obstacle)) {
          hit = obstacle.kind
          break
        }
      }
      if (!hit && course.hitsGate(player)) hit = 'gate'
      if (!hit) hit = course.hitsFork(player)
      if (hit) crash(hit)
      // Reached, not beaten: the saved best is whole metres, and the band is
      // at that metre. Checked after the collision, so a crossing that ends
      // the run does not flash or chime over the over panel; the flag keeps
      // a live crossing to once per run.
      if (!playing && screen === 'run' && best > 0 && !bestPassed && furthest >= best) {
        bestPassed = true
        bestLine.visible = false
        bestListeners.forEach((fn) => fn())
        playBest()
      }
      // Last, so a demand the runner is still inside is answered first. A
      // body being put back on its feet finishes that before it finishes this.
      if (playing && crashAge < 0 && recoverAge < 0 && isFinished(course, player.s)) {
        finishStage(playing)
      }
    }

    // The lean follows the body's own lane move, not the request: a lean
    // before the runner has moved would be the camera disagreeing with them.
    const strafe = Math.sign(player.goal * LANE_WIDTH - player.x)
    lean += (strafe - lean) * (1 - Math.exp(-LEAN_RATE * dt))
    const pose = course.poseAt(player.s)
    poseRunner(runPhase, reduced, pose, dt)
    updateEffects(dt, reduced)
    updateSpill(dt, reduced)

    // The lamp hangs ahead of the runner along the path, so a bend does not
    // slide the light off the road the player is on.
    const ahead = course.poseAt(player.s + 1.6)
    lamp.position.set(
      ahead.x + Math.cos(ahead.heading) * player.x * 0.45,
      player.y + 0.9,
      ahead.z - Math.sin(ahead.heading) * player.x * 0.45,
    )

    // Behind and above on the path, taking three quarters of the runner's
    // lateral offset so steering moves them on screen as well as moving the
    // road. The look is 16.4 units along the straight line to the runner, off
    // to the inside by the same 0.45 of their offset the straight course
    // used: on a straight that is exactly the old look point, and in a bend
    // it keeps them where a straight would (the chord to them, not either
    // tangent) while the road ahead turns through the frame. Looking along the
    // camera's tangent threw them to the frame's edge on a 30 degree bend;
    // looking along theirs swung the view past the corner.
    const back = course.poseAt(player.s - CAM_BACK)
    const camX = back.x + Math.cos(back.heading) * player.x * CAM_LATERAL
    const camZ = back.z - Math.sin(back.heading) * player.x * CAM_LATERAL
    camera.position.set(camX, CAM_HEIGHT, camZ)
    // The get-up's camera: from the crash's framing to the placement's, at
    // the get-up's own rate.
    const getUpT = recoverAge >= 0 ? Math.min(1, recoverAge / RECOVER_TIME) : 0
    const getUpEase = getUpT * (2 - getUpT)
    if (getUpEase > 0 && camFromSet) {
      camBase.copy(camera.position)
      camera.position.lerpVectors(camFrom, camBase, getUpEase)
    }

    // The chord is between the two *path* points, not the two bodies: on a
    // straight that keeps the old look exactly, with the runner still swinging
    // across the screen when they steer. A chord to the runner would cancel
    // most of that swing.
    const dx = pose.x - back.x
    const dz = pose.z - back.z
    const span = Math.hypot(dx, dz) || 1
    const inward = player.x * (CAM_LATERAL - CAM_LATERAL * 0.4)
    lookAt.set(
      camX + (dx / span) * (CAM_BACK + CAM_LOOK_AHEAD) - Math.cos(back.heading) * inward,
      CAM_LOOK_HEIGHT,
      camZ + (dz / span) * (CAM_BACK + CAM_LOOK_AHEAD) + Math.sin(back.heading) * inward,
    )
    if (getUpEase > 0 && camFromSet) {
      lookBase.copy(lookAt)
      lookAt.lerpVectors(lookFrom, lookBase, getUpEase)
    }
    camera.lookAt(lookAt)
    raise(dt, reduced)

    stage.render(scene, camera)
    if (markFirstFrame) {
      const mark = markFirstFrame
      markFirstFrame = null
      mark()
    }
  }

  /** What the figure is drawn in, which is a preview while one is tried on. */
  let dressed: OutfitId = FIRST_OUTFIT.id
  function dressIn(id: OutfitId): void {
    const outfit = outfitById(id)
    if (!outfit || dressed === id) return
    dressed = id
    figure.dress(outfit.colours)
  }
  dressIn(saved.outfit)

  showTitle()
  // Every shader is started here, before the first frame asks for one. Drawing
  // compiles them one at a time and waits for each; started together, the
  // driver works on them side by side, and the first frame comes sooner.
  stage.renderer.compile(scene, camera)
  stage.loop(frame)

  return {
    screen: () => screen,
    track: () => currentTrack.id,
    setTrack,
    stageNumber: () => playing?.number ?? null,
    setStage,
    toTitle() {
      if (screen !== 'run') showTitle()
    },
    result: () => result,
    progress: () => saved,
    tryOn(id) {
      dressIn(id)
    },
    wear(id) {
      if (screen === 'run' || !wearOutfit(id)) return false
      saved = loadTubeSave()
      dressIn(id)
      notify()
      return true
    },
    buy(id) {
      if (screen === 'run' || !buyOutfit(id)) return false
      saved = loadTubeSave()
      dressIn(id)
      notify()
      return true
    },
    dressed: () => dressed,
    finish: () => course.finish,
    setClearance(share) {
      clearance = share
    },
    zone: () => zoneOn(playing, player.s).index,
    distance: () => furthest,
    position: () => player.s,
    drawn: () => ({ x: drawnAt.x, y: drawnAt.y, z: drawnAt.z }),
    lives: () => lives,
    coins: () => coins,
    worth: () => coinWorth(streak.count),
    speed: () => paceNow,
    lateral: () => player.x,
    height: () => player.y,
    lane: () => player.lane,
    cause: () => cause,
    best: () => best,
    bestCoins: () => bestCoins,
    runs: () => runs,
    lastRecord: () => lastRecord,
    passedBest: () => bestPassed,
    stridePhase: () => runPhase,
    bodyTilt: () => body.rotation.x,
    clock: () => elapsed,
    stage,
    firstFrameDrawn: () => firstFrame,
    onChange(fn) {
      listeners.push(fn)
    },
    onBestCrossed(fn) {
      bestListeners.push(fn)
    },
    onLifeLost(fn) {
      lossListeners.push(fn)
    },
    press,
    jump,
    move(direction) {
      if (screen !== 'run') return
      ensureCtx()
      requestLane(player, direction)
    },
    slide,
    sliding: () => player.slideTime >= 0,
    runnerScreen() {
      camera.updateMatrixWorld()
      const p = runner.position.clone().project(camera)
      return { x: p.x, y: p.y }
    },
    screenBoxes() {
      camera.updateMatrixWorld()
      const point = new THREE.Vector3()
      const boxOf = (corners: readonly (readonly [number, number, number])[], root: THREE.Object3D) => {
        const box: ScreenBox = { left: Infinity, right: -Infinity, top: -Infinity, bottom: Infinity }
        root.updateMatrixWorld()
        for (const [x, y, z] of corners) {
          point.set(x, y, z).applyMatrix4(root.matrixWorld)
          // Behind the camera, where a projection comes back mirrored.
          if (point.clone().applyMatrix4(camera.matrixWorldInverse).z > -camera.near) return null
          point.project(camera)
          box.left = Math.min(box.left, point.x)
          box.right = Math.max(box.right, point.x)
          box.top = Math.max(box.top, point.y)
          box.bottom = Math.min(box.bottom, point.y)
        }
        return box
      }
      const span = (halfWidth: number, height: number) =>
        [-halfWidth, halfWidth].flatMap((x) => [0, height].map((y) => [x, y, 0] as const))
      const drawnRunner = boxOf(span(0.2, MESH_HEIGHT), runner)
      if (!drawnRunner) throw new Error('the runner is behind the camera')
      return {
        runner: drawnRunner,
        finish: finishLine.visible
          ? boxOf(span(DECK_HALF - 0.06, FINISH_CLEAR + FINISH_BANNER), finishLine)
          : null,
      }
    },
    roadDetail: () => roadDetail.counts(),
    roadDetailVisible(visible) {
      roadDetail.setVisible(visible)
      // The touch check reads two frames to prove the detail is painted. Draw
      // one here so the camera has not moved between the pair; this method is
      // only called by QA, never by the game.
      stage.render(scene, camera)
    },
    motionSample() {
      const shown = coinPool.filter((mesh) => mesh.visible)
      return {
        coin: shown[0]?.rotation.y ?? 0,
        bob: runner.position.y,
        coins: shown.length,
      }
    },
    spill: () => ({ live: spill.count, thrown: spillThrown, ahead: spillAhead }),
    spillVisible(visible) {
      spill.visible = visible
    },
  }
}
