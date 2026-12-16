// Choosing what changes, escalating difficulty across rounds, scheduling
// "room is normal" rounds, and proving nothing ever mutates on screen (#114).
import * as THREE from 'three'
import {
  CANDIDATES,
  DOOR_ID,
  KEY_LIGHT,
  applyMutation,
  homePose,
  type Candidate,
  type DifficultyTier,
  type Mutation,
  type Pose,
} from './room'
import { ANOMALY_AVOID_MARGIN, poseOverlapsCircle } from './player'

/** Rounds in a run, and wrong flags allowed across the whole run. */
export const ROUNDS = 8
export const MISSES = 3

/** A repeatable source of randomness, so a failing round can be replayed. */
export type Rng = () => number

/** Mulberry32 — small, seedable, and good enough to pick from a list. */
export function seeded(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Target difficulty tier for a 0-based round index:
 *   - Rounds 1–2 (0, 1): Tier 1 (warm-up)
 *   - Rounds 3–5 (2, 3, 4): Tier 2 (uncanny)
 *   - Rounds 6–8 (5, 6, 7): Tier 3 (subtle / close-up)
 */
export function tierForRound(roundIndex: number): DifficultyTier {
  if (roundIndex < 2) return 1
  if (roundIndex < 5) return 2
  return 3
}

/**
 * Chooses which rounds in an 8-round run are "room is normal" rounds (nothing
 * changes; the player confirms via the exit door).
 *
 * Always schedules 2 normal rounds — one in rounds 3–5 and one in rounds 6–8 —
 * never on round 1 or 2 so every run opens by teaching real changes first.
 */
export function planNormalRounds(rng: Rng): Set<number> {
  const mid = 2 + Math.floor(rng() * 3) // 2, 3, or 4 (Rounds 3–5)
  const late = 5 + Math.floor(rng() * 3) // 5, 6, or 7 (Rounds 6–8)
  return new Set([mid, late])
}

const V = new THREE.Vector3()

/** World-space axis-aligned bounds of a pose, yaw and twin included. */
export function boundsOf(pose: Pose): THREE.Box3 {
  const box = new THREE.Box3()
  if (!pose.visible) return box.makeEmpty()
  const c = Math.abs(Math.cos(pose.yaw))
  const s = Math.abs(Math.sin(pose.yaw))
  const halfX = (pose.size.x * c + pose.size.z * s) / 2
  const halfZ = (pose.size.x * s + pose.size.z * c) / 2
  box.set(
    new THREE.Vector3(pose.position.x - halfX, pose.position.y - pose.size.y / 2, pose.position.z - halfZ),
    new THREE.Vector3(pose.position.x + halfX, pose.position.y + pose.size.y / 2, pose.position.z + halfZ),
  )
  if (pose.twin) {
    box.expandByPoint(V.set(pose.twin.x - halfX, pose.twin.y - pose.size.y / 2, pose.twin.z - halfZ))
    box.expandByPoint(V.set(pose.twin.x + halfX, pose.twin.y + pose.size.y / 2, pose.twin.z + halfZ))
  }
  return box
}

/** Where the key light's rays travel, as a unit vector. */
const LIGHT_DIR = new THREE.Vector3(
  KEY_LIGHT.target.x - KEY_LIGHT.position.x,
  KEY_LIGHT.target.y - KEY_LIGHT.position.y,
  KEY_LIGHT.target.z - KEY_LIGHT.position.z,
).normalize()

/** Bounds covering a pose *and* the shadow it throws on the floor. */
export function litBoundsOf(pose: Pose): THREE.Box3 {
  const box = boundsOf(pose)
  if (box.isEmpty() || LIGHT_DIR.y >= 0) return box
  const out = box.clone()
  const corner = new THREE.Vector3()
  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        corner.set(x, y, z).addScaledVector(LIGHT_DIR, y / -LIGHT_DIR.y)
        out.expandByPoint(corner)
      }
    }
  }
  return out
}

/** The camera's frustum, from the matrices it will actually render with. */
export function frustumOf(camera: THREE.PerspectiveCamera): THREE.Frustum {
  camera.updateMatrixWorld()
  camera.updateProjectionMatrix()
  return new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  )
}

/** Is any part of `before` or `after` (or their shadows) on screen? */
export function onScreen(
  frustum: THREE.Frustum,
  before: Pose,
  after: Pose,
  shadows = true,
): boolean {
  for (const pose of [before, after]) {
    const box = shadows ? litBoundsOf(pose) : boundsOf(pose)
    if (!box.isEmpty() && frustum.intersectsBox(box)) return true
  }
  return false
}

export interface Round {
  kind: 'anomaly'
  targetId: string
  label: string
  summary: string
  tier: DifficultyTier
  candidate: Candidate
  mutation: Mutation
  pose: Pose
}

export interface NormalRound {
  kind: 'normal'
  targetId: typeof DOOR_ID
  label: string
  summary: string
  tier: 0
}

export type ActiveRound = Round | NormalRound

export function makeNormalRound(): NormalRound {
  return {
    kind: 'normal',
    targetId: DOOR_ID,
    label: 'the exit door',
    summary: 'Nothing had changed — the room was normal.',
    tier: 0,
  }
}

export interface PickOptions {
  /** Candidate ids already used this run, so a run does not repeat itself. */
  used?: ReadonlySet<string>
  /** Where each candidate is *now*, for candidates no longer at home. */
  poses?: ReadonlyMap<string, Pose>
  /** Candidates the player has actually had on screen, when given (#148). */
  seen?: ReadonlySet<string>
  /** Preferred difficulty tier for this round (falls back gracefully if none out of view). */
  tier?: DifficultyTier
  /** Player footprint to keep clear of so nothing spawns or shifts onto the player. */
  avoid?: { x: number; z: number; radius: number }
  /** Test-only control: disable frustum culling. */
  frustumFilter?: boolean
  /** Test-only control: disable shadow culling. */
  shadowFilter?: boolean
}

/**
 * Picks a candidate and mutation for an anomaly round, or null if nothing is
 * currently eligible (behind the player's back, seen before, clear of player).
 *
 * Prefers unused candidates matching `options.tier`, falling back to any other
 * unused candidate before repeating an already-used candidate.
 */
export function pickRound(
  camera: THREE.PerspectiveCamera,
  rng: Rng,
  options: PickOptions = {},
): Round | null {
  const {
    used = new Set<string>(),
    poses,
    seen,
    tier,
    avoid,
    frustumFilter = true,
    shadowFilter = true,
  } = options
  const frustum = frustumOf(camera)

  const preferred: Round[] = []
  const eligible: Round[] = []
  const fallback: Round[] = []
  for (const candidate of CANDIDATES) {
    if (seen && !seen.has(candidate.id)) continue
    const before = poses?.get(candidate.id) ?? homePose(candidate)
    for (const mutation of candidate.mutations) {
      const after = applyMutation(candidate, mutation)
      if (frustumFilter && onScreen(frustum, before, after, shadowFilter)) continue
      if (
        avoid &&
        poseOverlapsCircle(candidate.id, after, avoid.x, avoid.z, avoid.radius + ANOMALY_AVOID_MARGIN)
      ) {
        continue
      }
      const round: Round = {
        kind: 'anomaly',
        targetId: candidate.id,
        label: candidate.label,
        summary: mutation.summary,
        tier: mutation.tier,
        candidate,
        mutation,
        pose: after,
      }
      if (used.has(candidate.id)) {
        fallback.push(round)
      } else {
        eligible.push(round)
        if (tier !== undefined && mutation.tier === tier) preferred.push(round)
      }
    }
  }

  const pool = preferred.length > 0 ? preferred : eligible.length > 0 ? eligible : fallback
  if (pool.length === 0) return null
  return pool[Math.floor(rng() * pool.length) % pool.length]
}
