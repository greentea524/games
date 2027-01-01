// Tilt Maze's save (#112).
//
// Unlike the two endless games, this one has a finish, so the save is a
// position in a campaign rather than a record: the furthest level reached, and
// whether the last one was cleared.
//
// #198 grew the campaign from eight boards to sixteen, which changed what
// "cleared the last one" means. A save now says how many boards there were
// when it was written. One that finished a shorter campaign is read as having
// reached the first board after it: a player who cleared the eighth board
// before the Alpine chapter existed starts on the ninth, and the hub's badge
// says "Level 9/16" where it said "Finished". The game and the hub both read
// it through `reviveTiltSave`, so they cannot disagree.
import { LEVELS } from './levels'
import { loadSave, saveSave } from '../shared/storage'

export const KEY = 'tilt_maze_save'
const VERSION = 1

/** The campaign's length before #198. Saves from then do not say it. */
export const SHIPPED_BOARDS = 8

export interface TiltSave {
  /** Highest level index unlocked. */
  reached: number
  /** Every level cleared. */
  completed: boolean
  /** Board indices cleared with zero drops (clean runs). */
  clean: number[]
}

const EMPTY: TiltSave = { reached: 0, completed: false, clean: [] }

/**
 * A stored payload as it stands against a campaign of `boards` boards, or
 * null if it is not a save.
 *
 * The version stays 1: the new field is optional, and the hub reads every
 * game's save at version 1.
 */
export function reviveTiltSave(payload: unknown, boards: number = LEVELS.length): TiltSave | null {
  if (typeof payload !== 'object' || payload === null) return null
  const d = payload as Record<string, unknown>
  const reached =
    typeof d.reached === 'number' && Number.isFinite(d.reached) && d.reached >= 0
      ? Math.floor(d.reached)
      : 0
  const completed = d.completed === true
  const writtenFor =
    typeof d.boards === 'number' && Number.isFinite(d.boards) && d.boards > 0
      ? Math.floor(d.boards)
      : SHIPPED_BOARDS
  const clean = Array.isArray(d.clean)
    ? [...new Set(d.clean.filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < boards))].sort((a, b) => a - b)
    : []
  // Finished a campaign that has since grown: the next board is the first one
  // the player has not seen.
  if (completed && writtenFor < boards) return { reached: writtenFor, completed: false, clean }
  return { reached, completed, clean }
}

export function loadTiltSave(): TiltSave {
  return loadSave<TiltSave>(KEY, VERSION, EMPTY, (payload) => reviveTiltSave(payload))
}

/** Records progress. Never moves `reached` backwards. */
export function recordProgress(level: number, completed: boolean, cleanLevel?: number): TiltSave {
  const prev = loadTiltSave()
  const clean = new Set(prev.clean)
  if (cleanLevel !== undefined && Number.isInteger(cleanLevel) && cleanLevel >= 0 && cleanLevel < LEVELS.length) {
    clean.add(cleanLevel)
  }
  const next: TiltSave = {
    reached: Math.max(prev.reached, level),
    completed: prev.completed || completed,
    clean: [...clean].sort((a, b) => a - b),
  }
  saveSave(KEY, VERSION, { ...next, boards: LEVELS.length })
  return next
}
