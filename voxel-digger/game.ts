// Deep Signal (#115), on the standalone stage (#118), as a detector hunt
// (#202 to #205). It shipped as Voxel Digger, a block with one shape to dig
// out and name; the folder and its URL keep that name, so links and saves
// still work.
//
// A block of ground with three caches buried in it. Tap a face to drill a 3×3
// core four cubes into it; each drill spends a charge and reads the distance
// to the nearest cache not yet found, and the reading stays in its hole as a
// marker. A cache a drill uncovers is drawn whole and glows through the rock
// from every side. When the charges run out, the ones missed are shown where
// they were, glowing a different colour.
//
// The whole block is one `InstancedMesh` — #115's reason for existing, along
// with instance-aware raycasting — so the rock costs one draw call and a tap
// resolves to a face of a cube through `intersection.instanceId`. Since #210
// an instance is a face, and only the faces with no rock across them are
// drawn (`faces.ts`). That id is a *slot*, not a face, and the map between
// them lives in `instances.ts` where it can be checked without a renderer.
// The three kinds of rock are drawn in that one mesh: a colour per instance,
// and an attribute that picks each face's tile of one texture (#203).
//
// The rules are in `hunt.ts`, and every round is dealt by `generate.ts`,
// which keeps only rounds its solver can clear. Nothing here decides anything
// about a round; it draws one and passes taps to `tap`.
//
// There are two views of a round. The survey orbits the block from outside.
// The descend view (#206 to #212) is the eye of a miner who walks, jumps and
// climbs through the holes, lit by the lamp on its helmet; `head.ts` has the
// arithmetic of the view and `walk.ts` the walking. The block stands on four
// stilts over the ground of a cavern, and the miner walks on all of it. Both
// views play the one round (#208): a drill from either is `dig`, and the
// round ends in the survey, where the miner is seen standing.
import * as THREE from 'three'
import { createStage3D, lambertIntensity, type Stage3D } from '../shared/stage3d'
import { BLOCK, key, unkey } from './block'
import {
  CHARGES,
  createHunt,
  groundOf,
  isDiggable,
  isOver,
  specOf,
  tally,
  tap,
  type Axis,
  type CacheKind,
  type Dir,
  type Hunt,
  type Layout,
  type Reading,
  type Tally,
} from './hunt'
import { generateLayout, mulberry32 } from './generate'
import { BACKGROUND, GLOW, READING, ROCK, WORLD, bandOf, css, readingLabel } from './palette'
import { buildCache, buildMiner } from './models'
import { SIDES, axisOfSide, cellOfFace, createRockFaces, sideOfFace, signOfSide, type RockFaces } from './faces'
import {
  FOG,
  HEAD_FAR,
  HEAD_FOV,
  HEAD_NEAR,
  LAMP,
  MAX_PITCH as HEAD_PITCH,
  lineOfSight,
  outsideShare,
  type HeadPose,
  type Vec3,
} from './head'
import {
  CLING_REACH,
  DUCK_HEIGHT,
  HALF_WIDTH,
  SHELL,
  STAND_HEIGHT,
  STEP,
  STILT_HALF,
  UNDER,
  createMiner,
  entryFor,
  eyeOf,
  lookMiner,
  walk,
  type Miner,
  type Placing,
  type Space,
  type WalkInput,
} from './walk'

export type Phase = 'hunting' | 'over'

/** The view a round is shown from: the block from outside, or the miner's eye inside it (#208, #212). */
export type Mode = 'survey' | 'descend'

/** Space covered along the right and bottom of the screen, in CSS pixels. */
export interface Clearance {
  right: number
  bottom: number
}

/**
 * World size of one cube. The cubes are flush — no gap — and that is a
 * correctness decision, not a look.
 *
 * With even a four-hundredth of a unit between them, a ray aimed near a seam
 * slips *between* two cubes and strikes something buried three layers down.
 * The rules correctly call that cube out of sight, so the tap did nothing, or
 * — worse, with an earlier version that walked the hits looking for a legal
 * one — dug a cube on the far side of the block. Flush cubes make the ray and
 * the rules agree exactly: the first thing a ray can reach is by definition
 * beside the empty space the ray came through, which is the rules' own
 * definition of in sight.
 *
 * The grid still reads, because each cube is tinted very slightly differently
 * — see `shadeOf`. That is what the gap was for.
 */
const CUBE = 1

export interface VoxelGame {
  stage: Stage3D
  phase(): Phase
  /** Charges left. */
  charges(): number
  /** Taps spent. A tap drills a core (#152), so this is not cubes. */
  digs(): number
  /** Cubes dug out, across every tap. */
  dug(): number
  /** Which caches have been found, in the round's order. */
  found(): boolean[]
  /** Each cache's kind, name and value, in the round's order. Not where they are. */
  caches(): { kind: CacheKind; name: string; value: number }[]
  /** The score so far, in its parts: the treasure found, and the bonus once all three are. */
  tally(): Tally
  /** The readings taken, in order. */
  readings(): readonly Reading[]
  /**
   * The round's truth — where every cache and vein is. For checks only: the
   * HUD never reads it, and a player cannot see it.
   */
  layout(): Layout
  /** The seed the round was dealt from. */
  seed(): number
  /** Orbit angles, radians, and the camera's distance from the block. */
  view(): { yaw: number; pitch: number; distance: number }
  /**
   * Turns the glow of caches through the rock on or off. It is always on in
   * play; this exists so the checks that guard it can turn it off and see
   * what changes.
   */
  setGlow(on: boolean): void
  /**
   * Space along the right and bottom edges, in CSS pixels, that something on
   * the page is covering: the end card (#204). The block is framed in what is
   * left, so nothing it covers is part of the block. Both 0 means only the
   * usual band along the bottom is kept clear.
   */
  setClearance(clear: Clearance): void
  /**
   * The descend view's eye (#206): where it is in cube coordinates, where a
   * cell's centre is its own x, y and z, and which way it looks. The miner's
   * eye, or a pose `setHead` staged. Null while the survey is shown.
   */
  head(): HeadPose | null
  /**
   * Holds the eye exactly here, in descend, with nothing walking, or returns
   * to the survey with null. For checks of the view alone, which stage a
   * pose a miner might reach; a player enters through `setMode`.
   */
  setHead(pose: HeadPose | null): void
  /**
   * The miner (#212): the middle of its feet in cube coordinates, which way
   * it looks, and how it stands. Null until it has gone in this round; in
   * the survey, where it was when the view changed.
   */
  miner(): {
    x: number
    y: number
    z: number
    yaw: number
    pitch: number
    ducked: boolean
    grounded: boolean
    climbing: boolean
    clinging: boolean
  } | null
  /**
   * Puts the miner exactly here, in descend, and lets it walk from there,
   * wherever that is. For checks: a miner put inside rock is the control for
   * the check that going in never puts one there.
   */
  setMiner(at: Placing): void
  /**
   * The world round the block and the miner's size, in cubes, from
   * `walk.ts` (#212). For checks, which judge where the miner is for
   * themselves and should not write these numbers in.
   */
  world(): {
    size: number
    under: number
    shell: number
    stiltHalf: number
    halfWidth: number
    standHeight: number
    duckHeight: number
    clingReach: number
  }
  /**
   * Frames the survey round the block, the ground and the stilts, as in
   * play, or round the block alone, as before #212. For the check that the
   * end card covers none of the ground, whose control is the block alone.
   */
  setFraming(withWorld: boolean): void
  /** Which view the round is shown from. */
  mode(): Mode
  /**
   * Switches view (#208). Into descend, the miner is put standing or
   * clinging in front of the face under `at`, the middle of the screen
   * unless given, looking at it (`entryFor`, #212); with nothing there, on
   * the middle of the top, looking down. Back to the survey, the orbit turns to look at the block
   * from where the eye was. Descend is only for a round being played: the
   * end card frames the block in the survey.
   */
  setMode(mode: Mode, at?: { nx: number; ny: number }): void
  /** Turns the eye in descend, in radians: yaw about the vertical, pitch up and down. */
  look(dYaw: number, dPitch: number): void
  /** What the miner is asked to do, walking, until asked otherwise (`walk.ts`). */
  steer(input: WalkInput): void
  /** The cubes dug out, in order. For checks. */
  dugCells(): readonly number[]
  /** How many faces of rock are drawn (#210). For checks. */
  rockFaces(): number
  /**
   * Draws the rock as whole cubes, six faces each, as it was before #210, or
   * as the faces in view again. For the checks that hold the picture to whole
   * cubes' and time the difference; nothing in play calls it.
   */
  setWholeCubes(on: boolean): void
  /**
   * The head's camera. For the check that stages its near plane too far out,
   * and must then see through a wall.
   */
  headCamera: THREE.PerspectiveCamera
  orbit(dYaw: number, dPitch: number): void
  zoom(factor: number): void
  /**
   * What is under a normalised viewport point: a cube a tap can start on, a
   * cache that has been found, or nothing.
   */
  probe(nx: number, ny: number): { cell: number; kind: 'rock' | 'cache'; axis: Axis; dir: Dir } | null
  /**
   * Where the middle of a cube's face is drawn, as a normalised viewport
   * point: the face a drill along `axis` in `dir` goes in through. For checks
   * and the hub capture, which tap there like a player; whether anything is
   * in front of it is for `probe` to say.
   */
  pointOf(cell: number, axis: Axis, dir: Dir): { nx: number; ny: number }
  /**
   * How big one cube is drawn at the middle of the block, as a share of the
   * viewport's width and of its height. The keyboard's sight moves this far a
   * press (#205), so a press is a cube at any zoom and on any screen.
   */
  cubeOnScreen(): { nx: number; ny: number }
  /**
   * Drills into whatever is under a point: the 3×3 around the cube, straight
   * in from the face that was tapped, four deep. Returns the cubes dug, or
   * null when nothing was and no charge was spent.
   */
  dig(nx: number, ny: number): number[] | null
  /** A new round: from `seed` if one is given, else a random one. */
  restart(seed?: number): void
  onChange(fn: () => void): void
  dispose(): void
}

// Near enough to vertical to look straight down a shaft. Not *at* vertical,
// where the camera's up vector and its view direction are parallel and the
// block spins on the spot.
const MIN_PITCH = -1.5
const MAX_PITCH = 1.5
// Zoom, as a multiple of the distance at which the block fits the screen.
const MIN_ZOOM = 0.38
const MAX_ZOOM = 1.45

const randomSeed = () => Math.floor(Math.random() * 0x100000000)

/** The tiles of the rock's texture, in the order of the rock codes. */
const TILES = 3
const TILE = 64

/**
 * One texture with a tile for each kind of rock, side by side.
 *
 * The tiles are pale and patterned, and multiplied by each cube's colour:
 * soil is a fine grain, granite is flecked with crystals, and bedrock is laid
 * in strata. So a kind is told by its pattern as well as its colour (#203).
 * Every tile carries the same soft edge, which is where two tiles meet in the
 * texture — so a filter that reaches across the seam picks up edge from
 * either side, and nothing from another kind's face.
 */
function rockAtlas(): THREE.Texture {
  const canvas = document.createElement('canvas')
  canvas.width = TILE * TILES
  canvas.height = TILE
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const rand = mulberry32(203)
    const grey = (v: number, a = 1) => `rgba(${v}, ${v}, ${v}, ${a})`
    for (let t = 0; t < TILES; t++) {
      const x0 = t * TILE
      ctx.save()
      ctx.beginPath()
      ctx.rect(x0, 0, TILE, TILE)
      ctx.clip()
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(x0, 0, TILE, TILE)
      if (t === 0) {
        // Soil: a grain of small specks, some darker.
        for (let i = 0; i < 70; i++) {
          ctx.fillStyle = grey(150 + Math.floor(rand() * 80), 0.85)
          const s = 1 + Math.floor(rand() * 3)
          ctx.fillRect(x0 + rand() * TILE, rand() * TILE, s, s)
        }
      } else if (t === 1) {
        // Granite: crystals, a few dark and a few pale, cut at angles.
        for (let i = 0; i < 26; i++) {
          const dark = rand() < 0.45
          ctx.fillStyle = dark ? grey(70, 0.9) : grey(205, 0.9)
          const cx = x0 + rand() * TILE
          const cy = rand() * TILE
          const r = 2 + rand() * 4
          ctx.beginPath()
          for (let k = 0; k < 4; k++) {
            const a = rand() * Math.PI * 2
            const px = cx + Math.cos(a) * r
            const py = cy + Math.sin(a) * r
            if (k === 0) ctx.moveTo(px, py)
            else ctx.lineTo(px, py)
          }
          ctx.closePath()
          ctx.fill()
        }
      } else {
        // Bedrock: strata, with a crack or two across them.
        for (let y = 4; y < TILE; y += 9) {
          ctx.fillStyle = grey(120, 0.7)
          ctx.fillRect(x0, y + Math.floor(rand() * 3), TILE, 3)
        }
        ctx.strokeStyle = grey(60, 0.8)
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(x0 + 10 + rand() * 20, 0)
        ctx.lineTo(x0 + 24 + rand() * 20, TILE * 0.55)
        ctx.lineTo(x0 + 14 + rand() * 30, TILE)
        ctx.stroke()
      }
      // Thin and soft. A heavy edge is a grid drawn over the block (#153).
      ctx.strokeStyle = 'rgba(40, 26, 8, 0.45)'
      ctx.lineWidth = 3
      ctx.strokeRect(x0, 0, TILE, TILE)
      ctx.restore()
    }
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

/**
 * The ground's texture (#212): one square to a cube, with a soft seam round
 * it and a scatter of grit, so the floor can be paced out by eye from the
 * descend view. Pale, and multiplied by the ground's colour.
 */
function groundTexture(): THREE.Texture {
  const canvas = document.createElement('canvas')
  canvas.width = TILE
  canvas.height = TILE
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const rand = mulberry32(212)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, TILE, TILE)
    for (let i = 0; i < 60; i++) {
      const v = 170 + Math.floor(rand() * 70)
      ctx.fillStyle = `rgba(${v}, ${v}, ${v}, 0.8)`
      const size = 1 + Math.floor(rand() * 3)
      ctx.fillRect(rand() * TILE, rand() * TILE, size, size)
    }
    ctx.strokeStyle = 'rgba(70, 80, 84, 0.6)'
    ctx.lineWidth = 3
    ctx.strokeRect(0, 0, TILE, TILE)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.anisotropy = 4
  return texture
}

export function createGame(parent: HTMLElement, seed = randomSeed()): VoxelGame {
  const stage = createStage3D({ parent, background: BACKGROUND })
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(BACKGROUND)

  const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 200)
  stage.track(camera)

  // The eye's camera (#206), wider than the survey's. Its near plane is
  // inside the miner's body, so a wall it is pressed against is never cut
  // open (`HEAD_NEAR`). It has no view offset: the HUD's band is the
  // survey's framing, and from inside the block there is nothing to frame.
  const headCamera = new THREE.PerspectiveCamera(HEAD_FOV, 1, HEAD_NEAR, HEAD_FAR)
  headCamera.rotation.order = 'YXZ'
  stage.track(headCamera)
  /** The eye, in descend; null in the survey. Worked out by `placeHead`. */
  let head: HeadPose | null = null
  /** In descend. */
  let descending = false
  /** The miner, once it has gone in this round. It stays where it was in the survey. */
  let miner: Miner | null = null
  /** A pose a check holds the eye at, with nothing walking. */
  let staged: HeadPose | null = null
  /** What the miner has been asked to do. */
  const STILL: WalkInput = { forward: 0, strafe: 0, jump: false }
  let steering: WalkInput = STILL
  const viewing = (): THREE.PerspectiveCamera => (head ? headCamera : camera)

  /** The outside rig's brightnesses, as fractions of full. */
  const OUTSIDE = { ambient: 0.52, key: 0.82, rim: 0.3, under: 0.42 }
  const ambient = new THREE.AmbientLight(0xa8bccf, lambertIntensity(OUTSIDE.ambient))
  scene.add(ambient)
  const keyLight = new THREE.DirectionalLight(0xfff0d8, lambertIntensity(OUTSIDE.key))
  keyLight.position.set(9, 16, 11)
  scene.add(keyLight)
  const rim = new THREE.DirectionalLight(0x6f96c0, lambertIntensity(OUTSIDE.rim))
  rim.position.set(-12, 4, -9)
  scene.add(rim)
  // From underneath, because the block is meant to be turned over: with the
  // key and rim both above, the underside had the ambient alone and read as
  // one dark slab (#152).
  const under = new THREE.DirectionalLight(0xc9b79a, lambertIntensity(OUTSIDE.under))
  under.position.set(5, -14, 7)
  scene.add(under)
  // The head's lamp, and the fog that closes a tunnel's far end. Both are in
  // the scene in the survey too, the lamp at nothing and the fog beyond
  // anything drawn: a light or fog added and taken away changes the shader,
  // and the first switch of view would stall while it compiled.
  const lamp = new THREE.PointLight(LAMP.colour, lambertIntensity(0), LAMP.reach, LAMP.decay)
  scene.add(lamp)
  const fog = new THREE.Fog(BACKGROUND, 1000, 2000)
  scene.fog = fog

  /** Lights and fog for the view being shown. */
  function light() {
    const share = head ? outsideShare(head, BLOCK.size) : 1
    ambient.intensity = lambertIntensity(OUTSIDE.ambient * share)
    keyLight.intensity = lambertIntensity(OUTSIDE.key * share)
    rim.intensity = lambertIntensity(OUTSIDE.rim * share)
    under.intensity = lambertIntensity(OUTSIDE.under * share)
    lamp.intensity = lambertIntensity(head ? LAMP.brightness : 0)
    fog.near = head ? FOG.near * CUBE : 1000
    fog.far = head ? FOG.far * CUBE : 2000
  }

  const block = new THREE.Group()
  // Centred on the origin so orbiting turns around the block rather than
  // around its corner.
  const half = ((BLOCK.size - 1) * CUBE) / 2
  scene.add(block)

  // --- the world round the block (#212) --------------------------------------
  //
  // The ground the block stands over, the four stilts it stands on, and the
  // cavern's walls and ceiling, all where `walk.ts` says they are. Nothing
  // here is a raycast target: a drill goes into the block and nowhere else.
  const world = new THREE.Group()
  // Named for the check that counts the rock's draw calls apart from it.
  world.name = 'world'
  // Drawn after the rock. three orders opaque draws by material before
  // distance, and these materials are made first, so the cavern's walls
  // were shaded across the whole screen and then drawn over: from inside a
  // tunnel that cost 3 ms of an 8 ms frame. After the rock, the depth test
  // passes over every pixel of wall the rock covers.
  world.renderOrder = 1
  scene.add(world)
  /** The cavern's inside, in world units from the middle: the floor's half-width, and the ceiling's height. */
  const REACH = (BLOCK.size / 2 + SHELL) * CUBE
  /** The ground's top, in world units. */
  const FLOOR = (-UNDER - 0.5) * CUBE - half
  {
    // Three draws for the ground and one for the four stilts.
    const texture = groundTexture()
    texture.repeat.set(2 * REACH, 2 * REACH)
    const top = new THREE.Mesh(
      new THREE.PlaneGeometry(2 * REACH, 2 * REACH).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: WORLD.ground, map: texture }),
    )
    top.position.y = FLOOR
    // Its edge, a slab's depth: a square tube, as a four-sided cylinder.
    const DEPTH = 0.35 * CUBE
    const edge = new THREE.Mesh(
      new THREE.CylinderGeometry(REACH * Math.SQRT2, REACH * Math.SQRT2, DEPTH, 4, 1, true).rotateY(Math.PI / 4),
      new THREE.MeshLambertMaterial({ color: WORLD.ground }),
    )
    edge.position.y = FLOOR - DEPTH / 2
    // The underside is faint: the survey looks up at the block from below,
    // through the ground, as it always has (#152), and the ground is still
    // there to stand on.
    const under = new THREE.Mesh(
      new THREE.PlaneGeometry(2 * REACH, 2 * REACH).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: WORLD.ground, transparent: true, opacity: 0.3, depthWrite: false }),
    )
    under.position.y = FLOOR - DEPTH
    world.add(top, edge, under)
    const tall = UNDER * CUBE
    const stilts = new THREE.InstancedMesh(
      new THREE.BoxGeometry(2 * STILT_HALF * CUBE, tall, 2 * STILT_HALF * CUBE),
      new THREE.MeshLambertMaterial({ color: WORLD.stilt }),
      4,
    )
    const at = new THREE.Matrix4()
    let i = 0
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        stilts.setMatrixAt(i++, at.makeTranslation(sx * (half + CUBE / 2), FLOOR + tall / 2, sz * (half + CUBE / 2)))
      }
    }
    world.add(stilts)
  }
  // The walls and ceiling, seen from inside, in descend only: from outside
  // they would stand between the survey and the block.
  const cavern = (() => {
    const top = half + CUBE / 2 + SHELL * CUBE
    // A box seen from inside, less its floor, which is the ground's.
    const geometry = new THREE.BoxGeometry(2 * REACH, top - FLOOR, 2 * REACH)
    geometry.clearGroups()
    const index = geometry.getIndex()!
    // Six faces of six indices each, in the order +x, −x, +y, −y, +z, −z.
    geometry.setIndex([...index.array.slice(0, 18), ...index.array.slice(24)])
    const box = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color: WORLD.cavern, side: THREE.BackSide }))
    box.position.y = (top + FLOOR) / 2
    box.visible = false
    world.add(box)
    return box
  })()
  // The miner, seen in the survey where it was when the view changed.
  const minerFigure = buildMiner()
  minerFigure.visible = false
  scene.add(minerFigure)

  /** A cell's centre in world space. */
  const centreOf = (cell: number, into: THREE.Vector3): THREE.Vector3 => {
    const { x, y, z } = unkey(BLOCK, cell)
    return into.set(x * CUBE - half, y * CUBE - half, z * CUBE - half)
  }

  let hunt: Hunt
  let rockFaces: RockFaces
  let wholeCubes = false
  let phase: Phase = 'hunting'
  let glowOn = true
  let stopped = false
  const listeners: (() => void)[] = []
  const notify = () => listeners.forEach((fn) => fn())

  // --- the rock --------------------------------------------------------------

  // The rock is drawn as faces, only those with no rock across them (#210):
  // whole cubes drew the buried ones too, and from inside a tunnel that was
  // most of the block, one behind another. `faces.ts` keeps which are drawn.
  // Each face is one instance of a square, turned to its side.
  //
  // Its own geometry, because it carries the attribute that picks each face's
  // tile, and nothing else should.
  const rockGeometry = new THREE.PlaneGeometry(CUBE, CUBE)
  const ROCK_SLOTS = SIDES * BLOCK.size ** 3
  const rockKind = new THREE.InstancedBufferAttribute(new Float32Array(ROCK_SLOTS), 1)
  rockKind.setUsage(THREE.DynamicDrawUsage)
  rockGeometry.setAttribute('rockKind', rockKind)
  const rockMaterial = new THREE.MeshLambertMaterial({ map: rockAtlas() })
  // The atlas is one row of tiles, so a face's tile is its u squeezed into a
  // third and moved along by its kind.
  rockMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float rockKind;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>\n\tvMapUv.x = (vMapUv.x + rockKind) / ${TILES}.0;`)
  }
  rockMaterial.customProgramCacheKey = () => 'voxel-digger-rock-atlas'
  const rockMesh = new THREE.InstancedMesh(rockGeometry, rockMaterial, ROCK_SLOTS)
  rockMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  block.add(rockMesh)

  /**
   * How a square is turned to each side of a cube, read off three's own
   * `BoxGeometry` so a face's texture lies exactly as the whole cube's did.
   * A square's corner at uv (0, 0) goes to the box face's, its edge along u
   * to the face's, and its front to the face's outward normal.
   */
  const SIDE_TURN: THREE.Matrix4[] = (() => {
    const box = new THREE.BoxGeometry(CUBE, CUBE, CUBE)
    const pos = box.getAttribute('position')
    const uv = box.getAttribute('uv')
    const normal = box.getAttribute('normal')
    const index = box.getIndex()!
    const turns = box.groups.map((group) => {
      const corners = new Set<number>()
      for (let i = group.start; i < group.start + group.count; i++) corners.add(index.getX(i))
      const at = (u: number, v: number) => {
        const i = [...corners].find((c) => uv.getX(c) === u && uv.getY(c) === v)
        if (i === undefined) throw new Error('a box face without a corner at uv ' + u + ',' + v)
        return new THREE.Vector3().fromBufferAttribute(pos, i)
      }
      const origin = at(0, 0)
      const alongU = at(1, 0).sub(origin)
      const alongV = at(0, 1).sub(origin)
      const out = new THREE.Vector3().fromBufferAttribute(normal, [...corners][0])
      const middle = origin.clone().addScaledVector(alongU, 0.5).addScaledVector(alongV, 0.5)
      // A turn, not a mirror: a mirror would put the square's front inside.
      if (alongU.clone().cross(alongV).normalize().dot(out) < 0.999) throw new Error('a box face that is a mirror')
      return new THREE.Matrix4().makeBasis(alongU.normalize(), alongV.normalize(), out).setPosition(middle)
    })
    box.dispose()
    if (turns.length !== SIDES) throw new Error('a box without six faces')
    return turns
  })()

  const scratch = new THREE.Matrix4()
  const where = new THREE.Vector3()
  const tint = new THREE.Color()

  /**
   * A cube's own shade, from its coordinates.
   *
   * Flush cubes with one colour are an unreadable slab — you cannot see where
   * one ends and the next begins, so you cannot tell what you are about to
   * tap. A per-instance tint restores the grain the gap used to provide.
   *
   * Derived from the cell rather than random, so a cube keeps its shade when
   * the swap moves it to a different slot.
   */
  function shadeOf(cell: number, base: number, into: THREE.Color): THREE.Color {
    const { x, y, z } = unkey(BLOCK, cell)
    // A cheap integer hash. Any smooth function of position would band into
    // visible stripes along an axis.
    let h = (x * 73856093) ^ (y * 19349663) ^ (z * 83492791)
    h = (h ^ (h >>> 13)) >>> 0
    const jitter = 1 + ((h % 1000) / 1000 - 0.5) * 0.18
    return into.setHex(base).multiplyScalar(jitter)
  }

  /** Writes one slot's matrix, tint and tile from the face it now draws. */
  function writeSlot(slot: number, face: number) {
    const cell = cellOfFace(face)
    const kind = hunt.layout.rock[cell]
    scratch.makeTranslation(centreOf(cell, where)).multiply(SIDE_TURN[sideOfFace(face)])
    rockMesh.setMatrixAt(slot, scratch)
    rockMesh.setColorAt(slot, shadeOf(cell, ROCK[kind as keyof typeof ROCK], tint))
    rockKind.setX(slot, kind)
  }

  function flagRock() {
    rockMesh.count = rockFaces.index.count()
    rockMesh.instanceMatrix.needsUpdate = true
    if (rockMesh.instanceColor) rockMesh.instanceColor.needsUpdate = true
    rockKind.needsUpdate = true
  }

  function rebuildRock() {
    rockFaces = createRockFaces(
      // Rock is what is not drilled out and not a cache: a cache's cells are
      // never rock, so the faces round one are drawn, as whole cubes drew them.
      { size: BLOCK.size, isRock: (cell) => !hunt.removed.has(cell) && !hunt.cacheOf.has(cell) },
      { all: wholeCubes },
    )
    rockFaces.index.live().forEach((face, slot) => writeSlot(slot, face))
    flagRock()
    rockMesh.computeBoundingSphere()
  }

  // --- the caches --------------------------------------------------------------

  // The glow (#152): a cache drawn again, only where rock is in the way.
  // `GreaterDepth` is the whole trick — a fragment passes when something
  // already drawn is *nearer* than it — so a cache shows through the block
  // from every side, dimmed, instead of only down the hole it was found
  // through.
  //
  // Order matters. Rock is opaque and goes first. The glow is next, tested
  // against the rock alone; then the cache itself, which is flagged
  // transparent only so that it sorts after the glow and paints over it
  // wherever the cache is in plain view.
  const glowMaterial = (colour: number) =>
    new THREE.MeshBasicMaterial({
      color: colour,
      transparent: true,
      opacity: GLOW.opacity,
      depthFunc: THREE.GreaterDepth,
      depthWrite: false,
    })
  const glowFound = glowMaterial(GLOW.found)
  const glowMissed = glowMaterial(GLOW.missed)

  interface Drawn {
    model: THREE.Group
    glow: THREE.Group
    /**
     * The box of the cells it fills, never drawn, so a tap anywhere on a
     * found cache's cells lands on the cache. The model is smaller than its
     * cells, and a ray past its edge would otherwise reach rock beside it.
     * three's raycaster does not skip hidden meshes, which is what this
     * relies on — and why `probe` lists what it casts against by hand.
     */
    proxy: THREE.Mesh
  }
  let drawn: Drawn[] = []
  const proxyMaterial = new THREE.MeshBasicMaterial()

  function clearCaches() {
    for (const d of drawn) {
      block.remove(d.model, d.glow, d.proxy)
      d.model.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose()
          ;(o.material as THREE.Material).dispose()
        }
      })
      d.proxy.geometry.dispose()
    }
    drawn = []
  }

  function buildCaches() {
    clearCaches()
    const lo = new THREE.Vector3()
    const hi = new THREE.Vector3()
    for (const cache of hunt.layout.caches) {
      lo.setScalar(Infinity)
      hi.setScalar(-Infinity)
      for (const cell of cache.cells) {
        centreOf(cell, where)
        lo.min(where)
        hi.max(where)
      }
      const centre = lo.clone().add(hi).multiplyScalar(0.5)
      const size = hi.clone().sub(lo).addScalar(CUBE)

      const model = buildCache(cache.kind)
      model.position.copy(centre)
      model.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          ;(o.material as THREE.Material).transparent = true
          o.renderOrder = 2
        }
      })
      const glow = model.clone()
      glow.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.material = glowFound
          o.renderOrder = 1
        }
      })
      const proxy = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), proxyMaterial)
      proxy.position.copy(centre)
      proxy.visible = false
      block.add(model, glow, proxy)
      drawn.push({ model, glow, proxy })
    }
    showCaches()
  }

  /**
   * A cache is drawn once found, and every cache once the round is over. An
   * unfound cache is not drawn at all while the round is on — its glow would
   * show through the rock and the detector would be pointless.
   */
  function showCaches() {
    drawn.forEach((d, i) => {
      const found = hunt.found[i]
      const shown = found || phase === 'over'
      d.model.visible = shown
      d.glow.visible = shown && glowOn
      const material = found ? glowFound : glowMissed
      d.glow.traverse((o) => {
        if (o instanceof THREE.Mesh) o.material = material
      })
    })
  }

  // --- the readings ------------------------------------------------------------
  //
  // Each reading is a marker in the hole it was taken in: the number, on its
  // band's colour. They are page elements over the canvas, placed where the
  // bottom of the hole is drawn, so they read at any angle and at any zoom —
  // including from the side, where the hole itself is out of sight.
  //
  // Each is a pin whose point is on the spot, so the label stands clear of a
  // cache found at the bottom of its hole.
  //
  // A marker whose hole was drilled from a face turned away from the camera is
  // faded, so the ones on the near side stand out from those seen through the
  // block.

  const markerLayer = document.createElement('div')
  markerLayer.className = 'vd-markers'
  stage.overlay.prepend(markerLayer)

  interface Marker {
    el: HTMLDivElement
    at: THREE.Vector3
    /** The cell it marks, the bottom of its hole. */
    cell: number
    /** The tapped face's outward normal. */
    normal: THREE.Vector3
  }
  let markers: Marker[] = []
  let markersDirty = true

  function addMarker(reading: Reading, axis: Axis, dir: Dir) {
    const band = bandOf(reading.value)
    const el = document.createElement('div')
    el.className = 'vd-marker'
    el.dataset.band = band
    el.textContent = readingLabel(reading.value)
    el.style.background = css(READING[band].fill)
    el.style.color = css(READING[band].ink)
    markerLayer.append(el)
    const normal = new THREE.Vector3()
    normal.setComponent(axis, -dir)
    markers.push({ el, at: centreOf(reading.at, new THREE.Vector3()), cell: reading.at, normal })
    markersDirty = true
  }

  function clearMarkers() {
    for (const m of markers) m.el.remove()
    markers = []
    markersDirty = true
  }

  /**
   * How far the pin's point reaches below the label, in CSS pixels: the
   * 6-pixel arrow in `style.css`, which starts inside the 2-pixel border.
   */
  const PIN = 4
  const projected = new THREE.Vector3()
  const toCamera = new THREE.Vector3()

  /**
   * Can the head see through this cell? Outside the block, a cell dug out
   * and a cache found are clear; rock and a cache still buried are not.
   */
  const seeThrough = (x: number, y: number, z: number): boolean => {
    const n = BLOCK.size
    if (x < 0 || y < 0 || z < 0 || x >= n || y >= n || z >= n) return true
    const cell = key(BLOCK, x, y, z)
    if (hunt.removed.has(cell)) return true
    const cache = hunt.cacheOf.get(cell)
    return cache !== undefined && hunt.found[cache]
  }

  function placeMarkers() {
    markersDirty = false
    const canvas = stage.renderer.domElement
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    const view = viewing()
    for (const m of markers) {
      // A point behind the camera projects to the mirror of where it is, so
      // from inside the block a pin behind the head would be drawn in front
      // of it. From outside nothing was ever behind the camera (#206).
      projected.copy(m.at).applyMatrix4(view.matrixWorldInverse)
      const behind = projected.z > -view.near
      m.el.classList.toggle('vd-marker-behind', behind)
      if (behind) continue
      // Down a straight tunnel every reading is on one line of sight, and
      // their pins are drawn at one point. The nearest is drawn on top: it is
      // the one the head comes to next.
      m.el.style.zIndex = head ? String(Math.max(1, Math.round(1000 + projected.z * 10))) : ''
      projected.copy(m.at).project(view)
      const x = (projected.x + 1) * 0.5 * w
      const y = (1 - projected.y) * 0.5 * h
      // The pin's point, under the label, is on the spot.
      m.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, calc(-100% - ${PIN}px))`
      // Faded when seen through rock. From outside, that is a hole drilled
      // from a face turned away. From inside, it is whatever lies between
      // the head and the pin, so it is walked through the grid.
      let faded: boolean
      if (head) {
        const c = unkey(BLOCK, m.cell)
        faded = !lineOfSight(seeThrough, head, c)
      } else {
        toCamera.copy(camera.position).sub(m.at).normalize()
        faded = toCamera.dot(m.normal) < -0.25
      }
      m.el.classList.toggle('vd-marker-far', faded)
    }
  }

  function load() {
    const { layout } = generateLayout(seed)
    // A new round starts in the survey, with no miner gone in yet.
    descending = false
    miner = null
    staged = null
    steering = STILL
    hunt = createHunt(layout)
    rebuildRock()
    phase = 'hunting'
    buildCaches()
    clearMarkers()
    placeHead()
    notify()
  }

  // --- the camera -----------------------------------------------------------

  /**
   * What the survey frames (#212): the block, the ground under it and the
   * stilts between, as the smallest sphere round them that is centred under
   * the block's middle: 13.3 cubes, 3.1 under the middle. The block alone
   * was 11.3 about its middle, so the block is drawn at 0.85 of the size it
   * was. Framed round the block alone, an upright phone cut the ground off
   * at a third of the angles the survey turns to (the touch suite's sweep).
   */
  const FRAMED_WORLD = (() => {
    const corners: [number, number, number][] = []
    for (const s of [-1, 1]) for (const t of [-1, 1]) {
      corners.push([s * (half + CUBE / 2), half + CUBE / 2, t * (half + CUBE / 2)])
      corners.push([s * REACH, FLOOR - 0.35 * CUBE, t * REACH])
    }
    const radiusAt = (y: number) => Math.max(...corners.map(([x, cy, z]) => Math.hypot(x, cy - y, z)))
    let best = { y: 0, radius: radiusAt(0) }
    for (let y = FLOOR; y <= half; y += 0.01) {
      const r = radiusAt(y)
      if (r < best.radius) best = { y, radius: r }
    }
    return best
  })()
  /** The block alone, about its middle, as it was framed before #212: the control. */
  const FRAMED_BLOCK = { y: 0, radius: (BLOCK.size / 2) * Math.sqrt(3) * CUBE }
  let FRAMED = FRAMED_WORLD

  let yaw = 0.7
  let pitch = 0.62
  let zoom = 1
  let distance = 42
  let framedFor = 0
  let clearance: Clearance = { right: 0, bottom: 0 }

  /** Height of the HUD along the bottom of the screen, in CSS pixels. */
  const HUD_BAND = 120

  /** The canvas's size in CSS pixels, never zero. */
  const screenSize = () => {
    const canvas = stage.renderer.domElement
    return { w: Math.max(1, canvas.clientWidth), h: Math.max(1, canvas.clientHeight) }
  }

  /**
   * How much of the screen's width and height the block may be framed in:
   * all of it, less whatever `clearance` says is covered. A covered bottom
   * counts only past the HUD's own band, which the framing already allows.
   */
  function openShare(): { across: number; down: number } {
    const { w, h } = screenSize()
    const right = Math.min(clearance.right, w * 0.6)
    const bottom = Math.min(Math.max(0, clearance.bottom - HUD_BAND), h * 0.6)
    return { across: (w - right) / w, down: (h - bottom) / h }
  }

  /**
   * The distance at which the whole block is on screen, whatever the screen's
   * shape.
   *
   * It was a fixed 42, chosen on a wide screen so the block clears the HUD.
   * On a phone held upright the view is less than half as wide as it is tall,
   * and at 42 the block's left and right corners were off the screen (#152) —
   * so the distance is whichever of the two directions needs more. The share
   * of the screen left open narrows each direction (#204).
   */
  function fitDistance(): number {
    const { across, down } = openShare()
    const tanV = Math.tan((camera.fov * Math.PI) / 360)
    const halfV = Math.atan(tanV * down)
    const halfH = Math.atan(tanV * camera.aspect * across)
    return Math.max((FRAMED.radius / Math.sin(halfV)) * 1.46, (FRAMED.radius / Math.sin(halfH)) * 1.05)
  }

  /**
   * Lifts the picture so the block sits in the space above the HUD rather
   * than in the middle of the screen, underneath it, and moves it left of
   * anything covering the right (#204). A view offset moves the projection
   * and not the camera, so a tap still lands where it looks like it lands —
   * the raycaster reads the same matrix.
   */
  function frameForScreen() {
    const aspect = camera.aspect
    const { h } = screenSize()
    const { across, down } = openShare()
    // In units of the screen's height, which is what the offset is given in.
    const lift = Math.min(0.14, HUD_BAND / 2 / h) + (1 - down) / 2
    const shift = (aspect * (1 - across)) / 2
    // `setViewOffset` also rewrites the aspect from its first two arguments,
    // so they are given in units that leave it as it was.
    camera.setViewOffset(aspect, 1, shift, lift, aspect, 1)
    camera.updateProjectionMatrix()
  }

  function placeCamera() {
    if (camera.aspect !== framedFor) frameForScreen()
    framedFor = camera.aspect
    distance = fitDistance() * zoom
    camera.position.set(
      Math.sin(yaw) * Math.cos(pitch) * distance,
      FRAMED.y + Math.sin(pitch) * distance,
      Math.cos(yaw) * Math.cos(pitch) * distance,
    )
    camera.lookAt(0, FRAMED.y, 0)
    camera.updateMatrixWorld()
    markersDirty = true
  }
  placeCamera()

  // --- the miner (#206 to #212) -------------------------------------------------

  /** The block's middle, in cube coordinates. */
  const MID = (BLOCK.size - 1) / 2

  /**
   * The longest frame the miner walks through, in seconds. `walk` is right
   * at any length, but after a tab comes back the miner should not walk on
   * for the seconds it was away, out of sight.
   */
  const LONGEST_FRAME = 0.1

  /** What the miner walks among: the rock still standing. A found cache is solid too. */
  const space: Space = {
    size: BLOCK.size,
    solid: (x, y, z) => !hunt.removed.has(key(BLOCK, x, y, z)),
  }

  /**
   * The cube under a point and the face the ray went in by, whatever it is:
   * rock of any kind, or a found cache, with the cube of it that was struck.
   * `probe` says whether a tap there drills; this says only what is there.
   */
  function rayHit(nx: number, ny: number): { cell: number; axis: Axis; dir: Dir; cache: number } | null {
    point.set(nx * 2 - 1, -(ny * 2 - 1))
    raycaster.setFromCamera(point, viewing())
    // The rock, and the cells of the caches found. An unfound cache is
    // never in sight — a ray that could reach it would have found it — so
    // it is left out rather than trusted to be behind something.
    const targets: THREE.Object3D[] = [rockMesh]
    drawn.forEach((d, i) => {
      if (hunt.found[i]) targets.push(d.proxy)
    })
    // The nearest hit and only the nearest. With the cubes flush there is
    // nothing to see past it.
    const hit = raycaster.intersectObjects(targets, false)[0]
    if (!hit) return null
    if (hit.object === rockMesh) {
      if (hit.instanceId === undefined) return null
      // `instanceId` is a slot. Which face a slot draws changes every time
      // one is removed, so it only means anything through the index. The
      // face says its side, and a drill goes in against its outward normal.
      const face = rockFaces.index.cellOf(hit.instanceId)
      if (face < 0) return null
      const side = sideOfFace(face)
      return { cell: cellOfFace(face), axis: axisOfSide(side), dir: signOfSide(side) > 0 ? -1 : 1, cache: -1 }
    }
    const n = hit.face?.normal ?? new THREE.Vector3(0, 1, 0)
    // Which face of a cache's box was hit, as an axis. The proxies are only
    // ever translated, so the face normal is axis-aligned in the world.
    const ax = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)]
    const axis = ax.indexOf(Math.max(...ax)) as Axis
    // A drill goes in through the face, which is against its normal.
    const dir: Dir = [n.x, n.y, n.z][axis] > 0 ? -1 : 1
    // A cache's box is several cubes. The one struck is the one a hair
    // inside the face from where the ray met it.
    const inside = hit.point.clone().addScaledVector(n, -0.01 * CUBE)
    const c = inside.addScalar(half).divideScalar(CUBE).round()
    return {
      cell: key(BLOCK, c.x, c.y, c.z),
      axis,
      dir,
      cache: drawn.findIndex((d) => d.proxy === hit.object),
    }
  }

  /**
   * Where descend puts the miner: standing in front of the face under a
   * point, looking at it (`entryFor`). With no face there, or none a miner
   * can stand in front of, on the middle of the top.
   */
  function entryAt(nx: number, ny: number): Placing {
    const hit = rayHit(nx, ny)
    const top = entryFor(null, space, yaw)!
    if (!hit) return top
    const c = unkey(BLOCK, hit.cell)
    return entryFor({ ...c, axis: hit.axis, dir: hit.dir }, space, yaw) ?? top
  }

  /** Turns the orbit to look at the block from where the head is. */
  function surveyFrom(p: Vec3) {
    const dx = p.x - MID
    const dy = p.y - MID
    const dz = p.z - MID
    // At the very middle there is no "from"; the orbit stays as it was.
    if (Math.hypot(dx, dy, dz) < 0.5) return
    yaw = Math.atan2(dx, dz)
    pitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, Math.atan2(dy, Math.hypot(dx, dz))))
    placeCamera()
  }

  /** Back to the survey, turned to where the eye was. The miner stays where it is. */
  function leaveHead() {
    if (!descending) return
    if (head) surveyFrom(head)
    descending = false
    staged = null
    steering = STILL
    placeHead()
  }

  const forward = new THREE.Vector3()
  /** Puts the eye's camera, the lamp and the miner's figure where they are now. */
  function placeHead() {
    head = descending ? (staged ?? (miner ? eyeOf(miner, true) : null)) : null
    cavern.visible = descending
    minerFigure.visible = !descending && miner !== null
    if (miner && minerFigure.visible) {
      const t = miner.acc / STEP
      minerFigure.position.set(
        (miner.px + (miner.x - miner.px) * t) * CUBE - half,
        (miner.py + (miner.y - miner.py) * t) * CUBE - half,
        (miner.pz + (miner.z - miner.pz) * t) * CUBE - half,
      )
      minerFigure.rotation.set(0, miner.yaw, 0)
      minerFigure.scale.set(CUBE, (CUBE * (miner.ducked ? DUCK_HEIGHT : STAND_HEIGHT)) / STAND_HEIGHT, CUBE)
    }
    if (head) {
      headCamera.position.set(head.x * CUBE - half, head.y * CUBE - half, head.z * CUBE - half)
      headCamera.rotation.set(head.pitch, head.yaw, 0, 'YXZ')
      headCamera.updateMatrixWorld()
      forward.set(0, 0, -1).applyQuaternion(headCamera.quaternion)
      lamp.position.copy(headCamera.position).addScaledVector(forward, -LAMP.behind * CUBE)
    }
    light()
    markersDirty = true
  }

  const raycaster = new THREE.Raycaster()
  const point = new THREE.Vector2()

  const game: VoxelGame = {
    stage,
    phase: () => phase,
    charges: () => hunt.charges,
    digs: () => CHARGES - hunt.charges,
    dug: () => hunt.dug.length,
    found: () => [...hunt.found],
    caches: () =>
      hunt.layout.caches.map((c) => {
        const { name, value } = specOf(c.kind)
        return { kind: c.kind, name, value }
      }),
    tally: () => tally(hunt),
    readings: () => hunt.readings,
    layout: () => hunt.layout,
    seed: () => seed,
    view: () => ({ yaw, pitch, distance }),
    setGlow(on) {
      glowOn = on
      showCaches()
    },
    head: () => (head ? { x: head.x, y: head.y, z: head.z, yaw: head.yaw, pitch: head.pitch } : null),
    setHead(pose) {
      if (!pose) {
        leaveHead()
        notify()
        return
      }
      // Exactly as given, pitch and all: a check may stage straight up.
      staged = { x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw, pitch: pose.pitch }
      descending = true
      steering = STILL
      placeHead()
      notify()
    },
    miner: () =>
      miner
        ? {
            x: miner.x,
            y: miner.y,
            z: miner.z,
            yaw: miner.yaw,
            pitch: miner.pitch,
            ducked: miner.ducked,
            grounded: miner.grounded,
            climbing: miner.climbing,
            clinging: miner.clinging,
          }
        : null,
    world: () => ({
      size: BLOCK.size,
      under: UNDER,
      shell: SHELL,
      stiltHalf: STILT_HALF,
      halfWidth: HALF_WIDTH,
      standHeight: STAND_HEIGHT,
      duckHeight: DUCK_HEIGHT,
      clingReach: CLING_REACH,
    }),
    setFraming(withWorld) {
      FRAMED = withWorld ? FRAMED_WORLD : FRAMED_BLOCK
      framedFor = 0
      placeCamera()
    },
    setMiner(at) {
      miner = createMiner(at)
      staged = null
      descending = true
      steering = STILL
      placeHead()
      notify()
    },
    mode: () => (descending ? 'descend' : 'survey'),
    setMode(next, at) {
      if (next === 'survey') {
        if (!descending) return
        leaveHead()
      } else {
        if (descending || phase !== 'hunting') return
        miner = createMiner(entryAt(at?.nx ?? 0.5, at?.ny ?? 0.5))
        staged = null
        descending = true
        steering = STILL
        placeHead()
      }
      notify()
    },
    look(dYaw, dPitch) {
      if (!descending || (!dYaw && !dPitch)) return
      if (staged) {
        staged.yaw += dYaw
        staged.pitch = Math.max(-HEAD_PITCH, Math.min(HEAD_PITCH, staged.pitch + dPitch))
      } else if (miner) lookMiner(miner, dYaw, dPitch)
      placeHead()
    },
    steer(input) {
      steering = { forward: input.forward, strafe: input.strafe, jump: input.jump }
    },
    dugCells: () => hunt.dug,
    rockFaces: () => rockFaces.index.count(),
    setWholeCubes(on) {
      wholeCubes = on
      rebuildRock()
    },
    headCamera,
    setClearance(clear) {
      if (clear.right === clearance.right && clear.bottom === clearance.bottom) return
      clearance = { right: clear.right, bottom: clear.bottom }
      framedFor = 0
      placeCamera()
    },
    orbit(dYaw, dPitch) {
      yaw += dYaw
      // Clamped short of the poles: at exactly vertical the camera's up vector
      // and its view direction are parallel and `lookAt` has no way to choose
      // a roll, so the block spins on the spot.
      pitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, pitch + dPitch))
      placeCamera()
    },
    zoom(factor) {
      zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom * factor))
      placeCamera()
    },
    probe(nx, ny) {
      const hit = rayHit(nx, ny)
      if (!hit) return null
      if (hit.cache >= 0) {
        return { cell: hunt.layout.caches[hit.cache].cells[0], kind: 'cache', axis: hit.axis, dir: hit.dir }
      }
      if (!isDiggable(groundOf(hunt), hit.cell)) return null
      return { cell: hit.cell, kind: 'rock', axis: hit.axis, dir: hit.dir }
    },
    pointOf(cell, axis, dir) {
      centreOf(cell, where)
      where.setComponent(axis, where.getComponent(axis) - (dir * CUBE) / 2)
      where.project(viewing())
      return { nx: (where.x + 1) / 2, ny: (1 - where.y) / 2 }
    },
    cubeOnScreen() {
      // The view offset moves the picture and does not scale it, so this is
      // the plain perspective size at the block's middle, which is above
      // the point the camera looks at (#212).
      const ny = CUBE / (2 * camera.position.length() * Math.tan((camera.fov * Math.PI) / 360))
      return { nx: ny / camera.aspect, ny }
    },
    dig(nx, ny) {
      if (phase !== 'hunting') return null
      const target = game.probe(nx, ny)
      // Tapping a cache costs nothing: charging for touching the thing you
      // found would be a tax on looking closely.
      if (!target || target.kind !== 'rock') return null
      const result = tap(hunt, target.cell, target.axis, target.dir)
      if (!result) return null
      // The whole array is not rewritten. That is the point of the swap: a
      // dig touches a few slots a cube however big the block is.
      for (const slot of rockFaces.drill(result.cells)) writeSlot(slot, rockFaces.index.cellOf(slot))
      flagRock()
      addMarker(result.reading, target.axis, target.dir)
      if (isOver(hunt)) {
        phase = 'over'
        // The end card frames the block from outside, with the caches missed
        // glowing where they were (#204).
        leaveHead()
      }
      showCaches()
      notify()
      return result.cells
    },
    restart(next) {
      seed = next ?? randomSeed()
      load()
    },
    onChange(fn) {
      listeners.push(fn)
    },
    dispose() {
      stopped = true
      clearMarkers()
      markerLayer.remove()
      stage.dispose()
    },
  }

  let lastFrame = 0
  function frame(now: number) {
    if (stopped) return
    const dt = lastFrame ? Math.min(LONGEST_FRAME, (now - lastFrame) / 1000) : 0
    lastFrame = now
    // The miner walks while it is looked through, and in the survey it
    // stands, or lands, or falls if the rock under it is drilled away.
    if (miner && !staged) {
      const { x, y, z, ducked } = miner
      walk(miner, descending && phase === 'hunting' ? steering : STILL, dt, space)
      // Drawn between its last two steps, so it moves on until those agree.
      const between = miner.px !== miner.x || miner.py !== miner.y || miner.pz !== miner.z
      if (miner.x !== x || miner.y !== y || miner.z !== z || miner.ducked !== ducked || between) placeHead()
    }
    // The stage sets the camera's aspect when the canvas is measured or
    // resized; the framing depends on it, so it follows.
    if (camera.aspect !== framedFor) placeCamera()
    stage.render(scene, viewing())
    if (markersDirty) placeMarkers()
    requestAnimationFrame(frame)
  }

  load()
  requestAnimationFrame(frame)
  return game
}
