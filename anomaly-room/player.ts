// The Anomaly Room's player: walking, furniture collision, head-bob, and
// 1st / 3rd person camera placement.
//
// Pure TypeScript with no three.js imports, so `player_test.ts` runs it under
// tsx directly — the same separation `voxel-digger/fly.ts` and `head.ts` use.
//
// Coordinate conventions match `game.ts` and `room.ts`:
//   - Floor is y = 0, ceiling is y = ROOM_HEIGHT, interior x/z in [-ROOM_HALF, ROOM_HALF].
//   - Euler order YXZ: yaw = 0 looks along -z, positive yaw turns left, positive
//     pitch looks up.
import { EYE, ROOM_HALF, ROOM_HEIGHT, type Pose, type Vec3 } from './room'

export type CameraView = 'first' | 'third'

/** Player cylinder radius in metres. Keeps the near plane well clear of walls. */
export const PLAYER_RADIUS = 0.32

/** Player standing height in metres (used for overhead clearance checks). */
export const PLAYER_HEIGHT = 1.72

/** Eye height above the floor in first-person view, matching `EYE.y`. */
export const EYE_HEIGHT = EYE.y

/**
 * Obstacles no taller than this (in metres) are walked over rather than
 * collided with — the rug is 4 cm thick and must stay walkable.
 */
export const WALKOVER_HEIGHT = 0.12

/** Camera projection parameters shared by the renderer and near-plane checks. */
export const CAMERA_FOV = 72
export const CAMERA_NEAR = 0.05
export const CAMERA_FAR = 60

/** Pitch clamp: 80 degrees up or down, matching the room's original contract. */
export const PITCH_LIMIT = (80 * Math.PI) / 180

/** Top walking speed in metres per second (~3.8 s across the 10 m room). */
export const WALK_SPEED = 2.6

/**
 * Exponential ease time constant for acceleration and braking, in seconds.
 * Solved analytically per substep so frame rates from 12 to 240 fps agree.
 */
export const WALK_EASE = 0.1

/**
 * Maximum horizontal displacement per collision substep (half the radius).
 * Short enough that a frame stall can never tunnel past a wall or narrow prop.
 */
export const MAX_SUBSTEP = PLAYER_RADIUS / 2

/** Separation skin added when resolving contacts so rounding never leaves an overlap. */
const SKIN = 1e-6

/** Metres of ground covered per footstep. */
export const STEP_DISTANCE = 1.15

/** Subtle first-person walking head-bob amplitudes, in metres. */
export const BOB_AMPLITUDE_Y = 0.035
export const BOB_AMPLITUDE_X = 0.015

/** Third-person over-the-shoulder camera rig geometry, in metres. */
export const THIRD_PIVOT_Y = 1.66
export const THIRD_SHOULDER_RIGHT = 0.38
export const THIRD_DISTANCE = 2.2

/** Minimum clearance between the 3rd-person camera and any room shell surface. */
export const CAM_WALL_MARGIN = 0.22

/**
 * If the 3rd-person camera is pushed closer than this to the player's head
 * (for example when backed against a wall), hide the character mesh so the
 * camera never clips inside the back of the head.
 */
export const CAM_HIDE_PLAYER_DIST = 0.55

/** Extra clearance around the player when choosing where an anomaly may land. */
export const ANOMALY_AVOID_MARGIN = 0.15

/** A 2D oriented bounding box on the XZ floor plane. */
export interface Obstacle {
  id: string
  x: number
  z: number
  halfX: number
  halfZ: number
  yaw: number
}

/** What the player asks of the walker this frame: each in [-1, 1]. */
export interface MoveInput {
  /** Forward along horizontal look yaw (+1 forward, -1 backward). */
  forward: number
  /** Strafe along horizontal right (+1 right, -1 left). */
  strafe: number
}

/** Mutable player kinematic and animation state. */
export interface PlayerState {
  x: number
  z: number
  vx: number
  vz: number
  yaw: number
  pitch: number
  /** Total horizontal distance actually walked, in metres (never counts wall pushes). */
  distance: number
  /** Accumulated stride phase in radians (2 * PI = two footsteps, left + right). */
  stride: number
  /** Smoothed 0..1 walking intensity used to fade head-bob and limb swing cleanly. */
  gait: number
  /** Total footstep count triggered so far. */
  steps: number
  /** Current first-person head-bob offsets in metres (0 when still or reduced motion). */
  bobX: number
  bobY: number
}

export interface StepOptions {
  /** Body radius override (for tests). */
  radius?: number
  /** Maximum substep distance override (`Infinity` = control for tunnelling). */
  substep?: number
  /** Whether contacts slide along obstacles (`false` = control that sticks). */
  slide?: boolean
  /** Honours `prefers-reduced-motion`: zeroes decorative head-bob while keeping movement. */
  reducedMotion?: boolean
}

export interface StepResult {
  /** Actual horizontal distance moved this frame, in metres. */
  moved: number
  /** True if a footstep threshold was crossed this frame. */
  stepped: boolean
  /** Alternating foot index (0 or 1) for the step that fired. */
  foot: 0 | 1
  /** Number of collision substeps taken. */
  substeps: number
}

export interface CameraPose {
  position: Vec3
  yaw: number
  pitch: number
  /** Whether the 3D player character mesh should be drawn this frame. */
  showPlayer: boolean
  /** Distance from camera to player head, in metres. */
  headDistance: number
}

export function createPlayer(): PlayerState {
  return {
    x: 0,
    z: 0,
    vx: 0,
    vz: 0,
    yaw: 0,
    pitch: 0,
    distance: 0,
    stride: 0,
    gait: 0,
    steps: 0,
    bobX: 0,
    bobY: 0,
  }
}

export function resetPlayer(p: PlayerState): void {
  p.x = 0
  p.z = 0
  p.vx = 0
  p.vz = 0
  p.yaw = 0
  p.pitch = 0
  p.distance = 0
  p.stride = 0
  p.gait = 0
  p.steps = 0
  p.bobX = 0
  p.bobY = 0
}

/** Furthest point of the camera's near plane from the eye (one of its four corners). */
export function nearCornerDistance(near: number, fovDegrees: number, aspect: number): number {
  const t = Math.tan((fovDegrees * Math.PI) / 360)
  return near * Math.sqrt(1 + t * t + t * aspect * (t * aspect))
}

/** Clamps vertical look pitch to `±PITCH_LIMIT`. */
export function clampPitch(pitch: number): number {
  return Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch))
}

/**
 * Turns the player's look direction, matching `game.turn(dYaw, dPitch)`:
 * positive `dYaw` looks right (decreases Euler Y), positive `dPitch` looks down
 * (decreases Euler X).
 */
export function turnPlayer(p: PlayerState, dYaw: number, dPitch: number): void {
  p.yaw -= dYaw
  p.pitch = clampPitch(p.pitch - dPitch)
}

/** Unit 3D gaze vector matching Three.js Euler(pitch, yaw, 0, 'YXZ'). */
export function forward3D(yaw: number, pitch: number): Vec3 {
  const cp = Math.cos(pitch)
  return {
    x: -Math.sin(yaw) * cp,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cp,
  }
}

/** Unit horizontal forward vector along `yaw`. */
export function forwardXZ(yaw: number): { x: number; z: number } {
  return { x: -Math.sin(yaw), z: -Math.cos(yaw) }
}

/** Unit horizontal right vector perpendicular to `yaw`. */
export function rightXZ(yaw: number): { x: number; z: number } {
  return { x: Math.cos(yaw), z: -Math.sin(yaw) }
}

/**
 * Extracts 2D floor obstacles from a candidate's pose.
 *
 * Skips hidden poses, flat floor coverings (`maxY <= WALKOVER_HEIGHT`, such as
 * the rug), and overhead wall fixtures (`minY >= PLAYER_HEIGHT`, such as the
 * clock). Includes a `twin` copy when present.
 */
export function obstaclesFromPose(id: string, pose: Pose): Obstacle[] {
  if (!pose.visible) return []
  const minY = pose.position.y - pose.size.y / 2
  const maxY = pose.position.y + pose.size.y / 2
  if (maxY <= WALKOVER_HEIGHT || minY >= PLAYER_HEIGHT) return []
  const halfX = pose.size.x / 2
  const halfZ = pose.size.z / 2
  const out: Obstacle[] = [
    { id, x: pose.position.x, z: pose.position.z, halfX, halfZ, yaw: pose.yaw },
  ]
  if (pose.twin) {
    out.push({ id: `${id}-twin`, x: pose.twin.x, z: pose.twin.z, halfX, halfZ, yaw: pose.yaw })
  }
  return out
}

interface Contact2D {
  depth: number
  nx: number
  nz: number
}

/**
 * Contact between a circle `(x, z, radius)` and an oriented rectangle `obs`.
 * Returns null when separated.
 */
export function circleObstacleContact(
  x: number,
  z: number,
  radius: number,
  obs: Obstacle,
): Contact2D | null {
  const c = Math.cos(obs.yaw)
  const s = Math.sin(obs.yaw)
  const dx = x - obs.x
  const dz = z - obs.z
  // World -> box-local (inverse of Three.js R_y(yaw)).
  const lx = dx * c - dz * s
  const lz = dx * s + dz * c

  const qx = Math.max(-obs.halfX, Math.min(obs.halfX, lx))
  const qz = Math.max(-obs.halfZ, Math.min(obs.halfZ, lz))
  const dlx = lx - qx
  const dlz = lz - qz
  const dist = Math.hypot(dlx, dlz)
  if (dist >= radius) return null

  let nlx: number
  let nlz: number
  let depth: number
  if (dist > 0) {
    nlx = dlx / dist
    nlz = dlz / dist
    depth = radius - dist
  } else {
    // Circle centre is inside the box: push out through the nearest local face.
    const penX = obs.halfX - Math.abs(lx)
    const penZ = obs.halfZ - Math.abs(lz)
    if (penX <= penZ) {
      nlx = lx >= 0 ? 1 : -1
      nlz = 0
      depth = penX + radius
    } else {
      nlx = 0
      nlz = lz >= 0 ? 1 : -1
      depth = penZ + radius
    }
  }

  // Box-local normal -> world (R_y(yaw)).
  return {
    depth,
    nx: nlx * c + nlz * s,
    nz: -nlx * s + nlz * c,
  }
}

/** True when a circle at `(x, z)` with `radius` overlaps any obstacle of `pose`. */
export function poseOverlapsCircle(
  id: string,
  pose: Pose,
  x: number,
  z: number,
  radius: number,
): boolean {
  for (const obs of obstaclesFromPose(id, pose)) {
    if (circleObstacleContact(x, z, radius, obs) !== null) return true
  }
  return false
}

function deepestContact(
  x: number,
  z: number,
  radius: number,
  obstacles: readonly Obstacle[],
): Contact2D | null {
  let best: Contact2D | null = null
  for (const obs of obstacles) {
    const c = circleObstacleContact(x, z, radius, obs)
    if (c && (!best || c.depth > best.depth)) best = c
  }
  return best
}

function clampToRoom(p: PlayerState, radius: number): void {
  const limit = ROOM_HALF - radius
  if (p.x < -limit) {
    p.x = -limit
    if (p.vx < 0) p.vx = 0
  } else if (p.x > limit) {
    p.x = limit
    if (p.vx > 0) p.vx = 0
  }
  if (p.z < -limit) {
    p.z = -limit
    if (p.vz < 0) p.vz = 0
  } else if (p.z > limit) {
    p.z = limit
    if (p.vz > 0) p.vz = 0
  }
}

function resolveContacts(
  p: PlayerState,
  obstacles: readonly Obstacle[],
  radius: number,
): boolean {
  for (let iter = 0; iter < 6; iter++) {
    clampToRoom(p, radius)
    const c = deepestContact(p.x, p.z, radius, obstacles)
    if (!c) return true
    const push = c.depth + SKIN
    p.x += c.nx * push
    p.z += c.nz * push
    const into = p.vx * c.nx + p.vz * c.nz
    if (into < 0) {
      p.vx -= c.nx * into
      p.vz -= c.nz * into
    }
  }
  clampToRoom(p, radius)
  return deepestContact(p.x, p.z, radius, obstacles) === null
}

/** Desired horizontal velocity for the given look yaw and movement input. */
export function wishVelocity(yaw: number, input: MoveInput): { vx: number; vz: number } {
  const f = Math.max(-1, Math.min(1, input.forward))
  const s = Math.max(-1, Math.min(1, input.strafe))
  const mag = Math.hypot(f, s)
  if (mag < 1e-6) return { vx: 0, vz: 0 }
  const scale = WALK_SPEED * (mag > 1 ? 1 / mag : 1)
  const fw = forwardXZ(yaw)
  const rt = rightXZ(yaw)
  return {
    vx: (fw.x * f + rt.x * s) * scale,
    vz: (fw.z * f + rt.z * s) * scale,
  }
}

/**
 * Advances the player by `dt` seconds with exact exponential easing, substep
 * collision resolution against the room shell and furniture OBBs, footstep
 * cadence, and reduced-motion-aware head-bob.
 */
export function stepPlayer(
  p: PlayerState,
  input: MoveInput,
  dt: number,
  obstacles: readonly Obstacle[],
  options: StepOptions = {},
): StepResult {
  if (!(dt > 0)) return { moved: 0, stepped: false, foot: (p.steps % 2) as 0 | 1, substeps: 0 }
  const radius = options.radius ?? PLAYER_RADIUS
  const longest = options.substep ?? MAX_SUBSTEP
  const wish = wishVelocity(p.yaw, input)
  const fastest = Math.max(Math.hypot(p.vx, p.vz), Math.hypot(wish.vx, wish.vz))
  const n = Math.max(1, Math.ceil((fastest * dt) / longest))
  const h = dt / n
  const decay = Math.exp(-h / WALK_EASE)
  const carry = WALK_EASE * (1 - decay)

  const startX = p.x
  const startZ = p.z

  for (let i = 0; i < n; i++) {
    const x0 = p.x
    const z0 = p.z
    p.x += wish.vx * h + (p.vx - wish.vx) * carry
    p.z += wish.vz * h + (p.vz - wish.vz) * carry
    p.vx = wish.vx + (p.vx - wish.vx) * decay
    p.vz = wish.vz + (p.vz - wish.vz) * decay

    if (options.slide === false) {
      const limit = ROOM_HALF - radius
      const hitWall = p.x < -limit || p.x > limit || p.z < -limit || p.z > limit
      if (hitWall || deepestContact(p.x, p.z, radius, obstacles) !== null) {
        p.x = x0
        p.z = z0
        p.vx = 0
        p.vz = 0
      }
      continue
    }

    if (!resolveContacts(p, obstacles, radius)) {
      p.x = x0
      p.z = z0
      p.vx = 0
      p.vz = 0
    }
  }

  if (Math.hypot(p.vx, p.vz) < 1e-5 && Math.abs(wish.vx) < 1e-6 && Math.abs(wish.vz) < 1e-6) {
    p.vx = 0
    p.vz = 0
  }

  // Stride, footsteps, and head-bob derive solely from actual displacement so
  // pushing into a wall never bobs the camera or plays phantom footsteps.
  const moved = Math.hypot(p.x - startX, p.z - startZ)
  const actualSpeed = moved / dt
  const targetGait = Math.min(1, actualSpeed / WALK_SPEED)
  const gaitDecay = Math.exp(-dt / 0.1)
  p.gait = targetGait + (p.gait - targetGait) * gaitDecay
  if (p.gait < 1e-4) p.gait = 0

  let stepped = false
  if (moved > 1e-5) {
    p.distance += moved
    // One full cycle (2 * PI) covers two footsteps (left + right).
    p.stride += (moved / STEP_DISTANCE) * Math.PI
    const nextSteps = Math.floor(p.distance / STEP_DISTANCE)
    if (nextSteps > p.steps) {
      p.steps = nextSteps
      stepped = true
    }
  }

  if (options.reducedMotion || p.gait === 0) {
    p.bobX = 0
    p.bobY = 0
  } else {
    // Two vertical rises per stride cycle (one per step), one gentle side sway.
    p.bobY = Math.sin(p.stride * 2) * BOB_AMPLITUDE_Y * p.gait
    p.bobX = Math.cos(p.stride) * BOB_AMPLITUDE_X * p.gait
  }

  return {
    moved,
    stepped,
    foot: (p.steps % 2) as 0 | 1,
    substeps: n,
  }
}

/**
 * Clips the line segment `from -> to` against an axis-aligned box `[min, max]`,
 * returning the furthest point along the segment that stays inside the box.
 * Assumes `from` is already inside `[min, max]`.
 */
function clipSegmentToBox(
  from: Vec3,
  to: Vec3,
  min: Vec3,
  max: Vec3,
): Vec3 {
  let t = 1
  const dx = to.x - from.x
  const dy = to.y - from.y
  const dz = to.z - from.z

  if (dx > 1e-9) t = Math.min(t, (max.x - from.x) / dx)
  else if (dx < -1e-9) t = Math.min(t, (min.x - from.x) / dx)

  if (dy > 1e-9) t = Math.min(t, (max.y - from.y) / dy)
  else if (dy < -1e-9) t = Math.min(t, (min.y - from.y) / dy)

  if (dz > 1e-9) t = Math.min(t, (max.z - from.z) / dz)
  else if (dz < -1e-9) t = Math.min(t, (min.z - from.z) / dz)

  t = Math.max(0, Math.min(1, t))
  return {
    x: from.x + dx * t,
    y: from.y + dy * t,
    z: from.z + dz * t,
  }
}

export interface CameraOptions {
  /** Disables room-shell clamping (control for `player_test.ts`). */
  clampToRoom?: boolean
}

/**
 * Computes the rendered camera position, orientation, and whether the 3D player
 * model should be visible for either `'first'` or `'third'` person view.
 */
export function cameraPoseFor(
  p: PlayerState,
  view: CameraView,
  options: CameraOptions = {},
): CameraPose {
  if (view === 'first') {
    const rt = rightXZ(p.yaw)
    return {
      position: {
        x: p.x + rt.x * p.bobX,
        y: EYE_HEIGHT + p.bobY,
        z: p.z + rt.z * p.bobX,
      },
      yaw: p.yaw,
      pitch: p.pitch,
      showPlayer: false,
      headDistance: 0,
    }
  }

  const clamp = options.clampToRoom !== false
  const boxMin: Vec3 = {
    x: -ROOM_HALF + CAM_WALL_MARGIN,
    y: CAM_WALL_MARGIN,
    z: -ROOM_HALF + CAM_WALL_MARGIN,
  }
  const boxMax: Vec3 = {
    x: ROOM_HALF - CAM_WALL_MARGIN,
    y: ROOM_HEIGHT - CAM_WALL_MARGIN,
    z: ROOM_HALF - CAM_WALL_MARGIN,
  }

  const pivot: Vec3 = { x: p.x, y: THIRD_PIVOT_Y, z: p.z }
  const rt = rightXZ(p.yaw)
  const fw = forward3D(p.yaw, p.pitch)

  // Step 1: shift over the right shoulder so the player stands left of centre
  // and the centre aiming dot stays unobstructed.
  const shoulderTarget: Vec3 = {
    x: pivot.x + rt.x * THIRD_SHOULDER_RIGHT,
    y: pivot.y,
    z: pivot.z + rt.z * THIRD_SHOULDER_RIGHT,
  }
  const shoulder = clamp ? clipSegmentToBox(pivot, shoulderTarget, boxMin, boxMax) : shoulderTarget

  // Step 2: pull back along the gaze axis, clamping smoothly against the walls,
  // floor and ceiling so the camera never exits the room.
  const boomTarget: Vec3 = {
    x: shoulder.x - fw.x * THIRD_DISTANCE,
    y: shoulder.y - fw.y * THIRD_DISTANCE,
    z: shoulder.z - fw.z * THIRD_DISTANCE,
  }
  const position = clamp ? clipSegmentToBox(shoulder, boomTarget, boxMin, boxMax) : boomTarget
  const headDistance = Math.hypot(
    position.x - p.x,
    position.y - EYE_HEIGHT,
    position.z - p.z,
  )

  return {
    position,
    yaw: p.yaw,
    pitch: p.pitch,
    showPlayer: headDistance >= CAM_HIDE_PLAYER_DIST,
    headDistance,
  }
}
