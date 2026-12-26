// The page round a game, for a player who does not use a mouse or a thumb.
//
// Each game takes the whole keyboard and draws its picture on a canvas. Both
// are right for playing and wrong for the page they sit in, so what is here
// gives the page back its own: keys to its links and buttons, a name for the
// picture, and an open dialog that keeps the keyboard inside it.

/** Keys a focused link or button acts on by itself. */
const PRESS_KEYS = ['Enter', ' ', 'Spacebar']

/** The link or button an event happened on, or null. */
function pageControl(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>('a[href], button') : null
}

/**
 * Leaves Enter and Space on a focused link or button to that control.
 *
 * Phaser listens on `window` and cancels every key it captures, and a
 * cancelled keydown is one the browser does not turn into a click. So a
 * player could Tab to the palette switch or to "< Games" and nothing they
 * pressed there did anything. `document` hears a key before `window` does,
 * so stopping it here keeps it from the game and leaves the browser's own
 * handling alone. The on-screen buttons send their keys to `window` directly
 * and never pass through here.
 *
 * The other half: a control clicked with a pointer lets go of focus. Left on
 * the palette switch, the next Enter or Space meant for the game would press
 * the switch again. A click the keyboard made has `detail` 0 and keeps focus.
 */
export function leavePressKeysToControls(): void {
  const keep = (e: KeyboardEvent) => {
    if (PRESS_KEYS.includes(e.key) && pageControl(e.target)) e.stopPropagation()
  }
  document.addEventListener('keydown', keep)
  document.addEventListener('keyup', keep)
  document.addEventListener('click', (e) => {
    if (e.detail > 0) pageControl(e.target)?.blur()
  })
}

/**
 * How long a press with no length is held. A game reads its keys once a
 * frame, so a keydown and keyup in one task fall between two frames.
 */
const PRESS_MS = 120

/**
 * Makes an on-screen button work for a click that no pointer made.
 *
 * The buttons act on pointer events, because a game needs to know how long
 * one is held. Assistive technology presses a button by clicking it, with no
 * pointer events at all, and `detail` is 0 on such a click.
 */
export function pressOnPlainClick(button: HTMLElement, press: () => void, release: () => void): void {
  // A press is not a wish to focus: focused, the button would take the next
  // Enter or Space for itself.
  button.addEventListener('mousedown', (e) => {
    e.preventDefault()
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  })
  button.addEventListener('click', (e) => {
    if (e.detail !== 0) return
    press()
    setTimeout(release, PRESS_MS)
  })
}

/** Gives a game's canvas a name: without one it is nothing to a screen reader. */
export function nameCanvas(canvas: HTMLCanvasElement, label: string): void {
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', label)
}

/** `nameCanvas` for a Phaser game, whose canvas may not be made yet. */
export function nameGame(
  game: { canvas: HTMLCanvasElement | null; events: { once(event: string, fn: () => void): unknown } },
  label: string,
): void {
  const name = () => game.canvas && nameCanvas(game.canvas, label)
  if (!name()) game.events.once('boot', name)
}

/**
 * Keeps the keyboard inside `open`, one of the overlay's children, or lets it
 * go with null.
 *
 * `aria-modal` says the rest of the page is out of reach and does nothing to
 * make it so: Tab went on to the buttons behind the panel. `inert` does. Call
 * it before focusing anything in the dialog, and after closing another one.
 */
export function holdInDialog(overlay: HTMLElement, open: HTMLElement | null): void {
  for (const child of overlay.children) {
    if (child instanceof HTMLElement) child.inert = open !== null && child !== open
  }
}

/**
 * Lets go of focus as a dialog closes, with the next Tab going on from
 * `opener`.
 *
 * Not simply focused, which is the usual advice: Space putts, pours or jumps
 * in these games, and on a focused opener it would open the dialog again
 * (#185). Focused and let go at once, the browser remembers the place.
 */
export function letGoAt(opener: HTMLElement): void {
  opener.focus({ preventScroll: true })
  opener.blur()
}
