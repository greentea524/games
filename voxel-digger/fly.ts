// Deep Signal's drill head, flying (#207): how the descend view moves.
//
// The head is a sphere of `HEAD_RADIUS` that flies, with no gravity and no
// floor. It flies where it looks, pitch included, and strafes level. It may be
// in any open cube of the block and in a shell `SHELL` cubes deep round it,
// and it slides along whatever it meets. `voxel-digger/DESIGN.md` has the
// design; this file is the movement alone, with no three, so `fly_test.ts`
// runs it under tsx.
//
// Positions are in cube coordinates, as in `head.ts`: a cell's centre is its
// own x, y and z, so cell i spans i − 0.5 to i + 0.5.
import { HEAD_RADIUS, type HeadPose, type Vec3 } from './head'

/** Top speed, in cubes a second. Crossing the block takes about three seconds. */
export const FLY_SPEED = 4

/**
 * How quickly the head comes up to speed and slows to a stop: the time
 * constant of an exponential ease, in seconds. A tap of a key moves it a
 * little, and letting go stops it within about a third of a second.
 */
export const FLY_EASE = 0.12

/** How many cubes deep the space round the block is that the head may fly in. */
export const SHELL = 4

/**
 * The furthest the head looks up or down: short of straight, where yaw and
 * pitch stop meaning different things. A face straight below is still met
 * within a hundredth of a cube of where the head is aimed.
 */
export const MAX_PITCH = (89 * Math.PI) / 180

/**
 * The longest a substep may move the head, in cubes.
 *
 * Shorter than the body's radius, so in one substep the head's centre cannot
 * reach a solid cube's face from outside it. Every contact is then met from
 * the side the head came from, and a wall is never passed whatever the frame
 * rate: a quarter-second stall moves the head a whole cube.
 */
export const MAX_SUBSTEP = HEAD_RADIUS / 2

/**
 * How far past a contact the head is put, in cubes, so that rounding never
 * leaves it touching.
 */
const SKIN = 1e-7

/** The head as it flies: where it is, which way it looks, and how fast it goes. */
export interface Flight extends HeadPose {
  vx: number
  vy: number
  vz: number
}

/** What the player asks of it this frame: each from −1 to 1. */
export interface FlyInput {
  /** Forward along the line of sight; negative backs away. */
  forward: number
  /** To the right, level; negative is to the left. */
  strafe: number
}

/** The space the head flies in. */
export interface Space {
  /** The block's size, in cubes on a side. */
  size: number
  /** Is this cell of the block rock? Only ever asked of cells inside it. */
  solid(x: number, y: number, z: number): boolean
}

export interface FlyOptions {
  /** The body's radius. A check stages a larger head to show what one cannot reach. */
  radius?: number
  /** The longest substep. `Infinity` steps once a frame: the control for tunnelling. */
  substep?: number
  /**
   * Whether the head slides along what it meets. It always does; `false`
   * undoes any substep that ends against rock instead, the simplest response
   * there is and the one the design rules out, kept for the check that the
   * head does slide.
   */
  slide?: boolean
}

export function createFlight(pose: HeadPose): Flight {
  return { ...pose, pitch: clampPitch(pose.pitch), vx: 0, vy: 0, vz: 0 }
}

const clampPitch = (pitch: number) => Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch))

/** Turns the head: yaw about the vertical, pitch up and down, held short of straight. */
export function look(f: Flight, dYaw: number, dPitch: number): void {
  f.yaw += dYaw
  f.pitch = clampPitch(f.pitch + dPitch)
}

/**
 * The line of sight for a yaw and pitch, as the head camera has it: Euler
 * order YXZ, yaw 0 looking along −z, pitch positive up.
 */
export function forwardOf(yaw: number, pitch: number): Vec3 {
  const c = Math.cos(pitch)
  return { x: -Math.sin(yaw) * c, y: Math.sin(pitch), z: -Math.cos(yaw) * c }
}

/** To the right of the line of sight, level whatever the pitch. */
export function rightOf(yaw: number): Vec3 {
  return { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) }
}

/** The velocity the input asks for, in cubes a second. Diagonals are no faster. */
export function wishOf(f: HeadPose, input: FlyInput): Vec3 {
  const fw = forwardOf(f.yaw, f.pitch)
  const rt = rightOf(f.yaw)
  // Forward and right are at right angles, so this is the input's length.
  const m = Math.hypot(input.forward, input.strafe)
  const s = FLY_SPEED * (m > 1 ? 1 / m : 1)
  return {
    x: (fw.x * input.forward + rt.x * input.strafe) * s,
    y: (fw.y * input.forward + rt.y * input.strafe) * s,
    z: (fw.z * input.forward + rt.z * input.strafe) * s,
  }
}

/**
 * Moves the head through one frame of `dt` seconds.
 *
 * The velocity eases toward what the input asks for. The ease is solved
 * exactly over each substep rather than stepped, so with nothing in the way
 * the head is in the same place after a second at 12 frames a second as at
 * 240. The frame is split into substeps no longer than `MAX_SUBSTEP`, and
 * after each the head is pushed out of anything it overlaps and loses the
 * part of its velocity that went into it, keeping the part along it.
 */
export function fly(f: Flight, input: FlyInput, dt: number, space: Space, options: FlyOptions = {}): FlyStep {
  if (!(dt > 0)) return { substeps: 0, undone: 0 }
  const radius = options.radius ?? HEAD_RADIUS
  const longest = options.substep ?? MAX_SUBSTEP
  const wish = wishOf(f, input)
  // The velocity runs from where it is toward the wish and never past it, so
  // the faster of the two bounds how far a substep goes.
  const fastest = Math.max(Math.hypot(f.vx, f.vy, f.vz), Math.hypot(wish.x, wish.y, wish.z))
  const n = Math.max(1, Math.ceil((fastest * dt) / longest))
  const h = dt / n
  const decay = Math.exp(-h / FLY_EASE)
  // How far a velocity of 1 carries while it eases away to nothing over h.
  const carry = FLY_EASE * (1 - decay)
  let undone = 0
  for (let i = 0; i < n; i++) {
    const x0 = f.x
    const y0 = f.y
    const z0 = f.z
    f.x += wish.x * h + (f.vx - wish.x) * carry
    f.y += wish.y * h + (f.vy - wish.y) * carry
    f.z += wish.z * h + (f.vz - wish.z) * carry
    f.vx = wish.x + (f.vx - wish.x) * decay
    f.vy = wish.y + (f.vy - wish.y) * decay
    f.vz = wish.z + (f.vz - wish.z) * decay
    const stopped = options.slide === false && contact(f, space, radius) !== null
    if (stopped || !resolve(f, space, radius)) {
      // The control's response, or still overlapping after every push. The
      // second cannot happen from a clear start with substeps this short; if
      // it ever does, the head stays put rather than end a substep in rock,
      // and the frame reports it as undone.
      f.x = x0
      f.y = y0
      f.z = z0
      f.vx = f.vy = f.vz = 0
      if (!stopped) undone++
    }
  }
  if (Math.hypot(f.vx, f.vy, f.vz) < 1e-6 && input.forward === 0 && input.strafe === 0) f.vx = f.vy = f.vz = 0
  return { substeps: n, undone }
}

/** What a frame took: how many substeps, and how many had to be undone (none should). */
export interface FlyStep {
  substeps: number
  undone: number
}

interface Contact {
  depth: number
  nx: number
  ny: number
  nz: number
}

const cellOf = (c: number) => Math.floor(c + 0.5)

/**
 * The deepest overlap between the head and a solid cube, with the way out of
 * it. Null when the head touches nothing.
 *
 * Deepest first, because a head sliding along a flat wall overlaps the face
 * under it and, across a seam, the edge of the next cube along, and the face
 * is the true contact. It is worth little: resolving whichever cube came first
 * instead was measured at half a percent off the speed of a slide.
 */
function contact(f: Vec3, space: Space, radius: number): Contact | null {
  let best: Contact | null = null
  const last = space.size - 1
  const x0 = Math.max(0, cellOf(f.x - radius))
  const x1 = Math.min(last, cellOf(f.x + radius))
  const y0 = Math.max(0, cellOf(f.y - radius))
  const y1 = Math.min(last, cellOf(f.y + radius))
  const z0 = Math.max(0, cellOf(f.z - radius))
  const z1 = Math.min(last, cellOf(f.z + radius))
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        if (!space.solid(x, y, z)) continue
        // The nearest point of the cube to the head's centre.
        const qx = Math.max(x - 0.5, Math.min(x + 0.5, f.x))
        const qy = Math.max(y - 0.5, Math.min(y + 0.5, f.y))
        const qz = Math.max(z - 0.5, Math.min(z + 0.5, f.z))
        const dx = f.x - qx
        const dy = f.y - qy
        const dz = f.z - qz
        const d = Math.hypot(dx, dy, dz)
        if (d >= radius) continue
        let c: Contact
        if (d > 0) {
          c = { depth: radius - d, nx: dx / d, ny: dy / d, nz: dz / d }
        } else {
          // The centre is inside the cube. Substeps keep the head from ever
          // getting here; a head stepped once a frame does, and is put out
          // through the nearest face, which past the middle is the far one.
          const faces = [
            { depth: f.x - (x - 0.5), nx: -1, ny: 0, nz: 0 },
            { depth: x + 0.5 - f.x, nx: 1, ny: 0, nz: 0 },
            { depth: f.y - (y - 0.5), nx: 0, ny: -1, nz: 0 },
            { depth: y + 0.5 - f.y, nx: 0, ny: 1, nz: 0 },
            { depth: f.z - (z - 0.5), nx: 0, ny: 0, nz: -1 },
            { depth: z + 0.5 - f.z, nx: 0, ny: 0, nz: 1 },
          ]
          const near = faces.reduce((a, b) => (b.depth < a.depth ? b : a))
          c = { ...near, depth: near.depth + radius }
        }
        if (!best || c.depth > best.depth) best = c
      }
    }
  }
  return best
}

/**
 * Pushes the head out of what it overlaps, deepest first, and takes away the
 * velocity it had into each. Keeps it inside the shell. False if it could not
 * be cleared.
 */
function resolve(f: Flight, space: Space, radius: number): boolean {
  // A head in a corner touches three faces; an edge's worth more is room.
  for (let i = 0; i < 6; i++) {
    const c = contact(f, space, radius)
    if (!c) break
    const push = c.depth + SKIN
    f.x += c.nx * push
    f.y += c.ny * push
    f.z += c.nz * push
    const into = f.vx * c.nx + f.vy * c.ny + f.vz * c.nz
    if (into < 0) {
      f.vx -= c.nx * into
      f.vy -= c.ny * into
      f.vz -= c.nz * into
    }
  }
  // The shell's outer walls: flat, and four cubes from any rock.
  const lo = -0.5 - SHELL + radius
  const hi = space.size - 0.5 + SHELL - radius
  if (f.x < lo || f.x > hi) {
    f.x = Math.max(lo, Math.min(hi, f.x))
    f.vx = 0
  }
  if (f.y < lo || f.y > hi) {
    f.y = Math.max(lo, Math.min(hi, f.y))
    f.vy = 0
  }
  if (f.z < lo || f.z > hi) {
    f.z = Math.max(lo, Math.min(hi, f.z))
    f.vz = 0
  }
  return contact(f, space, radius) === null
}

/** A face of a cube: the cube, and the way a drill in through that face goes. */
export interface Face {
  x: number
  y: number
  z: number
  axis: 0 | 1 | 2
  dir: 1 | -1
}

/**
 * The yaw and pitch that look along `axis` in `dir`. Up and down keep the yaw
 * given, so going in over the block keeps the survey's sense of which way is
 * which.
 */
export function facing(axis: 0 | 1 | 2, dir: 1 | -1, yaw: number): { yaw: number; pitch: number } {
  if (axis === 1) return { yaw, pitch: dir * MAX_PITCH }
  if (axis === 0) return { yaw: (-dir * Math.PI) / 2, pitch: 0 }
  return { yaw: dir > 0 ? Math.PI : 0, pitch: 0 }
}

/**
 * Where descend starts (#208): in front of a face, looking into it.
 *
 * The middle of the second cube out from the face, so the face and the cubes
 * round it are in view, or of the first when the second is rock: a tunnel a
 * cube wide has rock two out from its floor. The first is always open,
 * because the ray that found the face came through it. With no face, over
 * the middle of the top face, looking down.
 */
export function entryPose(face: Face | null, space: Space, yaw: number): HeadPose {
  const n = space.size
  if (!face) return { x: (n - 1) / 2, y: n + 1, z: (n - 1) / 2, ...facing(1, -1, yaw) }
  const at = [face.x, face.y, face.z]
  at[face.axis] -= 2 * face.dir
  const inBlock = at.every((v) => v >= 0 && v < n)
  if (inBlock && space.solid(at[0], at[1], at[2])) at[face.axis] += face.dir
  return { x: at[0], y: at[1], z: at[2], ...facing(face.axis, face.dir, yaw) }
}
