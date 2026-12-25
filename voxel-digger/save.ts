// Deep Signal's save (#115): since #204, the most treasure one round of the
// detector hunt has brought up.
//
// The best used to be the fewest digs a find was named in, and lower was
// better. Now it is the most treasure, and higher is: a different unit going
// the other way, so a best kept from before is not compared with one now. The
// save's `unit` says what a best was counted in, as it did when #151 changed
// a dig to a 3×3 patch; a best in any other unit is dropped.
//
// The backyard (#215) changed the terms again: forty one-cube digs worth 3
// each left over, where the drill had twelve charges worth 10. A best from
// the drill is in another unit and is set aside the same way.
//
// The forty are no limit any more, and the unit did not change with it. A
// clear is scored just as it was, by the digs it came in under forty, so a
// best set while they ran out is a best now. `save_test.ts` pins the string.
//
// The old round count is reset on purpose. It was `finds`, the rounds a shape
// was named from four pictures. The hunt has no naming, and carrying it over
// as `rounds` would count hunts that were never played. Nothing showed it.
//
// The game and the hub badge both read through `reviveDiggerSave`, so they
// cannot disagree about what the best is.
import { loadSave, saveSave } from '../shared/storage'
import { CACHE_SPECS, PAR, SCOOP_BONUS, type CacheSpec } from './hunt'

export const KEY = 'voxel_digger_save'
const VERSION = 1

/**
 * The terms a score is counted in: what each cache is worth, the bonus a
 * dig saved is worth, and the digs it is saved from. A best set under
 * other terms is not a best under these, whichever way they moved. The words
 * are the drill's, "a charge", so the drill's unit reads as it was stored.
 */
export function scoreUnit(specs: readonly CacheSpec[], bonus: number, charges: number): string {
  return `treasure: ${specs.map((s) => `${s.kind} ${s.value}`).join(', ')}; ${bonus} a charge left of ${charges}`
}

export const SCORE_UNIT = scoreUnit(CACHE_SPECS, SCOOP_BONUS, PAR)

export interface DiggerSave {
  /** The highest score a round has ended on, or 0 for none yet. */
  best: number
  /** Rounds played to their end. */
  rounds: number
  /** Rounds in which all three caches were found. */
  cleared: number
  /** `SCORE_UNIT` when `best` was set. */
  unit: string
}

const EMPTY: DiggerSave = { best: 0, rounds: 0, cleared: 0, unit: SCORE_UNIT }

const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)

/**
 * A stored payload as a save in today's unit, or null if it is not a save.
 *
 * `unit` is the unit a best may have been set in: today's unless a test says
 * otherwise. A save in any other unit is from another way of scoring, and
 * keeps nothing: its counts are of rounds that were not this game's.
 */
export function reviveDiggerSave(payload: unknown, unit: string = SCORE_UNIT): DiggerSave | null {
  if (typeof payload !== 'object' || payload === null) return null
  const d = payload as Record<string, unknown>
  if (d.unit !== unit) return { ...EMPTY, unit }
  return { best: count(d.best), rounds: count(d.rounds), cleared: count(d.cleared), unit }
}

export function loadDiggerSave(): DiggerSave {
  return loadSave<DiggerSave>(KEY, VERSION, EMPTY, (payload) => reviveDiggerSave(payload))
}

/** A round recorded: the save as it now stands, and whether the score beat the best before it. */
export interface Recorded {
  save: DiggerSave
  newBest: boolean
}

/** Records a round that has ended. Higher is better, and a score of 0 sets no best. */
export function recordRound(score: number, cleared: boolean): Recorded {
  const prev = loadDiggerSave()
  const newBest = score > prev.best
  const save: DiggerSave = {
    best: newBest ? score : prev.best,
    rounds: prev.rounds + 1,
    cleared: prev.cleared + (cleared ? 1 : 0),
    unit: SCORE_UNIT,
  }
  saveSave(KEY, VERSION, save)
  return { save, newBest }
}

/** The hub's badge for a save: the best, or null when no round has scored. */
export function diggerBadge(save: DiggerSave): string | null {
  return save.best > 0 ? `Best ${save.best}` : null
}
