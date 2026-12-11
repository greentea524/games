// Minigolf's save (#113): the best round, in strokes — since #141, against the
// course it was set on (see `COURSE_KEY`), and since #197, one for each course.
//
// The save used to hold one best and the key of the course it was set on.
// With three courses that is three bests, each kept under its course's key:
// a Parkland best from before #197 is the same key and carries straight over,
// and a best from a course that has since changed its holes is dropped, as it
// always was. The game and the hub both read it through `reviveGolfSave`, so
// they cannot disagree about what the player's best is.
import { loadSave, saveSave } from '../shared/storage'
import { COURSES, type Course } from './holes'

export const KEY = 'minigolf_save'
const VERSION = 1

export interface GolfSave {
  /** Fewest strokes for a completed round, by the course's key. */
  bests: Record<string, number>
  /** Rounds finished, on any course. */
  rounds: number
}

const EMPTY: GolfSave = { bests: {}, rounds: 0 }

const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)

/**
 * A stored payload as bests on today's courses, or null if it is not a save.
 *
 * `keys` is every course key a best may be kept under: today's courses unless
 * a test says otherwise. A best under any other key was set on holes that are
 * no longer what they were, and is not a best on these.
 */
export function reviveGolfSave(payload: unknown, keys: string[] = COURSES.map((c) => c.key)): GolfSave | null {
  if (typeof payload !== 'object' || payload === null) return null
  const d = payload as Record<string, unknown>
  const bests: Record<string, number> = {}
  // Before #197: one best, and the key of the course it was set on.
  if (typeof d.course === 'string' && keys.includes(d.course) && count(d.best)) {
    bests[d.course] = count(d.best)
  }
  if (typeof d.bests === 'object' && d.bests !== null) {
    for (const [key, best] of Object.entries(d.bests as Record<string, unknown>)) {
      if (keys.includes(key) && count(best)) bests[key] = count(best)
    }
  }
  // The round count is kept whatever it was played on: those rounds happened.
  return { bests, rounds: count(d.rounds) }
}

export function loadGolfSave(): GolfSave {
  return loadSave<GolfSave>(KEY, VERSION, EMPTY, (payload) => reviveGolfSave(payload))
}

/** The best round on `course`, or 0 for none yet. */
export function bestOn(save: GolfSave, course: Course): number {
  return save.bests[course.key] ?? 0
}

/** Records a finished round on `course`. Lower is better, so an unset best is replaced. */
export function recordRound(course: Course, total: number): GolfSave {
  const prev = loadGolfSave()
  const best = bestOn(prev, course)
  const next: GolfSave = {
    bests: { ...prev.bests, [course.key]: best === 0 ? total : Math.min(best, total) },
    rounds: prev.rounds + 1,
  }
  saveSave(KEY, VERSION, next)
  return next
}

/**
 * The hub's badge for a save: the Parkland's best as it always was, another
 * course's by name, and how many courses have a best once there is more than
 * one. Null when no round has been finished.
 */
export function golfBadge(save: GolfSave): string | null {
  const done = COURSES.filter((c) => bestOn(save, c) > 0)
  if (done.length === 0) return null
  const first = done[0]
  const best = first.id === 'parkland' ? `Best ${bestOn(save, first)}` : `${first.name} best ${bestOn(save, first)}`
  return done.length > 1 ? `${best} · ${done.length}/${COURSES.length} courses` : best
}
