// Tube Runner's save: a distance record and a coin haul per track, through
// shared/storage (#189, milestone 8).
//
// Endless, like Tower Stacker, so this is a record rather than a resume point
// and a corrupt value costs a personal best instead of a position in a
// campaign.
//
// A best is only a best on the layout it was set on, the same shape as
// Minigolf's course-change guard (#141), so version 3 keeps one record per
// track. Version 2 held a single distance record and a best coin haul, from
// before the alternate track was selectable; that record belongs to the
// opening track and is moved there. Version 1 counted rings, which is not a
// distance, and is still discarded rather than converted.
import { loadSave, saveSave } from '../shared/storage'
import { SAVE_KEY, SAVE_VERSION } from './constants'
import type { TrackId } from './course'

/** The bests for one track. */
export interface TrackRecord {
  /** Farthest run on this track, in metres. */
  best: number
  /** Most coins taken in one run on this track. */
  bestCoins: number
  /** Runs finished on this track. Tells "never played" from a best of zero. */
  runs: number
}

export interface TubeSave {
  tracks: Record<TrackId, TrackRecord>
}

const emptyRecord = (): TrackRecord => ({ best: 0, bestCoins: 0, runs: 0 })

const EMPTY: TubeSave = {
  tracks: { opening: emptyRecord(), alt: emptyRecord() },
}

/** Reads one record, accepting only whole non-negative numbers. */
function readRecord(value: unknown): TrackRecord {
  if (typeof value !== 'object' || value === null) return emptyRecord()
  const d = value as Record<string, unknown>
  const num = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0
  return { best: num(d.best), bestCoins: num(d.bestCoins), runs: num(d.runs) }
}

export function loadTubeSave(): TubeSave {
  return loadSave<TubeSave>(SAVE_KEY, SAVE_VERSION, EMPTY, (payload, storedVersion) => {
    if (typeof payload !== 'object' || payload === null) return null
    const d = payload as Record<string, unknown>
    // A v2 save predates the picker: its one record is the opening track's.
    // A missing `bestCoins` there is zero, which `readRecord` already does.
    if (storedVersion === 2) {
      return { tracks: { opening: readRecord(d), alt: emptyRecord() } }
    }
    if (storedVersion !== SAVE_VERSION) return null
    // A v3 payload keys its records by track. A missing track is empty, so a
    // half-written or partially migrated save cannot lend one track's record
    // to the other.
    const tracks = d.tracks
    if (typeof tracks !== 'object' || tracks === null) return null
    const byTrack = tracks as Record<string, unknown>
    return {
      tracks: {
        opening: readRecord(byTrack.opening),
        alt: readRecord(byTrack.alt),
      },
    }
  })
}

/**
 * Records a finished run on `track`, and says whether it beat that track's
 * distance record.
 *
 * The haul is its own record on the same track: a shorter run can still set
 * it, and a longer one does not have to. A best on one track never competes
 * with a best on the other, including for `isRecord`.
 */
export function recordRun(
  track: TrackId,
  distance: number,
  coins: number,
): TrackRecord & { isRecord: boolean } {
  const prev = loadTubeSave()
  const before = prev.tracks[track]
  const metres = Number.isFinite(distance) ? Math.max(0, Math.floor(distance)) : 0
  const haul = Number.isFinite(coins) ? Math.max(0, Math.floor(coins)) : 0
  const isRecord = metres > before.best
  const record: TrackRecord = {
    best: Math.max(before.best, metres),
    bestCoins: Math.max(before.bestCoins, haul),
    runs: before.runs + 1,
  }
  saveSave(SAVE_KEY, SAVE_VERSION, { tracks: { ...prev.tracks, [track]: record } })
  return { ...record, isRecord }
}
