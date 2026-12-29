// What a player can turn up, down or off, and where it is kept.
//
// At the start everything is as it shipped, so a player who never opens the
// panel plays the game as it was mixed and drawn. A full bar is that loudness:
// there is no louder.
import { loadSave, saveSave } from '../shared/storage'

export const KEY = 'ding_options'
const VERSION = 1
/** How many steps there are on a volume, from none to all of it. */
export const STEPS = 5

export interface Options {
  music: number
  sounds: number
  /** The grain and the dark corners over the picture. */
  film: boolean
  /** The picture is knocked about by what lands on it. */
  shake: boolean
}
export const DEFAULTS: Options = { music: STEPS, sounds: STEPS, film: true, shake: true }

/** A step as a loudness. It falls off faster than the steps do, as hearing does. */
export const loudness = (step: number): number => Math.pow(step / STEPS, 1.5)

const stepOf = (v: unknown, or: number) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= STEPS ? v : or)
const flag = (v: unknown, or: boolean) => (typeof v === 'boolean' ? v : or)

/** Whatever was stored, with anything that makes no sense put back as it shipped. */
export function reviveOptions(payload: unknown): Options {
  const { music, sounds, film, shake } = (typeof payload === 'object' && payload !== null ? payload : {}) as Record<string, unknown>
  return {
    music: stepOf(music, DEFAULTS.music),
    sounds: stepOf(sounds, DEFAULTS.sounds),
    film: flag(film, DEFAULTS.film),
    shake: flag(shake, DEFAULTS.shake),
  }
}
export const loadOptions = (): Options => loadSave<Options>(KEY, VERSION, DEFAULTS, reviveOptions)
export const saveOptions = (options: Options): void => void saveSave(KEY, VERSION, options)
