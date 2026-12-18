/**
 * Responsive 3D layout and camera framing for Potion Sort (#190).
 *
 * Pure arithmetic with zero `three` or DOM imports so `framing_test.ts` can
 * hold all flask counts (5–12) across portrait phone, tablet, and desktop
 * viewports under `tsx`.
 */

export const FLASK_RADIUS = 0.42
export const FLASK_RIM_RADIUS = 0.48
export const FLASK_HEIGHT = 2.4
export const FLASK_LIFT = 0.72
export const FLASK_SPACING_X = 1.52
export const ROW_SPACING_Z = 1.95
export const ROW_STEP_Y = 0.62

/** Camera looks down slightly from the front so back rows read cleanly over front rows. */
export const VIEW_DIR = { x: 0, y: 0.42, z: 1.0 }
export const FOV = 42

/** Screen margins in CSS pixels reserved for the HUD toggle/bars and bottom hint. */
export const CLEAR = { top: 116, bottom: 96, side: 18 }

/** The screen's safe-area insets in CSS pixels: a notch, a cut-out, a home bar. */
export interface Insets {
  top: number
  right: number
  bottom: number
  left: number
}

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 }

/**
 * The margins at a screen `width`, in step with `style.css`. Below 640px the
 * mode toggle drops to a third row, ending at 122px; below 480px the level
 * label takes two lines and pushes the rows under it down to 140px (#199);
 * below 360px every row holds one control or two and the toggle ends at 174px
 * (#239). Each top is that bottom plus 8.
 *
 * The stylesheet moves every edge control in by the safe-area inset on its
 * side, so the margins grow by the same. `side` is one number for both sides,
 * so it takes the larger.
 */
export function clearFor(width: number, insets: Insets = NO_INSETS): typeof CLEAR {
  const top = width < 360 ? 182 : width < 480 ? 148 : width < 640 ? 130 : CLEAR.top
  return {
    top: top + insets.top,
    bottom: CLEAR.bottom + insets.bottom,
    side: CLEAR.side + Math.max(insets.left, insets.right),
  }
}

export interface Vec3 {
  readonly x: number
  readonly y: number
  readonly z: number
}

export interface FlaskSlot {
  readonly index: number
  readonly row: number
  readonly col: number
  readonly rowCount: number
  readonly x: number
  readonly y: number
  readonly z: number
}

const sub = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.x - b.x,
  y: a.y - b.y,
  z: a.z - b.z,
})
const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z
const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
})
const unit = (a: Vec3): Vec3 => {
  const len = Math.hypot(a.x, a.y, a.z)
  return { x: a.x / len, y: a.y / len, z: a.z / len }
}

/** True when `count` flasks split into two rows at `aspect`. */
export function usesTwoRows(count: number, aspect: number): boolean {
  if (count <= 5) return false
  if (count <= 6 && aspect >= 1.25) return false
  return true
}

/** Computes centered 3D slot positions for `count` flasks at `aspect`. */
export function layoutFlasks(count: number, aspect: number): FlaskSlot[] {
  const slots: FlaskSlot[] = []
  if (count <= 0) return slots

  if (!usesTwoRows(count, aspect)) {
    for (let col = 0; col < count; col++) {
      slots.push({
        index: col,
        row: 0,
        col,
        rowCount: count,
        x: (col - (count - 1) / 2) * FLASK_SPACING_X,
        y: 0,
        z: 0,
      })
    }
    return slots
  }

  const backCount = Math.ceil(count / 2)
  const frontCount = count - backCount
  // Even splits have equal row sizes, so offset them oppositely by +/-0.25 slot
  // width to place every back flask cleanly in the gap between front flasks.
  const stagger = backCount === frontCount ? FLASK_SPACING_X * 0.25 : 0
  for (let col = 0; col < backCount; col++) {
    slots.push({
      index: col,
      row: 0,
      col,
      rowCount: backCount,
      x: (col - (backCount - 1) / 2) * FLASK_SPACING_X - stagger,
      y: ROW_STEP_Y,
      z: -ROW_SPACING_Z / 2,
    })
  }
  for (let col = 0; col < frontCount; col++) {
    slots.push({
      index: backCount + col,
      row: 1,
      col,
      rowCount: frontCount,
      x: (col - (frontCount - 1) / 2) * FLASK_SPACING_X + stagger,
      y: 0,
      z: ROW_SPACING_Z / 2,
    })
  }
  return slots
}

/** Vertical center of the laid-out rack, used as the camera's `lookAt` point. */
export function lookAtTarget(count: number, aspect: number): Vec3 {
  const twoRows = usesTwoRows(count, aspect)
  const minY = 0
  const maxY = (twoRows ? ROW_STEP_Y : 0) + FLASK_HEIGHT + FLASK_LIFT * 0.5
  return { x: 0, y: (minY + maxY) / 2, z: 0 }
}

/**
 * Every bounding-box corner across all flasks, including selection/pour lift
 * clearance above each rim.
 */
export function reachableCorners(count: number, aspect: number): Vec3[] {
  const slots = layoutFlasks(count, aspect)
  const out: Vec3[] = []
  for (const slot of slots) {
    for (const dx of [-FLASK_RIM_RADIUS, FLASK_RIM_RADIUS]) {
      for (const dy of [0, FLASK_HEIGHT + FLASK_LIFT]) {
        for (const dz of [-FLASK_RIM_RADIUS, FLASK_RIM_RADIUS]) {
          out.push({
            x: slot.x + dx,
            y: slot.y + dy,
            z: slot.z + dz,
          })
        }
      }
    }
  }
  return out
}

/** Projects a 3D world point into NDC `[-1, 1]` from `distance` along `VIEW_DIR`. */
export function project(
  p: Vec3,
  distance: number,
  aspect: number,
  target: Vec3 = { x: 0, y: 0, z: 0 },
  fov = FOV,
): { x: number; y: number; depth: number } {
  const dir = unit(VIEW_DIR)
  const eye: Vec3 = {
    x: target.x + dir.x * distance,
    y: target.y + dir.y * distance,
    z: target.z + dir.z * distance,
  }
  const forward: Vec3 = { x: -dir.x, y: -dir.y, z: -dir.z }
  const right = unit(cross(forward, { x: 0, y: 1, z: 0 }))
  const up = cross(right, forward)
  const v = sub(p, eye)
  const depth = dot(v, forward)
  const t = Math.tan(((fov / 2) * Math.PI) / 180)
  return {
    x: dot(v, right) / (depth * t * aspect),
    y: dot(v, up) / (depth * t),
    depth,
  }
}

/** Usable NDC bounds inside CSS pixel HUD clearances. */
export function screenRoom(
  width: number,
  height: number,
  clear = clearFor(width),
): { left: number; right: number; bottom: number; top: number } {
  return {
    left: -1 + (2 * clear.side) / width,
    right: 1 - (2 * clear.side) / width,
    bottom: -1 + (2 * clear.bottom) / height,
    top: 1 - (2 * clear.top) / height,
  }
}

/** True when every flask's full bounding box projects inside `screenRoom`. */
export function fits(
  count: number,
  distance: number,
  width: number,
  height: number,
  clear = clearFor(width),
): boolean {
  const aspect = width / height
  const target = lookAtTarget(count, aspect)
  const points = reachableCorners(count, aspect)
  const room = screenRoom(width, height, clear)
  return points.every((p) => {
    const s = project(p, distance, aspect, target)
    return (
      s.depth > 0 &&
      s.x >= room.left &&
      s.x <= room.right &&
      s.y >= room.bottom &&
      s.y <= room.top
    )
  })
}

/** Nearest camera distance that fits `count` flasks inside `(width, height)`. */
export function fitDistance(
  count: number,
  width: number,
  height: number,
  clear = clearFor(width),
): number {
  let near = 1
  let far = 200
  if (!fits(count, far, width, height, clear)) return far
  for (let i = 0; i < 40; i++) {
    const mid = (near + far) / 2
    if (fits(count, mid, width, height, clear)) far = mid
    else near = mid
  }
  return far
}
