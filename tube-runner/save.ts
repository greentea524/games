// Tube Runner's save: one number, through shared/storage (#111, milestone 5).
//
// Endless, like Tower Stacker, so this is a record rather than a resume point
// and a corrupt value costs a personal best instead of a position in a
// campaign.
//
// The score changed from rings to distance in milestone 5, so SAVE_VERSION is
// 2. A v1 best counted rings and cannot sit on a distance score — the same
// shape as Minigolf's best from another course (#141) — so it is treated as no
// save at all rather than converted, which would invent a number.
import { loadSave, saveSave } from '../shared/storage'
import { SAVE_KEY, SAVE_VERSION } from './constants'

export interface TubeSave {
  /** Farthest run, in metres. */
  best: number
  /** Runs finished. Tells "never played" from a genuine best of zero. */
  runs: number
}

const EMPTY: TubeSave = { best: 0, runs: 0 }

export function loadTubeSave(): TubeSave {
  return loadSave<TubeSave>(SAVE_KEY, SAVE_VERSION, EMPTY, (payload, storedVersion) => {
    // The version is read, not just the payload: `loadSave` hands a reviver a
    // payload from any envelope, and a v1 best is not a distance.
    if (storedVersion !== SAVE_VERSION) return null
    if (typeof payload !== 'object' || payload === null) return null
    const d = payload as Record<string, unknown>
    const num = (v: unknown) =>
      typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0
    return { best: num(d.best), runs: num(d.runs) }
  })
}

/** Records a finished run, and says whether it beat the record. */
export function recordRun(distance: number): TubeSave & { isRecord: boolean } {
  const prev = loadTubeSave()
  const metres = Number.isFinite(distance) ? Math.max(0, Math.floor(distance)) : 0
  const isRecord = metres > prev.best
  const next: TubeSave = {
    best: Math.max(prev.best, metres),
    runs: prev.runs + 1,
  }
  saveSave(SAVE_KEY, SAVE_VERSION, next)
  return { ...next, isRecord }
}
