// What a Phaser game in YouTube's frame needs beyond the shared layer (#224).
// Nothing here runs on the website.
//
// `shared/pausable.ts` stops timers and `shared/music.ts` stops the sound.
// What is left is Phaser's loop, and the presses. Phaser's own handlers for
// the page being hidden, shown, blurred or focused need nothing done: they
// move the loop's clock and cannot wake a loop that is asleep. The Playables
// suite sends all four under a pause and counts frames.
import Phaser from 'phaser'
import { isPaused, onPauseChange } from '../shared/pausable'
import { inPlayables } from '../shared/playables'
import { PLAYABLES } from './constants'

/**
 * Keeps a press made under YouTube's pause from the page and the game. Phaser
 * runs a scene's `keydown` and `pointerdown` handlers from the DOM event, not
 * from a frame, so with its loop asleep Enter still chose a menu's option.
 *
 * Not the end of a press: one that began before the pause has to be let go,
 * or the pad would go on holding its arrow. The event's own default is left
 * alone, so Esc still leaves full screen.
 */
export function ignoreInputWhilePaused(): void {
  if (!PLAYABLES || !inPlayables()) return
  const types = ['keydown', 'pointerdown', 'mousedown', 'touchstart', 'pointermove', 'mousemove', 'touchmove', 'click']
  for (const type of types) {
    window.addEventListener(type, (e) => {
      if (isPaused()) e.stopImmediatePropagation()
    }, { capture: true })
  }
}

/**
 * Gives the game the keyboard on any press. A frame has it once something in
 * it is clicked, but that is a press's default action, and Phaser and the pad
 * cancel theirs: a click on the picture left the keys with YouTube's page.
 * At the end of the press, when the browser counts a touch as the player's.
 */
export function takeKeyboardOnPress(): void {
  if (!PLAYABLES || !inPlayables()) return
  window.addEventListener('pointerup', () => window.focus(), { capture: true })
}

/** Stops `game` on YouTube's pause, and starts it on YouTube's resume alone. */
export function pauseWithHost(game: Phaser.Game): void {
  if (!PLAYABLES || !inPlayables()) return
  // A pause that came before Phaser's loop did.
  game.events.once(Phaser.Core.Events.PRE_STEP, () => {
    if (isPaused()) game.loop.sleep()
  })
  onPauseChange((paused) => {
    // Phaser starts the loop itself when it is ready to.
    if (!game.isRunning) return
    if (paused) {
      game.loop.sleep()
      return
    }
    // From now, or the first step would be as long as the pause.
    game.loop.resetDelta()
    game.loop.wake()
  })
}
