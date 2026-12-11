// What each of Tilt Maze's chapters is made of (#198).
//
// Pure, so `terrain_test.ts` can hold the colours to their rules without a
// renderer: `game.ts` draws the board from it and `scenery.ts` the housing
// and the bench around it.
//
// The Workshop is the game as it shipped, colour for colour. The Alpine
// chapter is a frosted birch box on a pale ice-blue board with snow-capped
// walls, and the Desert one a carved sandstone box on a board of sand-coloured
// tiles with terracotta walls.
//
// The board's colours have three jobs, and the test holds each:
//
//   - **A hole must stay a hole.** A hole is the absence of a cell, so what
//     shows through it is the catch well, near black. Every surface a ball
//     can stand on must stand out from that at least as far as the darkest
//     cell the Workshop shipped with.
//   - **The marble must stay a marble.** It is gold. The Desert's floor was
//     asked for as golden tiles, which is the marble's own colour. Pale sand
//     is no better: every sand-coloured cream measured came within 13 of the
//     marble, against the 21 of the goal it is meant to be seen on. So the
//     Desert's floor is taupe flagstone and its sand is the red-orange of a
//     dune, and the gold is in the housing and the brass.
//   - **Ice, snow and floor must be told apart at a glance**, and none of
//     them taken for the goal, which is green in every chapter because the
//     first board's hint says so.
import type { Theme } from './levels'

/** The marble. The same in every chapter. */
export const BALL = 0xffc94a
/** What shows through a hole: the catch well under the board. */
export const WELL = 0x06080c
/** The goal. The same in every chapter: the first hint calls it "the green tile". */
export const GOAL = 0x35d6a4
/** How far a wall's cap stands in from each edge of its top, in cells. */
export const CAP_INSET = 0.18

export interface BoardColours {
  floor: number
  floorAlt: number
  wall: number
  /**
   * A thin slab on each wall's top, or null for none: snow on the Alpine
   * walls, a coping stone on the Desert's. Inset by `CAP_INSET` where it
   * faces open floor, so the wall's own colour rims it.
   */
  wallCap: number | null
  /**
   * Solid, or a dusting: patches where `dusting()` puts them, the wall's
   * stone between. The Alpine caps were solid snow at first, and on Drift,
   * which is mostly wall, the board read as a snowfield with the snow cells
   * lost in it.
   */
  capPattern: 'solid' | 'dusting'
  /** `i`: ice in the Alpine chapter, glazed tile in the Desert. */
  ice: number
  iceAlt: number
  /** `s`: snowdrift in the Alpine chapter, sand in the Desert. */
  snow: number
  snowAlt: number
}

/** What the props on the bench are. */
export type PropKind = 'tray' | 'compass' | 'ruler' | 'weights' | 'block' | 'lantern' | 'snowbank' | 'hourglass' | 'jar'

export interface Terrain {
  name: string
  board: BoardColours
  /** What the ice cells are, for the reader: the HUD's wording, the test's notes. */
  slick: string
  /** What the snow cells are. */
  drag: string
  /** The key light's colour: warm lamplight, cold daylight, desert sun. */
  light: number
  /** The page behind everything, which the bench fades into. */
  background: number
  bench: {
    /** The desk: a base colour, and a darker and a lighter grain over it. */
    desk: string
    deskDark: string
    deskLight: string
    /** The gimbal housing. */
    housing: string
    housingDark: string
    housingLight: string
    /** The housing's top rim, the tray and the knobs' grips. */
    trim: number
    /** Corner brackets, knob fittings, the compass. */
    metal: number
    /** The pivot pins. */
    pins: number
  }
  /** The marbles in the spare tray. */
  marbles: number[]
  /**
   * What stands in each of the bench's five places, or null for nothing:
   * either end of the far apron, further back in the middle, the middle of
   * the far apron, and the near side. The Workshop's are its shipped props in
   * their shipped places.
   */
  props: readonly [PropKind, PropKind, PropKind | null, PropKind | null, PropKind | null]
  /** Specks drifting over the bench, or null. Held still under reduced motion. */
  motes: { colour: number; count: number; fall: number; drift: number } | null
}

export const TERRAINS: Record<Theme, Terrain> = {
  workshop: {
    name: 'Workshop Slate',
    board: {
      floor: 0x53627a,
      floorAlt: 0x45536a,
      wall: 0x8496ae,
      wallCap: null,
      capPattern: 'solid',
      // No Workshop board has either. Given the Alpine values so nothing is
      // undefined if one ever does.
      ice: 0x5aa8d8,
      iceAlt: 0x4f9ccc,
      snow: 0xe6edf2,
      snowAlt: 0xd9e3ea,
    },
    slick: 'ice',
    drag: 'snow',
    light: 0xfff7eb,
    background: 0x130e0b,
    bench: {
      desk: '#261912',
      deskDark: 'rgba(14, 8, 5, A)',
      deskLight: 'rgba(88, 58, 38, A)',
      housing: '#6d472c',
      housingDark: 'rgba(42, 24, 12, A)',
      housingLight: 'rgba(154, 108, 68, A)',
      trim: 0x472d1b,
      metal: 0xc9a55b,
      pins: 0x8e99a6,
    },
    marbles: [0xffc94a, 0x35d6a4, 0xaab7c8, 0xd97a4a],
    props: ['tray', 'compass', 'ruler', 'weights', 'block'],
    motes: null,
  },
  alpine: {
    name: 'Alpine Snow & Ice',
    board: {
      floor: 0xa3b9d4,
      floorAlt: 0x93abc8,
      // Warm dark granite. A blue-grey slate came within 13 of the ice once
      // the snow on it was counted; a warm grey is a different hue from both.
      wall: 0x433c36,
      wallCap: 0xeef3f8,
      capPattern: 'dusting',
      ice: 0x2266c8,
      iceAlt: 0x1f5cb8,
      snow: 0xf4f7fa,
      snowAlt: 0xe7eef4,
    },
    slick: 'ice',
    drag: 'snow',
    light: 0xeef4ff,
    background: 0x0c1117,
    bench: {
      // Weathered pine, grey with cold, so the pale box stands out on it.
      desk: '#28303a',
      deskDark: 'rgba(12, 16, 22, A)',
      deskLight: 'rgba(96, 112, 128, A)',
      // Frosted birch: pale wood with the bark's dark dashes.
      housing: '#d8cfbd',
      housingDark: 'rgba(70, 60, 50, A)',
      housingLight: 'rgba(250, 252, 255, A)',
      trim: 0x9d8f78,
      metal: 0xc4ccd6,
      pins: 0xaab4c0,
    },
    // Frosted: pale, and rough enough to lose the shine.
    marbles: [0xe4edf5, 0xa9c9e8, 0xc9dbe6, 0x8fb3d9],
    props: ['tray', 'compass', 'lantern', 'snowbank', 'snowbank'],
    motes: { colour: 0xffffff, count: 140, fall: 0.55, drift: 0.25 },
  },
  desert: {
    name: 'Desert Sandstone',
    board: {
      floor: 0x8c7f72,
      floorAlt: 0x807366,
      wall: 0x8a3f2c,
      // A pale sandstone coping on the terracotta. A darker terracotta one
      // came within 14 of the sand.
      wallCap: 0xe6d2ad,
      capPattern: 'solid',
      // Glazed tile, the cobalt of a desert courtyard's. Turquoise would be
      // nearer the place and too near the goal.
      ice: 0x2f5fb3,
      iceAlt: 0x2953a3,
      snow: 0xd8884f,
      snowAlt: 0xcd7e46,
    },
    slick: 'glazed tile',
    drag: 'sand',
    light: 0xfff0d6,
    background: 0x110c16,
    bench: {
      // A woven rug, indigo with red and ochre bands.
      desk: '#1f1a3a',
      deskDark: 'rgba(10, 8, 24, A)',
      deskLight: 'rgba(168, 70, 48, A)',
      // Carved sandstone, in strata.
      housing: '#c4935e',
      housingDark: 'rgba(120, 72, 36, A)',
      housingLight: 'rgba(240, 214, 170, A)',
      trim: 0x8c5a33,
      metal: 0xd4a04a,
      pins: 0xb98a4a,
    },
    marbles: [0xd97a4a, 0x2f5fb3, 0xe8d3a0, 0xa6533a],
    props: ['tray', 'compass', 'hourglass', 'jar', null],
    motes: { colour: 0xf2d9a0, count: 70, fall: 0.06, drift: 0.5 },
  },
}

// --- the snow on a wall ------------------------------------------------------

/** A patch of snow on a wall's top, in a unit square. */
export interface Patch {
  x: number
  y: number
  r: number
}

/**
 * Where snow lies on an Alpine wall's top: a handful of patches, the same on
 * every wall. Here rather than in the painter so the test can measure how
 * much of the top it covers, and so how the top reads from above.
 */
export function dusting(): Patch[] {
  let a = 2027
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  // Three drifts, each a cluster of overlapping circles: an irregular patch
  // rather than a dot. Nine single circles, the first try, read as polka dots
  // repeated on every wall.
  const out: Patch[] = []
  // Kept inside the square: the caps are turned cell by cell, so a patch
  // over one edge would not meet its other half on the next wall, and showed
  // as a sliver of white along the joint.
  for (let d = 0; d < 3; d++) {
    const cx = 0.25 + rand() * 0.5
    const cy = 0.25 + rand() * 0.5
    for (let i = 0; i < 6; i++) {
      out.push({ x: cx + (rand() - 0.5) * 0.3, y: cy + (rand() - 0.5) * 0.22, r: 0.06 + rand() * 0.075 })
    }
  }
  return out
}

/** The share of a unit square the patches cover, measured on a grid. */
export function covered(patches: Patch[], n = 96): number {
  let hit = 0
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const x = (i + 0.5) / n
      const y = (j + 0.5) / n
      if (patches.some((p) => Math.hypot(x - p.x, y - p.y) < p.r)) hit++
    }
  }
  return hit / (n * n)
}

/** The colour a wall's top reads as from above: its stone and its cap, mixed. */
export function wallTopSeen(board: BoardColours): number {
  if (board.wallCap === null) return board.wall
  const share = board.capPattern === 'solid' ? 1 : covered(dusting())
  return mix(board.wall, board.wallCap, share)
}

// --- colour arithmetic, for the test and nothing else -----------------------

/** Two colours mixed in linear light, `t` of the way from `a` to `b`. */
export function mix(a: number, b: number, t: number): number {
  const lin = (n: number, shift: number) => channel(n, shift)
  const out = [16, 8, 0].map((shift) => {
    const v = lin(a, shift) * (1 - t) + lin(b, shift) * t
    const c = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055
    return Math.round(Math.max(0, Math.min(1, c)) * 255)
  })
  return (out[0] << 16) | (out[1] << 8) | out[2]
}

function channel(n: number, shift: number): number {
  const c = ((n >> shift) & 255) / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/** WCAG relative luminance. */
export function luminance(colour: number): number {
  return 0.2126 * channel(colour, 16) + 0.7152 * channel(colour, 8) + 0.0722 * channel(colour, 0)
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: number, b: number): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** Perceptual distance in OKLab, times 100. */
export function distance(a: number, b: number): number {
  const lab = (n: number) => {
    const r = channel(n, 16)
    const g = channel(n, 8)
    const b = channel(n, 0)
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ]
  }
  const [l1, a1, b1] = lab(a)
  const [l2, a2, b2] = lab(b)
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2) * 100
}
