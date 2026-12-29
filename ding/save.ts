// Ding!'s save: for each stage, the furthest round reached and the best fight.
//
// One fight is better than another if it kept more hearts, and between two
// that kept the same it is the faster. It is one record and not two, so the
// stars and the time on the screen are of the same fight.
//
// There is a best for each level, and Hard's is kept where the only one was, so
// the bests from before there was a choice are Hard's, which is what they were
// won on. What is open and what is beaten are the same on both.
//
// A time is only a best against the boss it was set against, so the save keeps
// `fightKey()` beside it and a best with another key is set aside (#141). That
// the boss was beaten is not undone by retuning it, and nor is what it opened.
//
// Every stage's record is filed under its id. The trunk's was there before the
// others, so a save from then reads as one that has not met them. The game
// and the hub both read through `reviveDingSave`, so they cannot disagree.
import { loadSave, saveSave } from '../shared/storage'
import { HEARTS } from './rules'
import { A_FLOOR, LEVELS, STAGES, fightKey, stageOf, type Level, type StageId } from './stages'

export const KEY = 'ding_save'
const VERSION = 1

export interface Best {
  /** Hearts left at the end. */
  stars: number
  /** Whole seconds. */
  time: number
}
export interface StageSave {
  /** The furthest round reached on either level, from 1, or 0 if no fight has ended. */
  round: number
  /** Fights won. */
  won: number
  best: Record<Level, Best | null>
}
export type DingSave = Record<StageId, StageSave>

const each = <T>(of: (id: StageId) => T): Record<StageId, T> =>
  Object.fromEntries(STAGES.map(({ id }) => [id, of(id)])) as Record<StageId, T>
const NONE: StageSave = { round: 0, won: 0, best: { easy: null, hard: null } }
const keyOf = (id: StageId, level: Level) => fightKey(stageOf(id, level).phases)

const count = (v: unknown, most = Infinity) =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(most, Math.floor(v)) : 0

function reviveBest(d: unknown, id: StageId, level: Level): Best | null {
  if (typeof d !== 'object' || d === null) return null
  const { stars, time, key } = d as Record<string, unknown>
  const best = { stars: count(stars, HEARTS), time: count(time) }
  return key === keyOf(id, level) && best.stars > 0 && best.time > 0 ? best : null
}
function reviveStage(d: unknown, id: StageId): StageSave {
  if (typeof d !== 'object' || d === null) return NONE
  const { round, won, easy } = d as Record<string, unknown>
  return {
    round: count(round, stageOf(id, 'hard').phases.length),
    won: count(won),
    best: { easy: reviveBest(easy, id, 'easy'), hard: reviveBest(d, id, 'hard') },
  }
}

/** A stored payload as a save, or null if it is not one. */
export function reviveDingSave(payload: unknown): DingSave | null {
  if (typeof payload !== 'object' || payload === null) return null
  return each((id) => reviveStage((payload as Record<string, unknown>)[id], id))
}

export function loadDingSave(): DingSave {
  return loadSave<DingSave>(KEY, VERSION, each(() => NONE), (payload) => reviveDingSave(payload))
}

/** Whether a player has got to a stage: played it, or *reached* the last round
 *  of the one before. A beginner mostly loses to the trunk, and needing the win
 *  would keep most of them from ever seeing the lift. */
function gotTo(save: DingSave, i: number): boolean {
  if (i === 0 || save[STAGES[i].id].round > 0) return true
  const before = STAGES[i - 1]
  return save[before.id].round >= before.phases.length || save[before.id].won > 0
}
/** The first stage of each floor always is, so either can be played from the start. */
export function isOpen(save: DingSave, id: StageId): boolean {
  const i = STAGES.findIndex((stage) => stage.id === id)
  return i % A_FLOOR === 0 || gotTo(save, i)
}
/**
 * Where the title stands you. The laundry being open is not having got to it,
 * or a new player would start downstairs.
 */
export const furthest = (save: DingSave): StageId => STAGES.reduce((far, { id }, i) => (gotTo(save, i) ? id : far), STAGES[0].id)

export const better = (a: Best, b: Best | null): boolean =>
  !b || a.stars > b.stars || (a.stars === b.stars && a.time < b.time)

export interface Recorded {
  save: DingSave
  /** This stage's best on that level, and whether it was just set. */
  best: Best | null
  isBest: boolean
  /** The stage this fight has opened, if it has. */
  opened: StageId | null
}
/**
 * Writes a fight that has ended, or has got as far as another round. The other
 * stages' records are written back as they were.
 */
export function recordFight(id: StageId, end: { level: Level; round: number; won: boolean; stars: number; time: number }): Recorded {
  const before = loadDingSave()
  const was = before[id]
  const mine = { stars: end.stars, time: Math.max(1, Math.round(end.time)) }
  const isBest = end.won && better(mine, was.best[end.level])
  const now: StageSave = {
    round: Math.max(was.round, end.round),
    won: was.won + (end.won ? 1 : 0),
    best: isBest ? { ...was.best, [end.level]: mine } : was.best,
  }
  const save = { ...before, [id]: now }
  saveSave(KEY, VERSION, each((s) => {
    const { round, won, best } = save[s]
    const { easy, hard } = best
    return { round, won, ...hard, key: keyOf(s, 'hard'), ...(easy && { easy: { ...easy, key: keyOf(s, 'easy') } }) }
  }))
  return { save, best: now.best[end.level], isBest, opened: STAGES.find((s) => isOpen(save, s.id) && !isOpen(before, s.id))?.id ?? null }
}

/** Seconds as a clock says them. */
export function clockTime(seconds: number): string {
  const s = Math.round(seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export const beaten = (save: DingSave): number => STAGES.filter(({ id }) => save[id].won > 0).length

/**
 * Whether the hub gives it a tick: everybody upstairs has been beaten. What is
 * downstairs came later, and a game somebody had finished stays finished.
 */
export const finished = (save: DingSave): boolean => STAGES.slice(0, A_FLOOR).every(({ id }) => save[id].won > 0)

/** What the hub's card says, or null if no fight has ended. */
export function dingBadge(save: DingSave): string | null {
  // The most won on a stage, on whichever level that was.
  const stars = STAGES.reduce((n, { id }) => n + Math.max(...LEVELS.map((level) => save[id].best[level]?.stars ?? 0)), 0)
  if (stars) return `${stars} of ${STAGES.length * HEARTS} stars`
  if (beaten(save)) return `${beaten(save)} of ${STAGES.length} beaten`
  // Reduced and not `findLastIndex`: the hub reads this, and Safari before 15.4
  // has no such method.
  const at = STAGES.reduce((far, { id }, i) => (save[id].round > 0 ? i : far), -1)
  return at < 0 ? null : `Stage ${at + 1}, round ${save[STAGES[at].id].round}`
}
