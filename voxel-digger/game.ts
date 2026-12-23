// Deep Signal (#115), on the standalone stage (#118), as a detector hunt
// (#202 to #205), dug in a backyard (#214, #215). It shipped as Voxel Digger,
// a block with one shape to dig out and name; the folder and its URL keep
// that name, so links and saves still work.
//
// A plot of ground sunk in a lawn, with three caches buried in it. A gardener
// digs it a cube at a time with a spade; each scoop spends a dig and reads the
// distance to the nearest cache not yet found, and the reading stays where
// the cube was as a marker. A cache a scoop uncovers is drawn whole and
// glows through the soil from every side. When the digs run out, the ones
// missed are shown where they were, glowing a different colour.
//
// The plot is one `InstancedMesh` of faces (#115, #210): only the faces with
// no rock across them are drawn (`faces.ts`), one instance each, and the map
// between an instance's slot and its face lives in `instances.ts` where it
// can be checked without a renderer. Soil, granite and bedrock are drawn in
// that one mesh, by `soil.ts`'s material: it colours a point by where it is in
// the ground, so the soil is one ground with no seam round a cube (#216).
//
// The rules are in `hunt.ts`, and every round is dealt by `generate.ts`,
// which keeps only rounds its solver can clear. Nothing here decides anything
// about a round; it draws one and passes scoops to `scoop`.
//
// There are two views of a round. The yard (#215) is where it is played: the
// digger seen from behind and above, walking by `walk.ts`, the camera placed
// by `camera.ts`, the spade swung by `pose.ts`. The survey orbits the plot
// from outside, to read it, and digs nothing: a cutaway (`cutaway.ts`), with
// the yard's near sides and the ground in front of each pit taken away. The
// round ends in the survey, where the digger is seen standing.
import * as THREE from 'three'
import { createStage3D, lambertIntensity, type Stage3D } from '../shared/stage3d'
import { prefersReducedMotion } from '../shared/motion'
import { PLOT, cellCount, heightOf as depthOf, key, unkey } from './block'
import {
  SCOOPS,
  createHunt,
  BEDROCK,
  GRANITE,
  groundOf,
  isDiggable,
  isOver,
  scoop,
  specOf,
  tally,
  type Axis,
  type CacheKind,
  type Dir,
  type Hunt,
  type Layout,
  type Reading,
  type Tally,
} from './hunt'
import { generateLayout, mulberry32 } from './generate'
import { BACKGROUND, GLOW, HOLE as HOLE_COLOURS, PROPS, READING, ROCK, STAKE, bandOf, css, readingLabel, soilAt, type Band } from './palette'
import { LOOKS_AT, YARD_SIDES, cutCells, cutViewOf, faceSeen, sameView, type CutView } from './cutaway'
import { groundMaterial } from './soil'
import { CROWN, FENCE_DEPTH, FENCE_HEIGHT, beyond, fenceSide, plotString, shed as buildShed, tree as buildTree } from './yard'
import { buildDigger } from './figure'
import { buildCache } from './models'
import { SIDES, axisOfSide, cellOfFace, createRockFaces, sideOfFace, signOfSide, type RockFaces } from './faces'
import { forwardOf, lineOfSight, type Vec3 } from './head'
import {
  DUCK_HEIGHT,
  HALF_WIDTH,
  REACH,
  SHED,
  STAND_HEIGHT,
  STEP,
  YARD,
  aim as aimFrom,
  canReach,
  createMiner,
  propAt,
  trunkOf,
  eyeOf,
  lookMiner,
  middleOf,
  sightLine,
  walk,
  type Face,
  type Miner,
  type Placing,
  type Space,
  type WalkInput,
} from './walk'
import {
  BOOM,
  MARGIN,
  PITCH_HIGH,
  PITCH_LOW,
  backOf,
  clearAt,
  clearLength,
  followPoint,
  pitchFor,
  springTo,
  type Spring,
} from './camera'
import { DIG_LIFT, DIG_TIME, DIP_LIFT, DIP_TIME, REST, SQUAT_HEIGHT, applyStance, digPose, swingOf, type SpadePose } from './pose'
import {
  playCacheFound,
  playCrackGranite,
  playDigSoil,
  playReading,
  playRoundOver,
} from './audio'

export type Phase = 'hunting' | 'over'

/** The view a round is shown from: the digger in the yard, or the plot from outside (#215). */
export type Mode = 'yard' | 'survey'

/** Space covered along the right and bottom of the screen, in CSS pixels. */
export interface Clearance {
  right: number
  bottom: number
}

/** A face of the plot under a point or along the digger's aim, and whether the spade reaches it. */
export interface Target {
  cell: number
  kind: 'rock' | 'cache'
  axis: Axis
  dir: Dir
  /** In the yard, whether the spade reaches it from where the digger stands. Never in the survey. */
  inReach: boolean
}

/** The digger, as checks read it: its feet, its look, and how it stands. */
export interface DiggerState {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  ducked: boolean
  grounded: boolean
  climbing: boolean
}

/** The yard's camera, in the plot's cells. */
export interface CameraState {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  /** How far back from the point it follows it stands. */
  boom: number
  /** Whether the camera or any corner of its near plane is in a solid cell. */
  inSoil: boolean
  /** How opaque the digger is drawn: it fades as the camera comes in on it. */
  opacity: number
}

/** What moves for its own sake, for `qa:motion` (#215). */
export interface MotionSample {
  /** Clods in the air or fading where they landed. */
  clods: number
  /** How far the spade's tip is from rest, in cubes. */
  swing: number
  /** Scoops that have taken a cube or cracked one this round. */
  digs: number
}

/**
 * World size of one cube. The cubes are flush — no gap — and that is a
 * correctness decision, not a look: with a gap a ray aimed near a seam slips
 * between two cubes and strikes something buried beyond them. Each cube is
 * tinted very slightly differently instead (`shadeOf`).
 */
const CUBE = 1

export interface VoxelGame {
  stage: Stage3D
  phase(): Phase
  /** Digs left this round. */
  charges(): number
  /** Digs spent this round, a granite crack included. */
  digs(): number
  /** Cubes taken out this round. */
  dug(): number
  found(): boolean[]
  caches(): { kind: CacheKind; name: string; value: number }[]
  tally(): Tally
  readings(): readonly Reading[]
  layout(): Layout
  seed(): number
  /** The survey's orbit. */
  view(): { yaw: number; pitch: number; distance: number }
  /** Draws the caches' glow, or not: the touch suite renders a frame both ways and compares. */
  setGlow(on: boolean): void
  /**
   * Tints each hole in its reading's colour, or draws it plain (#215). Plain
   * is the control the touch suite compares a frame against; nothing in play
   * passes false.
   */
  setHoleTint(on: boolean): void
  /** Space the HUD covers, which the survey frames the plot clear of. */
  setClearance(clear: Clearance): void
  mode(): Mode
  /** To the yard, where the digger is, or to the survey. Not to the yard once a round is over. */
  setMode(next: Mode): void
  digger(): DiggerState
  /** Puts the digger, for checks: its feet, its look and how it stands. In the yard. */
  setDigger(at: Placing): void
  /** Turns the yard's camera and the digger's look with it. */
  look(dYaw: number, dPitch: number): void
  steer(input: WalkInput): void
  /** The face the digger's look meets, in reach or not; null where it meets none. Marked when diggable and in reach. */
  aim(): Target | null
  /** The face under a point on the screen, in the view being shown. */
  probe(nx: number, ny: number): Target | null
  /**
   * Starts a scoop, in the yard: of the face under a point if one is given,
   * else of the face the digger's look marks. Null, and nothing spent, if
   * that face is not soil in the spade's reach, or a scoop is already under
   * way. The cube goes as the spade comes out, a few frames later.
   */
  dig(nx?: number, ny?: number): { cell: number } | null
  /** A scoop is under way. */
  digging(): boolean
  /** Ends a scoop under way at once, as if its frames had run: for checks that play whole rounds. */
  finishDig(): void
  camera(): CameraState
  /** Holds the yard's camera at its full distance, through soil: the control for its coming in. */
  setFullBoom(on: boolean): void
  motionSample(): MotionSample
  world(): {
    size: number
    height: number
    yard: number
    halfWidth: number
    standHeight: number
    duckHeight: number
    reach: number
    boom: number
    margin: number
  }
  /** Frames the survey round the plot and the lawn, or round the plot alone: the control. */
  setFraming(withYard: boolean): void
  dugCells(): readonly number[]
  /** How many faces of rock are drawn now. */
  rockFaces(): number
  /** Cuts the ground open in the survey, or leaves it whole: the control for the cutaway. */
  setCutaway(on: boolean): void
  /** How many of the readings are seen in the survey with no ground between them and the camera. */
  readingsSeen(): { seen: number; of: number }
  /** Draws the rock as whole cubes again, as before #210: the control for the faces. */
  setWholeCubes(on: boolean): void
  orbit(dYaw: number, dPitch: number): void
  zoom(factor: number): void
  /** Where a face's middle is drawn, in the view being shown, as a share of the canvas. */
  pointOf(cell: number, axis: Axis, dir: Dir): { nx: number; ny: number }
  restart(seed?: number): void
  onChange(fn: () => void): void
  dispose(): void
}

const MIN_PITCH = -1.5
const MAX_PITCH = 1.5

const MIN_ZOOM = 0.38
const MAX_ZOOM = 1.45

/** Where the digger looks as a round opens: the cube in front of it is in reach and marked. */
const START_YAW = 0.35
const START_PITCH = -0.95
/** How far the digger may look up and down. */
const LOOK_LOW = -1.4
const LOOK_HIGH = 0.6

const randomSeed = () => Math.floor(Math.random() * 0x100000000)

/** A soft dark spot, darkest in the middle and gone at the edge: the face a dig is aimed at. */
function patchTexture(): THREE.Texture {
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2)
    g.addColorStop(0, 'rgba(255, 255, 255, 1)')
    g.addColorStop(0.6, 'rgba(255, 255, 255, 0.8)')
    g.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, size, size)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/** A clod of soil thrown off the spade (#215), in the plot's cells. */
interface Clod {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  age: number
  landed: boolean
  size: number
  colour: number
}

/** How long a clod lasts, and the last part of that over which it shrinks away. */
const CLOD_LIFE = 1.2
const CLOD_FADE = 0.4
/** Clods thrown by one scoop. */
const CLODS = 5
const CLOD_GRAVITY = 12

export function createGame(parent: HTMLElement, seed = randomSeed()): VoxelGame {
  const stage = createStage3D({ parent, background: BACKGROUND })
  const scene = new THREE.Scene()
  const sky = new THREE.Color(BACKGROUND)
  scene.background = sky

  // The survey's camera, which orbits the plot.
  const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 200)
  stage.track(camera)
  // The yard's, behind the digger (#215). Its near plane is close, and kept
  // out of soil by `camera.ts`'s margin.
  const yardCamera = new THREE.PerspectiveCamera(55, 1, 0.05, 200)
  yardCamera.rotation.order = 'YXZ'
  stage.track(yardCamera)

  let mode: Mode = 'yard'
  const viewing = (): THREE.PerspectiveCamera => (mode === 'yard' ? yardCamera : camera)

  /** The rig's brightnesses, as fractions of full. */
  const OUTSIDE = { ambient: 0.52, key: 0.82, rim: 0.3, under: 0.42 }
  scene.add(new THREE.AmbientLight(0xa8bccf, lambertIntensity(OUTSIDE.ambient)))
  const keyLight = new THREE.DirectionalLight(0xfff0d8, lambertIntensity(OUTSIDE.key))
  keyLight.position.set(9, 16, 11)
  scene.add(keyLight)
  const rim = new THREE.DirectionalLight(0x6f96c0, lambertIntensity(OUTSIDE.rim))
  rim.position.set(-12, 4, -9)
  scene.add(rim)
  // From underneath, because the survey turns the plot over: with the key and
  // rim both above, the underside had the ambient alone and read as one dark
  // slab (#152).
  const under = new THREE.DirectionalLight(0xc9b79a, lambertIntensity(OUTSIDE.under))
  under.position.set(5, -14, 7)
  scene.add(under)

  const N = PLOT.size
  const H = depthOf(PLOT)
  /** The plot's middle, in cells: the world's origin. */
  const OFF = { x: (N - 1) / 2, y: (H - 1) / 2, z: (N - 1) / 2 }
  /** A point in the plot's cells, in the world. */
  const toWorld = (p: Vec3, into: THREE.Vector3): THREE.Vector3 =>
    into.set((p.x - OFF.x) * CUBE, (p.y - OFF.y) * CUBE, (p.z - OFF.z) * CUBE)
  /** A point in the world, in the plot's cells. */
  const toCells = (v: THREE.Vector3): Vec3 => ({ x: v.x / CUBE + OFF.x, y: v.y / CUBE + OFF.y, z: v.z / CUBE + OFF.z })

  const block = new THREE.Group()
  scene.add(block)

  // --- the yard round the plot (#215, #216) ------------------------------------
  //
  // The lawn's ground, in eight pieces round the plot, as deep as it is: four
  // sides and four corners, so the survey can take the near ones away. Their
  // inner faces are the sides of a pit dug to the plot's edge. On them stand
  // the fence, the shed and the tree; past the fence are a field and a hedge.
  // None of it is a target for a tap; a tap is walked through the grid
  // (`walkRay`), where the lawn stops it.
  const world = new THREE.Group()
  // Named for the check that counts the rock's draw calls apart from it.
  world.name = 'world'
  // Drawn after the rock. three orders opaque draws by material before
  // distance, and these materials are made first, so the yard would be shaded
  // across the screen and then drawn over (#212).
  world.renderOrder = 1
  scene.add(world)
  /** The lawn's top, in the world: the plot's top. */
  const TOP = (H - 0.5 - OFF.y) * CUBE
  /** Half the lawn's width, and half the hole the plot sits in. */
  const RING = (N / 2 + YARD) * CUBE
  const HOLE = (N / 2) * CUBE
  const ground = groundMaterial({ cube: CUBE, top: TOP, half: N / 2 })
  const standing = new THREE.MeshLambertMaterial({ vertexColors: true })

  /** A piece of the yard, and the sides it is cut away with. */
  interface Piece {
    mesh: THREE.Mesh
    sides: number[]
  }
  const pieces: Piece[] = []
  const place = (mesh: THREE.Mesh, sides: number[]) => {
    world.add(mesh)
    pieces.push({ mesh, sides })
    return mesh
  }
  const sideOf = (x: number, z: number) => YARD_SIDES.findIndex((s) => s.x === x && s.z === z)
  for (const x of [-1, 0, 1]) {
    for (const z of [-1, 0, 1]) {
      if (x === 0 && z === 0) continue
      const w = x === 0 ? N * CUBE : YARD * CUBE
      const d = z === 0 ? N * CUBE : YARD * CUBE
      const slab = new THREE.Mesh(new THREE.BoxGeometry(w, H * CUBE, d), ground)
      slab.position.set(x * (HOLE + (YARD * CUBE) / 2), TOP - (H * CUBE) / 2, z * (HOLE + (YARD * CUBE) / 2))
      place(slab, [sideOf(x, 0), sideOf(0, z)].filter((i) => i >= 0))
    }
  }
  // The ground under the plot, where a pit goes to the bottom of it.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(N * CUBE, N * CUBE).rotateX(-Math.PI / 2), ground)
  floor.position.y = TOP - H * CUBE
  world.add(floor)
  const fences = YARD_SIDES.map((s, i) => {
    const mesh = new THREE.Mesh(fenceSide(N), standing)
    mesh.scale.setScalar(CUBE)
    mesh.rotation.y = Math.atan2(s.x, s.z)
    mesh.position.set(s.x * RING, TOP, s.z * RING)
    return place(mesh, [i])
  })
  /** A model in the plot's cells across, standing on the lawn. */
  const stand = (geometry: THREE.BufferGeometry, sides: number[]) => {
    const mesh = new THREE.Mesh(geometry, standing)
    mesh.scale.setScalar(CUBE)
    toWorld({ x: 0, y: H - 0.5, z: 0 }, mesh.position)
    return place(mesh, sides)
  }
  const shed = stand(buildShed(), [sideOf(-1, 0), sideOf(0, -1)])
  const tree = stand(buildTree(N), [sideOf(1, 0), sideOf(0, -1)])
  stand(plotString(N), [])
  // The yard only: from outside, the survey shows the yard as a model of one.
  const past = new THREE.Mesh(beyond(N), standing)
  past.scale.setScalar(CUBE)
  past.position.y = TOP
  world.add(past)

  /** The boxes the shed and the tree's crown fill, in the plot's cells, for what is in the camera's way. */
  const SHED_BOX = {
    lo: { x: SHED.lo[0] - 0.7, y: H - 0.5, z: SHED.lo[1] - 0.7 },
    hi: { x: SHED.hi[0] + 0.7, y: H - 0.5 + SHED.high, z: SHED.hi[1] + 0.7 },
  }
  const trunk = trunkOf(N)
  const TREE_BOX = {
    lo: { x: trunk.x - CROWN.spread, y: H - 0.5 + CROWN.from, z: trunk.z - CROWN.spread },
    hi: { x: trunk.x + CROWN.spread, y: H - 0.5 + CROWN.to, z: trunk.z + CROWN.spread },
  }

  /** Does a line from one point to another pass within `by` of a box? */
  function passes(a: Vec3, b: Vec3, area: { lo: Vec3; hi: Vec3 }, by: number): boolean {
    let from = 0
    let to = 1
    for (const k of ['x', 'y', 'z'] as const) {
      const d = b[k] - a[k]
      const lo = area.lo[k] - by - a[k]
      const hi = area.hi[k] + by - a[k]
      if (Math.abs(d) < 1e-9) {
        if (lo > 0 || hi < 0) return false
        continue
      }
      from = Math.max(from, Math.min(lo / d, hi / d))
      to = Math.min(to, Math.max(lo / d, hi / d))
    }
    return from <= to
  }

  /**
   * In the yard, whatever stands between the camera and the digger is not
   * drawn: a side of the fence the camera has backed out over, and the shed or
   * the tree when the line between them goes through it.
   */
  function clearTheWay(eye: Vec3, chest: Vec3) {
    const edge = N / 2 + YARD - 0.3
    YARD_SIDES.forEach((s, i) => {
      fences[i].visible = (eye.x - OFF.x) * s.x + (eye.z - OFF.z) * s.z < edge
    })
    shed.visible = !passes(eye, chest, SHED_BOX, 0.35)
    tree.visible = !passes(eye, chest, TREE_BOX, 0.35)
  }

  /** The cut the survey is drawn with, and the cubes it leaves out. */
  let cutView: CutView | null = null
  let cut: ReadonlySet<number> = new Set()
  let cutOn = true

  /**
   * Draws the yard for the view: whole, under a sky, for the digger; cut open
   * on a plain ground for the survey. The rock is drawn again whenever the
   * cut changes, which is on the way in and out of the survey and as an orbit
   * crosses into another sector.
   */
  function showYard() {
    const inYard = mode === 'yard'
    sky.setHex(inYard ? PROPS.sky : BACKGROUND)
    past.visible = inYard
    if (inYard) {
      cutView = null
      cut = new Set()
      for (const p of pieces) p.mesh.visible = true
    } else {
      cutView = cutViewOf(PLOT, yaw, pitch, distance / CUBE)
      takeCut()
    }
  }

  function takeCut() {
    if (!cutView) return
    const { near } = cutView
    for (const p of pieces) p.mesh.visible = !(cutOn && p.sides.some((i) => near[i]))
    const dug = [...hunt.removed]
    const taken = cutOn ? cutCells(PLOT, dug, cutView) : new Set<number>()
    // The digger keeps the ground it stands on.
    const under = { x: Math.round(miner.x), z: Math.round(miner.z) }
    for (const k of taken) {
      const c = unkey(PLOT, k)
      if (c.x === under.x && c.z === under.z && c.y < miner.y) taken.delete(k)
    }
    cut = taken
  }

  // The digger, and the clods its spade throws.
  const figure = buildDigger()
  scene.add(figure)
  // The digger fades as the camera comes in on it, in a crawlway or against
  // a wall, so the camera is never seen inside the hat. Its materials are
  // drawn as transparent always, at full opacity until then: switching the
  // flag would compile a second program the first time it fades.
  const figureMaterials = new Set<THREE.Material>()
  figure.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      const m = o.material as THREE.Material
      m.transparent = true
      figureMaterials.add(m)
    }
  })
  /** The camera's distance at which the digger starts to fade, and the faintest it gets. */
  const FADE_FROM = 1.4
  const FADE_TO = 0.5
  const FAINTEST = 0.18
  let figureOpacity = 1
  function fadeFigure(boom: number) {
    const share = Math.max(0, Math.min(1, (boom - FADE_TO) / (FADE_FROM - FADE_TO)))
    const opacity = mode === 'yard' ? FAINTEST + (1 - FAINTEST) * share : 1
    if (opacity === figureOpacity) return
    figureOpacity = opacity
    for (const m of figureMaterials) m.opacity = opacity
  }
  const clodMesh = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }),
    CLODS * 4,
  )
  clodMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  clodMesh.count = 0
  clodMesh.frustumCulled = false
  clodMesh.renderOrder = 1
  // Named, as the yard's group and the digger are, for the checks that draw a
  // frame without them.
  clodMesh.name = 'clods'
  scene.add(clodMesh)
  // The face a dig is aimed at: a soft dark patch on it.
  const patch = new THREE.Mesh(
    new THREE.PlaneGeometry(0.92 * CUBE, 0.92 * CUBE),
    new THREE.MeshBasicMaterial({
      color: 0x120a04,
      map: patchTexture(),
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  )
  patch.renderOrder = 3
  patch.name = 'aim-patch'
  patch.visible = false
  scene.add(patch)

  /** A cell's centre in world space. */
  const centreOf = (cell: number, into: THREE.Vector3): THREE.Vector3 => toWorld(unkey(PLOT, cell), into)

  let hunt: Hunt
  let rockFaces: RockFaces
  let wholeCubes = false
  let phase: Phase = 'hunting'
  let glowOn = true
  let stopped = false
  const listeners: (() => void)[] = []
  const notify = () => listeners.forEach((fn) => fn())

  // --- the rock --------------------------------------------------------------

  // The rock is drawn as faces, only those with no rock across them (#210).
  // Each face is one instance of a square, turned to its side. Its own
  // geometry, because it carries the attribute that says what each face is.
  const rockGeometry = new THREE.PlaneGeometry(CUBE, CUBE)
  const ROCK_SLOTS = SIDES * cellCount(PLOT)
  const rockLook = new THREE.InstancedBufferAttribute(new Float32Array(ROCK_SLOTS * 4), 4)
  rockLook.setUsage(THREE.DynamicDrawUsage)
  rockGeometry.setAttribute('rockLook', rockLook)
  const rockMesh = new THREE.InstancedMesh(rockGeometry, ground, ROCK_SLOTS)
  rockMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  block.add(rockMesh)

  /**
   * How a square is turned to each side of a cube, read off three's own
   * `BoxGeometry` so a face's texture lies exactly as the whole cube's did.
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
   * The band of the reading each dug cube gave, by cell (#215): a face that
   * looks into a dug cube is tinted by it, so the hole shows its reading.
   */
  let holeBands = new Map<number, Band>()
  let holeTint = true

  /** The cube a face looks into: the cell beside its own, out through its side. */
  function lookedInto(face: number): number {
    const side = sideOfFace(face)
    const p = unkey(PLOT, cellOfFace(face))
    const axis = axisOfSide(side)
    const at = [p.x, p.y, p.z]
    at[axis] += signOfSide(side)
    const [x, y, z] = at
    return x >= 0 && y >= 0 && z >= 0 && x < N && y < H && z < N ? key(PLOT, x, y, z) : -1
  }

  /** Is this cube open to the player: dug out, or a cache that has been found? */
  const opened = (cell: number): boolean => {
    const cache = hunt.cacheOf.get(cell)
    return cache === undefined ? hunt.removed.has(cell) : hunt.found[cache]
  }

  /** Writes one slot's matrix, tint and look from the face it now draws. */
  function writeSlot(slot: number, face: number) {
    const cell = cellOfFace(face)
    const kind = hunt.layout.rock[cell]
    scratch.makeTranslation(centreOf(cell, where)).multiply(SIDE_TURN[sideOfFace(face)])
    rockMesh.setMatrixAt(slot, scratch)
    // Bedrock stays plain, and so does a hole with nothing in range (palette.ts).
    const band = holeTint && kind !== BEDROCK ? holeBands.get(lookedInto(face)) : undefined
    const share = band && band !== 'none' ? HOLE_COLOURS.share : 0
    tint.setHex(band && band !== 'none' ? HOLE_COLOURS.tint[band] : 0xffffff)
    rockMesh.setColorAt(slot, tint)
    // The survey's sections say nothing of what is in the ground (cutaway.ts).
    const section = mode === 'survey' && !faceSeen(PLOT, face, hunt.removed)
    rockLook.setXYZW(slot, kind, share, hunt.cracked.has(cell) ? 1 : 0, section ? 1 : 0)
  }

  function flagRock() {
    rockMesh.count = rockFaces.index.count()
    rockMesh.instanceMatrix.needsUpdate = true
    if (rockMesh.instanceColor) rockMesh.instanceColor.needsUpdate = true
    rockLook.needsUpdate = true
  }

  function rebuildRock() {
    holeBands = new Map(hunt.readings.map((r) => [r.at, bandOf(r.value)]))
    rockFaces = createRockFaces(
      {
        size: N,
        height: H,
        // Rock is what is not dug out and not a cache: a cache's cells are
        // never rock, so the faces round one are drawn, as whole cubes drew
        // them. In the survey a cache still buried is ground like the rest,
        // or a section through it would show a hole its shape.
        isRock: (cell) =>
          !hunt.removed.has(cell) &&
          !cut.has(cell) &&
          (!hunt.cacheOf.has(cell) || (mode === 'survey' && phase === 'hunting' && !opened(cell))),
      },
      { all: wholeCubes },
    )
    rockFaces.index.live().forEach((face, slot) => writeSlot(slot, face))
    flagRock()
    rockMesh.computeBoundingSphere()
  }

  /** Rewrites the drawn faces of one cube, whose look changed. */
  function retint(cell: number) {
    for (let side = 0; side < SIDES; side++) {
      const slot = rockFaces.index.slotOf(cell * SIDES + side)
      if (slot >= 0 && slot < rockFaces.index.count()) writeSlot(slot, cell * SIDES + side)
    }
    flagRock()
  }

  // --- the caches --------------------------------------------------------------

  // The glow (#152): a cache drawn again, only where rock is in the way.
  // `GreaterDepth` is the whole trick — a fragment passes when something
  // already drawn is *nearer* than it — so a cache shows through the plot
  // from every side, dimmed.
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
    /** The box of the cells it fills, never drawn, so a ray anywhere on a found cache's cells lands on the cache. */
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
   * show through the soil and the detector would be pointless.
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
  // Each reading is a marker where the cube it was taken at was: the number,
  // on its band's colour. In the yard it is a pin, for a moment; in the survey
  // it is a garden stake with a flag, standing where the cube was (#216). They are page elements over the canvas, placed
  // where that cube's middle is drawn, so they read at any angle and at any
  // distance. Each is a pin whose point is on the spot, so the label stands
  // clear of a cache found beside it.

  const markerLayer = document.createElement('div')
  markerLayer.className = 'vd-markers'
  markerLayer.style.setProperty('--vd-stake', css(STAKE))
  stage.overlay.prepend(markerLayer)

  interface Marker {
    el: HTMLDivElement
    at: THREE.Vector3
    /** The cell it marks, the cube dug out. */
    cell: number
    /** The dug face's outward normal. */
    normal: THREE.Vector3
    /** When it was read, on the game's clock. */
    born: number
  }
  let markers: Marker[] = []
  let markersDirty = true
  /** The game's clock, in seconds of frames played. */
  let clock = 0
  /**
   * How long a reading's number stands over its hole in the yard (#215).
   * After that the hole's colour says it, and the status bar holds the
   * latest: a pin left over every hole was a field of little circles round
   * the digger. The survey still shows them all.
   */
  const PIN_SHOWN = 2.5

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
    markers.push({ el, at: centreOf(reading.at, new THREE.Vector3()), cell: reading.at, normal, born: clock })
    markersDirty = true
  }

  function clearMarkers() {
    for (const m of markers) m.el.remove()
    markers = []
    markersDirty = true
  }

  /** How far the pin's point reaches below the label, and how long a stake is under its flag, in CSS pixels. */
  const PIN = 4
  const STAKE_LONG = 22
  const projected = new THREE.Vector3()

  /**
   * What the yard's camera cannot be in or see through: the plot's rock and
   * its caches, and the lawn and everything under it.
   */
  const cameraSolid = (x: number, y: number, z: number): boolean => {
    if (x >= 0 && y >= 0 && z >= 0 && x < N && y < H && z < N) return !hunt.removed.has(key(PLOT, x, y, z))
    return y < H
  }
  const seeThrough = (x: number, y: number, z: number): boolean => !cameraSolid(x, y, z)
  /** What the survey's camera sees through: what is dug, and what the cutaway leaves out. */
  const seeInSurvey = (x: number, y: number, z: number): boolean => {
    if (y >= H || y < 0) return true
    if (x >= 0 && z >= 0 && x < N && z < N) {
      const cell = key(PLOT, x, y, z)
      return cut.has(cell) || opened(cell)
    }
    if (x < -YARD || z < -YARD || x >= N + YARD || z >= N + YARD || !cutView) return true
    if (!cutOn) return false
    const { near } = cutView
    return (x < 0 && near[1]) || (x >= N && near[0]) || (z < 0 && near[3]) || (z >= N && near[2])
  }
  const seenInSurvey = (m: Marker): boolean => lineOfSight(seeInSurvey, toCells(camera.position), unkey(PLOT, m.cell))

  function placeMarkers() {
    markersDirty = false
    const canvas = stage.renderer.domElement
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    const view = viewing()
    const eye = mode === 'yard' ? toCells(yardCamera.position) : null
    const newest = markers.at(-1)
    markerLayer.classList.toggle('vd-staked', !eye)
    for (const m of markers) {
      // In the yard, the newest reading's number, for a moment; the survey
      // shows them all.
      m.el.classList.toggle('vd-marker-gone', !!eye && (m !== newest || clock - m.born > PIN_SHOWN))
      // A point behind the camera projects to the mirror of where it is, so
      // a pin behind the yard's camera would be drawn in front of it (#206).
      projected.copy(m.at).applyMatrix4(view.matrixWorldInverse)
      const behind = projected.z > -view.near
      m.el.classList.toggle('vd-marker-behind', behind)
      if (behind) continue
      // Nearest on top, where the readings down one pit line up.
      m.el.style.zIndex = String(Math.max(1, Math.round(1000 + projected.z * 10)))
      projected.copy(m.at).project(view)
      const x = (projected.x + 1) * 0.5 * w
      const y = (1 - projected.y) * 0.5 * h
      const foot = eye ? `translate(-50%, calc(-100% - ${PIN}px))` : `translate(-1px, calc(-100% - ${STAKE_LONG}px))`
      m.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) ${foot}`
      // Faded when seen through soil: whatever lies between the camera and
      // it, walked through the grid. The cutaway leaves nothing in the way
      // from above; from under the lawn, everything is.
      const faded = eye ? !lineOfSight(seeThrough, eye, unkey(PLOT, m.cell)) : !seenInSurvey(m)
      m.el.classList.toggle('vd-marker-far', faded)
    }
  }

  // --- the survey's camera -----------------------------------------------------

  /**
   * What the survey frames, as rings about the plot's middle: how far out a
   * corner of the yard is, and how high. An orbit carries every corner round
   * its ring, so the camera stands where the rings fit, and an orbit level
   * round the yard never moves it in or out. Framed round the plot alone (the
   * control), the yard is cut off at the screen's edge.
   */
  interface Ring {
    out: number
    y: number
  }
  const FRAMED_YARD: Ring[] = (() => {
    const past = (RING + FENCE_DEPTH * CUBE) * Math.SQRT2
    const rings = [
      { out: past, y: TOP + FENCE_HEIGHT * CUBE },
      { out: RING * Math.SQRT2, y: TOP - H * CUBE },
    ]
    for (const area of [SHED_BOX, TREE_BOX]) {
      let out = 0
      for (const x of [area.lo.x, area.hi.x]) for (const z of [area.lo.z, area.hi.z]) out = Math.max(out, Math.hypot(x - OFF.x, z - OFF.z))
      rings.push({ out: out * CUBE, y: (area.hi.y - OFF.y) * CUBE })
    }
    return rings
  })()
  const FRAMED_PLOT: Ring[] = [TOP, TOP - H * CUBE].map((y) => ({ out: HOLE * Math.SQRT2, y }))
  let FRAMED = FRAMED_YARD
  /** The height the survey looks at: a little under the lawn, where the pits are. */
  const FRAME_Y = TOP - LOOKS_AT * CUBE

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

  /** How much of the screen's width and height the plot may be framed in: all of it, less what `clearance` covers. */
  function openShare(): { across: number; down: number } {
    const { w, h } = screenSize()
    const right = Math.min(clearance.right, w * 0.6)
    const bottom = Math.min(Math.max(0, clearance.bottom - HUD_BAND), h * 0.6)
    return { across: (w - right) / w, down: (h - bottom) / h }
  }

  /** How far up the picture is lifted, as a share of the screen's height: clear of the HUD, and of what covers the foot. */
  const liftShare = (down: number) => Math.min(0.14, HUD_BAND / 2 / screenSize().h) + (1 - down) / 2

  /**
   * The nearest the camera can stand at this pitch with the whole of what is
   * framed on screen, whatever the screen's shape and whichever way round it
   * is turned (#152, #204, #216). Found by trying: nearer is always larger.
   */
  function fitDistance(): number {
    const { across, down } = openShare()
    const tanV = Math.tan((camera.fov * Math.PI) / 360)
    const wide = tanV * camera.aspect * across * 0.97
    const tall = tanV * (1 - 2 * liftShare(down)) * 0.97
    const s = Math.sin(pitch)
    const c = Math.cos(pitch)
    const fits = (far: number) =>
      FRAMED.every(({ out, y }) => {
        const up = y - FRAME_Y
        for (let i = 0; i <= 12; i++) {
          // Round one half of the ring: the other half is its mirror.
          const turn = (i * Math.PI) / 12
          const side = out * Math.sin(turn)
          const toward = out * Math.cos(turn)
          const depth = far - toward * c - up * s
          if (depth <= camera.near || side > wide * depth || Math.abs(up * c - toward * s) > tall * depth) return false
        }
        return true
      })
    let near = 0
    let far = 160
    for (let i = 0; i < 24; i++) {
      const mid = (near + far) / 2
      if (fits(mid)) far = mid
      else near = mid
    }
    return far
  }

  /**
   * Lifts the picture so the plot sits above the HUD, and left of anything
   * covering the right (#204). A view offset moves the projection and not
   * the camera, so a ray still goes where it looks like it goes.
   */
  function frameForScreen() {
    const aspect = camera.aspect
    const { across, down } = openShare()
    const lift = liftShare(down)
    const shift = (aspect * (1 - across)) / 2
    camera.setViewOffset(aspect, 1, shift, lift, aspect, 1)
    camera.updateProjectionMatrix()
  }

  function placeCamera() {
    if (camera.aspect !== framedFor) frameForScreen()
    framedFor = camera.aspect
    distance = fitDistance() * zoom
    camera.position.set(
      Math.sin(yaw) * Math.cos(pitch) * distance,
      FRAME_Y + Math.sin(pitch) * distance,
      Math.cos(yaw) * Math.cos(pitch) * distance,
    )
    camera.lookAt(0, FRAME_Y, 0)
    camera.updateMatrixWorld()
    markersDirty = true
    if (mode === 'survey' && cutView) {
      const next = cutViewOf(PLOT, yaw, pitch, distance / CUBE, cutView)
      if (!sameView(next, cutView)) {
        cutView = next
        takeCut()
        rebuildRock()
      }
    }
  }
  placeCamera()

  // --- the digger (#215) -------------------------------------------------------

  /**
   * The longest frame the digger walks through, in seconds: after a tab comes
   * back the digger should not walk on for the seconds it was away.
   */
  const LONGEST_FRAME = 0.1

  /** What the digger walks among: the plot's rock and caches, and the lawn round it. */
  const space: Space = {
    size: N,
    height: H,
    yard: true,
    solid: (x, y, z) => !hunt.removed.has(key(PLOT, x, y, z)),
  }

  const startPlace = (): Placing => ({ x: OFF.x, y: H - 0.5, z: OFF.z, yaw: START_YAW, pitch: START_PITCH })
  let miner: Miner = createMiner(startPlace())
  const STILL: WalkInput = { forward: 0, strafe: 0, jump: false }
  let steering: WalkInput = STILL

  /** The feet, drawn between the last two steps. */
  const feetNow = (): Vec3 => {
    const t = miner.acc / STEP
    return {
      x: miner.px + (miner.x - miner.px) * t,
      y: miner.py + (miner.y - miner.py) * t,
      z: miner.pz + (miner.z - miner.pz) * t,
    }
  }
  const middleNow = (): Vec3 => middleOf({ x: miner.x, y: miner.y, z: miner.z }, miner.ducked)

  /** A scoop under way: the face, the cube, how far in, and whether the cube has gone yet. */
  interface DigState {
    face: Face
    cell: number
    t: number
    applied: boolean
    reduced: boolean
    /** The face's middle, in the plot's cells. */
    at: Vec3
  }
  let digState: DigState | null = null
  let clods: Clod[] = []
  let spadeNow: SpadePose = REST
  let figureYaw = START_YAW
  let stride = 0
  const clodRandom = mulberry32(2151)

  /** The face's middle, in the plot's cells. */
  const faceMiddle = (face: Face): Vec3 => {
    const at = [face.x, face.y, face.z]
    at[face.axis] -= face.dir * 0.5
    return { x: at[0], y: at[1], z: at[2] }
  }

  function targetOf(face: Face | null): Target | null {
    if (!face) return null
    const cell = key(PLOT, face.x, face.y, face.z)
    const cache = hunt.cacheOf.get(cell)
    const isCache = cache !== undefined && hunt.found[cache]
    return {
      cell,
      kind: isCache ? 'cache' : 'rock',
      axis: face.axis,
      dir: face.dir,
      inReach: mode === 'yard' && canReach(space, middleNow(), face),
    }
  }

  /** The face the digger's look meets: from its eye, along its look. */
  const aimFace = (): Face | null => sightLine(space, eyeOf(miner), forwardOf(miner.yaw, miner.pitch))

  const markable = (t: Target | null): t is Target =>
    !!t && t.kind === 'rock' && t.inReach && isDiggable(groundOf(hunt), t.cell)

  /**
   * The first cube of the plot a line from the yard's camera meets, and the
   * face it goes in by: a walk through the grid, as `walk.ts`'s `sightLine`
   * is, from wherever the camera is. The lawn stops it.
   */
  function walkRay(from: Vec3, dir: Vec3): Face | null {
    const cell = [Math.round(from.x), Math.round(from.y), Math.round(from.z)]
    if (cameraSolid(cell[0], cell[1], cell[2])) return null
    const d = [dir.x, dir.y, dir.z]
    const p = [from.x + 0.5, from.y + 0.5, from.z + 0.5]
    const step = d.map((v) => (v > 0 ? 1 : v < 0 ? -1 : 0))
    const tDelta = d.map((v) => (v === 0 ? Infinity : 1 / Math.abs(v)))
    const tMax = d.map((v, i) => (v === 0 ? Infinity : (v > 0 ? cell[i] + 1 - p[i] : p[i] - cell[i]) / Math.abs(v)))
    for (let i = 0; i < 400; i++) {
      const axis = (tMax[0] <= tMax[1] && tMax[0] <= tMax[2] ? 0 : tMax[1] <= tMax[2] ? 1 : 2) as 0 | 1 | 2
      cell[axis] += step[axis]
      tMax[axis] += tDelta[axis]
      const onShed = shed.visible && cell[1] >= H && cell[1] < H + SHED.high && propAt(N, cell[0], cell[2]) === 'shed'
      if (!onShed && !cameraSolid(cell[0], cell[1], cell[2])) {
        if (cell[1] > H + 60 || Math.abs(cell[0]) > 200 || Math.abs(cell[2]) > 200) return null
        continue
      }
      if (cell[1] >= H) return null
      const inPlot = cell[0] >= 0 && cell[0] < N && cell[1] >= 0 && cell[1] < H && cell[2] >= 0 && cell[2] < N
      return inPlot ? { x: cell[0], y: cell[1], z: cell[2], axis, dir: step[axis] as 1 | -1 } : null
    }
    return null
  }

  const raycaster = new THREE.Raycaster()
  const point = new THREE.Vector2()

  /** The face under a point of the yard's picture. */
  function yardRay(nx: number, ny: number): Face | null {
    point.set(nx * 2 - 1, -(ny * 2 - 1))
    raycaster.setFromCamera(point, yardCamera)
    const d = raycaster.ray.direction
    return walkRay(toCells(yardCamera.position), { x: d.x, y: d.y, z: d.z })
  }

  /** The cube under a point of the survey's picture, through the renderer: the rock, and the found caches. */
  function surveyRay(nx: number, ny: number): Target | null {
    point.set(nx * 2 - 1, -(ny * 2 - 1))
    raycaster.setFromCamera(point, camera)
    const targets: THREE.Object3D[] = [rockMesh]
    drawn.forEach((d, i) => {
      if (hunt.found[i]) targets.push(d.proxy)
    })
    const hit = raycaster.intersectObjects(targets, false)[0]
    if (!hit) return null
    if (hit.object === rockMesh) {
      if (hit.instanceId === undefined) return null
      // `instanceId` is a slot, which only means a face through the index.
      const face = rockFaces.index.cellOf(hit.instanceId)
      if (face < 0) return null
      const side = sideOfFace(face)
      return { cell: cellOfFace(face), kind: 'rock', axis: axisOfSide(side), dir: signOfSide(side) > 0 ? -1 : 1, inReach: false }
    }
    const n = hit.face?.normal ?? new THREE.Vector3(0, 1, 0)
    const ax = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)]
    const axis = ax.indexOf(Math.max(...ax)) as Axis
    const dir: Dir = [n.x, n.y, n.z][axis] > 0 ? -1 : 1
    const cache = drawn.findIndex((d) => d.proxy === hit.object)
    return { cell: hunt.layout.caches[cache].cells[0], kind: 'cache', axis, dir, inReach: false }
  }

  // --- the yard's camera ---------------------------------------------------------

  const follow: [Spring, Spring, Spring] = [
    { value: 0, speed: 0 },
    { value: 0, speed: 0 },
    { value: 0, speed: 0 },
  ]
  const tilt: Spring = { value: START_PITCH, speed: 0 }
  let lastFollow: Vec3 = { x: 0, y: 0, z: 0 }
  let lastTilt = START_PITCH
  let boomNow = BOOM
  let fullBoom = false
  /** The camera has just been placed afresh, so nothing eases: a new round, the yard entered, the digger put. */
  let fresh = true
  /** How quickly the camera follows the digger, and turns down into a pit. */
  const FOLLOW_RATE = 16
  const TILT_RATE = 9
  /** How quickly the camera goes back out once soil no longer holds it in. Coming in is at once. */
  const OUT_RATE = 5
  /** The camera's own pitch, which in a pit is steeper than the digger's look. */
  let cameraPitch = START_PITCH

  const settle = (want: Vec3) => {
    follow[0].value = want.x
    follow[1].value = want.y
    follow[2].value = want.z
    for (const s of follow) s.speed = 0
  }

  function placeYardCamera(dt: number) {
    const feet = feetNow()
    const tall = miner.ducked ? DUCK_HEIGHT : STAND_HEIGHT
    const want = followPoint(cameraSolid, feet, tall, miner.yaw)
    if (fresh) {
      settle(want)
    } else {
      springTo(follow[0], lastFollow.x, want.x, FOLLOW_RATE, dt)
      springTo(follow[1], lastFollow.y, want.y, FOLLOW_RATE, dt)
      springTo(follow[2], lastFollow.z, want.z, FOLLOW_RATE, dt)
    }
    lastFollow = want
    let from: Vec3 = { x: follow[0].value, y: follow[1].value, z: follow[2].value }
    // The spring lags the digger, and a lagging point can be in a wall the
    // digger has just walked past. Then it is the digger's own.
    if (!clearAt(cameraSolid, from)) {
      from = want
      settle(want)
    }
    const own = Math.max(PITCH_LOW, Math.min(PITCH_HIGH, miner.pitch))
    const inPit = feet.y < H - 0.5 - 0.3
    const wanted = fullBoom ? own : pitchFor(cameraSolid, from, miner.yaw, miner.pitch, inPit)
    if (fresh || fullBoom) {
      tilt.value = wanted
      tilt.speed = 0
    } else {
      springTo(tilt, lastTilt, wanted, TILT_RATE, dt)
    }
    lastTilt = wanted
    cameraPitch = tilt.value
    const back = backOf(miner.yaw, cameraPitch)
    const room = fullBoom ? BOOM : clearLength(cameraSolid, from, back, BOOM)
    if (fresh || room < boomNow) boomNow = room
    else boomNow += (room - boomNow) * (1 - Math.exp(-dt * OUT_RATE))
    boomNow = Math.min(boomNow, room)
    fresh = false
    toWorld({ x: from.x + back.x * boomNow, y: from.y + back.y * boomNow, z: from.z + back.z * boomNow }, yardCamera.position)
    yardCamera.rotation.set(cameraPitch, miner.yaw, 0, 'YXZ')
    yardCamera.updateMatrixWorld()
    clearTheWay(toCells(yardCamera.position), { x: feet.x, y: feet.y + tall * 0.6, z: feet.z })
    markersDirty = true
  }

  /** Whether the yard's camera or a corner of its near plane is in a solid cell. */
  function cameraInSoil(): boolean {
    const points = [new THREE.Vector3(0, 0, 0)]
    const near = yardCamera.near
    const halfH = near * Math.tan((yardCamera.fov * Math.PI) / 360)
    const halfW = halfH * yardCamera.aspect
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) points.push(new THREE.Vector3(sx * halfW, sy * halfH, -near))
    return points.some((p) => {
      const c = toCells(p.applyMatrix4(yardCamera.matrixWorld))
      return cameraSolid(Math.round(c.x), Math.round(c.y), Math.round(c.z))
    })
  }

  // --- the dig (#215) ------------------------------------------------------------

  function throwClods(at: Vec3, colour: number) {
    const right = { x: Math.cos(figureYaw), z: -Math.sin(figureYaw) }
    const ahead = { x: -Math.sin(figureYaw), z: -Math.cos(figureYaw) }
    for (let i = 0; i < CLODS; i++) {
      const side = 0.9 + clodRandom() * 0.8
      const fwd = -0.2 + clodRandom() * 0.6
      clods.push({
        x: at.x + (clodRandom() - 0.5) * 0.3,
        y: at.y + 0.1,
        z: at.z + (clodRandom() - 0.5) * 0.3,
        vx: right.x * side + ahead.x * fwd + (clodRandom() - 0.5) * 0.5,
        vy: 2.6 + clodRandom() * 0.9,
        vz: right.z * side + ahead.z * fwd + (clodRandom() - 0.5) * 0.5,
        age: 0,
        landed: false,
        size: 0.07 + clodRandom() * 0.05,
        colour,
      })
    }
    const room = clodMesh.instanceMatrix.count
    if (clods.length > room) clods = clods.slice(clods.length - room)
  }

  const clodAt = new THREE.Vector3()
  const clodColour = new THREE.Color()
  const clodScale = new THREE.Vector3()

  function moveClods(dt: number) {
    for (const c of clods) {
      c.age += dt
      if (c.landed) continue
      c.vy -= CLOD_GRAVITY * dt
      const nx = c.x + c.vx * dt
      const ny = c.y + c.vy * dt
      const nz = c.z + c.vz * dt
      // Stopped by the first solid cell its middle comes to: on top of it,
      // when it comes down onto one.
      if (cameraSolid(Math.round(nx), Math.round(ny - c.size), Math.round(nz))) {
        c.landed = true
        if (c.vy < 0 && !cameraSolid(Math.round(nx), Math.round(c.y), Math.round(nz))) {
          c.x = nx
          c.z = nz
          c.y = Math.round(ny - c.size) + 0.5 + c.size * 0.6
        }
        continue
      }
      c.x = nx
      c.y = ny
      c.z = nz
    }
    clods = clods.filter((c) => c.age < CLOD_LIFE)
    clods.forEach((c, i) => {
      const fade = Math.min(1, (CLOD_LIFE - c.age) / CLOD_FADE)
      scratch.makeRotationY(c.size * 40).setPosition(toWorld(c, clodAt))
      scratch.scale(clodScale.setScalar(c.size * fade * CUBE))
      clodMesh.setMatrixAt(i, scratch)
      clodMesh.setColorAt(i, clodColour.setHex(c.colour))
    })
    clodMesh.count = clods.length
    clodMesh.instanceMatrix.needsUpdate = true
    if (clodMesh.instanceColor) clodMesh.instanceColor.needsUpdate = true
  }

  /** The cube goes: the rules' scoop, and what it changes on screen. */
  function applyScoop(d: DigState) {
    d.applied = true
    // The clods are the ground they come from: soil by its depth, or stone.
    const colour = hunt.layout.rock[d.cell] === GRANITE ? ROCK[GRANITE] : soilAt(H - 0.5 - unkey(PLOT, d.cell).y)
    const foundBefore = hunt.found.filter(Boolean).length
    const result = scoop(hunt, d.cell)
    if (!result) return
    // Before the faces are drawn: the ones the scoop uncovers look into it.
    if (result.reading) holeBands.set(result.reading.at, bandOf(result.reading.value))
    if (result.cracked) {
      retint(d.cell)
      playCrackGranite()
    } else {
      // A scoop touches a few slots however big the plot is: that is the point of the swap.
      for (const slot of rockFaces.drill([d.cell])) writeSlot(slot, rockFaces.index.cellOf(slot))
      flagRock()
      if (!d.reduced) throwClods(unkey(PLOT, d.cell), colour)
      playDigSoil()
    }
    const foundAfter = hunt.found.filter(Boolean).length
    if (foundAfter > foundBefore) {
      playCacheFound(foundAfter === hunt.found.length)
    } else if (result.reading) {
      playReading(bandOf(result.reading.value))
    }
    if (result.reading) addMarker(result.reading, d.face.axis, d.face.dir)
    if (isOver(hunt)) {
      phase = 'over'
      // The end card frames the plot from outside, with the caches missed
      // glowing where they were (#204).
      leaveYard()
      playRoundOver(hunt.found.every(Boolean))
    }
    showCaches()
    notify()
  }

  function advanceDig(dt: number) {
    if (!digState) return
    digState.t += dt
    if (!digState.applied && digState.t >= (digState.reduced ? DIP_LIFT : DIG_LIFT)) applyScoop(digState)
    if (digState.t >= (digState.reduced ? DIP_TIME : DIG_TIME)) {
      digState = null
      notify()
    }
  }

  /** How hard the digger is eased into a hole it stands over, as a share of a walk. */
  const SETTLE_PUSH = 0.6

  /**
   * A body 0.6 across stands on the rim of a hole one cube wide until it is
   * within 0.2 of the hole's middle, so stepping into one's own scoop asked
   * for aim a stick does not have. A digger left standing with its middle
   * over a hole is walked toward the hole's middle, through `walk.ts` like
   * any step, and drops in. Not while the player steers, so a hole can be
   * stepped across.
   */
  function settleInput(): WalkInput {
    if (!miner.grounded || miner.climbing) return STILL
    const cx = Math.round(miner.x)
    const cz = Math.round(miner.z)
    if (cameraSolid(cx, Math.round(miner.y - 0.5), cz)) return STILL
    const dx = cx - miner.x
    const dz = cz - miner.z
    const off = Math.hypot(dx, dz)
    if (off < 0.02) return STILL
    const push = Math.min(SETTLE_PUSH, off * 4) / off
    const s = Math.sin(miner.yaw)
    const c = Math.cos(miner.yaw)
    return { forward: (-dx * s - dz * c) * push, strafe: (dx * c - dz * s) * push, jump: false }
  }

  const steered = (input: WalkInput) => input.jump || Math.abs(input.forward) + Math.abs(input.strafe) > 0.05

  /** The shortest turn from one angle to another. */
  const turnBetween = (from: number, to: number) => {
    let d = (to - from) % (2 * Math.PI)
    if (d > Math.PI) d -= 2 * Math.PI
    if (d < -Math.PI) d += 2 * Math.PI
    return d
  }

  /** How far the figure is into a squat, and into a jump, 0 to 1. */
  let squat = 0
  let aloft = 0

  /** Puts the figure where the digger is, facing where it looks or what it digs, and poses it. */
  function poseFigure(dt: number) {
    const feet = feetNow()
    toWorld(feet, figure.position)
    let facing = miner.yaw
    if (digState) {
      const to = digState.at
      facing = Math.hypot(to.x - feet.x, to.z - feet.z) > 0.3 ? aimFrom(feet, to, figureYaw).yaw : figureYaw
    }
    const turn = turnBetween(figureYaw, facing)
    const most = 14 * dt
    figureYaw += Math.abs(turn) <= most || dt === 0 ? turn : Math.sign(turn) * most
    figure.rotation.set(0, figureYaw, 0)
    // Down at once, or the hat would be in the ceiling; up over a moment.
    squat = miner.ducked ? 1 : dt === 0 ? 0 : Math.max(0, squat - dt / 0.12)
    const off = !miner.grounded && !miner.climbing ? 1 : 0
    aloft = dt === 0 ? off : aloft + Math.max(-dt / 0.1, Math.min(dt / 0.1, off - aloft))
    // A squat is still taller than a crawlway, and is drawn that much shorter.
    const tall = 1 + (DUCK_HEIGHT / SQUAT_HEIGHT - 1) * squat
    figure.scale.set(CUBE, CUBE * tall, CUBE)
    const speed = Math.hypot(miner.vx, miner.vz)
    stride += speed * dt * 3.4
    if (digState) {
      // The face's middle in the figure's own frame: feet at the origin, facing −z.
      const dx = digState.at.x - feet.x
      const dy = digState.at.y - feet.y
      const dz = digState.at.z - feet.z
      const c = Math.cos(figureYaw)
      const s = Math.sin(figureYaw)
      spadeNow = digPose({ x: dx * c - dz * s, y: dy / tall, z: dx * s + dz * c }, digState.t, digState.reduced)
    } else {
      spadeNow = REST
    }
    applyStance(figure, {
      stride,
      step: Math.min(1, speed / 3),
      aloft,
      squat,
      spade: spadeNow,
    })
  }

  const outward = new THREE.Vector3()
  const facing = new THREE.Vector3(0, 0, 1)

  /** The soft patch on the face the digger's look marks: soil in reach. Nothing while a scoop is under way. */
  function showPatch() {
    const t = mode === 'yard' && phase === 'hunting' && !digState ? targetOf(aimFace()) : null
    if (!markable(t)) {
      patch.visible = false
      return
    }
    const { x, y, z } = unkey(PLOT, t.cell)
    const at = [x, y, z]
    at[t.axis] -= t.dir * 0.5
    toWorld({ x: at[0], y: at[1], z: at[2] }, patch.position)
    outward.set(0, 0, 0).setComponent(t.axis, -t.dir)
    patch.quaternion.setFromUnitVectors(facing, outward)
    patch.visible = true
  }

  // --- views ---------------------------------------------------------------------

  /** The lowest the survey opens at, so the pits are looked into however deep in one the digger was. */
  const OPENS_AT = 0.45

  /** Turns the orbit to look at the plot from where the yard's camera was, and from over the lawn. */
  function surveyFrom(p: THREE.Vector3) {
    const dy = p.y - FRAME_Y
    if (Math.hypot(p.x, dy, p.z) < 0.5) return
    yaw = Math.atan2(p.x, p.z)
    pitch = Math.max(OPENS_AT, Math.min(MAX_PITCH, Math.atan2(dy, Math.hypot(p.x, p.z))))
    placeCamera()
  }

  function leaveYard() {
    if (mode !== 'yard') return
    surveyFrom(yardCamera.position)
    mode = 'survey'
    steering = STILL
    showYard()
    rebuildRock()
    markersDirty = true
  }

  function enterYard() {
    if (mode === 'yard') return
    mode = 'yard'
    fresh = true
    showYard()
    rebuildRock()
    markersDirty = true
  }

  function load() {
    const { layout } = generateLayout(seed, PLOT)
    hunt = createHunt(layout)
    phase = 'hunting'
    miner = createMiner(startPlace())
    figureYaw = START_YAW
    steering = STILL
    digState = null
    clods = []
    mode = 'yard'
    fresh = true
    showYard()
    rebuildRock()
    buildCaches()
    clearMarkers()
    notify()
  }

  const game: VoxelGame = {
    stage,
    phase: () => phase,
    charges: () => hunt.charges,
    digs: () => SCOOPS - hunt.charges,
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
    setHoleTint(on) {
      holeTint = on
      rockFaces.index.live().forEach((face, slot) => writeSlot(slot, face))
      flagRock()
    },
    setClearance(clear) {
      if (clear.right === clearance.right && clear.bottom === clearance.bottom) return
      clearance = { right: clear.right, bottom: clear.bottom }
      framedFor = 0
      placeCamera()
    },
    mode: () => mode,
    setMode(next) {
      if (next === mode) return
      if (next === 'survey') leaveYard()
      else if (phase === 'hunting') enterYard()
      else return
      notify()
    },
    digger: () => ({
      x: miner.x,
      y: miner.y,
      z: miner.z,
      yaw: miner.yaw,
      pitch: miner.pitch,
      ducked: miner.ducked,
      grounded: miner.grounded,
      climbing: miner.climbing,
    }),
    setDigger(at) {
      miner = createMiner({ ...at, pitch: Math.max(LOOK_LOW, Math.min(LOOK_HIGH, at.pitch ?? miner.pitch)) })
      figureYaw = miner.yaw
      digState = null
      steering = STILL
      if (phase === 'hunting') enterYard()
      fresh = true
      notify()
    },
    look(dYaw, dPitch) {
      if (mode !== 'yard' || (!dYaw && !dPitch)) return
      lookMiner(miner, dYaw, 0)
      miner.pitch = Math.max(LOOK_LOW, Math.min(LOOK_HIGH, miner.pitch + dPitch))
    },
    steer(input) {
      steering = { forward: input.forward, strafe: input.strafe, jump: input.jump }
    },
    aim: () => (mode === 'yard' ? targetOf(aimFace()) : null),
    probe(nx, ny) {
      return mode === 'survey' ? surveyRay(nx, ny) : targetOf(yardRay(nx, ny))
    },
    dig(nx, ny) {
      if (phase !== 'hunting' || mode !== 'yard' || digState) return null
      const face = nx === undefined || ny === undefined ? aimFace() : yardRay(nx, ny)
      const target = targetOf(face)
      if (!face || !markable(target)) return null
      digState = { face, cell: target.cell, t: 0, applied: false, reduced: prefersReducedMotion(), at: faceMiddle(face) }
      notify()
      return { cell: target.cell }
    },
    digging: () => digState !== null,
    finishDig() {
      if (!digState) return
      const d = digState
      if (!d.applied) applyScoop(d)
      digState = null
      notify()
    },
    camera: () => ({ ...toCells(yardCamera.position), yaw: miner.yaw, pitch: cameraPitch, boom: boomNow, inSoil: cameraInSoil(), opacity: figureOpacity }),
    setFullBoom(on) {
      fullBoom = on
      fresh = true
    },
    motionSample: () => ({ clods: clods.length, swing: swingOf(spadeNow), digs: hunt.dug.length + hunt.cracked.size }),
    world: () => ({
      size: N,
      height: H,
      yard: YARD,
      halfWidth: HALF_WIDTH,
      standHeight: STAND_HEIGHT,
      duckHeight: DUCK_HEIGHT,
      reach: REACH,
      boom: BOOM,
      margin: MARGIN,
    }),
    setCutaway(on) {
      cutOn = on
      if (mode !== 'survey') return
      showYard()
      rebuildRock()
      markersDirty = true
    },
    readingsSeen: () => ({ seen: markers.filter(seenInSurvey).length, of: markers.length }),
    setFraming(withYard) {
      FRAMED = withYard ? FRAMED_YARD : FRAMED_PLOT
      framedFor = 0
      placeCamera()
    },
    dugCells: () => hunt.dug,
    rockFaces: () => rockFaces.index.count(),
    setWholeCubes(on) {
      wholeCubes = on
      rebuildRock()
    },
    orbit(dYaw, dPitch) {
      yaw += dYaw
      // Clamped short of the poles, where `lookAt` has no way to choose a roll.
      pitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, pitch + dPitch))
      placeCamera()
    },
    zoom(factor) {
      zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom * factor))
      placeCamera()
    },
    pointOf(cell, axis, dir) {
      centreOf(cell, where)
      where.setComponent(axis, where.getComponent(axis) - (dir * CUBE) / 2)
      where.project(viewing())
      return { nx: (where.x + 1) / 2, ny: (1 - where.y) / 2 }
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
    // The newest pin goes when its time is up, whether or not anything moved.
    const newest = markers.at(-1)
    if (newest && clock - newest.born <= PIN_SHOWN && clock + dt - newest.born > PIN_SHOWN) markersDirty = true
    clock += dt
    // The digger walks in the yard, and in the survey it stands, or lands, or
    // falls if the soil under it was dug away. It stands still to dig.
    const playing = mode === 'yard' && phase === 'hunting' && !digState
    walk(miner, !playing ? STILL : steered(steering) ? steering : settleInput(), dt, space)
    advanceDig(dt)
    moveClods(dt)
    poseFigure(dt)
    if (mode === 'yard') {
      placeYardCamera(dt)
      showPatch()
      fadeFigure(boomNow)
    } else {
      fadeFigure(BOOM)
      patch.visible = false
      // The stage sets the camera's aspect when the canvas is measured or
      // resized; the framing depends on it, so it follows.
      if (camera.aspect !== framedFor) placeCamera()
    }
    stage.render(scene, viewing())
    if (markersDirty) placeMarkers()
    requestAnimationFrame(frame)
  }

  load()
  requestAnimationFrame(frame)
  return game
}
