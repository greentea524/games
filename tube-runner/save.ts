// Deck Runner's save: a distance record and a coin haul per track for
// Endless (#189), and the best of each of the ten stages (#252), through
// shared/storage.
//
// A corrupt value costs personal bests and nothing else: Endless has no resume
// point, and a stage is played from its start.
//
// A best is only a best on the layout it was set on, the same shape as
// Minigolf's course-change guard (#141), so there is one record per track.
// Version 4 adds the stages beside those records and changes nothing in them,
// so a version 3 save keeps every best and has no stage cleared. Version 2
// held a single distance record and a best coin haul, from before the
// alternate track was selectable; that record belongs to the opening track and
// is moved there. Version 1 counted rings, which is not a distance, and is
// still discarded rather than converted.
//
// The purse and the outfits (#258) are added to version 4 as it stands. A save
// without them has an empty purse and the first outfit: no total of the coins
// taken before them was kept, so there is none to give back.
import { loadSave, saveSave } from '../shared/storage'
import { SAVE_KEY, SAVE_VERSION } from './constants'
import { TRACKS, type TrackId } from './course'
import { FIRST_OUTFIT, OUTFITS, outfitById, type OutfitId } from './outfits'
import { STAGES } from './stages'

/** The bests for one track. */
export interface TrackRecord {
  /** Farthest run on this track, in metres. */
  best: number
  /** Most coins taken in one run on this track. */
  bestCoins: number
  /** Runs finished on this track. Tells "never played" from a best of zero. */
  runs: number
}

/**
 * How one play of a stage went, from `stageScore` and `stageStars`, and also
 * the bests kept for it. As a record, the score and the stars may come from
 * different plays.
 */
export interface StageRecord {
  score: number
  /** 0 to 3. */
  stars: number
  cleared: boolean
}

export interface TubeSave {
  /** Endless's bests. */
  tracks: Record<TrackId, TrackRecord>
  /** One per stage, stage 1 first. `stageRecord` reads it by number. */
  stages: readonly StageRecord[]
  /** Coins taken and not spent: coins, never the points they came to. */
  purse: number
  /** The outfits bought. `ownsOutfit` counts the free one as well. */
  owned: readonly OutfitId[]
  /** The outfit worn, which is always one that is owned. */
  outfit: OutfitId
  /**
   * The track Endless was left on, in the Playables build alone (#243). The
   * website keeps it in the URL and never writes this, so its save is the
   * string it was. Absent means the opening track.
   */
  track?: TrackId
}

const emptyRecord = (): TrackRecord => ({ best: 0, bestCoins: 0, runs: 0 })
const emptyStage = (): StageRecord => ({ score: 0, stars: 0, cleared: false })

const emptySave = (): TubeSave => ({
  tracks: { opening: emptyRecord(), alt: emptyRecord() },
  stages: STAGES.map(emptyStage),
  purse: 0,
  owned: [],
  outfit: FIRST_OUTFIT.id,
})

/** A whole non-negative number, or zero for anything else. */
const whole = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0

/** Reads one record, accepting only whole non-negative numbers. */
function readRecord(value: unknown): TrackRecord {
  if (typeof value !== 'object' || value === null) return emptyRecord()
  const d = value as Record<string, unknown>
  return { best: whole(d.best), bestCoins: whole(d.bestCoins), runs: whole(d.runs) }
}

/**
 * Reads one stage. One that was not cleared has no score and no stars, which
 * is what `stageScore` and `stageStars` give it, so a record saying otherwise
 * is not believed.
 */
function readStage(value: unknown): StageRecord {
  if (typeof value !== 'object' || value === null) return emptyStage()
  const d = value as Record<string, unknown>
  if (d.cleared !== true) return emptyStage()
  return { score: whole(d.score), stars: Math.min(whole(d.stars), 3), cleared: true }
}

/** The purse and the outfits. An id there is none of is passed over. */
function readWardrobe(d: Record<string, unknown>): Pick<TubeSave, 'purse' | 'owned' | 'outfit'> {
  const listed: unknown[] = Array.isArray(d.owned) ? d.owned : []
  const owned = OUTFITS.filter((o) => o.price > 0 && listed.includes(o.id)).map((o) => o.id)
  const worn = outfitById(d.outfit)
  return {
    purse: whole(d.purse),
    owned,
    outfit: worn && (worn.price === 0 || owned.includes(worn.id)) ? worn.id : FIRST_OUTFIT.id,
  }
}

export function loadTubeSave(): TubeSave {
  return loadSave<TubeSave>(SAVE_KEY, SAVE_VERSION, emptySave(), (payload, storedVersion) => {
    if (typeof payload !== 'object' || payload === null) return null
    const d = payload as Record<string, unknown>
    // A v2 save predates the picker: its one record is the opening track's.
    // A missing `bestCoins` there is zero, which `readRecord` already does.
    if (storedVersion === 2) {
      return { ...emptySave(), tracks: { opening: readRecord(d), alt: emptyRecord() } }
    }
    if (storedVersion !== 3 && storedVersion !== SAVE_VERSION) return null
    // From v3 the records are keyed by track. A missing track is empty, so a
    // half-written or partially migrated save cannot lend one track's record
    // to the other, and a save with no tracks at all still keeps its stages.
    const byTrack = (
      typeof d.tracks === 'object' && d.tracks !== null ? d.tracks : {}
    ) as Record<string, unknown>
    // A v3 save has no `stages`, which reads as none cleared.
    const stages: unknown[] = Array.isArray(d.stages) ? d.stages : []
    const save: TubeSave = {
      tracks: { opening: readRecord(byTrack.opening), alt: readRecord(byTrack.alt) },
      stages: STAGES.map((_, i) => readStage(stages[i])),
      ...readWardrobe(d),
    }
    const track = TRACKS.find((known) => known.id === d.track)
    return track ? { ...save, track: track.id } : save
  })
}

// ------------------------------------------------------------------ stages

/** The bests for stage `number`, 1 to 10. */
export function stageRecord(save: TubeSave, number: number): StageRecord {
  const record = save.stages[number - 1]
  if (!record) throw new RangeError(`there is no stage ${number}`)
  return record
}

/** Stage 1 is always open. Any other opens when the one before it is cleared. */
export function isStageOpen(save: TubeSave, number: number): boolean {
  stageRecord(save, number)
  return number === 1 || stageRecord(save, number - 1).cleared
}

/**
 * The last stage cleared, or 0 for none.
 *
 * Not `findLastIndex`: Safari has it from 15.4, and the hub calls this as it
 * loads, so an older phone would lose the whole page over one badge.
 */
export function lastCleared(save: TubeSave): number {
  return save.stages.reduce((last, stage, i) => (stage.cleared ? i + 1 : last), 0)
}

/**
 * Keeps the better score and the better stars of stage `number`, and says
 * whether the score is a new best.
 *
 * The two are kept separately, because the higher score can have the fewer
 * stars: a play that crashed twice and took every coin beats one that crashed
 * once and took few, for one star against two. A stage that was not cleared
 * writes no record, so losing one never costs what was already won there.
 *
 * The `coins` taken go into the purse either way.
 */
export function recordStage(
  number: number,
  result: StageRecord,
  coins = 0,
): StageRecord & { isRecord: boolean } {
  const prev = loadTubeSave()
  const before = stageRecord(prev, number)
  const played = readStage(result)
  const purse = prev.purse + whole(coins)
  if (!played.cleared) {
    if (purse > prev.purse) saveSave(SAVE_KEY, SAVE_VERSION, { ...prev, purse })
    return { ...before, isRecord: false }
  }
  const record: StageRecord = {
    score: Math.max(before.score, played.score),
    stars: Math.max(before.stars, played.stars),
    cleared: true,
  }
  const stages = prev.stages.map((stage, i) => (i === number - 1 ? record : stage))
  saveSave(SAVE_KEY, SAVE_VERSION, { ...prev, stages, purse })
  return { ...record, isRecord: played.score > before.score }
}

// ----------------------------------------------------------------- outfits

export const ownsOutfit = (save: TubeSave, id: OutfitId): boolean =>
  outfitById(id)?.price === 0 || save.owned.includes(id)

/**
 * Buys an outfit and puts it on. False, with nothing taken, for one that is
 * owned already or costs more than the purse holds.
 */
export function buyOutfit(id: OutfitId): boolean {
  const prev = loadTubeSave()
  const outfit = outfitById(id)
  if (!outfit || ownsOutfit(prev, id) || outfit.price > prev.purse) return false
  saveSave(SAVE_KEY, SAVE_VERSION, {
    ...prev,
    purse: prev.purse - outfit.price,
    owned: [...prev.owned, id],
    outfit: id,
  })
  return true
}

/** Puts on an outfit that is owned. False, and nothing changed, for any other. */
export function wearOutfit(id: OutfitId): boolean {
  const prev = loadTubeSave()
  if (!outfitById(id) || !ownsOutfit(prev, id)) return false
  if (prev.outfit !== id) saveSave(SAVE_KEY, SAVE_VERSION, { ...prev, outfit: id })
  return true
}

// ----------------------------------------------------------------- Endless

/**
 * Records a finished Endless run on `track`, and says whether it beat that
 * track's distance record.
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
  saveSave(SAVE_KEY, SAVE_VERSION, {
    ...prev,
    tracks: { ...prev.tracks, [track]: record },
    purse: prev.purse + haul,
  })
  return { ...record, isRecord }
}

/** Keeps the track Endless was left on, for the Playables build (#243). */
export function recordTrack(track: TrackId): void {
  saveSave(SAVE_KEY, SAVE_VERSION, { ...loadTubeSave(), track })
}
