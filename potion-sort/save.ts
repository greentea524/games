/**
 * Campaign and Daily Puzzle persistence for Potion Sort (#191, #194).
 */
import { loadSave, saveSave } from '../shared/storage'
import {
  DAILY_KEY,
  EMPTY_DAILY,
  computeDailyProgress,
  type DailyProgress,
} from './daily'
import { LEVELS, LEVELS_KEY } from './levels'

const KEY = 'potion_sort_save'
const VERSION = 1

export interface PotionSortSave {
  readonly reached: number
  readonly completed: boolean
  readonly bestMoves: Readonly<Record<string, number>>
  readonly levelsKey: string
  readonly daily: DailyProgress
}

const EMPTY: PotionSortSave = {
  reached: 0,
  completed: false,
  bestMoves: {},
  levelsKey: LEVELS_KEY,
  daily: EMPTY_DAILY,
}

function parseDaily(raw: unknown): DailyProgress {
  if (typeof raw !== 'object' || raw === null) return EMPTY_DAILY
  const d = raw as Record<string, unknown>
  if (d.dailyKey !== DAILY_KEY) return EMPTY_DAILY

  const nonNegInt = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0

  return {
    lastCompletedDate:
      typeof d.lastCompletedDate === 'string' ? d.lastCompletedDate : '',
    streak: nonNegInt(d.streak),
    bestStreak: nonNegInt(d.bestStreak),
    bestMovesForDate: nonNegInt(d.bestMovesForDate),
    dailyKey: DAILY_KEY,
  }
}

export function loadPotionSave(): PotionSortSave {
  return loadSave<PotionSortSave>(KEY, VERSION, EMPTY, (payload) => {
    if (typeof payload !== 'object' || payload === null) return null
    const d = payload as Record<string, unknown>
    const daily = parseDaily(d.daily)

    if (d.levelsKey !== LEVELS_KEY) {
      return {
        ...EMPTY,
        daily,
      }
    }

    const rawReached =
      typeof d.reached === 'number' && Number.isFinite(d.reached)
        ? Math.floor(d.reached)
        : 0
    const reached = Math.max(0, Math.min(LEVELS.length - 1, rawReached))
    const completed = d.completed === true

    const bestMoves: Record<string, number> = {}
    if (typeof d.bestMoves === 'object' && d.bestMoves !== null) {
      for (const [k, v] of Object.entries(d.bestMoves)) {
        if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
          bestMoves[k] = Math.floor(v)
        }
      }
    }

    return {
      reached,
      completed,
      bestMoves,
      levelsKey: LEVELS_KEY,
      daily,
    }
  })
}

export function recordLevelClear(
  levelIndex: number,
  moves: number,
): PotionSortSave {
  const prev = loadPotionSave()
  const key = String(levelIndex)
  const prevBest = prev.bestMoves[key]
  const cleanMoves = Math.max(1, Math.floor(moves))
  const nextBestMoves: Record<string, number> = {
    ...prev.bestMoves,
    [key]: prevBest ? Math.min(prevBest, cleanMoves) : cleanMoves,
  }

  const next: PotionSortSave = {
    reached: Math.max(
      prev.reached,
      Math.min(LEVELS.length - 1, levelIndex + 1),
    ),
    completed: prev.completed || levelIndex >= LEVELS.length - 1,
    bestMoves: nextBestMoves,
    levelsKey: LEVELS_KEY,
    daily: prev.daily,
  }
  saveSave(KEY, VERSION, next)
  return next
}

export function recordDailyClear(
  dateKey: string,
  moves: number,
): PotionSortSave {
  const prev = loadPotionSave()
  const next: PotionSortSave = {
    ...prev,
    daily: computeDailyProgress(prev.daily, dateKey, moves),
  }
  saveSave(KEY, VERSION, next)
  return next
}
