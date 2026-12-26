/**
 * What the Level Select dialog shows (#200): a tab per chapter, and a tile
 * per level saying its tier, whether it is cleared, its best and whether it
 * can be played yet.
 *
 * Pure, with no DOM or storage, so `levelselect_test.ts` runs it under `tsx`
 * and the dialog only draws what this returns.
 */
import { CHAPTERS, LEVELS } from './levels'
import type { CampaignProgress } from './progress'
import type { Difficulty } from './puzzle'

export interface LevelTile {
  /** Index into `LEVELS`. */
  readonly index: number
  /** The number a player sees, counted from 1. */
  readonly number: number
  readonly name: string
  readonly difficulty: Difficulty
  readonly cleared: boolean
  /** Fewest moves this level has been cleared in, or null if never. */
  readonly best: number | null
  /** Past the furthest level the player has reached. */
  readonly locked: boolean
  /** The campaign level the game is on. */
  readonly current: boolean
}

export interface ChapterTab {
  /** Index into `CHAPTERS`. */
  readonly index: number
  readonly name: string
  /** The chapter's levels as the ticket names them, e.g. `L16–35`. */
  readonly range: string
  readonly cleared: number
  readonly total: number
  readonly tiles: readonly LevelTile[]
}

/**
 * A level can be played once the player has reached it. A cleared level is
 * always open, and so is every level once the campaign is finished.
 */
export function isUnlocked(progress: CampaignProgress, index: number): boolean {
  return (
    progress.completed ||
    index <= progress.reached ||
    progress.bestMoves[String(index)] !== undefined
  )
}

export function levelSelect(
  progress: CampaignProgress,
  currentLevel: number,
): ChapterTab[] {
  return CHAPTERS.map((chapter, chapterIndex) => {
    const tiles: LevelTile[] = []
    for (let i = chapter.start; i < chapter.start + chapter.count; i++) {
      const level = LEVELS[i]
      const best = progress.bestMoves[String(i)]
      tiles.push({
        index: i,
        number: i + 1,
        name: level.name,
        difficulty: level.difficulty,
        cleared: best !== undefined,
        best: best ?? null,
        locked: !isUnlocked(progress, i),
        current: i === currentLevel,
      })
    }
    return {
      index: chapterIndex,
      name: chapter.name,
      range: `L${chapter.start + 1}–${chapter.start + chapter.count}`,
      cleared: tiles.filter((t) => t.cleared).length,
      total: chapter.count,
      tiles,
    }
  })
}

/** How many campaign levels the player has cleared. YouTube's score too. */
export function levelsCleared(progress: CampaignProgress): number {
  let cleared = 0
  for (let i = 0; i < LEVELS.length; i++) {
    if (progress.bestMoves[String(i)] !== undefined) cleared++
  }
  return cleared
}

/**
 * Campaign progress line for the Level Select header (#255).
 * Marks a finished campaign explicitly ("100 of 100 cleared · Campaign complete").
 */
export function campaignSummary(progress: CampaignProgress): string {
  const cleared = levelsCleared(progress)
  return progress.completed
    ? `${cleared} of ${LEVELS.length} cleared · Campaign complete`
    : `${cleared} of ${LEVELS.length} cleared`
}

/**
 * The tile a grid of `columns` moves to from `from` on an arrow key, or
 * `from` itself at an edge. Left and right run on through the rows, as
 * reading does; up and down keep the column.
 */
export function gridStep(
  from: number,
  count: number,
  columns: number,
  dx: number,
  dy: number,
): number {
  const to = from + dx + dy * Math.max(1, columns)
  return to < 0 || to >= count ? from : to
}
