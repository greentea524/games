// The Anomaly Room itself, as data (#114).
//
// Twelve crafted pieces of furniture plus an exit door on the south wall.
// Rather than deleting furniture outright (`vanish`), every object stays in
// the room and mutates through bespoke detail, state, colour, or subtle
// spatial changes grouped into three difficulty tiers (1 warm-up -> 3 subtle)
// so walking closer to inspect details pays off. On normal rounds nothing
// changes and the player leaves through the exit door instead.

export interface Vec3 {
  x: number
  y: number
  z: number
}

export const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z })

/** Interior half-extents of the room, and where the ceiling sits. */
export const ROOM_HALF = 5
export const ROOM_HEIGHT = 3.2
/** Wall, floor and ceiling thickness. Solid, so raycasts stop at them. */
const SHELL = 0.4

/** Starting eye position at the centre of the room. */
export const EYE: Vec3 = v(0, 1.6, 0)

/**
 * The key light, as data, because two very different things need it and must
 * not disagree: the renderer places it, and the round picker projects each
 * object's shadow along it to decide whether a change would be visible.
 */
export const KEY_LIGHT = {
  position: v(-3.4, ROOM_HEIGHT + 2.6, -2.2),
  target: v(0.6, 0, 0.4),
}

export type MutationKind = 'move' | 'scale' | 'turn' | 'twin' | 'detail'
export type DifficultyTier = 1 | 2 | 3

export interface Mutation {
  kind: MutationKind
  /** 1 = clear warm-up, 2 = mid-level uncanny, 3 = subtle / close-up detail. */
  tier: DifficultyTier
  /** Complete player-facing sentence describing what changed after the round resolves. */
  summary: string
  /** `detail`: variant key interpreted by `models.ts`. */
  variant?: string
  /** `move` and `twin`: world-space offset from the object's home. */
  offset?: Vec3
  /** `scale`: multiplier per axis, applied about the object's own centre (grounded on Y). */
  factor?: Vec3
  /** `turn`: yaw added, in radians. */
  yaw?: number
}

export interface Solid {
  id: string
  /** Centre of the box, in world units. */
  position: Vec3
  /** Full extents, before any scale mutation. */
  size: Vec3
  yaw?: number
  colour: number
}

export interface Candidate extends Solid {
  /** Named for hover/target labels and round summaries: "the clock". */
  label: string
  mutations: Mutation[]
}

/** Identifier for the exit door on the south wall, used on "nothing changed" rounds. */
export const DOOR_ID = 'door'

/**
 * Exit door flush on the interior of the south wall (behind the player's
 * starting view). Flagging it declares that the room is normal this round.
 */
export const EXIT_DOOR: Solid = {
  id: DOOR_ID,
  position: v(0, 1.05, ROOM_HALF - 0.06),
  size: v(1.04, 2.1, 0.12),
  colour: 0x4b3f33,
}

/**
 * The room's shell: floor, ceiling and four walls.
 *
 * Solid boxes rather than planes, because these are the occluders every
 * detectability check raycasts against — a plane is one-sided and a ray that
 * hits its back face passes straight through, which would quietly report a
 * change behind a wall as visible.
 */
export const SHELL_SOLIDS: Solid[] = [
  { id: 'floor', position: v(0, -SHELL / 2, 0), size: v(ROOM_HALF * 2, SHELL, ROOM_HALF * 2), colour: 0x6d6355 },
  { id: 'ceiling', position: v(0, ROOM_HEIGHT + SHELL / 2, 0), size: v(ROOM_HALF * 2, SHELL, ROOM_HALF * 2), colour: 0x5c554b },
  { id: 'wall-n', position: v(0, ROOM_HEIGHT / 2, -ROOM_HALF - SHELL / 2), size: v(ROOM_HALF * 2, ROOM_HEIGHT, SHELL), colour: 0x7b7264 },
  { id: 'wall-s', position: v(0, ROOM_HEIGHT / 2, ROOM_HALF + SHELL / 2), size: v(ROOM_HALF * 2, ROOM_HEIGHT, SHELL), colour: 0x7b7264 },
  { id: 'wall-w', position: v(-ROOM_HALF - SHELL / 2, ROOM_HEIGHT / 2, 0), size: v(SHELL, ROOM_HEIGHT, ROOM_HALF * 2), colour: 0x6f6759 },
  { id: 'wall-e', position: v(ROOM_HALF + SHELL / 2, ROOM_HEIGHT / 2, 0), size: v(SHELL, ROOM_HEIGHT, ROOM_HALF * 2), colour: 0x6f6759 },
]

const move = (
  tier: DifficultyTier,
  x: number,
  y: number,
  z: number,
  summary: string,
): Mutation => ({ kind: 'move', tier, offset: v(x, y, z), summary })

const scale = (
  tier: DifficultyTier,
  x: number,
  y: number,
  z: number,
  summary: string,
): Mutation => ({ kind: 'scale', tier, factor: v(x, y, z), summary })

const turn = (tier: DifficultyTier, yaw: number, summary: string): Mutation => ({
  kind: 'turn',
  tier,
  yaw,
  summary,
})

const twin = (
  tier: DifficultyTier,
  x: number,
  y: number,
  z: number,
  summary: string,
): Mutation => ({ kind: 'twin', tier, offset: v(x, y, z), summary })

const detail = (tier: DifficultyTier, variant: string, summary: string): Mutation => ({
  kind: 'detail',
  tier,
  variant,
  summary,
})

/**
 * The twelve inspectable objects in the room.
 *
 * Each carries one Tier 1 (warm-up), one Tier 2 (uncanny), and one Tier 3
 * (subtle / close-up) mutation — zero `vanish` mutations so every prop remains
 * in the room and players look for real alterations instead of empty floor.
 */
export const CANDIDATES: Candidate[] = [
  {
    id: 'crate',
    label: 'the crate',
    position: v(-3.2, 0.45, -3.6),
    size: v(0.9, 0.9, 0.9),
    yaw: 0.3,
    colour: 0x6b5a44,
    mutations: [
      move(1, 0.65, 0, 0.5, 'The crate had slid closer to the middle of the room.'),
      detail(2, 'open', 'The crate had lost its lid, revealing a canister inside.'),
      detail(3, 'braces', 'The crate’s diagonal braces were reversed.'),
    ],
  },
  {
    id: 'crate-tall',
    label: 'the tall crate',
    position: v(3.4, 0.7, -3.8),
    size: v(0.7, 1.4, 0.7),
    colour: 0x5f5140,
    mutations: [
      scale(1, 1, 0.65, 1, 'The tall crate had shrunk shorter.'),
      detail(2, 'banded', 'The tall crate had pale hazard bands wrapped around it.'),
      turn(3, Math.PI / 4, 'The tall crate had turned at an angle.'),
    ],
  },
  {
    id: 'table',
    label: 'the table',
    // Box height 0.98 holds the 0.76 m table plus the book, mug and candle on top.
    position: v(0.6, 0.49, -2.6),
    size: v(1.8, 0.98, 1),
    colour: 0x53483a,
    mutations: [
      turn(1, 0.35, 'The table had turned askew.'),
      detail(2, 'props-swapped', 'The book and mug on the table had changed places and colour.'),
      detail(3, 'mug-tipped', 'The mug on the table had tipped over and spilled.'),
    ],
  },
  {
    id: 'chair',
    label: 'the chair',
    position: v(-1.5, 0.45, -2.1),
    size: v(0.5, 0.9, 0.5),
    yaw: -0.5,
    colour: 0x6d5f4a,
    mutations: [
      turn(1, Math.PI, 'The chair was facing the opposite way.'),
      detail(2, 'cushion', 'A crimson cushion had appeared on the chair.'),
      detail(3, 'rail-missing', 'The chair was missing its top backrest rail.'),
    ],
  },
  {
    id: 'lamp',
    label: 'the standing lamp',
    // Slightly wider box (0.36 vs 0.26 shade) so the crooked-shade variant stays inside.
    position: v(4.2, 0.85, 1.2),
    size: v(0.36, 1.7, 0.36),
    colour: 0x8a7d63,
    mutations: [
      detail(1, 'off', 'The standing lamp had gone cold and dark.'),
      detail(2, 'red-glow', 'The standing lamp was glowing red.'),
      detail(3, 'tilted-shade', 'The standing lamp’s shade was tilted crooked.'),
    ],
  },
  {
    id: 'shelf',
    label: 'the shelf',
    position: v(-4.75, 1.68, 0.6),
    size: v(0.5, 0.34, 2.2),
    colour: 0x60533f,
    // Down the wall or changing its books/jar — never pushing into the masonry.
    mutations: [
      move(1, 0, -0.45, 0, 'The shelf had dropped lower down the wall.'),
      detail(2, 'jar-moved', 'The jar on the shelf was replaced by a stack of books.'),
      detail(3, 'books-flipped', 'The books on the shelf had changed colour and lean.'),
    ],
  },
  {
    id: 'picture',
    label: 'the picture',
    // Slightly taller/wider box flush on west wall (-5.0..-4.9) so crooked tilt stays inside.
    position: v(-4.95, 1.95, -2),
    size: v(0.1, 0.96, 1.24),
    colour: 0x7a6a53,
    mutations: [
      detail(1, 'crooked', 'The picture was hanging crooked on the wall.'),
      detail(2, 'blood-moon', 'The picture’s sky had turned pitch black with a red moon.'),
      detail(3, 'moon-moved', 'The moon in the picture had shifted to the opposite side.'),
    ],
  },
  {
    id: 'rug',
    label: 'the rug',
    position: v(0, 0.02, 1.8),
    size: v(2.6, 0.04, 1.8),
    colour: 0x4a3b34,
    mutations: [
      scale(1, 1.28, 1, 1.28, 'The rug had stretched noticeably larger.'),
      detail(2, 'no-medallion', 'The rug had lost its centre diamond pattern.'),
      detail(3, 'stripe-hue', 'The rug’s border and centre pattern had turned pale green.'),
    ],
  },
  {
    id: 'bin',
    label: 'the bin',
    position: v(2, 0.3, 3.4),
    size: v(0.42, 0.6, 0.42),
    colour: 0x4f4a44,
    mutations: [
      twin(1, -1.1, 0, 0.2, 'There was a second bin beside the first.'),
      detail(2, 'overflowing', 'The bin was overflowing with crumpled paper.'),
      detail(3, 'empty-rusted', 'The bin was empty and had rusted dark red.'),
    ],
  },
  {
    id: 'plant',
    label: 'the plant',
    position: v(-3.9, 0.62, 3.2),
    size: v(0.55, 1.24, 0.55),
    colour: 0x3f5a42,
    mutations: [
      detail(1, 'wilted', 'The plant’s leaves had wilted dry and brown.'),
      scale(2, 1, 1.35, 1, 'The plant had grown much taller.'),
      detail(3, 'white-pot', 'The plant’s terracotta pot had turned chalk white.'),
    ],
  },
  {
    id: 'clock',
    label: 'the clock',
    position: v(1.2, 2.2, -4.96),
    size: v(0.52, 0.52, 0.08),
    colour: 0x8d8474,
    mutations: [
      detail(1, 'dark-face', 'The clock face had turned black.'),
      detail(2, 'no-hands', 'The clock had lost both of its hands.'),
      detail(3, 'wrong-time', 'The clock showed a different time (6:15 instead of 10:10).'),
    ],
  },
  {
    id: 'stool',
    label: 'the stool',
    position: v(2.9, 0.28, 1.9),
    size: v(0.42, 0.56, 0.42),
    colour: 0x6a5b46,
    mutations: [
      detail(1, 'upside-down', 'The stool was flipped upside down.'),
      twin(2, 1.0, 0, 0.65, 'There was a second stool beside the first.'),
      detail(3, 'no-ring', 'The stool had lost its foot ring and darkened on top.'),
    ],
  },
]

/** A candidate's state once a mutation has been applied to it. */
export interface Pose {
  position: Vec3
  size: Vec3
  yaw: number
  visible: boolean
  /** Where a `twin` copy sits, if this mutation made one. */
  twin: Vec3 | null
  /** Active detail variant id, or null for the home appearance. */
  variant: string | null
}

export function homePose(c: Candidate): Pose {
  return {
    position: c.position,
    size: c.size,
    yaw: c.yaw ?? 0,
    visible: true,
    twin: null,
    variant: null,
  }
}

/** The pose a mutation puts a candidate into. Pure: nothing is mutated here. */
export function applyMutation(c: Candidate, m: Mutation): Pose {
  const home = homePose(c)
  switch (m.kind) {
    case 'move':
      return {
        ...home,
        position: v(
          c.position.x + (m.offset?.x ?? 0),
          c.position.y + (m.offset?.y ?? 0),
          c.position.z + (m.offset?.z ?? 0),
        ),
      }
    case 'scale':
      return {
        ...home,
        size: v(
          c.size.x * (m.factor?.x ?? 1),
          c.size.y * (m.factor?.y ?? 1),
          c.size.z * (m.factor?.z ?? 1),
        ),
        // Grown or shrunk about its own centre, except vertically: a box on
        // the floor that scales about its centre sinks into it.
        position: v(
          c.position.x,
          c.position.y + (c.size.y * ((m.factor?.y ?? 1) - 1)) / 2,
          c.position.z,
        ),
      }
    case 'turn':
      return { ...home, yaw: (c.yaw ?? 0) + (m.yaw ?? 0) }
    case 'twin':
      return {
        ...home,
        twin: v(
          c.position.x + (m.offset?.x ?? 0),
          c.position.y + (m.offset?.y ?? 0),
          c.position.z + (m.offset?.z ?? 0),
        ),
      }
    case 'detail':
      return { ...home, variant: m.variant ?? null }
  }
}
