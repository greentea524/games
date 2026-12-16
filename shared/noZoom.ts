// Stops the browser's zoom gestures from firing over the game shell.
//
// The shells already ask for this declaratively — every index.html carries
// `user-scalable=no, maximum-scale=1.0` and sets `touch-action: none` on
// html/body — and on Android Chrome that is enough. iOS Safari ignores
// `user-scalable` entirely (it has since iOS 10, deliberately, so that pages
// cannot trap a reader who needs to zoom), and its double-tap-to-zoom fires
// before the touch-action on the hit element is consulted.
//
// What that looks like in a game: a double tap in the dead space around the
// d-pad zooms the shell in, and because the page is `overflow: hidden` with no
// scrollable area, there is nothing to double-tap on to zoom back out. The
// player is stuck at 2x with half the controls off-screen and no way back but
// a reload.
//
// Static and Lantern Keeper each grew their own copy of this. Windup, Pocket
// Dungeon and Cart & Crate never got one, which is exactly the set of games
// the bug was reported in.
//
// The `touchend` guard is the part that does the real work. Cancelling
// `dblclick` is not enough on its own: Safari decides to zoom off the raw
// touch sequence, well before it would synthesise a dblclick, so by the time
// that event exists the zoom has already happened.

let installed = false

/**
 * Cancels double-tap and pinch zoom for the whole document.
 *
 * Call once, at startup. Repeat calls are ignored, so a game that also has an
 * older inline copy will not end up with two sets of listeners.
 */
export function preventZoomGestures(): void {
  if (installed) return
  installed = true

  // Belt and braces — this alone does not stop Safari, but it does stop the
  // synthesised click that would otherwise reach a button underneath.
  document.addEventListener(
    'dblclick',
    (event) => {
      event.preventDefault()
    },
    { passive: false },
  )

  // Pinch. A second finger is never meaningful to any of these games: the
  // d-pad claims only the first pointer to land on it, and the action buttons
  // are separate elements with their own.
  //
  // Only a touchstart that can be cancelled is. Chromium makes a second
  // finger's uncancelable once the first is moving on a `touch-action: none`
  // surface, as Deep Signal's stick thumb is when the other lands on Jump
  // (#215), and logs an error for the attempt; it cannot zoom there anyway.
  document.addEventListener(
    'touchstart',
    (event) => {
      if (event.touches.length > 1 && event.cancelable) event.preventDefault()
    },
    { passive: false },
  )

  // Double tap. Cancelling the second `touchend` inside the double-tap window
  // is what actually suppresses the zoom.
  //
  // Cancelling `touchend` also suppresses that tap's compatibility mouse
  // events, `click` among them. Touch and pointer events still arrive, so the
  // d-pad, A/B and Phaser's own input lose nothing. But every DOM button in
  // the seven three.js games, and the shells' palette and pause buttons, acts
  // on `click`. This used to say that cost nothing, and there it cost the
  // second tap: two quick taps on Potion Sort's Undo undid once, and a tile
  // tapped just after a Level Select tab was lost.
  //
  // So a tap whose click this cancels gets that click delivered here instead
  // (`redeliverClick`). Two cheaper fixes were rejected:
  //
  // - Exempting buttons, so their `touchend` is not cancelled. That relies
  //   on Safari honouring `touch-action` for double-tap. WebKit has done so
  //   since 2019 (r247212), but it still zooms on an absolutely positioned
  //   element whatever its `touch-action` (WebKit bug 218015, open), and the
  //   three.js overlay and its buttons are absolutely positioned.
  // - Cancelling only when the second tap lands near the first. Two taps on
  //   one button land on the same spot, so they would still lose the click.
  //
  // The cancel itself is unchanged, so the zoom stays blocked.
  let lastTouchEnd = 0
  document.addEventListener(
    'touchend',
    (event) => {
      const now = Date.now()
      const inWindow = now - lastTouchEnd <= 300
      lastTouchEnd = now
      const tap = endTap(event)
      // A touchend Chrome will not let be cancelled ends a drag it has
      // already taken over: there is no zoom to stop and no click to send.
      // Trying anyway logs an intervention, which every suite counts as a
      // page error.
      if (!inWindow || !event.cancelable) return
      // Read this before cancelling: a game handler that has already
      // cancelled the tap meant to suppress its click.
      const clickWasComing = !event.defaultPrevented
      event.preventDefault()
      if (clickWasComing && tap) redeliverClick(event, tap)
    },
    { passive: false },
  )

  // What a tap needs before a browser sends it a click, kept per touch.
  //
  // A cancelled `touchstart` also suppresses the click. Cart & Crate's Start
  // and Select rely on that: they act on `touchstart` and on `click`, and a
  // click sent for them would act twice. Several fingers make a pinch, not a
  // tap, and a finger that moves makes a drag.
  const starts = new Map<number, { x: number; y: number; cancelled: boolean }>()
  let multi = false
  // A click this guard sent, whose own click the browser should not also send.
  let ghost: { target: Element; until: number } | null = null

  document.addEventListener('touchstart', (event) => {
    ghost = null
    if (event.touches.length > 1) multi = true
    for (const t of event.changedTouches) {
      starts.set(t.identifier, { x: t.clientX, y: t.clientY, cancelled: event.defaultPrevented })
    }
  })
  document.addEventListener('touchcancel', () => {
    starts.clear()
    multi = false
  })

  /** Movement a tap may have, in CSS pixels, before it is a drag. */
  const SLOP = 10

  /** Forgets the lifted touch, and returns it if it was a tap that clicks. */
  function endTap(event: TouchEvent): Touch | null {
    const pinch = multi
    if (event.touches.length === 0) multi = false
    let start: { x: number; y: number; cancelled: boolean } | undefined
    for (const t of event.changedTouches) {
      start ??= starts.get(t.identifier)
      starts.delete(t.identifier)
    }
    const touch = event.changedTouches[0]
    if (!touch || !start || start.cancelled || pinch || event.changedTouches.length > 1) return null
    if (Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > SLOP) return null
    return touch
  }

  function redeliverClick(event: TouchEvent, touch: Touch): void {
    // A touch's target is where it started. The click goes there if the
    // finger is still over it, as the browser's would.
    const target = event.target
    if (!(target instanceof Element) || !target.isConnected) return
    const under = document.elementFromPoint(touch.clientX, touch.clientY)
    if (!under || !(target.contains(under) || under.contains(target))) return
    if (target.closest(':disabled')) return

    // `detail: 1`, as a pointer's click has: Potion Sort's and Anomaly Room's
    // buttons read 0 as a keyboard press and keep focus for it (#185). It is
    // sent inside `touchend`, which is itself a user gesture, so a button
    // that resumes audio or asks for pointer lock still can.
    target.dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        composed: true,
        view: window,
        detail: 1,
        clientX: touch.clientX,
        clientY: touch.clientY,
        screenX: touch.screenX,
        screenY: touch.screenY,
      }),
    )
    ghost = { target, until: Date.now() + 400 }
  }

  // If the browser sends its own click for that tap anyway, the tap would act
  // twice, so that click is dropped. Cancelling `touchend` is the documented
  // way to stop the click, and Chromium follows it. Safari has had a
  // heuristic that clicks a slow tap anyway (WebKit bug 137069). A second tap
  // inside the window is not slow, but the check is cheap. The guard lasts
  // until the next touch, and at most 400 ms.
  document.addEventListener(
    'click',
    (event) => {
      if (!ghost || !event.isTrusted) return
      const { target, until } = ghost
      ghost = null
      if (Date.now() > until || event.target !== target) return
      event.preventDefault()
      event.stopImmediatePropagation()
    },
    { capture: true },
  )
}
