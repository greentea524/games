// Minigolf's renderer and loop (#113), on the standalone stage (#118).
//
// The camera is fixed per hole and frames the whole thing. #113 is explicit
// that it should be: a camera the player also has to control doubles the input
// surface for no gain, and this game already asks them to judge a slope and a
// power in one gesture.
import * as THREE from 'three'
import {
  BALL_RADIUS,
  CUP_DEPTH,
  CUP_RADIUS,
  MAX_PUTT_SPEED,
  createSim,
  type Sim,
} from './physics'
import { COURSES, courseById, type Course, type CourseId, type Hole } from './holes'
import { groundOf } from './physics'
import { createGrassMaterials, createGreenGeometry, createHoledTop, createRailMaterial, withoutTop } from './grass'
import { createScenery } from './scenery'
import { CUP, TERRAINS, type Terrain } from './terrain'
import { createConfetti } from './confetti'
import { createClippings, type ClippingsState } from './clippings'
import { createPuffs } from './puffs'
import { playCard, playCupDrop, playOutOfBounds, playPutt, playRimHit, playWallBounce } from './audio'
import { prefersReducedMotion } from '../shared/motion'
import { createStage3D, lambertIntensity, type Stage3D } from '../shared/stage3d'

/**
 * The colours every course shares. The rest — the ball, rails, flag, aim and
 * sky — are the course's own, in `terrain.ts` (#197).
 */
const COLOURS = {
  cup: CUP,
  /** The cup's inside, below its white liner. */
  cupWall: 0x2c332e,
  cupLiner: 0xf1f1e8,
  /** The flagstick: the Parkland's rail colour, which it always was. */
  pole: 0xc9d6cd,
}

/** How far above the cup the flag reaches, for drawing and for framing. */
const FLAG_TOP = 1.6
/** The white band round the top of the cup. */
const LINER_DEPTH = 0.05
/** How near a rolling ball comes before the flag is lifted out, and how fast it goes. */
const FLAG_ATTEND = 1.6
const FLAG_LIFT_TIME = 0.3
const FLAG_RAISE = 0.8

/** Aim shaft length at full power, in world units. */
const AIM_LENGTH = 3.2
/** Below this a release is a cancel, not a stroke. */
export const MIN_POWER = 0.06
/**
 * How long the direction preview is, in world units (#184): about a third of
 * a full-power shaft, so it says where without looking like a stroke.
 */
export const PREVIEW_LENGTH = 1.1

export type Phase = 'aiming' | 'rolling' | 'holed' | 'card'
export type ViewMode = 'follow' | 'overview'

export interface MinigolfGame {
  stage: Stage3D
  hole(): number
  /** The course being played (#197), and the holes it has. */
  course(): Course
  /** Start a round on another course, from its first hole. */
  selectCourse(id: CourseId): void
  /** The falling snow, for checks: none on a course without it. */
  snow(): { flakes: number; first: { x: number; y: number; z: number } | null }
  /** The grass clippings a rolling ball kicks up on turf, for checks. */
  clippings(): ClippingsState
  /**
   * Draws the frame as it stands with the clippings shown or hidden and
   * reads it back, for checks: what the clippings put on the screen.
   */
  readWithClippings(shown: boolean): { data: Uint8Array; width: number; height: number }
  holeName(): string
  par(): number
  strokes(): number
  /** Strokes taken on each hole so far. */
  card(): number[]
  phase(): Phase
  viewMode(): ViewMode
  toggleView(): void
  /** Camera's horizontal forward and right unit vectors, for screen-aligned aiming. */
  cameraBasis(): { forwardX: number; forwardZ: number; rightX: number; rightZ: number }
  /** True when a stroke may be taken — the ball has genuinely stopped. */
  canPutt(): boolean
  ball(): { x: number; y: number; z: number }
  ballSpeed(): number
  /**
   * Current aim, as a unit vector in the board plane, and 0..1 power, and
   * whether the direction alone is being shown before any power.
   */
  aim(): { x: number; z: number; power: number; preview: boolean }
  /** Set the aim while dragging. `x`/`z` need not be normalised. */
  setAim(x: number, z: number, power: number): void
  /**
   * Turn the aim without any power, and show its direction (#184). The
   * keyboard's path: the arrow keys turn the aim before Space charges it,
   * and a shaft that appears only once there is power was an aim nobody
   * could see. Releasing Space early still cancels, and the direction stays.
   */
  previewAim(x: number, z: number): void
  /** What the aim indicator is drawing this frame, for checks. */
  aimShown(): { visible: boolean; length: number; colour: number }
  /**
   * The cup as the player sees it: how far the ball's centre is below the rim
   * (negative above it), whether the ball is drawn, and how far the flag is
   * lifted out, 0 standing to 1 gone.
   */
  cupView(): { ballDepth: number; ballDrawn: boolean; flagLift: number }
  /** Strike with the current aim. Ignored below `MIN_POWER` or while rolling. */
  strike(): boolean
  /** Abandon the current aim without striking. */
  cancelAim(): void
  nextHole(): void
  restartCourse(): void
  goTo(index: number): void
  onChange(fn: () => void): void
  dispose(): void
}

export function createGame(parent: HTMLElement): MinigolfGame {
  // Set once the first hole is loaded, so the resize callback below — which a
  // ResizeObserver fires as soon as the canvas is measured — cannot try to
  // frame a hole that does not exist yet.
  let ready = false
  const stage = createStage3D({
    parent,
    label: 'A minigolf hole, with the ball, the cup and its flag.',
    background: TERRAINS.parkland.horizon,
    // The framing is computed against the viewport's aspect ratio, so it has
    // to be recomputed when that changes. Without this, rotating a phone
    // reframes the canvas and crops the hole.
    onResize: () => {
      if (ready) {
        computeOverviewFrame()
        if (viewMode === 'overview') {
          camPos.copy(overviewPos)
          camLook.copy(overviewLook)
          applyCamera()
        }
      }
    },
    drawOnChange: true,
  })
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(TERRAINS.parkland.horizon)

  stage.renderer.shadowMap.enabled = true
  stage.renderer.shadowMap.type = THREE.PCFSoftShadowMap

  const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 300)
  stage.track(camera)

  scene.add(new THREE.AmbientLight(0xffffff, lambertIntensity(0.5)))
  const key = new THREE.DirectionalLight(0xfffdf6, lambertIntensity(0.85))
  key.position.set(5, 14, 6)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.bias = -0.0004
  key.shadow.normalBias = 0.02
  scene.add(key)
  scene.add(key.target)
  const fill = new THREE.DirectionalLight(0xbfe3ff, lambertIntensity(0.3))
  fill.position.set(-8, 5, -7)
  scene.add(fill)

  const scenery = createScenery(scene)
  const confetti = createConfetti(scene)
  const clippings = createClippings(scene)
  const puffs = createPuffs(scene)

  const course = new THREE.Group()
  scene.add(course)

  const grass = createGrassMaterials(stage.renderer)
  // Each course's rails, made the first time it is played and kept.
  const rails = new Map<Terrain, THREE.Material>()
  const railMaterial = (t: Terrain) => {
    let m = rails.get(t)
    if (!m) {
      m = createRailMaterial(t.railKind, t.rail, stage.renderer)
      rails.set(t, m)
    }
    return m
  }

  const ballMaterial = new THREE.MeshLambertMaterial({ color: TERRAINS.parkland.ball })
  const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS, 24, 16), ballMaterial)
  ballMesh.castShadow = true
  scene.add(ballMesh)

  // The aim indicator is a stretched box + tapered arrowhead + segmented power
  // dots + bank-shot reflection preview rather than a 1px `Line`. Every mesh
  // is created upfront before the first render so `stage3d` precompiles all
  // shaders before draw 0.
  const aimMaterial = new THREE.MeshBasicMaterial({ color: TERRAINS.parkland.aim })
  const aimMesh = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.022, 1), aimMaterial)
  aimMesh.visible = false
  scene.add(aimMesh)

  const headGeo = new THREE.ConeGeometry(0.115, 0.24, 4)
  headGeo.rotateX(Math.PI / 2)
  const aimHead = new THREE.Mesh(headGeo, aimMaterial)
  aimHead.scale.set(1, 0.22, 1)
  aimHead.visible = false
  scene.add(aimHead)

  const bounceMaterial = new THREE.MeshBasicMaterial({
    color: TERRAINS.parkland.aim,
    transparent: true,
    opacity: 0.78,
  })
  const bounceMesh = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.02, 1), bounceMaterial)
  bounceMesh.visible = false
  scene.add(bounceMesh)

  const bounceHead = new THREE.Mesh(headGeo, bounceMaterial)
  bounceHead.scale.set(0.85, 0.2, 0.85)
  bounceHead.visible = false
  scene.add(bounceHead)

  // Four subtle power-scale ticks at 25%, 50%, 75%, 100% along the aim line.
  const dotGeo = new THREE.CircleGeometry(0.062, 14)
  dotGeo.rotateX(-Math.PI / 2)
  const dotLitMat = new THREE.MeshBasicMaterial({ color: TERRAINS.parkland.aim })
  const dotDimMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  })
  const aimDots = Array.from({ length: 4 }, (_, i) => {
    const m = new THREE.Mesh(dotGeo, i === 3 ? dotDimMat : dotLitMat)
    m.visible = false
    scene.add(m)
    return m
  })

  // Subtle pulsing ring around the ball on Hole 1 before stroke 1 so the
  // slingshot pull affordance reads immediately without reading paragraphs.
  const teeRingMat = new THREE.MeshBasicMaterial({
    color: TERRAINS.parkland.aim,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  })
  const teeRingGeo = new THREE.RingGeometry(0.24, 0.31, 32)
  teeRingGeo.rotateX(-Math.PI / 2)
  const teeRing = new THREE.Mesh(teeRingGeo, teeRingMat)
  teeRing.visible = false
  scene.add(teeRing)
  let teePulse = 0

  /**
   * Intersects a horizontal aim ray against upright wall boxes (expanded by
   * `BALL_RADIUS` so the bend lands where the ball's centre actually hits).
   */
  function raycastWalls(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dz: number,
    maxDist: number,
  ): { t: number; nx: number; nz: number } | null {
    let bestT = maxDist
    let hitNx = 0
    let hitNz = 0
    let found = false
    for (const b of hole.boxes) {
      if (b.surface !== 'wall') continue
      if (oy + BALL_RADIUS < b.y - b.h / 2 || oy - BALL_RADIUS > b.y + b.h / 2) continue
      const minX = b.x - b.w / 2 - BALL_RADIUS
      const maxX = b.x + b.w / 2 + BALL_RADIUS
      const minZ = b.z - b.d / 2 - BALL_RADIUS
      const maxZ = b.z + b.d / 2 + BALL_RADIUS

      let txMin = -Infinity
      let txMax = Infinity
      if (Math.abs(dx) > 1e-6) {
        const a = (minX - ox) / dx
        const c = (maxX - ox) / dx
        txMin = Math.min(a, c)
        txMax = Math.max(a, c)
      } else if (ox < minX || ox > maxX) {
        continue
      }

      let tzMin = -Infinity
      let tzMax = Infinity
      if (Math.abs(dz) > 1e-6) {
        const a = (minZ - oz) / dz
        const c = (maxZ - oz) / dz
        tzMin = Math.min(a, c)
        tzMax = Math.max(a, c)
      } else if (oz < minZ || oz > maxZ) {
        continue
      }

      const tEnter = Math.max(txMin, tzMin)
      const tExit = Math.min(txMax, tzMax)
      if (tExit >= tEnter && tEnter > 0.04 && tEnter < bestT) {
        bestT = tEnter
        if (txMin > tzMin) {
          hitNx = dx > 0 ? -1 : 1
          hitNz = 0
        } else {
          hitNx = 0
          hitNz = dz > 0 ? -1 : 1
        }
        found = true
      }
    }
    return found ? { t: bestT, nx: hitNx, nz: hitNz } : null
  }

  let sim: Sim
  let hole: Hole
  let current: Course = COURSES[0]
  let terrain: Terrain = TERRAINS[current.id]
  let holeIndex = 0
  let phase: Phase = 'aiming'
  let viewMode: ViewMode = 'follow'
  let strokes = 0
  const scores: number[] = []
  let aimX = 0
  let aimZ = -1
  let aimPower = 0
  let aimPreview = false
  let holedFor = 0
  let lastWallSoundAt = -Infinity
  let lastRimSoundAt = -Infinity
  const listeners: (() => void)[] = []
  const notify = () => listeners.forEach((fn) => fn())

  // Dynamic 3D camera state: smoothed position, look-at target, and yaw angle
  // behind the ball. Overview targets are cached on hole load / resize.
  let camYaw = Math.PI
  const camPos = new THREE.Vector3()
  const camLook = new THREE.Vector3()
  const desiredPos = new THREE.Vector3()
  const desiredLook = new THREE.Vector3()
  const overviewPos = new THREE.Vector3()
  const overviewLook = new THREE.Vector3()
  const camForward = new THREE.Vector3()

  let built: THREE.Mesh[] = []
  /** The flagstick and flag, which lift out of the cup as the ball comes. */
  let flagParts: THREE.Mesh[] = []
  /** How far they are lifted, 0 to 1. */
  let flagLift = 0

  function buildHole() {
    for (const mesh of built) {
      course.remove(mesh)
      mesh.geometry.dispose()
    }
    built = []
    const grassFor = grass.forCourse(terrain)
    const wallMaterial = railMaterial(terrain)
    // Painted rails keep the plain box they always had; a textured rail
    // takes the green's world-scaled UVs so its grain is not stretched.
    const textured = terrain.railKind !== 'painted'

    for (const box of hole.boxes) {
      const isGreen = box.surface === 'green'
      // The green the cup is cut into: its top is drawn with a hole in it,
      // so the ball can be seen going down.
      const cutHere = isGreen && holdsCup(box)
      const geometry = isGreen
        ? cutHere ? withoutTop(createGreenGeometry(box)) : createGreenGeometry(box)
        : textured ? createGreenGeometry(box) : new THREE.BoxGeometry(box.w, box.h, box.d)
      if (cutHere) {
        const top = new THREE.Mesh(createHoledTop(box, hole.cup.x, hole.cup.z, CUP_RADIUS), grassFor.flat[2])
        top.position.set(box.x, box.y, box.z)
        top.castShadow = true
        top.receiveShadow = true
        course.add(top)
        built.push(top)
      }
      // Slopes get the second green, so a ramp reads as a ramp before the ball
      // has been anywhere near it. This used to alternate on the box's index,
      // which happened to tone `Rise`'s ramp correctly and only because the
      // ramp happened to be authored second — inserting a box ahead of it
      // would have silently swapped the two greens over.
      const sloped = Boolean(box.tiltX || box.tiltZ)
      // A green of ice, snow or sand takes its own top (#197). Those are
      // flat by rule (`course_test.ts`), so a ramp is always turf.
      const ground = groundOf(box)
      const material = !isGreen
        ? wallMaterial
        : sloped
          ? grassFor.slope
          : ground !== 'turf'
            ? (grassFor.grounds[ground] ?? grassFor.flat)
            : grassFor.flat
      const mesh = new THREE.Mesh(geometry, material)
      mesh.position.set(box.x, box.y, box.z)
      if (box.tiltX || box.tiltZ) mesh.rotation.set(box.tiltX ?? 0, 0, box.tiltZ ?? 0)
      mesh.castShadow = true
      mesh.receiveShadow = true
      course.add(mesh)
      built.push(mesh)
    }

    // Fit the directional shadow frustum around the current hole and nearby
    // perimeter trees so shadows on the turf and meadow stay crisp.
    const bounds = new THREE.Box3()
    for (const c of holeCorners()) bounds.expandByPoint(c)
    const center = bounds.getCenter(new THREE.Vector3())
    const size = bounds.getSize(new THREE.Vector3())
    const halfSpan = Math.max(size.x, size.z) * 0.75 + 7
    key.target.position.copy(center)
    key.position.set(center.x + 7, center.y + 18, center.z + 8)
    key.shadow.camera.left = -halfSpan
    key.shadow.camera.right = halfSpan
    key.shadow.camera.top = halfSpan
    key.shadow.camera.bottom = -halfSpan
    key.shadow.camera.near = 2
    key.shadow.camera.far = 55
    key.shadow.camera.updateProjectionMatrix()

    // A trimmed turf collar sits around the dark cup disc so the hole reads as
    // cut into the grass rather than pasted on top of it.
    const cupCollar = new THREE.Mesh(
      new THREE.RingGeometry(0.29, 0.37, 24),
      grassFor.cupCollar,
    )
    cupCollar.rotation.x = -Math.PI / 2
    cupCollar.position.set(hole.cup.x, hole.cup.y + 0.008, hole.cup.z)
    cupCollar.receiveShadow = true
    course.add(cupCollar)
    built.push(cupCollar)

    // The cup: a white liner round the top, a dark wall under it and a
    // floor, inside the green's slab. The ball drops into it (physics.ts).
    const liner = new THREE.Mesh(
      new THREE.CylinderGeometry(CUP_RADIUS, CUP_RADIUS, LINER_DEPTH, 40, 1, true),
      new THREE.MeshLambertMaterial({ color: COLOURS.cupLiner, side: THREE.BackSide }),
    )
    liner.position.set(hole.cup.x, hole.cup.y - LINER_DEPTH / 2, hole.cup.z)
    liner.receiveShadow = true
    course.add(liner)
    built.push(liner)
    const wallDepth = CUP_DEPTH - LINER_DEPTH
    const cupWall = new THREE.Mesh(
      new THREE.CylinderGeometry(CUP_RADIUS, CUP_RADIUS, wallDepth, 40, 1, true),
      new THREE.MeshLambertMaterial({ color: COLOURS.cupWall, side: THREE.BackSide }),
    )
    cupWall.position.set(hole.cup.x, hole.cup.y - LINER_DEPTH - wallDepth / 2, hole.cup.z)
    cupWall.receiveShadow = true
    course.add(cupWall)
    built.push(cupWall)
    const cupFloor = new THREE.Mesh(
      new THREE.CircleGeometry(CUP_RADIUS, 40),
      new THREE.MeshLambertMaterial({ color: COLOURS.cup }),
    )
    cupFloor.rotation.x = -Math.PI / 2
    cupFloor.position.set(hole.cup.x, hole.cup.y - CUP_DEPTH + 0.002, hole.cup.z)
    cupFloor.receiveShadow = true
    course.add(cupFloor)
    built.push(cupFloor)

    // The flagstick stands on the cup's floor. The cup is too narrow for a
    // ball beside it, so it is lifted out as the ball comes near (`liftFlag`).
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, 1.6 + CUP_DEPTH, 8),
      new THREE.MeshLambertMaterial({ color: COLOURS.pole, transparent: true }),
    )
    pole.position.set(hole.cup.x, hole.cup.y + (1.6 - CUP_DEPTH) / 2, hole.cup.z)
    pole.castShadow = true
    course.add(pole)
    built.push(pole)
    flagParts = [pole]

    const flag = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.32, 0.02),
      new THREE.MeshLambertMaterial({ color: terrain.flag, transparent: true }),
    )
    flag.position.set(hole.cup.x + 0.27, hole.cup.y + 1.4, hole.cup.z)
    flag.castShadow = true
    course.add(flag)
    built.push(flag)
    flagParts.push(flag)
    for (const part of flagParts) part.userData.restY = part.position.y
    flagLift = 0
  }

  /** Whether a flat green, at the cup's height, has the cup in it. */
  function holdsCup(box: Hole['boxes'][number]) {
    return (
      !box.tiltX &&
      !box.tiltZ &&
      Math.abs(hole.cup.x - box.x) <= box.w / 2 - CUP_RADIUS &&
      Math.abs(hole.cup.z - box.z) <= box.d / 2 - CUP_RADIUS &&
      Math.abs(hole.cup.y - (box.y + box.h / 2)) < 1e-6
    )
  }

  /**
   * Lifts the flagstick out of the cup while a rolling ball is near it, and
   * puts it back once the ball has stopped elsewhere, as someone attending
   * the flag would. It rises and fades.
   */
  function liftFlag(dt: number) {
    const near = (phase === 'rolling' && sim.cupDistance() < FLAG_ATTEND) || phase === 'holed' || phase === 'card'
    const step = dt / FLAG_LIFT_TIME
    flagLift = Math.max(0, Math.min(1, flagLift + (near ? step : -step)))
    const eased = flagLift * flagLift * (3 - 2 * flagLift)
    for (const part of flagParts) {
      part.position.y = part.userData.restY + eased * FLAG_RAISE
      const material = part.material as THREE.MeshLambertMaterial
      material.opacity = 1 - eased
      part.visible = eased < 0.999
    }
  }

  /**
   * The direction the camera sits in from the hole, and how much of the frame
   * the hole is allowed to fill.
   *
   * The lens is wide and the angle is low because these holes are long and
   * narrow: framing the depth from far enough back to see all of it leaves the
   * width a ribbon, so the camera comes in and drops instead, letting the far
   * end foreshorten rather than shrinking the near end.
   */
  const VIEW_DIR = new THREE.Vector3(0, 0.7, 0.82).normalize()
  const FILL = 0.86

  const corner = new THREE.Vector3()

  /** Every corner of every box, in world space — what the frame has to hold. */
  function holeCorners(): THREE.Vector3[] {
    const out: THREE.Vector3[] = []
    for (const b of hole.boxes) {
      const q = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(b.tiltX ?? 0, 0, b.tiltZ ?? 0),
      )
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          for (const sz of [-1, 1]) {
            out.push(
              corner
                .set((sx * b.w) / 2, (sy * b.h) / 2, (sz * b.d) / 2)
                .applyQuaternion(q)
                .add(new THREE.Vector3(b.x, b.y, b.z))
                .clone(),
            )
          }
        }
      }
    }
    // The flagstick, which is not a box in the hole but is drawn above the cup
    // and was being cropped off the top of the frame by a fit that had never
    // heard of it.
    out.push(new THREE.Vector3(hole.cup.x, hole.cup.y + FLAG_TOP, hole.cup.z))
    return out
  }

  /**
   * Frames the whole hole, whatever shape it is.
   *
   * Measured rather than guessed. The first version placed the camera at a
   * multiple of the hole's longest side and hoped, which held for the straight
   * hole it was tuned on and cropped the near end off both of the others — an
   * L is wide where a corridor is not, and a raised green puts geometry a
   * metre above the plane the estimate was made in. Worse, the right multiple
   * depends on the viewport's aspect ratio, so a framing that fits on a laptop
   * crops on a phone.
   *
   * So: project the hole's corners, and pull back until they fit. Two passes
   * settle it because the projected size is very nearly inversely proportional
   * to the distance, so the first correction is almost exact and the second
   * only cleans up the perspective error. Then slide the camera sideways and
   * up to centre what it can actually see, which is not the hole's centroid —
   * the near end is closer, so it projects larger and sits lower in frame than
   * a symmetric fit would suggest.
   */
  function applyCamera() {
    camera.position.copy(camPos)
    camera.lookAt(camLook)
    camera.updateMatrixWorld()
  }

  /** Horizontal yaw angle (radians) from (bx, bz) toward the cup. */
  function angleToCup(bx: number, bz: number): number {
    const dx = hole.cup.x - bx
    const dz = hole.cup.z - bz
    if (Math.hypot(dx, dz) < 0.15) return camYaw
    return Math.atan2(dx, dz)
  }

  /** Shortest-path angular interpolation. */
  function lerpAngle(a: number, b: number, t: number): number {
    let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI
    if (diff < -Math.PI) diff += Math.PI * 2
    return a + diff * t
  }

  function computeOverviewFrame() {
    const savedPos = camera.position.clone()
    const savedQuat = camera.quaternion.clone()

    const box = new THREE.Box3()
    const corners = holeCorners()
    for (const c of corners) box.expandByPoint(c)
    const centre = box.getCenter(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3())

    const pan = new THREE.Vector3()
    let distance = Math.max(size.x, size.z, 1) * 1.1

    /** Projected half-extents of the hole, in NDC. */
    function measure(): { x: number; y: number; cx: number; cy: number } {
      camera.position.copy(centre).addScaledVector(VIEW_DIR, distance).add(pan)
      camera.lookAt(centre.x + pan.x, centre.y + pan.y, centre.z + pan.z)
      camera.updateMatrixWorld()
      camera.updateProjectionMatrix()
      let minX = Infinity
      let maxX = -Infinity
      let minY = Infinity
      let maxY = -Infinity
      for (const c of corners) {
        const p = corner.copy(c).project(camera)
        minX = Math.min(minX, p.x)
        maxX = Math.max(maxX, p.x)
        minY = Math.min(minY, p.y)
        maxY = Math.max(maxY, p.y)
      }
      return {
        x: (maxX - minX) / 2,
        y: (maxY - minY) / 2,
        cx: (minX + maxX) / 2,
        cy: (minY + maxY) / 2,
      }
    }

    const forward = new THREE.Vector3()
    const right = new THREE.Vector3()
    const up = new THREE.Vector3()
    for (let i = 0; i < 3; i++) {
      const m = measure()
      distance *= Math.max(m.x, m.y) / FILL
      const halfHeight = distance * Math.tan((camera.fov * Math.PI) / 360)
      camera.getWorldDirection(forward)
      right.crossVectors(forward, camera.up).normalize()
      up.crossVectors(right, forward)
      pan.addScaledVector(right, m.cx * halfHeight * camera.aspect)
      pan.addScaledVector(up, m.cy * halfHeight)
    }
    measure()

    overviewPos.copy(camera.position)
    overviewLook.set(centre.x + pan.x, centre.y + pan.y, centre.z + pan.z)

    camera.position.copy(savedPos)
    camera.quaternion.copy(savedQuat)
    camera.updateMatrixWorld()
  }

  /**
   * An easing only gets nearer, and drew a hole at rest for seconds more. This
   * near it is there: under a thousandth of a pixel, in units or in radians.
   */
  const ARRIVED = 1e-6
  const ease = (at: THREE.Vector3, to: THREE.Vector3, t: number) => {
    at.lerp(to, t)
    if (at.distanceTo(to) < ARRIVED) at.copy(to)
  }

  function updateCamera(dt: number, snap = false) {
    const immediate = snap || prefersReducedMotion()

    if (viewMode === 'overview') {
      desiredPos.copy(overviewPos)
      desiredLook.copy(overviewLook)
    } else {
      const bx = sim.ball.position.x
      const by = sim.ball.position.y
      const bz = sim.ball.position.z

      // Slightly widen the follow distance on narrow portrait viewports so
      // the walls and fairway ahead stay comfortably in frame.
      const aspectScale = Math.max(1, 0.9 / Math.max(0.45, camera.aspect))

      if (phase === 'holed') {
        const fx = Math.sin(camYaw)
        const fz = Math.cos(camYaw)
        desiredPos.set(
          hole.cup.x - fx * 3.9 * aspectScale,
          hole.cup.y + 2.5 * aspectScale,
          hole.cup.z - fz * 3.9 * aspectScale,
        )
        desiredLook.set(hole.cup.x, hole.cup.y + 0.72, hole.cup.z)
      } else {
        const targetYaw = angleToCup(bx, bz)
        if (immediate) {
          camYaw = targetYaw
        } else {
          // While rolling, turn gently so wall bounces never whip-pan; once
          // stopped, settle cleanly behind the ball facing the cup.
          const yawRate = phase === 'rolling' ? 1.8 : 4.5
          camYaw = lerpAngle(camYaw, targetYaw, 1 - Math.exp(-yawRate * dt))
          if (Math.abs(lerpAngle(camYaw, targetYaw, 1) - camYaw) < ARRIVED) camYaw = targetYaw
        }

        const fx = Math.sin(camYaw)
        const fz = Math.cos(camYaw)

        const rolling = phase === 'rolling'
        const backDist = (rolling ? 5.2 : 4.5) * aspectScale
        const height = (rolling ? 4.0 : 3.3) * aspectScale
        const lookAhead = rolling ? 1.5 : 2.5

        desiredPos.set(bx - fx * backDist, by + height, bz - fz * backDist)
        desiredLook.set(bx + fx * lookAhead, by + 0.25, bz + fz * lookAhead)
      }
    }

    if (immediate) {
      camPos.copy(desiredPos)
      camLook.copy(desiredLook)
    } else {
      const posRate = phase === 'rolling' ? 4.8 : 5.5
      const lookRate = phase === 'rolling' ? 7.0 : 6.5
      ease(camPos, desiredPos, 1 - Math.exp(-posRate * dt))
      ease(camLook, desiredLook, 1 - Math.exp(-lookRate * dt))
    }

    applyCamera()
  }

  function cameraBasis() {
    camera.getWorldDirection(camForward)
    const len = Math.hypot(camForward.x, camForward.z)
    const forwardX = len > 1e-6 ? camForward.x / len : 0
    const forwardZ = len > 1e-6 ? camForward.z / len : -1
    // Right-handed horizontal right vector: forward × up(0, 1, 0).
    return {
      forwardX,
      forwardZ,
      rightX: -forwardZ,
      rightZ: forwardX,
    }
  }

  /**
   * Points the aim at the cup and clears any preview: a new hole, a re-tee
   * and a ball come to rest all start from here (#184). After a stroke the
   * aim kept the last stroke's direction while the camera turned to face the
   * cup, so the first arrow key jumped the aim from somewhere off screen.
   */
  function aimAtCup() {
    const yaw = angleToCup(sim.ball.position.x, sim.ball.position.z)
    aimX = Math.sin(yaw)
    aimZ = Math.cos(yaw)
    aimPower = 0
    aimPreview = false
  }

  /** The course's sky, light, ball and aim: what is not rebuilt per hole. */
  function dress() {
    terrain = TERRAINS[current.id]
    ;(scene.background as THREE.Color).setHex(terrain.horizon)
    key.color.setHex(terrain.keyLight)
    fill.color.setHex(terrain.fillLight)
    ballMaterial.color.setHex(terrain.ball)
    clippings.dress(terrain)
  }

  function load(index: number) {
    holeIndex = Math.max(0, Math.min(current.holes.length - 1, index))
    hole = current.holes[holeIndex]
    sim = createSim(hole, {
      onWallHit(speed) {
        if (phase !== 'rolling') return
        const now = performance.now()
        if (now - lastWallSoundAt < 45) return
        lastWallSoundAt = now
        playWallBounce(speed, terrain.railKind)
      },
      onRimHit(speed) {
        if (phase !== 'rolling') return
        const now = performance.now()
        if (now - lastRimSoundAt < 55) return
        lastRimSoundAt = now
        playRimHit(speed)
      },
    })
    buildHole()
    scenery.rebuild(hole, holeIndex, terrain)
    confetti.clear()
    clippings.clear()
    puffs.clear()
    viewMode = 'follow'
    computeOverviewFrame()
    camYaw = angleToCup(sim.ball.position.x, sim.ball.position.z)
    strokes = 0
    aimAtCup()
    holedFor = 0
    phase = 'aiming'
    ballMesh.visible = true
    updateCamera(0, true)
    ready = true
    notify()
  }

  dress()
  load(0)

  let last = performance.now()
  let running = true

  function frame(now: number) {
    if (!running) return
    const dt = Math.min((now - last) / 1000, 1 / 20)
    last = now

    if (phase === 'rolling' || phase === 'aiming') {
      sim.step(dt)

      if (sim.offCourse()) {
        // Off the course costs a stroke and a re-tee, which is the usual rule
        // and cheaper to understand than a drop point.
        strokes++
        sim.tee()
        phase = 'aiming'
        aimAtCup()
        playOutOfBounds()
        notify()
      } else if (sim.holed()) {
        phase = 'holed'
        scores[holeIndex] = strokes
        holedFor = 0
        confetti.burst(hole.cup.x, hole.cup.y, hole.cup.z)
        playCupDrop(strokes < hole.par)
        notify()
      } else if (phase === 'rolling' && sim.atRest()) {
        // The gate #113 asks for. Until the detector says the ball has
        // genuinely stopped — not merely slowed — the next stroke is not
        // available, because the turn boundary would otherwise be ambiguous.
        phase = 'aiming'
        aimAtCup()
        notify()
      }
    } else if (phase === 'holed') {
      // The ball goes on falling to the cup's floor and settles there.
      sim.step(dt)
      holedFor += dt
    }
    liftFlag(dt)

    ballMesh.position.set(sim.ball.position.x, sim.ball.position.y, sim.ball.position.z)
    ballMesh.quaternion.set(
      sim.ball.quaternion.x,
      sim.ball.quaternion.y,
      sim.ball.quaternion.z,
      sim.ball.quaternion.w,
    )

    // The aim shaft lies along the aim direction, scaled by power, starting at
    // the ball. Only while aiming and only when there is a stroke to take.
    // Before any power, a short pale preview of the direction when the
    // keyboard has turned the aim (#184). When charging into a wall, the line
    // clamps cleanly at the wall and shows a short bank-shot reflection.
    const charged = phase === 'aiming' && aimPower >= MIN_POWER
    const previewing = !charged && phase === 'aiming' && aimPreview && sim.atRest()
    const showAim = charged || previewing
    const bx = sim.ball.position.x
    const by = sim.ball.position.y
    const bz = sim.ball.position.z
    const yaw = Math.atan2(aimX, aimZ)
    const colourHex = !charged ? terrain.aimPreview : aimPower > 0.75 ? terrain.aimStrong : terrain.aim

    aimMesh.visible = showAim
    aimHead.visible = false
    bounceMesh.visible = false
    bounceHead.visible = false
    for (const dot of aimDots) dot.visible = false

    if (showAim) {
      const fullLen = charged ? AIM_LENGTH * aimPower : PREVIEW_LENGTH
      const hit = charged ? raycastWalls(bx, by, bz, aimX, aimZ, fullLen) : null
      const shaftLen = hit ? Math.max(0.06, hit.t) : fullLen
      aimMaterial.color.setHex(colourHex)
      aimMesh.scale.set(1, 1, shaftLen)
      aimMesh.position.set(bx + aimX * (shaftLen / 2), by, bz + aimZ * (shaftLen / 2))
      aimMesh.rotation.y = yaw

      if (hit) {
        const hx = bx + aimX * hit.t
        const hz = bz + aimZ * hit.t
        const dot = aimX * hit.nx + aimZ * hit.nz
        const rx = aimX - 2 * dot * hit.nx
        const rz = aimZ - 2 * dot * hit.nz
        const rLen = Math.hypot(rx, rz)
        if (rLen > 1e-4) {
          const ux = rx / rLen
          const uz = rz / rLen
          const bLen = Math.min(1.5, Math.max(0.28, fullLen - hit.t))
          const bYaw = Math.atan2(ux, uz)
          bounceMaterial.color.setHex(colourHex)
          bounceMesh.visible = true
          bounceMesh.scale.set(1, 1, bLen)
          bounceMesh.position.set(hx + ux * (bLen / 2), by, hz + uz * (bLen / 2))
          bounceMesh.rotation.y = bYaw

          bounceHead.visible = true
          bounceHead.position.set(hx + ux * (bLen + 0.08), by, hz + uz * (bLen + 0.08))
          bounceHead.rotation.y = bYaw
        }
      } else {
        aimHead.visible = true
        aimHead.position.set(bx + aimX * (shaftLen + 0.1), by, bz + aimZ * (shaftLen + 0.1))
        aimHead.rotation.y = yaw
      }

      if (charged) {
        dotLitMat.color.setHex(colourHex)
        const maxDotDist = hit ? hit.t - 0.12 : AIM_LENGTH
        for (let i = 0; i < aimDots.length; i++) {
          const frac = (i + 1) * 0.25
          const d = AIM_LENGTH * frac
          if (d > maxDotDist) continue
          const dotMesh = aimDots[i]
          dotMesh.visible = true
          dotMesh.material = aimPower >= frac - 0.02 ? dotLitMat : dotDimMat
          dotMesh.position.set(bx + aimX * d, by + 0.015, bz + aimZ * d)
        }
      }
    }

    // Subtle pulsing slingshot cue on Hole 1 before the player's very first putt.
    const showRing =
      holeIndex === 0 && strokes === 0 && phase === 'aiming' && !showAim && sim.atRest()
    teeRing.visible = showRing
    if (showRing) {
      teeRingMat.color.setHex(terrain.aim)
      const reduced = prefersReducedMotion()
      if (reduced) {
        teeRing.scale.setScalar(1.08)
        teeRingMat.opacity = 0.55
      } else {
        teePulse = (teePulse + dt * 1.15) % 1
        const s = 0.92 + teePulse * 0.55
        teeRing.scale.setScalar(s)
        teeRingMat.opacity = Math.sin(teePulse * Math.PI) * 0.72
      }
      teeRing.position.set(bx, by - BALL_RADIUS + 0.018, bz)
    }

    scenery.update(dt, prefersReducedMotion())
    confetti.update(dt)
    // Clippings and surface puffs only while a stroke is rolling: a ball
    // settling onto a new tee is not one.
    const v = sim.ball.velocity
    const p = sim.ball.position
    const rollingBall = phase === 'rolling' ? { x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z } : null
    const reduced = prefersReducedMotion()
    clippings.update(dt, hole, rollingBall, reduced)
    puffs.update(dt, hole, rollingBall, reduced)
    updateCamera(dt)
    scenery.showClouds(camera)

    stage.render(scene, camera)
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)

  return {
    stage,
    hole: () => holeIndex,
    course: () => current,
    selectCourse(id) {
      const next = courseById(id)
      if (!next) return
      current = next
      dress()
      scores.length = 0
      load(0)
    },
    snow: () => scenery.snow(),
    clippings: () => clippings.state(),
    readWithClippings(shown) {
      const was = clippings.mesh.visible
      clippings.mesh.visible = shown
      const out = stage.readPixels()
      clippings.mesh.visible = was
      return out
    },
    holeName: () => hole.name,
    par: () => hole.par,
    strokes: () => strokes,
    card: () => scores.slice(),
    phase: () => phase,
    viewMode: () => viewMode,
    toggleView() {
      viewMode = viewMode === 'follow' ? 'overview' : 'follow'
      if (viewMode === 'overview') computeOverviewFrame()
      notify()
    },
    cameraBasis,
    canPutt: () => phase === 'aiming' && sim.atRest(),
    ball: () => ({ x: sim.ball.position.x, y: sim.ball.position.y, z: sim.ball.position.z }),
    ballSpeed: () => sim.ball.velocity.length(),
    aim: () => ({ x: aimX, z: aimZ, power: aimPower, preview: aimPreview }),
    previewAim(x, z) {
      if (phase !== 'aiming') return
      const length = Math.hypot(x, z)
      if (length > 1e-6) {
        aimX = x / length
        aimZ = z / length
      }
      aimPreview = true
      notify()
    },
    cupView: () => ({
      ballDepth: hole.cup.y - sim.ball.position.y,
      ballDrawn: ballMesh.visible,
      flagLift,
    }),
    aimShown: () => ({
      visible: aimMesh.visible,
      length: aimMesh.scale.z,
      colour: (aimMesh.material as THREE.MeshBasicMaterial).color.getHex(),
    }),
    setAim(x, z, power) {
      if (phase !== 'aiming') return
      const length = Math.hypot(x, z)
      if (length > 1e-6) {
        aimX = x / length
        aimZ = z / length
      }
      aimPower = Math.max(0, Math.min(1, power))
      notify()
    },
    strike() {
      if (phase !== 'aiming' || !sim.atRest() || aimPower < MIN_POWER) return false
      const power = aimPower
      strokes++
      sim.putt(aimX, aimZ, power)
      aimPower = 0
      aimPreview = false
      phase = 'rolling'
      viewMode = 'follow'
      playPutt(power)
      notify()
      return true
    },
    cancelAim() {
      aimPower = 0
      notify()
    },
    nextHole() {
      if (holeIndex >= current.holes.length - 1) {
        phase = 'card'
        playCard()
        notify()
        return
      }
      load(holeIndex + 1)
    },
    restartCourse() {
      scores.length = 0
      load(0)
    },
    goTo: (index) => load(index),
    onChange: (fn) => void listeners.push(fn),
    dispose() {
      running = false
      for (const mesh of built) mesh.geometry.dispose()
      scenery.dispose()
      confetti.dispose()
      clippings.dispose()
      puffs.dispose()
      grass.dispose()
      headGeo.dispose()
      dotGeo.dispose()
      teeRingGeo.dispose()
      aimMaterial.dispose()
      bounceMaterial.dispose()
      dotLitMat.dispose()
      dotDimMat.dispose()
      teeRingMat.dispose()
      for (const m of rails.values()) {
        ;(m.userData.texture as THREE.Texture | undefined)?.dispose()
        m.dispose()
      }
      ballMaterial.dispose()
      stage.dispose()
    },
  }
}

export { MAX_PUTT_SPEED }
