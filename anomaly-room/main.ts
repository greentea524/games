// The Anomaly Room's controls (#114, #118).
//
// Looking around and walking the room share the whole canvas across both
// input models:
//
//   Touch    bottom-left virtual stick walks, drag anywhere else to look with
//            the camera following the finger (drag right looks right, drag
//            down looks down), tap to flag whatever is under the tap.
//   Desktop  WASD walks, click the room (or Mouse view / Ready / Next round)
//            to enter pointer-lock FPS mouse view where moving the mouse turns
//            the camera directly and clicking flags what is in the centre.
//            Esc releases the cursor. Arrow keys + Space also play end to end.
//
// A tap and a drag arrive through the same events, so the two are separated by
// how far the pointer travelled — and by that alone. An earlier version also
// required a tap to be released inside 350ms, which is wrong twice over: a
// deliberate tap from someone who does not hurry takes longer than that, and a
// press that never moves is a tap however long it is held. It also made the
// touch suite fail in a way that looked like the game ignoring input, because
// a CDP tap's round trips put half a second between the two events.
import { createGame } from './game'
import { createHud } from './hud'
import { createRoomAudio } from './audio'
import { exposeForQA } from '../shared/devtools'
import { preventZoomGestures } from '../shared/noZoom'
import '../shared/stage3d.css'
import './style.css'

const parent = document.getElementById('stage')
if (!parent) throw new Error('#stage is missing from the page')

const game = createGame(parent)
exposeForQA(game)
preventZoomGestures()
const audio = createRoomAudio()
game.onStep((foot) => audio.step(foot))

const canvas = game.stage.renderer.domElement

/**
 * Asks for pointer lock, tolerating both shapes of the API.
 *
 * Older Chromium returns undefined and newer returns a promise that rejects if
 * the document is not allowed to lock — an unhandled rejection either way if
 * you assume the wrong one, and the touch suite counts a page error as a
 * failure.
 */
function requestLook(): void {
  try {
    void Promise.resolve(canvas.requestPointerLock()).catch(() => {})
  } catch {
    // Some browsers throw synchronously instead. Nothing to do either way.
  }
}

let stickForward = 0
let stickStrafe = 0
let lastMoveF = 0
let lastMoveS = 0

function syncMove(forward: number, strafe: number) {
  if (forward === lastMoveF && strafe === lastMoveS) return
  lastMoveF = forward
  lastMoveS = strafe
  game.setMove(forward, strafe)
}

createHud(game, audio, {
  mouseLook: requestLook,
  locked: () => document.pointerLockElement === canvas,
  stickMove(forward, strafe) {
    stickForward = forward
    stickStrafe = strafe
    if (forward !== 0 || strafe !== 0) audio.wake()
  },
})

/** While the room is on screen to look round: studying it, or searching it. */
const inRoom = () => game.phase() === 'study' || game.phase() === 'looking'

// A panel over the room lets the pointer go (#185). Mouse look kept it locked
// behind a round's result, so the cursor was hidden and every click went to
// the canvas, where a flag outside 'looking' does nothing: the panel's button
// could not be pressed without Esc first. Mouse look is asked for again from
// its button, as it was at the start.
game.onChange(() => {
  if (!inRoom()) {
    stickForward = 0
    stickStrafe = 0
    syncMove(0, 0)
    if (document.pointerLockElement === canvas) {
      try {
        document.exitPointerLock?.()
      } catch {
        // Nothing to release.
      }
    }
  }
})

/**
 * Radians of turn per CSS pixel of touch drag.
 *
 * Chosen so a drag across the short side of a phone turns you about a hundred
 * and twenty degrees — far enough to sweep the room in two or three strokes,
 * short enough that a small correction stays small.
 */
const LOOK_PER_PIXEL = 0.0055

/**
 * Radians of turn per pixel of pointer-lock mouse movement on desktop.
 * Smoother than phone drag (~350 px for a 90° turn) so aiming at small wall
 * props feels steady.
 */
const MOUSE_LOOK_PER_PIXEL = 0.0026

/** Drops occasional single-frame pointer-lock delta spikes on desktop browsers. */
const MAX_MOUSE_DELTA = 180

/** A press that stays within this many pixels is a tap, not a drag. */
const TAP_SLOP = 10

/** Tells the game where a touch pointer is, so it can outline what is under it. */
function pointAt(e: PointerEvent) {
  const rect = canvas.getBoundingClientRect()
  game.point((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height)
}

let dragId: number | null = null
let lastX = 0
let lastY = 0
let downX = 0
let downY = 0
let travelled = 0
/** True only if pointer lock was already active when the current click began. */
let lockedOnDown = false

document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === canvas) {
    if (inRoom()) game.point(0.5, 0.5)
  } else {
    lockedOnDown = false
    game.point(null, null)
  }
})

canvas.addEventListener('pointerdown', (e) => {
  // Already in Mouse View: a press belongs to the click handler below so it
  // flags the centre crosshair rather than the frozen pre-lock cursor spot.
  if (document.pointerLockElement === canvas) {
    lockedOnDown = true
    audio.wake()
    return
  }
  lockedOnDown = false
  // On desktop mouse, clicking the room enters FPS mouse view directly instead
  // of grab-and-drag — and never spends a guess on the lock-engaging click.
  if (e.pointerType === 'mouse') {
    audio.wake()
    if (inRoom()) requestLook()
    e.preventDefault()
    return
  }
  if (dragId !== null) return
  dragId = e.pointerId
  lastX = downX = e.clientX
  lastY = downY = e.clientY
  travelled = 0
  // Outline whatever is under the press (#176): on a touch screen this is the
  // only moment the game can say "that is a thing you can choose".
  pointAt(e)
  // The audio context cannot start before a gesture, so this is the moment.
  audio.wake()
  try {
    canvas.setPointerCapture(e.pointerId)
  } catch {
    // Safari has thrown here for pointers that ended in the same frame.
  }
  e.preventDefault()
})

canvas.addEventListener('pointermove', (e) => {
  // Under pointer lock there is no pointer to capture and no button held, so
  // mouse movement turns the camera directly.
  if (document.pointerLockElement === canvas) {
    if (!inRoom()) return
    if (Math.abs(e.movementX) > MAX_MOUSE_DELTA || Math.abs(e.movementY) > MAX_MOUSE_DELTA) return
    game.turn(e.movementX * MOUSE_LOOK_PER_PIXEL, e.movementY * MOUSE_LOOK_PER_PIXEL)
    // Locked, the aim is the centre of the screen.
    game.point(0.5, 0.5)
    return
  }
  // Touch / pen drag-to-look (mouse uses pointer-lock mouse view above).
  if (e.pointerType === 'mouse' || e.pointerId !== dragId) return
  const dx = e.clientX - lastX
  const dy = e.clientY - lastY
  lastX = e.clientX
  lastY = e.clientY
  travelled += Math.hypot(dx, dy)
  // Once it is a drag it is not a choice, and the outline goes.
  if (travelled > TAP_SLOP * 2) game.point(null, null)
  // A finger moves the *camera*, the same way the mouse is the head under
  // pointer lock: drag right and the head turns right, drag down and it looks
  // down.
  game.turn(dx * LOOK_PER_PIXEL, dy * LOOK_PER_PIXEL)
  e.preventDefault()
})

const endDrag = (e: PointerEvent) => {
  if (e.pointerId !== dragId) return
  dragId = null
  game.point(null, null)
  const moved = Math.hypot(e.clientX - downX, e.clientY - downY)
  // Both the straight-line distance and the path length: a drag that curls
  // back to where it started has moved a long way and is not a tap.
  if (moved > TAP_SLOP || travelled > TAP_SLOP * 2) return
  const rect = canvas.getBoundingClientRect()
  const result = game.flag((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height)
  if (result) audio.sting(result.correct)
}
canvas.addEventListener('pointerup', endDrag)
canvas.addEventListener('pointerleave', () => {
  if (dragId === null && document.pointerLockElement !== canvas) game.point(null, null)
})
canvas.addEventListener('pointercancel', endDrag)

// ---------------------------------------------------------- pointer lock

canvas.addEventListener('click', (e) => {
  if (document.pointerLockElement !== canvas) return
  // Ignore the click that just engaged pointer lock so clicking the room to
  // start mouse view never accidentally spends a guess.
  if (!lockedOnDown) return
  lockedOnDown = false
  // Locked, the pointer has no position, so a click is always the centre.
  const result = game.flag(0.5, 0.5)
  if (result) audio.sting(result.correct)
  e.preventDefault()
})

// ------------------------------------------------------------- keyboard
//
// WASD walks around the room, the arrow keys turn the head, V switches between
// first-person and third-person views, and Space flags what is ahead.

const KEY_STEP = 0.06
const held = new Set<string>()

const LOOK_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'])
const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD'])

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return
  if (e.code === 'Space' || e.code === 'Enter') {
    // A focused button takes Space and Enter as a press of its own. Acting
    // here too would do it twice, and two `next()`s skip a round.
    const target = e.target as HTMLElement | null
    if (target?.closest?.('button, a, input, select, textarea')) return
    e.preventDefault()
    const phase = game.phase()
    // Ready, while the room is being studied; flag what is ahead after that;
    // and on a panel, what its button does (#185), so a whole run can be
    // played without a pointer, as this path promises. A held key does not
    // run through the panels.
    if (phase === 'study') {
      if (!e.repeat) game.ready()
    } else if (phase === 'looking') {
      const result = game.flag(0.5, 0.5)
      if (result) audio.sting(result.correct)
    } else if (e.repeat) {
      return
    } else if (phase === 'right' || phase === 'wrong') {
      game.next()
    } else if (phase === 'won' || phase === 'over') {
      game.restart()
    }
    return
  }
  if (e.code === 'KeyV') {
    const target = e.target as HTMLElement | null
    if (target?.closest?.('button, a, input, select, textarea')) return
    e.preventDefault()
    if (!e.repeat && inRoom()) {
      audio.wake()
      game.toggleView()
    }
    return
  }
  if (LOOK_KEYS.has(e.code) || MOVE_KEYS.has(e.code)) {
    held.add(e.code)
    audio.wake()
    e.preventDefault()
  }
})
window.addEventListener('keyup', (e) => held.delete(e.code))
window.addEventListener('blur', () => {
  held.clear()
  stickForward = 0
  stickStrafe = 0
  syncMove(0, 0)
})

function pollKeys() {
  let yaw = 0
  let pitch = 0
  if (held.has('ArrowLeft')) yaw -= KEY_STEP
  if (held.has('ArrowRight')) yaw += KEY_STEP
  if (held.has('ArrowUp')) pitch -= KEY_STEP
  if (held.has('ArrowDown')) pitch += KEY_STEP

  let keyForward = 0
  let keyStrafe = 0
  if (held.has('KeyW')) keyForward += 1
  if (held.has('KeyS')) keyForward -= 1
  if (held.has('KeyD')) keyStrafe += 1
  if (held.has('KeyA')) keyStrafe -= 1

  const active = inRoom()
  const forward = active ? Math.max(-1, Math.min(1, keyForward + stickForward)) : 0
  const strafe = active ? Math.max(-1, Math.min(1, keyStrafe + stickStrafe)) : 0
  syncMove(forward, strafe)

  // Held rather than stepped per keypress, so turning is a smooth sweep and
  // not a stutter at the operating system's key-repeat rate. Not behind a
  // panel (#185): the room spun under a round's result while a key was held.
  if ((yaw || pitch) && active) {
    game.turn(yaw, pitch)
    // With the keys, Space flags the centre — so that is what is outlined.
    game.point(0.5, 0.5)
  } else if ((forward !== 0 || strafe !== 0) && active && document.pointerLockElement === canvas) {
    game.point(0.5, 0.5)
  }
  requestAnimationFrame(pollKeys)
}
requestAnimationFrame(pollKeys)
