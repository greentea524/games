// What the hub shows on each game card (#67).
//
// The hub and the games are served from the same origin
// (greentea524.github.io/games/...), so this reads their save keys directly —
// no messaging layer needed.
//
// Kept out of App.tsx because the interesting part is not the rendering, it is
// deciding what "progress" means per game, and that is worth testing.
import { beaten, dingBadge, KEY as DING_KEY, reviveDingSave } from '../ding/save'
import { STAGES as DING_STAGES } from '../ding/stages'
import { golfBadge, reviveGolfSave } from '../minigolf/save'
import { LEVELS } from '../potion-sort/levels'
import { reviveProgress } from '../potion-sort/progress'
import { diggerBadge, KEY as DIGGER_KEY, reviveDiggerSave } from '../voxel-digger/save'
import { lastCleared, loadTubeSave } from '../tube-runner/save'
import { STAGES } from '../tube-runner/stages'
import { LEVELS as TILT_LEVELS } from '../tilt-maze/levels'
import { KEY as TILT_KEY, reviveTiltSave } from '../tilt-maze/save'
import { loadSave } from './storage'

export interface GameStatus {
  /** The player has finished this game. */
  completed: boolean
  /** Short progress line, or null when the game has never been opened. */
  progress: string | null
}

const NONE: GameStatus = { completed: false, progress: null }

function readPayload(key: string): Record<string, unknown> | null {
  return loadSave<Record<string, unknown> | null>(key, 1, null, (payload) =>
    typeof payload === 'object' && payload !== null
      ? (payload as Record<string, unknown>)
      : null,
  )
}

/** Static: a chapter count, and the ending flag the finale sets. */
function staticStatus(): GameStatus {
  const d = readPayload('static_save')
  if (!d) return NONE
  const flags = (d.flags ?? {}) as Record<string, unknown>
  const chapter = typeof d.chapter === 'number' ? d.chapter : 1
  return {
    completed: flags.game_ended === true,
    progress: flags.game_ended === true ? 'Finished' : `Chapter ${chapter}`,
  }
}

/** Cart & Crate: levels cleared out of the campaign's 50. */
const CART_CRATE_LEVELS = 50
function cartCrateStatus(): GameStatus {
  const d = readPayload('cart_crate_save_v1')
  if (!d) return NONE
  const cleared = Object.values(d).filter(
    (l) => typeof l === 'object' && l !== null && (l as { completed?: unknown }).completed === true,
  ).length
  if (cleared === 0) return NONE
  return {
    completed: cleared >= CART_CRATE_LEVELS,
    progress: `${cleared}/${CART_CRATE_LEVELS} levels`,
  }
}

/** Pocket Dungeon: a roguelite, so the deepest floor reached is the score. */
function pocketDungeonStatus(): GameStatus {
  const d = readPayload('pocket_dungeon_meta')
  if (!d) return NONE
  const victories = typeof d.totalVictories === 'number' ? d.totalVictories : 0
  const bestFloor = typeof d.bestFloor === 'number' ? d.bestFloor : 0
  const runs = typeof d.totalRuns === 'number' ? d.totalRuns : 0
  if (runs === 0 && bestFloor === 0) return NONE
  return {
    completed: victories > 0,
    progress: victories > 0 ? 'Cleared' : `Floor ${bestFloor}`,
  }
}

/** Windup: level index out of 32. */
const WINDUP_LEVELS = 32
function windupStatus(): GameStatus {
  const d = readPayload('windup_save')
  if (!d) return NONE
  const level = typeof d.levelIndex === 'number' ? d.levelIndex : 1
  const completed = d.completed === true
  if (!completed && level <= 1) return NONE
  return {
    completed,
    progress: completed ? 'Finished' : `Level ${level}/${WINDUP_LEVELS}`,
  }
}

/** Lantern Keeper: named stages rather than numbers. */
const LANTERN_STAGES: Record<string, string> = {
  level1: 'The Forest',
  level2: 'The Marsh',
  level3: 'The Canopy',
  level4: 'The Hollow',
}
function lanternKeeperStatus(): GameStatus {
  const d = readPayload('lantern_keeper_save')
  if (!d) return NONE
  const completed = d.completed === true
  const levelKey = typeof d.levelKey === 'string' ? d.levelKey : 'level1'
  const lit = typeof d.totalLanternsLit === 'number' ? d.totalLanternsLit : 0
  if (!completed && levelKey === 'level1' && lit === 0) return NONE
  return {
    completed,
    progress: completed ? 'Finished' : (LANTERN_STAGES[levelKey] ?? 'The Forest'),
  }
}

/**
 * Tower Stacker: endless, so the best height is the whole record (#110).
 *
 * `completed` is never true here, and that is deliberate rather than an
 * omission. The other five games have a finish to badge — a last level, a
 * boss, an ending flag. This one has no end state to reach, so picking a
 * height and calling it "complete" would badge the card with a claim the game
 * never makes. The run count is what separates "never played" from a genuine
 * best of zero, which is a real result: a first drop can miss.
 */
function towerStackerStatus(): GameStatus {
  const d = readPayload('tower_stacker_save')
  if (!d) return NONE
  const best = typeof d.best === 'number' ? d.best : 0
  const runs = typeof d.runs === 'number' ? d.runs : 0
  if (runs === 0) return NONE
  return { completed: false, progress: `Best ${best}` }
}

/**
 * Deck Runner, in `tube-runner/`: ten stages and an Endless (#252).
 *
 * Once a stage is cleared the card says how far through the ten the player is,
 * and stage 10 is the game's end. Before that it is Endless's record, which is
 * all a save from before the stages holds. Endless has two tracks, and a best
 * on one layout is not a best on the other (#141), so the record names its
 * track. The opening track is preferred when both have runs, because it is the
 * card's own capture.
 */
function tubeRunnerStatus(): GameStatus {
  const save = loadTubeSave()
  const cleared = lastCleared(save)
  if (cleared > 0) {
    return {
      completed: cleared === STAGES.length,
      progress: `Stage ${cleared} of ${STAGES.length}`,
    }
  }
  const opening = save.tracks.opening
  const alt = save.tracks.alt
  const played =
    opening.runs > 0
      ? { record: opening, label: 'Opening' }
      : alt.runs > 0
        ? { record: alt, label: 'Alternate' }
        : null
  if (!played) return NONE
  return { completed: false, progress: `Best ${played.record.best} m · ${played.label}` }
}

/**
 * Tilt Maze: a campaign, so progress is a position rather than a record.
 *
 * Unlike Tower Stacker, this one has an end — so `completed` means
 * something here and the badge can finally say so. Read through the game's
 * own reviver (#198): a save that finished the eight boards there were before
 * the campaign grew reads as Level 9, not Finished.
 */
function tiltMazeStatus(): GameStatus {
  const d = readPayload(TILT_KEY)
  const save = d ? reviveTiltSave(d) : null
  if (!save) return NONE
  const { completed, reached } = save
  if (!completed && reached <= 0) return NONE
  return {
    completed,
    progress: completed ? 'Finished' : `Level ${reached + 1}/${TILT_LEVELS.length}`,
  }
}

/**
 * Minigolf: a round has a total, and lower is better.
 *
 * The only game here whose score improves by going *down*, which is why the
 * badge says "Best 9" rather than a level or a height — a number with no
 * direction would read as progress rather than as a round.
 */
function minigolfStatus(): GameStatus {
  // Read through the game's own reviver (#197): a best is kept per course,
  // and one set on holes that have since changed is not shown — #141 grew the
  // course from par 8 to par 26, and "Best 8" would be a score nobody could
  // beat. Imported rather than copied, so it cannot drift from the game's.
  const save = reviveGolfSave(readPayload('minigolf_save'))
  const badge = save ? golfBadge(save) : null
  if (!badge) return NONE
  return { completed: true, progress: badge }
}

/**
 * Rounds found in the best run, which is the only number worth showing: a run
 * ends either cleared or out of guesses, so "runs played" says nothing about
 * how well any of them went.
 */
function anomalyRoomStatus(): GameStatus {
  const d = readPayload('anomaly_room_save')
  if (!d) return NONE
  const best = typeof d.best === 'number' ? d.best : 0
  const cleared = typeof d.cleared === 'number' ? d.cleared : 0
  if (best === 0) return NONE
  return { completed: cleared > 0, progress: `Best ${best}` }
}

/**
 * Deep Signal, in `voxel-digger/`: the most treasure a round has brought up
 * (#204), with a tick once a round has found all three caches.
 *
 * Read through the game's own reviver, so the two agree. Before #204 the best
 * was the fewest digs a shape was named in; that is another unit going the
 * other way, and a save holding one shows nothing here, as in the game.
 */
function voxelDiggerStatus(): GameStatus {
  const save = reviveDiggerSave(readPayload(DIGGER_KEY))
  const badge = save ? diggerBadge(save) : null
  if (!save || !badge) return NONE
  return { completed: save.cleared > 0, progress: badge }
}

/**
 * Potion Sort: level progress out of the campaign. A save from the 15-level
 * campaign before #199 reads as progress through this one, as it does in the
 * game, through the same `reviveProgress`.
 */
function potionSortStatus(): GameStatus {
  const d = readPayload('potion_sort_save')
  if (!d) return NONE
  const { reached, completed } = reviveProgress(d)
  if (!completed && reached <= 0) return NONE
  return {
    completed,
    progress: completed
      ? 'Finished'
      : `Level ${Math.min(reached + 1, LEVELS.length)}/${LEVELS.length}`,
  }
}

/**
 * Ding!: the stars of its three stages out of nine, with a tick once all three
 * bosses have been beaten. Before any star, the furthest round reached. A best
 * set against a boss that has since been retuned is set aside, and the win it
 * was set in is not (#141).
 */
function dingStatus(): GameStatus {
  const save = reviveDingSave(readPayload(DING_KEY))
  const badge = save ? dingBadge(save) : null
  if (!save || !badge) return NONE
  return { completed: beaten(save) === DING_STAGES.length, progress: badge }
}

/**
 * Status for each local game, keyed by the id used on the hub. Games hosted
 * elsewhere are absent — the hub cannot read another origin's storage, and
 * pretending otherwise would badge them permanently unplayed.
 */
export function readStatuses(): Record<string, GameStatus> {
  return {
    static: staticStatus(),
    'cart-crate': cartCrateStatus(),
    'pocket-dungeon': pocketDungeonStatus(),
    windup: windupStatus(),
    'lantern-keeper': lanternKeeperStatus(),
    'tower-stacker': towerStackerStatus(),
    'tube-runner': tubeRunnerStatus(),
    'tilt-maze': tiltMazeStatus(),
    minigolf: minigolfStatus(),
    'anomaly-room': anomalyRoomStatus(),
    'voxel-digger': voxelDiggerStatus(),
    'potion-sort': potionSortStatus(),
    ding: dingStatus(),
  }
}
