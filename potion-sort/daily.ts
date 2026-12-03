/**
 * Offline deterministic Daily Puzzle generator and streak calculation for
 * Potion Sort (#194).
 *
 * Kept free of `three` and DOM imports so `daily_test.ts` runs directly under
 * `tsx` in `npm run qa:units`.
 */
import {
  FLASK_CAPACITY,
  POTION_COLORS,
  isFlaskComplete,
  solvePuzzle,
  validateLayout,
  type Flask,
  type PotionColor,
} from './puzzle'

export const DAILY_KEY = 'potion-sort-daily-v1'

export interface DailyPuzzle {
  readonly date: string
  readonly colors: number
  readonly flasks: readonly Flask[]
  readonly label: string
}

export interface DailyProgress {
  readonly lastCompletedDate: string
  readonly streak: number
  readonly bestStreak: number
  readonly bestMovesForDate: number
  readonly dailyKey: string
}

export const EMPTY_DAILY: DailyProgress = {
  lastCompletedDate: '',
  streak: 0,
  bestStreak: 0,
  bestMovesForDate: 0,
  dailyKey: DAILY_KEY,
}

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

/** Returns the browser's local calendar date as `YYYY-MM-DD`. */
export function localDateKey(now = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
}

/** Validates and parses a `YYYY-MM-DD` calendar key. */
export function parseDateKey(dateKey: string): {
  year: number
  month: number
  day: number
} {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    throw new Error(`Invalid daily date key "${dateKey}"`)
  }
  const [year, month, day] = dateKey.split('-').map(Number)
  const probe = new Date(Date.UTC(year, month - 1, day))
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() + 1 !== month ||
    probe.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date "${dateKey}"`)
  }
  return { year, month, day }
}

/** Formats `YYYY-MM-DD` as a short readable label like `Dec 3`. */
export function formatDailyLabel(dateKey: string): string {
  const { month, day } = parseDateKey(dateKey)
  return `${MONTHS[month - 1]} ${day}`
}

/** Returns the exact preceding calendar day in `YYYY-MM-DD`. */
export function previousDateKey(dateKey: string): string {
  const { year, month, day } = parseDateKey(dateKey)
  const prev = new Date(Date.UTC(year, month - 1, day - 1))
  return `${prev.getUTCFullYear()}-${pad2(prev.getUTCMonth() + 1)}-${pad2(prev.getUTCDate())}`
}

/** Returns day of week `0..6` (Sun..Sat) for `dateKey`. */
export function dayOfWeek(dateKey: string): number {
  const { year, month, day } = parseDateKey(dateKey)
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay()
}

function fnv1a(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Validates that a candidate daily board is balanced, has no pre-solved flasks,
 * and solves within bounded search in at least `minMoves` pours.
 */
export function isValidDailyCandidate(
  flasks: readonly Flask[],
  minMoves = 8,
): { readonly valid: boolean; readonly moves: number } {
  if (validateLayout(flasks, FLASK_CAPACITY) !== null) {
    return { valid: false, moves: 0 }
  }
  if (flasks.some((f) => isFlaskComplete(f, FLASK_CAPACITY))) {
    return { valid: false, moves: 0 }
  }
  const res = solvePuzzle(flasks, {
    capacity: FLASK_CAPACITY,
    maxStates: 6000,
    weight: 2,
  })
  return {
    valid: res.solvable && res.moves.length >= minMoves,
    moves: res.moves.length,
  }
}

/**
 * Deterministically generates a guaranteed-solvable daily puzzle for
 * `dateKey` (`YYYY-MM-DD`).
 */
export function generateDailyPuzzle(dateKey: string): DailyPuzzle {
  const dow = dayOfWeek(dateKey)
  // 7 colors Fri–Sun, 6 colors Mon–Thu (+2 empty helper flasks).
  const colors = dow === 0 || dow === 5 || dow === 6 ? 7 : 6
  const activeColors = POTION_COLORS.slice(0, colors)

  for (let nonce = 0; nonce < 200; nonce++) {
    const rand = mulberry32(fnv1a(`${DAILY_KEY}:${dateKey}:${nonce}`))
    const pool: PotionColor[] = []
    for (const color of activeColors) {
      for (let k = 0; k < FLASK_CAPACITY; k++) {
        pool.push(color)
      }
    }
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1))
      const tmp = pool[i]
      pool[i] = pool[j]
      pool[j] = tmp
    }

    const flasks: Flask[] = []
    for (let f = 0; f < colors; f++) {
      flasks.push(pool.slice(f * FLASK_CAPACITY, (f + 1) * FLASK_CAPACITY))
    }
    flasks.push([], [])

    if (isValidDailyCandidate(flasks, colors + 2).valid) {
      return {
        date: dateKey,
        colors,
        flasks,
        label: formatDailyLabel(dateKey),
      }
    }
  }

  throw new Error(`Could not generate valid daily puzzle for ${dateKey}`)
}

/** Computes updated daily streak and best-move state for a completed `dateKey`. */
export function computeDailyProgress(
  prev: DailyProgress,
  dateKey: string,
  moves: number,
): DailyProgress {
  parseDateKey(dateKey)
  const cleanMoves = Math.max(1, Math.floor(moves))
  const validPrev = prev.dailyKey === DAILY_KEY ? prev : EMPTY_DAILY

  if (validPrev.lastCompletedDate === dateKey) {
    const bestMovesForDate =
      validPrev.bestMovesForDate > 0
        ? Math.min(validPrev.bestMovesForDate, cleanMoves)
        : cleanMoves
    return {
      ...validPrev,
      bestMovesForDate,
    }
  }

  const prevDay = previousDateKey(dateKey)
  const streak =
    validPrev.lastCompletedDate === prevDay ? validPrev.streak + 1 : 1
  const bestStreak = Math.max(validPrev.bestStreak, streak)

  return {
    lastCompletedDate: dateKey,
    streak,
    bestStreak,
    bestMovesForDate: cleanMoves,
    dailyKey: DAILY_KEY,
  }
}
