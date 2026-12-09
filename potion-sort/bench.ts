/**
 * Potion Sort's workbench, chapter by chapter (#201): what each chapter's bench
 * is made of, and where its props stand.
 *
 * Pure, with no `three` import, so `bench_test.ts` can hold every chapter's
 * colours and every level's props without a renderer. `scenery.ts` builds
 * what this describes.
 */
import { FLASK_RIM_RADIUS, ROW_SPACING_Z, type FlaskSlot } from './framing'
import { chapterOf } from './levels'

/** A wooden top is drawn as planks with grain, a stone one as slabs. */
export type Surface = 'wood' | 'stone'

export type PropKind =
  | 'corkBowl'
  | 'mortar'
  | 'notebook'
  | 'candle'
  | 'weights'
  | 'bookStack'
  | 'scroll'
  | 'retort'
  | 'hourglass'
  | 'crystals'
  | 'orrery'

export interface BenchTheme {
  /** The bench's own name, after what it is made of. */
  readonly name: string
  readonly desk: {
    readonly surface: Surface
    /** The top's colour, before grain, veins and the vignette. */
    readonly tone: string
    /** Grain or vein, darker and lighter than the tone. */
    readonly dark: string
    readonly light: string
    /** Plank or slab joints. */
    readonly joint: string
    /** Bright flecks on a stone top; none on wood. */
    readonly fleck?: string
    readonly roughness: number
    readonly metalness: number
  }
  /** The riser shelf and the wainscot along the back. */
  readonly shelf: { readonly tone: string; readonly dark: string; readonly light: string }
  /** Back wall, coasters and the shelf's top trim. */
  readonly frame: string
  /** Every metal part: coaster rims, shelf caps, candle plates, instruments. */
  readonly metal: { readonly color: string; readonly roughness: number; readonly metalness: number }
  /**
   * Props in the order of `SPOTS`. `from` is the first level index that has
   * the prop, so the apprentice's bench fills up as before.
   */
  readonly props: readonly { readonly kind: PropKind; readonly from?: number }[]
}

/** One bench per chapter of `CHAPTERS`, in order. */
export const BENCH_THEMES: readonly BenchTheme[] = [
  {
    // The bench as it shipped (#193): every colour here is the one it had.
    name: 'Apprentice Walnut',
    desk: {
      surface: 'wood',
      tone: '#261912',
      dark: '#0c0704',
      light: '#563824',
      joint: '#070403',
      roughness: 0.85,
      metalness: 0.04,
    },
    shelf: { tone: '#5a3a24', dark: '#22130a', light: '#885e3a' },
    frame: '#3b2416',
    metal: { color: '#c9a55b', roughness: 0.36, metalness: 0.48 },
    props: [
      { kind: 'corkBowl' },
      { kind: 'mortar' },
      { kind: 'notebook' },
      { kind: 'candle', from: 4 },
      { kind: 'weights', from: 9 },
    ],
  },
  {
    name: 'Alchemist Oak',
    desk: {
      surface: 'wood',
      tone: '#5e4020',
      dark: '#2a1806',
      light: '#a27a44',
      joint: '#1a0e04',
      roughness: 0.78,
      metalness: 0.04,
    },
    shelf: { tone: '#4a3018', dark: '#1e1206', light: '#7a5430' },
    frame: '#33200e',
    metal: { color: '#8f7a4c', roughness: 0.55, metalness: 0.42 },
    props: [
      { kind: 'bookStack' },
      { kind: 'mortar' },
      { kind: 'scroll' },
      { kind: 'candle' },
      { kind: 'corkBowl' },
    ],
  },
  {
    name: 'Grand Distillery Cedar',
    desk: {
      surface: 'wood',
      tone: '#4c1e12',
      dark: '#1c0602',
      light: '#94442c',
      joint: '#100302',
      roughness: 0.8,
      metalness: 0.04,
    },
    shelf: { tone: '#5e2a1c', dark: '#240a04', light: '#9a4a32' },
    frame: '#3e1810',
    metal: { color: '#d07a48', roughness: 0.3, metalness: 0.56 },
    props: [
      { kind: 'retort' },
      { kind: 'corkBowl' },
      { kind: 'scroll' },
      { kind: 'candle' },
      { kind: 'weights' },
    ],
  },
  {
    name: 'Master Slate',
    desk: {
      surface: 'stone',
      tone: '#2e3338',
      dark: '#15181c',
      light: '#5c636c',
      joint: '#0a0b0d',
      roughness: 0.9,
      metalness: 0.06,
    },
    shelf: { tone: '#22262b', dark: '#0e1013', light: '#4a5058' },
    frame: '#181b1f',
    metal: { color: '#b4bcc6', roughness: 0.3, metalness: 0.56 },
    props: [
      { kind: 'hourglass' },
      { kind: 'bookStack' },
      { kind: 'notebook' },
      { kind: 'candle' },
      { kind: 'weights' },
    ],
  },
  {
    name: "Philosopher's Obsidian",
    desk: {
      surface: 'stone',
      tone: '#1e1640',
      dark: '#08061a',
      light: '#4a3a78',
      joint: '#020203',
      fleck: '#f3cf6a',
      roughness: 0.38,
      metalness: 0.12,
    },
    shelf: { tone: '#1a1626', dark: '#07060c', light: '#3e3256' },
    frame: '#0e0c18',
    metal: { color: '#f2c75a', roughness: 0.24, metalness: 0.62 },
    props: [
      { kind: 'orrery' },
      { kind: 'crystals' },
      { kind: 'notebook' },
      { kind: 'candle' },
      { kind: 'hourglass' },
    ],
  },
]

/** The bench a level is played on: its chapter's. */
export function benchFor(levelIndex: number): BenchTheme {
  return BENCH_THEMES[chapterOf(levelIndex)] ?? BENCH_THEMES[0]
}

/** How far each prop reaches across the desk from where it stands. */
export const PROP_RADIUS: Readonly<Record<PropKind, number>> = {
  corkBowl: 0.62,
  mortar: 0.52,
  notebook: 0.74,
  candle: 0.46,
  weights: 0.42,
  bookStack: 0.64,
  scroll: 0.56,
  retort: 0.78,
  hourglass: 0.34,
  crystals: 0.42,
  orrery: 0.5,
}

/**
 * Where props stand: `x` beyond the end of the rack (`edge`) or from the
 * middle, `z` from the prop line behind it, on the side the level's seed picks.
 * A prop standing straight behind a flask is hidden by it, so the first two,
 * each chapter's own, stand well past the rack's ends, since perspective
 * draws what is further back toward the middle; the middle one is
 * mostly hidden, and is a notebook or a scroll.
 */
export const SPOTS: readonly { readonly x: number; readonly z: number; readonly edge: boolean; readonly side: 1 | -1 }[] = [
  { x: 1.5, z: -0.2, edge: true, side: 1 },
  { x: 1.5, z: -0.35, edge: true, side: -1 },
  { x: 0, z: -1.15, edge: false, side: 1 },
  { x: 0.7, z: -1.85, edge: true, side: 1 },
  { x: 0.7, z: -1.85, edge: true, side: -1 },
]

/** Half the rack's width, to the outside of its outermost rim. */
export function rackHalfWidth(slots: readonly FlaskSlot[]): number {
  let half = 0
  for (const s of slots) half = Math.max(half, Math.abs(s.x))
  return half + FLASK_RIM_RADIUS
}

/** How far the prop line is behind the back row's middle. */
export const PROP_SETBACK = 2.35

export interface PlacedProp {
  readonly kind: PropKind
  readonly x: number
  readonly z: number
  /** Turn about the vertical, in radians. */
  readonly turn: number
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function hashSeed(index: number, name: string): number {
  let h = (index + 1) * 2654435761
  for (let i = 0; i < name.length; i++) {
    h = Math.imul(h ^ name.charCodeAt(i), 2246822519)
  }
  return h >>> 0
}

/** The z of the rack's back row: its riser shelf's middle, or 0 on one row. */
export function backRowZ(slots: readonly FlaskSlot[]): number {
  return slots.some((s) => s.row === 0 && s.y > 0.05) ? -ROW_SPACING_Z / 2 : 0
}

/**
 * Where a level's props stand. The same level always looks the same, and the
 * seed only nudges a prop within its spot, so none can reach another or the
 * rack (`bench_test.ts`).
 */
export function propLayout(
  slots: readonly FlaskSlot[],
  levelIndex: number,
  seedName: string,
  theme: BenchTheme = benchFor(levelIndex),
): PlacedProp[] {
  const rand = mulberry32(hashSeed(levelIndex, seedName))
  const side = rand() < 0.5 ? 1 : -1
  const lineZ = backRowZ(slots) - PROP_SETBACK
  const half = rackHalfWidth(slots)
  const out: PlacedProp[] = []
  theme.props.forEach((p, i) => {
    // Drawn for every spot, used or not, so a prop arriving at a later level
    // does not move the ones already there.
    const jx = (rand() - 0.5) * 0.2
    const jz = (rand() - 0.5) * 0.16
    const turn = (rand() - 0.5) * 0.35
    if (p.from !== undefined && levelIndex < p.from) return
    const spot = SPOTS[i]
    const x = spot.edge ? half + spot.x : spot.x
    out.push({ kind: p.kind, x: side * spot.side * x + jx, z: lineZ + spot.z + jz, turn })
  })
  return out
}

/** How far in front of the prop line the rack's back row reaches. */
export function rackBackEdge(slots: readonly FlaskSlot[]): number {
  // The riser shelf is 1.44 deep about the back row; a coaster is a little
  // wider than a rim. Whichever reaches further back is the rack's edge.
  return backRowZ(slots) - Math.max(0.72, FLASK_RIM_RADIUS * 1.08)
}
