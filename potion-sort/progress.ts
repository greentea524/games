/**
 * Reads a saved campaign position, carrying it over from an older campaign
 * that today's begins with (#199).
 *
 * The game's save and the hub's badge both read progress through this, so
 * they cannot disagree about where a player is. Pure, with no storage access,
 * so `progress_test.ts` runs it under `tsx`.
 */
import { LEVELS, savedCampaignLength } from './levels'

export interface CampaignProgress {
  /** Index of the furthest level the player may play. */
  readonly reached: number
  /** The player has cleared the last level of this campaign. */
  readonly completed: boolean
  /** Fewest moves per cleared level, keyed by level index. */
  readonly bestMoves: Readonly<Record<string, number>>
}

export const NO_PROGRESS: CampaignProgress = {
  reached: 0,
  completed: false,
  bestMoves: {},
}

/**
 * The progress in a saved payload, against today's campaign.
 *
 * A save made on today's levels is read as it is. A save made on a campaign
 * that today's begins with, such as the 15-level one before #199, keeps its
 * place and its bests: those levels are the same levels. A player who had
 * finished it goes on to the first level it did not have, rather than back to
 * Level 1. A save made on any other campaign means nothing here.
 */
export function reviveProgress(payload: Readonly<Record<string, unknown>>): CampaignProgress {
  const covered = savedCampaignLength(payload.levelsKey)
  if (covered === 0) return NO_PROGRESS

  const rawReached =
    typeof payload.reached === 'number' && Number.isFinite(payload.reached)
      ? Math.floor(payload.reached)
      : 0
  const finished = payload.completed === true
  const grown = covered < LEVELS.length

  const reached =
    finished && grown ? covered : Math.max(0, Math.min(covered - 1, rawReached))

  const bestMoves: Record<string, number> = {}
  if (typeof payload.bestMoves === 'object' && payload.bestMoves !== null) {
    for (const [k, v] of Object.entries(payload.bestMoves)) {
      const index = Number(k)
      if (!Number.isInteger(index) || index < 0 || index >= covered) continue
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        bestMoves[k] = Math.floor(v)
      }
    }
  }

  return { reached, completed: finished && !grown, bestMoves }
}
