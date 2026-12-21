// Tube Runner's fixed numbers (#111, #120).
//
// What used to be here was the shell's, not this game's: a 160x144 render
// size, the DMG four-tone ramp, and the pixel font the 8px HUD drew in. #120
// moved the game onto `shared/stage3d.ts`, so none of it survives. The save
// key does, because it names data already on players' machines.

/**
 * Storage key and envelope version for the per-track records.
 *
 * 3 keys a best by the track it was set on, so a distance from one layout
 * cannot appear as the best on the other. 2 held one distance record and its
 * best coin haul, and is migrated to the opening track. 1 counted rings and
 * is still deliberately not migrated.
 */
export const SAVE_KEY = 'tube_runner_save'
export const SAVE_VERSION = 4

/**
 * The line drawn around a hurdle's face.
 *
 * Black, and against a black sky that is the point: a flat red rectangle on a
 * blue deck is a slab until it has an edge, and the light treats both faces
 * the same.
 */
export const OUTLINE = 0x000000

/**
 * Crashes a run survives, the last one included.
 *
 * The course asks for one demand per beat and one mistake ends a run, which
 * on a phone is a lot of endings for one thumb. Three is the smallest number
 * that lets a player learn a demand they have only just met without turning
 * the run into a walk: a crash costs one, and the runner is back on the deck
 * just past it, so no hazard can take a second life.
 */
export const LIVES = 3
