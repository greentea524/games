// Deck Runner's road decoration, generated from distance (#201).
//
// The course repeats every 153.9 m and the wall scenery every 76.8 m, which is
// what makes the road look stamped. This file is the part that does not
// repeat: every mark, plate, lamp and landmark is a hash of its *absolute*
// cell on the road, so the same distance always looks the same and a recycled
// chunk can never move a detail.
//
// Nothing here touches three.js, the run or a rule. A detail is a description:
// where it is, what shape it is and how dark it is. `detail.ts` draws them in
// pooled meshes. The bands the tones live in are the road's own:
//
//   deck marks     0.50–0.85 of the deck, so they are darker than the road
//   wall detail    0.60–1.00 of the wall, never brighter than scenery
//   kerb studs     1.75 of the kerb, still darker than the deck
//
// A mark that was as bright as the lane dashes would be another lane, and one
// that was red or amber would be a hazard. The generator never uses either:
// it returns a kind and a tone, and the kind decides the shape. The fixed
// brightness table is what `roadgen_test.ts` holds it to.
//
// ## Why a cell, and not a random walk
//
// The visible window is rebuilt whenever its base cell changes (every 2 m on
// the deck, every 3 m on the kerb, every 4 m on the wall). A stateless hash
// means the window can start anywhere, in any order, and still describe the
// same road. `detail.ts` owns the pooling; this file owns the deal.
import { DECK_HALF, LANE_WIDTH } from './course'
import { zoneIndexAt } from './zones'

/** The deal's fixed seed. The road is the same in every run and every check. */
export const ROAD_SEED = 0x5eed1234

/**
 * A 32-bit integer hash of two values.
 *
 * The final xor-shift matters: the avalanche is what stops neighbouring cells
 * from sharing a pattern, and `hash01` is read by every salt below.
 */
export function hash32(a: number, b: number): number {
  let h = (a | 0) ^ Math.imul(b | 0, 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 16), 0x21f0aaad)
  h = Math.imul(h ^ (h >>> 15), 0x735a2d97)
  return (h ^ (h >>> 15)) >>> 0
}

/** The hash as a fraction in [0, 1). */
export function hash01(a: number, b: number): number {
  return hash32(a, b) / 0x100000000
}

// ------------------------------------------------------------------- deck

/** One deck mark every 2 m, with the window 8 m behind and 56 m ahead. */
export const DECK_CELL = 2
export const DECK_POOL = 32
export const DECK_BEHIND = 4

/** The deck's usable width: no mark may hang over the kerb. */
export const DECK_MARK_LIMIT = DECK_HALF - 0.28

/**
 * Clear road kept either side of a demand.
 *
 * It is wider than half the longest mark (the 2.2 m seam), so a mark whose
 * centre is clear cannot reach into a gate, a pit or a fork.
 */
export const DECK_DEMAND_CLEAR = 1.2

export type DeckKind = 'scuff' | 'patch' | 'seam' | 'plate'

export interface DeckMark {
  /** Absolute distance along the road. */
  s: number
  /** Lateral offset from the deck's centre. */
  x: number
  /** Turn about the road's normal, in radians. */
  yaw: number
  /** Across the road, in metres. */
  width: number
  /** Along the road, in metres. */
  length: number
  kind: DeckKind
}

/**
 * How much of the zone's deck colour a mark keeps.
 *
 * All under 1: the road's wear is darker than the road. The lane dashes are
 * at 1.73 times the deck and the hazard at 1.67, so no mark can be mistaken
 * for either even before its shape is read.
 */
export const DECK_TONE: Record<DeckKind, number> = {
  scuff: 0.72,
  patch: 0.6,
  seam: 0.52,
  plate: 0.84,
}

/**
 * What each place's road is made of.
 *
 * The order is a weight: a kind listed twice is dealt twice as often. It is
 * vocabulary, not brightness — every zone gets the same tone table.
 */
const DECK_KINDS: readonly (readonly DeckKind[])[] = [
  ['seam', 'plate', 'scuff', 'scuff'],
  ['scuff', 'patch', 'scuff', 'seam'],
  ['patch', 'patch', 'scuff', 'seam'],
  ['seam', 'plate', 'plate', 'scuff'],
  ['scuff', 'patch', 'scuff', 'patch'],
]

function deckSize(kind: DeckKind, r: (salt: number) => number): { width: number; length: number } {
  switch (kind) {
    case 'scuff':
      return { width: 0.1 + r(0x61) * 0.16, length: 0.6 + r(0x62) * 1.2 }
    case 'patch':
      return { width: 0.22 + r(0x63) * 0.2, length: 0.35 + r(0x64) * 0.55 }
    case 'seam':
      return { width: 0.05 + r(0x65) * 0.06, length: 0.9 + r(0x66) * 1.3 }
    case 'plate':
      return { width: 0.28 + r(0x67) * 0.18, length: 0.4 + r(0x68) * 0.4 }
  }
}

/**
 * The deck mark in a cell, or null for a clean patch of road.
 *
 * `blocked` is how the caller keeps marks out of a demand: it is asked about
 * the mark's own centre, and the caller gives it a margin wide enough for the
 * longest mark and the reaction around a hazard. The generator does not know
 * what a demand is.
 */
export function deckWearAt(
  cell: number,
  seed = ROAD_SEED,
  blocked?: (s: number) => boolean,
): DeckMark | null {
  // Wear gathers in stretches rather than falling as even confetti: one
  // 16 m region decides how worn its eight cells are.
  const region = Math.floor(cell / 8)
  const density = 0.24 + hash01(region, seed ^ 0x51ed) * 0.56
  if (hash01(cell, seed ^ 0x11) > density) return null

  const r = (salt: number) => hash01(cell, seed ^ salt)
  const s = cell * DECK_CELL + (0.15 + r(0x22) * 0.7) * DECK_CELL
  const kinds = DECK_KINDS[zoneIndexAt(s)]
  const kind = kinds[Math.floor(r(0x33) * kinds.length)] ?? 'scuff'
  const size = deckSize(kind, r)
  const half = size.width / 2

  // A mark may sit in a lane's wheel track or outside both dash strips, but
  // never across one. The dashes are the lane boundary; a scuff through them
  // reads as a mark on the marking.
  let x = 0
  for (let attempt = 0; attempt < 6; attempt++) {
    const candidate = (r(0x40 + attempt) * 2 - 1) * (DECK_MARK_LIMIT - half)
    if (Math.abs(Math.abs(candidate) - LANE_WIDTH / 2) >= half + 0.07) {
      x = candidate
      break
    }
  }

  if (blocked?.(s)) return null
  return {
    s,
    x,
    yaw: r(0x50) * Math.PI * 2,
    width: size.width,
    length: size.length,
    kind,
  }
}

// ------------------------------------------------------------------- wall

/** One wall detail every 4 m, with the window 12 m behind and 80 m ahead. */
export const WALL_CELL = 4
export const WALL_POOL = 24
export const WALL_BEHIND = 3

/** The lowest wall detail: 2.2 u over the deck, clear of the runner and camera. */
export const WALL_THETA_MIN = 0.5
export const WALL_THETA_MAX = Math.PI - 0.5
/** The structural rails' angle; detail keeps clear of them. */
const RAIL_THETA = 1.0

export type WallKind = 'seam' | 'plate' | 'rivets' | 'cable'

export interface WallDetail {
  s: number
  /** Angle from the wall on the right, in radians. */
  theta: number
  /** Along the wall's tangent. */
  width: number
  /** Out of the wall. Kept shallow; this is surface, not an obstacle. */
  height: number
  /** Down the road. */
  length: number
  kind: WallKind
}

/** How much of the zone's wall colour a detail keeps. */
export const WALL_TONE: Record<WallKind, number> = {
  seam: 0.62,
  plate: 0.82,
  rivets: 1,
  cable: 0.72,
}

function wallSize(kind: WallKind, r: (salt: number) => number): { width: number; height: number; length: number } {
  switch (kind) {
    case 'seam':
      return { width: 0.04 + r(0xb1) * 0.05, height: 0.02 + r(0xb2) * 0.02, length: 1.5 + r(0xb3) * 3.5 }
    case 'plate':
      return { width: 0.25 + r(0xb4) * 0.25, height: 0.03 + r(0xb5) * 0.03, length: 0.2 + r(0xb6) * 0.25 }
    case 'rivets':
      return { width: 0.035 + r(0xb7) * 0.025, height: 0.035, length: 0.035 + r(0xb8) * 0.025 }
    case 'cable':
      return { width: 0.03 + r(0xb9) * 0.03, height: 0.03 + r(0xba) * 0.03, length: 1 + r(0xbb) * 3 }
  }
}

export function wallDetailAt(cell: number, seed = ROAD_SEED): WallDetail | null {
  if (hash01(cell, seed ^ 0xa1) > 0.6) return null
  const r = (salt: number) => hash01(cell, seed ^ salt)
  const kinds: readonly WallKind[] = ['seam', 'plate', 'rivets', 'cable']
  const kind = kinds[Math.floor(r(0xa2) * kinds.length)] ?? 'seam'
  const size = wallSize(kind, r)

  let theta = WALL_THETA_MIN + r(0xa3) * (WALL_THETA_MAX - WALL_THETA_MIN)
  // The panels, pipes and neon grid sit on two rails at 1.0 and pi - 1.0.
  // A seam crossing a rail is fine; a plate under one is not.
  if (Math.abs(theta - RAIL_THETA) < 0.18) theta += 0.22
  if (Math.abs(theta - (Math.PI - RAIL_THETA)) < 0.18) theta -= 0.22
  theta = Math.min(WALL_THETA_MAX, Math.max(WALL_THETA_MIN, theta))

  return {
    s: cell * WALL_CELL + (0.15 + r(0xa4) * 0.7) * WALL_CELL,
    theta,
    ...size,
    kind,
  }
}

// ------------------------------------------------------------------ lamps

/**
 * A lamp's rhythm: one every 26 m, with a smooth ±4 m jitter.
 *
 * The gap between two neighbours is 26 + b - a, so it stays inside 18–34 m at
 * every index. That is the point of the jitter: fixed spacing would be another
 * clock for the player to notice.
 */
export const LAMP_FIRST = 10
export const LAMP_BASE = 26
export const LAMP_JITTER = 4
export const LAMP_POOL = 4
/** The housing's height on the wall, clear of the two scenery rails. */
const LAMP_THETA = 1.42

export interface Lamp {
  s: number
  theta: number
}

export function lampAt(index: number, seed = ROAD_SEED): Lamp {
  const s = LAMP_FIRST + index * LAMP_BASE + (hash01(index, seed ^ 0x71) * 2 - 1) * LAMP_JITTER
  const theta = hash01(index, seed ^ 0x72) < 0.5 ? LAMP_THETA : Math.PI - LAMP_THETA
  return { s, theta }
}

// -------------------------------------------------------------- landmarks

/**
 * A rare set piece. The first is pinned where no demand can be, so a run
 * always meets one before the first fork; after that they keep 300–420 m
 * apart, and one too close to a demand is skipped by the drawing layer.
 */
export const LANDMARK_FIRST = 117
export const LANDMARK_BASE = 360
export const LANDMARK_JITTER = 60

export type LandmarkKind = 'vent' | 'door' | 'junction' | 'spool'

export interface Landmark {
  s: number
  theta: number
  kind: LandmarkKind
}

const LANDMARK_KINDS: readonly LandmarkKind[] = ['vent', 'door', 'junction', 'spool']

export function landmarkAt(index: number, seed = ROAD_SEED): Landmark {
  const jitter = index <= 0 ? 0 : (hash01(index, seed ^ 0x81) * 2 - 1) * LANDMARK_JITTER
  const s = LANDMARK_FIRST + index * LANDMARK_BASE + jitter
  const kind = LANDMARK_KINDS[Math.floor(hash01(index, seed ^ 0x82) * LANDMARK_KINDS.length)] ?? 'vent'
  const theta = hash01(index, seed ^ 0x83) < 0.5 ? 1.35 : Math.PI - 1.35
  return { s, theta, kind }
}

// ------------------------------------------------------------------- kerb

/** One kerb stud padded every 3 m, with the window 12 m behind. */
export const KERB_CELL = 3
export const KERB_POOL = 32
export const KERB_BEHIND = 4

/** How much of the kerb's own tone a stud keeps: still below the deck. */
export const KERB_TONE = 1.75

export interface KerbStud {
  s: number
  side: -1 | 1
  width: number
  height: number
  length: number
}

export function kerbDetailAt(cell: number, seed = ROAD_SEED): KerbStud | null {
  if (hash01(cell, seed ^ 0xc1) > 0.62) return null
  const r = (salt: number) => hash01(cell, seed ^ salt)
  return {
    s: cell * KERB_CELL + (0.2 + r(0xc2) * 0.6) * KERB_CELL,
    side: r(0xc3) < 0.5 ? -1 : 1,
    width: 0.06 + r(0xc4) * 0.06,
    height: 0.02,
    length: 0.1 + r(0xc5) * 0.16,
  }
}
