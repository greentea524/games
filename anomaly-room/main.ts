// The Anomaly Room's controls (#114, #118).
//
// Looking around is the entire verb, so it gets the whole canvas and both
// input models properly rather than one properly and one as an afterthought.
// #114's original design had four-way d-pad look and argued it was "arguably
// better — deliberate, GameBoy-ish head turns"; that reasoning went with the
// shell, and what is left is a game about turning your head.
//
//   Touch    drag to look, with the camera following the finger (drag right
//            looks right, drag down looks down). A thumbstick in the corner
//            also turns the head while held. Tap to flag whatever is under the
//            tap — not under a reticle, because the reticle only existed to
//            work around the d-pad.
//   Desktop  drag works too, and the HUD's "Mouse look" button turns on
//            pointer lock, where the mouse is the head and a click flags what
//            is straight ahead. Escape releases it. Behind a button rather
//            than behind a double click on the canvas, because a double click
//            on the canvas is also two flags — two guesses spent.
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

createHud(game, audio, {
  mouseLook: requestLook,
  locked: () => document.pointerLockElement === canvas,
})

/** While the room is on screen to look round: studying it, or searching it. */
const inRoom = () => game.phase() === 'study' || game.phase() === 'looking'

// A panel over the room lets the pointer go (#185). Mouse look kept it locked
// behind a round's result, so the cursor was hidden and every click went to
// the canvas, where a flag outside 'looking' does nothing: the panel's button
// could not be pressed without Esc first. Mouse look is asked for again from
// its button, as it was at the start.
game.onChange(() => {
  if (!inRoom() && document.pointerLockElement === canvas) {
    try {
      document.exitPointerLock?.()
    } catch {
      // Nothing to release.
    }
  }
})

/**
 * Radians of turn per CSS pixel of drag.
 *
 * Chosen so a drag across the short side of a phone turns you about a hundred
 * and twenty degrees — far enough to sweep the room in two or three strokes,
 * short enough that a small correction stays small.
 */
const LOOK_PER_PIXEL = 0.0055

/** A press that stays within this many pixels is a tap, not a drag. */
const TAP_SLOP = 10

/** Tells the game where a pointer is, so it can outline what is under it. */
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

canvas.addEventListener('pointerdown', (e) => {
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
  // movement steers directly.
  if (document.pointerLockElement === canvas) {
    game.turn(e.movementX * LOOK_PER_PIXEL, e.movementY * LOOK_PER_PIXEL)
    // Locked, the aim is the centre of the screen.
    game.point(0.5, 0.5)
    return
  }
  if (e.pointerId !== dragId) {
    // A mouse moving with no button held: outline what it is over.
    if (dragId === null && e.pointerType === 'mouse') pointAt(e)
    return
  }
  const dx = e.clientX - lastX
  const dy = e.clientY - lastY
  lastX = e.clientX
  lastY = e.clientY
  travelled += Math.hypot(dx, dy)
  // Once it is a drag it is not a choice, and the outline goes.
  if (travelled > TAP_SLOP * 2) game.point(null, null)
  // A finger moves the *camera*, the same way the mouse is the head under
  // pointer lock: drag right and the head turns right, drag down and it looks
  // down. Mouse drag on a desktop keeps the older "hand on the room" sign.
  const sign = e.pointerType === 'mouse' ? -1 : 1
  game.turn(sign * dx * LOOK_PER_PIXEL, sign * dy * LOOK_PER_PIXEL)
  e.preventDefault()
})

const endDrag = (e: PointerEvent) => {
  if (e.pointerId !== dragId) return
  dragId = null
  // A finger that has lifted is pointing at nothing; a mouse is still there.
  if (e.pointerType === 'mouse') pointAt(e)
  else game.point(null, null)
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
  if (dragId === null) game.point(null, null)
})
canvas.addEventListener('pointercancel', endDrag)

// ------------------------------------------------------- look joystick
//
// A phone player without a free finger can hold this stick to turn the head:
// right looks right, up looks up, and the speed follows how far it is pushed.
// It is added after the HUD so it sits above the study bar, and only on a
// coarse pointer — a desktop already has the mouse and the arrow keys.

const touchDevice = window.matchMedia('(pointer: coarse)').matches
const stick = document.createElement('div')
stick.className = 'ar-stick'
const knob = document.createElement('div')
knob.className = 'ar-stick-knob'
stick.append(knob)
stick.hidden = !touchDevice
game.stage.overlay.append(stick)

let stickId: number | null = null
let stickX = 0
let stickY = 0

function moveStick(clientX: number, clientY: number): void {
  const rect = stick.getBoundingClientRect()
  const max = Math.max(1, rect.width / 2 - knob.offsetWidth / 2)
  let dx = clientX - (rect.left + rect.width / 2)
  let dy = clientY - (rect.top + rect.height / 2)
  const length = Math.hypot(dx, dy)
  if (length > max) {
    dx = (dx / length) * max
    dy = (dy / length) * max
  }
  stickX = dx / max
  stickY = dy / max
  knob.style.transform = `translate(${dx}px, ${dy}px)`
}

function releaseStick(): void {
  stickId = null
  stickX = 0
  stickY = 0
  knob.style.transform = ''
}

stick.addEventListener('pointerdown', (e) => {
  if (stickId !== null) return
  stickId = e.pointerId
  audio.wake()
  try {
    stick.setPointerCapture(e.pointerId)
  } catch {
    // Safari has thrown here for pointers that ended in the same frame.
  }
  moveStick(e.clientX, e.clientY)
  e.preventDefault()
})

stick.addEventListener('pointermove', (e) => {
  if (e.pointerId !== stickId) return
  moveStick(e.clientX, e.clientY)
  e.preventDefault()
})

const endStick = (e: PointerEvent) => {
  if (e.pointerId !== stickId) return
  releaseStick()
}
stick.addEventListener('pointerup', endStick)
stick.addEventListener('pointercancel', endStick)
stick.addEventListener('lostpointercapture', endStick)

/** Shows the stick only on a phone and only while the room can be looked at. */
function refreshStick(): void {
  stick.hidden = !touchDevice || !inRoom()
  if (stick.hidden) releaseStick()
}
game.onChange(refreshStick)
refreshStick()

// ---------------------------------------------------------- pointer lock

canvas.addEventListener('click', (e) => {
  if (document.pointerLockElement !== canvas) return
  // Locked, the pointer has no position, so a click is always the centre.
  const result = game.flag(0.5, 0.5)
  if (result) audio.sting(result.correct)
  e.preventDefault()
})

// ------------------------------------------------------------- keyboard
//
// The equivalent path: arrows turn the head, space flags what is ahead. It is
// also the only way to play without a pointer at all.

const KEY_STEP = 0.06
/** Radians a second at full joystick deflection. */
const STICK_LOOK_RATE = 2.4
/** Fraction of the stick's travel that does nothing, so a resting thumb is still. */
const STICK_DEAD_ZONE = 0.14
const held = new Set<string>()

const LOOK_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'KeyA',
  'KeyD',
  'KeyW',
  'KeyS',
])

window.addEventListener('keydown', (e) => {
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
  if (LOOK_KEYS.has(e.code)) {
    held.add(e.code)
    audio.wake()
    e.preventDefault()
  }
})
window.addEventListener('keyup', (e) => held.delete(e.code))
window.addEventListener('blur', () => held.clear())

let lastPoll = performance.now()
function pollKeys(now: number) {
  const dt = Math.min(0.1, Math.max(0, (now - lastPoll) / 1000))
  lastPoll = now
  let yaw = 0
  let pitch = 0
  if (held.has('ArrowLeft') || held.has('KeyA')) yaw -= KEY_STEP
  if (held.has('ArrowRight') || held.has('KeyD')) yaw += KEY_STEP
  if (held.has('ArrowUp') || held.has('KeyW')) pitch -= KEY_STEP
  if (held.has('ArrowDown') || held.has('KeyS')) pitch += KEY_STEP
  // Held rather than stepped per keypress, so turning is a smooth sweep and
  // not a stutter at the operating system's key-repeat rate. Not behind a
  // panel (#185): the room spun under a round's result while a key was held.
  if ((yaw || pitch) && inRoom()) {
    game.turn(yaw, pitch)
    // With the keys, Space flags the centre — so that is what is outlined.
    game.point(0.5, 0.5)
  }
  // The stick turns by time rather than by frame, so it feels the same when
  // the renderer is slow. Right looks right and up looks up, matching touch
  // drag; the dead zone keeps a resting thumb from drifting the view.
  const length = Math.hypot(stickX, stickY)
  if (length > STICK_DEAD_ZONE && inRoom()) {
    const gain = (length - STICK_DEAD_ZONE) / (1 - STICK_DEAD_ZONE) / length
    const step = STICK_LOOK_RATE * dt
    game.turn(stickX * gain * step, stickY * gain * step)
  }
  requestAnimationFrame(pollKeys)
}
requestAnimationFrame(pollKeys)
