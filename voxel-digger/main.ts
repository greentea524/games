// Deep Signal's controls (#115, #118, #205, #215).
//
// The round is played in the yard (#215), as a gardener seen from behind, or
// through the gardener's own eyes. The controls are the same in both, and both
// aim a dig where the digger looks:
//
//   Touch     the left thumb walks, on a stick drawn where it lands; the right
//             thumb turns the camera. A tap on soil in the spade's reach digs
//             it, and so does Dig, at the face the digger's look marks. Jump
//             is a button.
//   Mouse     a click locks the pointer; the mouse turns the camera and a
//             click digs the marked face. Esc lets go, and so do leaving the
//             yard, the round ending and How to play opening, so a panel's
//             buttons can be clicked (Anomaly Room, #185). Where the browser
//             refuses the lock, a drag turns and a click digs what is under
//             the cursor.
//   Keyboard  WASD walks, the arrows turn, Space jumps, F or Enter digs.
//
// The survey shows the plot from outside, to read it, and digs nothing:
//
//   Touch     one finger drags to orbit, two fingers pinch to zoom.
//   Mouse     drag to orbit, wheel to zoom.
//   Keyboard  arrows orbit, + and - zoom.
//
// V or the HUD's button switches view; C or its button, in the yard, goes
// between the digger's eyes and the camera behind it, and which is remembered
// for the next visit. H opens How to play.
//
// A tap and a drag arrive through the same events and are told apart by how
// far the pointer moved — no time limit, for the reason written up in
// `qa/touch/README.md`: a deliberate tap from someone who does not hurry takes
// longer than any threshold worth setting.
import { createGame, type VoxelGame } from './game'
import { createHud } from './hud'
import {
  ensureCtx,
  isMuted,
  playReading,
  playUiBlip,
  setMusicState,
  setMuted,
  stopMusic,
} from './audio'
import { exposeForQA, exposeSoundForQA } from '../shared/devtools'
import { preventZoomGestures } from '../shared/noZoom'
import { readSetting, writeSetting } from '../shared/storage'
import '../shared/stage3d.css'
import './style.css'

const parent = document.getElementById('stage')
if (!parent) throw new Error('#stage is missing from the page')

/** Which view the yard was last played in: '1' through the digger's eyes. */
const EYES_KEY = 'voxel_digger_eyes'

const game = createGame(parent)
game.setEyes(readSetting(EYES_KEY) === '1')
exposeForQA(game)
exposeSoundForQA({
  muted: isMuted,
  effect: () => playReading('hot'),
  silence: stopMusic,
})
preventZoomGestures()
// Before the HUD, which asks at once whether the pointer is locked or refused.
const canvas = game.stage.renderer.domElement
/** The browser said no to the lock since the yard was last entered. */
let lockRefused = false
const hud = createHud(game, {
  toggleView,
  toggleEyes,
  jump: (down) => {
    if (down) ensureCtx()
    jumpHeld = down
  },
  dig: () => {
    ensureCtx()
    if (inYard()) game.dig()
  },
  locked: () => locked(),
  lockRefused: () => lockRefused,
  muted: isMuted,
  setMuted(next) {
    setMuted(next)
    if (!next) playUiBlip()
  },
})

function syncMusic() {
  const lawnY = game.world().height - 0.5
  const inPit = game.digger().y < lawnY - 0.5
  setMusicState(game.mode(), game.phase(), inPit)
}
syncMusic()

/** Radians of orbit per CSS pixel of drag, in the survey. */
const ORBIT_PER_PIXEL = 0.008
/** Radians the camera turns per CSS pixel of drag, in the yard. */
const LOOK_PER_PIXEL = 0.006
/**
 * Radians the camera turns per pixel the mouse moves under pointer lock
 * (#213): about 520 pixels for a quarter turn, steadier than a thumb's drag
 * for aiming at one cube.
 */
const MOUSE_LOOK_PER_PIXEL = 0.003
/** One report this large is a browser's spike under the lock, not a hand (Anomaly Room). */
const MAX_MOUSE_DELTA = 180
/** The stick's reach from where the thumb landed, in CSS pixels (#213). */
const STICK_REACH = 48
/** How far the stick must be pushed, as a share of its reach, to walk at all. */
const STICK_DEAD = 0.15
/** Radians a second the camera turns while an arrow is held, in the yard. */
const LOOK_RATE = 1.8
/** A press that stays within this many pixels is a tap, not a drag. */
const TAP_SLOP = 10

interface Contact {
  x: number
  y: number
  /** Where it went down, and how far it has travelled since. */
  downX: number
  downY: number
  travelled: number
  /**
   * What the pointer does (#213). In the yard the thumb that lands on the
   * left half walks and any other turns; in the survey every pointer turns
   * the plot, and two pinch.
   */
  role: 'orbit' | 'look' | 'stick'
  /** A mouse press that asked for the lock: it only takes it, and digs nothing. */
  locking: boolean
}

const contacts = new Map<number, Contact>()
/** Distance between the two fingers when a pinch started. */
let pinchFrom = 0

const spread = (): number => {
  const [a, b] = [...contacts.values()].filter((c) => c.role === 'orbit')
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
}

function inYard() {
  return game.mode() === 'yard' && game.phase() === 'hunting'
}

/** A point on the page as a share of the canvas. */
function onCanvas(x: number, y: number) {
  const rect = canvas.getBoundingClientRect()
  return { nx: (x - rect.left) / rect.width, ny: (y - rect.top) / rect.height }
}

// ------------------------------------------------------------- pointer lock
//
// Under the lock a pointer event's clientX and clientY stay where the lock
// began, so a press is the click handler's alone, at the marked face. A press
// taken as a tap at its frozen place as well dug there too, in Anomaly Room
// (#185).

function locked() {
  return document.pointerLockElement === canvas
}
/** The press now down began under the lock, so its click digs. */
let lockedOnDown = false

/**
 * Asks for the lock, either shape of the API: older Chromium returns nothing
 * and newer a promise that rejects, and an unhandled rejection is a page
 * error to the touch suite (Anomaly Room).
 */
function requestLook() {
  try {
    void Promise.resolve(canvas.requestPointerLock()).catch(() => {
      lockRefused = true
      hud.refresh()
    })
  } catch {
    lockRefused = true
    hud.refresh()
  }
}

function releaseLook() {
  if (!locked()) return
  try {
    document.exitPointerLock()
  } catch {
    // Nothing to let go of.
  }
}

document.addEventListener('pointerlockerror', () => {
  lockRefused = true
  hud.refresh()
})
document.addEventListener('pointerlockchange', () => {
  // The press that asked for the lock goes on under it, as the lock's.
  if (locked()) {
    if (stick.on) endStick()
    contacts.clear()
  } else lockedOnDown = false
})

canvas.addEventListener('pointerdown', (e) => {
  ensureCtx()
  if (locked()) {
    lockedOnDown = true
    e.preventDefault()
    return
  }
  let role: Contact['role'] = 'orbit'
  let locking = false
  if (inYard()) {
    const rect = canvas.getBoundingClientRect()
    const thumb = e.pointerType !== 'mouse'
    role = thumb && !stick.on && e.clientX < rect.left + rect.width / 2 ? 'stick' : 'look'
    // A mouse asks for the lock, and goes on as a drag if it is refused.
    if (!thumb && !lockRefused && !hud.helpOpen()) {
      locking = true
      requestLook()
    }
  }
  contacts.set(e.pointerId, { x: e.clientX, y: e.clientY, downX: e.clientX, downY: e.clientY, travelled: 0, role, locking })
  if (role === 'stick') startStick(e.pointerId, e.clientX, e.clientY)
  else if (role === 'orbit' && spread() > 0) pinchFrom = spread()
  try {
    canvas.setPointerCapture(e.pointerId)
  } catch {
    // Safari has thrown here for pointers that ended in the same frame.
  }
  e.preventDefault()
})

canvas.addEventListener('pointermove', (e) => {
  if (locked()) {
    // The mouse is the camera: right turns right, forward looks up.
    if (!inYard() || hud.helpOpen()) return
    if (Math.abs(e.movementX) > MAX_MOUSE_DELTA || Math.abs(e.movementY) > MAX_MOUSE_DELTA) return
    game.look(-e.movementX * MOUSE_LOOK_PER_PIXEL, -e.movementY * MOUSE_LOOK_PER_PIXEL)
    return
  }
  const contact = contacts.get(e.pointerId)
  if (!contact) return
  const dx = e.clientX - contact.x
  const dy = e.clientY - contact.y
  contact.x = e.clientX
  contact.y = e.clientY
  contact.travelled += Math.hypot(dx, dy)
  e.preventDefault()

  if (contact.role === 'stick') {
    moveStick(e.clientX, e.clientY)
    return
  }
  if (contact.role === 'look') {
    // The camera turns the way the finger goes: right turns right, up looks up.
    if (inYard() && !hud.helpOpen()) game.look(-dx * LOOK_PER_PIXEL, -dy * LOOK_PER_PIXEL)
    return
  }
  // A press begun in the yard turns nothing once V has gone to the survey.
  if (game.mode() !== 'survey') return
  if (spread() > 0) {
    // Pinching, not orbiting. Two fingers moving together would otherwise spin
    // the plot while they zoom, which makes the zoom feel broken.
    const now = spread()
    if (pinchFrom > 0 && now > 0) {
      game.zoom(pinchFrom / now)
      pinchFrom = now
    }
    return
  }
  // Negated, because a drag turns the *plot*: pull left and its right side
  // comes round to face you.
  game.orbit(-dx * ORBIT_PER_PIXEL, dy * ORBIT_PER_PIXEL)
})

const endContact = (e: PointerEvent) => {
  const contact = contacts.get(e.pointerId)
  if (!contact) return
  contacts.delete(e.pointerId)
  if (contact.role === 'stick') endStick()
  if (contact.role === 'orbit') {
    if (spread() === 0) pinchFrom = 0
    return
  }
  // A tap in the yard digs the face under the finger, if the spade reaches
  // it: on either half of the screen, since a stick that never moved walked
  // nowhere. Not the press that asked for the lock, which only takes it.
  const moved = Math.hypot(e.clientX - contact.downX, e.clientY - contact.downY)
  if (e.type !== 'pointerup' || contact.locking || moved > TAP_SLOP || contact.travelled > TAP_SLOP * 2) return
  if (!inYard() || hud.helpOpen()) return
  const at = onCanvas(e.clientX, e.clientY)
  game.dig(at.nx, at.ny)
}
canvas.addEventListener('pointerup', endContact)
canvas.addEventListener('pointercancel', endContact)

canvas.addEventListener('click', (e) => {
  if (!locked()) return
  // The click that took the lock began before it, and digs nothing.
  if (!lockedOnDown) return
  lockedOnDown = false
  e.preventDefault()
  if (inYard() && !hud.helpOpen()) game.dig()
})

// ------------------------------------------------------------- the stick
//
// A stick is drawn where the left thumb lands (#213), and walks the way it is
// pushed: up walks forward, right steps right. A thumb that lands anywhere on
// the left half has its stick under it, so there is no small target to find
// by feel.

const stick = { on: false, id: -1, ox: 0, oy: 0, forward: 0, strafe: 0 }
const stickEl = document.createElement('div')
stickEl.className = 'vd-stick'
stickEl.hidden = true
stickEl.setAttribute('aria-hidden', 'true')
const knobEl = document.createElement('div')
knobEl.className = 'vd-stick-knob'
stickEl.append(knobEl)
game.stage.overlay.append(stickEl)

/** Where a point on the page is within the overlay, which the stick is drawn in. */
function inOverlay(x: number, y: number) {
  const box = game.stage.overlay.getBoundingClientRect()
  return { x: x - box.left, y: y - box.top }
}

function startStick(id: number, x: number, y: number) {
  stick.on = true
  stick.id = id
  stick.ox = x
  stick.oy = y
  stick.forward = stick.strafe = 0
  const at = inOverlay(x, y)
  stickEl.style.left = `${at.x}px`
  stickEl.style.top = `${at.y}px`
  knobEl.style.transform = ''
  stickEl.hidden = false
  restOf()?.classList.add('is-held')
}

function moveStick(x: number, y: number) {
  let dx = x - stick.ox
  let dy = y - stick.oy
  const far = Math.hypot(dx, dy)
  if (far > STICK_REACH) {
    dx *= STICK_REACH / far
    dy *= STICK_REACH / far
  }
  knobEl.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`
  const push = Math.min(far, STICK_REACH) / STICK_REACH
  // Pushed less than the dead zone it rests; past it, it ramps from nothing,
  // so a walk can start slowly.
  const k = push < STICK_DEAD ? 0 : (push - STICK_DEAD) / (1 - STICK_DEAD) / (push * STICK_REACH)
  stick.forward = -dy * k
  stick.strafe = dx * k
}

function endStick() {
  stick.on = false
  stick.id = -1
  stick.forward = stick.strafe = 0
  stickEl.hidden = true
  restOf()?.classList.remove('is-held')
}

/** Where the stick waits (hud.ts), empty while a thumb holds the stick. */
function restOf() {
  return game.stage.overlay.querySelector<HTMLElement>('.vd-stick-rest')
}

/** The Jump button held down (#213), as Space is. */
let jumpHeld = false

/**
 * Out of the yard, or with the round over, the lock, the stick and the jump
 * all let go: the round's end card is a panel to click, and a thumb that was
 * walking when the view changed must not walk on.
 */
function letGo(g: VoxelGame) {
  if (g.mode() === 'yard' && g.phase() === 'hunting') return
  releaseLook()
  if (stick.on) {
    contacts.delete(stick.id)
    endStick()
  }
  jumpHeld = false
}

let wasInYard = inYard()
game.onChange(() => {
  syncMusic()
  letGo(game)
  // A refusal was for that visit: the next one asks again.
  const now = inYard()
  if (now && !wasInYard) lockRefused = false
  wasInYard = now
})

canvas.addEventListener(
  'wheel',
  (e) => {
    if (game.mode() === 'survey') game.zoom(e.deltaY > 0 ? 1.1 : 1 / 1.1)
    e.preventDefault()
  },
  { passive: false },
)

// ------------------------------------------------------------- switching view

/** To the survey and back. Not on the end card, which is the survey's. */
function toggleView() {
  ensureCtx()
  if (game.phase() !== 'hunting') return
  game.setMode(game.mode() === 'yard' ? 'survey' : 'yard')
}

/** Into the digger's eyes and out behind it again. In the survey there is neither. */
function toggleEyes() {
  ensureCtx()
  if (!inYard()) return
  game.setEyes(!game.eyes())
  writeSetting(EYES_KEY, game.eyes() ? '1' : '0')
}

// ------------------------------------------------------------- keyboard
//
// There is no undo to bind (#202): it would let a player take back a dig
// after seeing what it read. Space or Enter on the end card deals another
// round (#204), as its button does.

/** Radians the survey turns for each frame an arrow is held. */
const KEY_STEP = 0.08
const held = new Set<string>()

const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']
/** Keys that dig in the yard. A held one repeats, and only its first press digs. */
const DIG_KEYS = new Set(['Enter', 'NumpadEnter', 'KeyF'])
/** Keys read each frame while held in the yard: walking, jumping and turning. */
const YARD_HELD = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', ...ARROWS])
/** Keys that deal another round on the end card. */
const DEAL_KEYS = new Set(['Space', 'Enter', 'NumpadEnter'])

/** A focused button or link keeps Space and Enter for itself (Anomaly Room, #185). */
function onControl(e: KeyboardEvent) {
  const target = e.target instanceof Element ? e.target : null
  return !!target?.closest('button, a, input, select, textarea')
}

window.addEventListener('keydown', (e) => {
  // Nothing is dug, walked, turned or dealt behind How to play.
  if (hud.helpOpen()) return
  if (e.code === 'KeyM') {
    e.preventDefault()
    if (!e.repeat) {
      const next = !isMuted()
      setMuted(next)
      if (!next) playUiBlip()
      hud.refresh()
    }
    return
  }
  if (e.code === 'KeyV') {
    e.preventDefault()
    if (!e.repeat) toggleView()
    return
  }
  if (e.code === 'KeyC' && !e.ctrlKey && !e.metaKey) {
    e.preventDefault()
    if (!e.repeat) toggleEyes()
    return
  }
  if (game.phase() === 'over') {
    if (!DEAL_KEYS.has(e.code) || onControl(e)) return
    e.preventDefault()
    ensureCtx()
    // A held key repeats, and through the dig that ends a round it would
    // deal past the card.
    if (!e.repeat) game.restart()
    return
  }
  if (game.mode() === 'yard') {
    if ((DIG_KEYS.has(e.code) || e.code === 'Space') && onControl(e)) return
    if (DIG_KEYS.has(e.code)) {
      e.preventDefault()
      ensureCtx()
      if (!e.repeat) game.dig()
      return
    }
    if (YARD_HELD.has(e.code)) {
      ensureCtx()
      held.add(e.code)
      e.preventDefault()
    }
    return
  }
  if (e.code === 'Equal' || e.code === 'NumpadAdd') {
    game.zoom(1 / 1.12)
    e.preventDefault()
    return
  }
  if (e.code === 'Minus' || e.code === 'NumpadSubtract') {
    game.zoom(1.12)
    e.preventDefault()
    return
  }
  if (ARROWS.includes(e.code)) {
    held.add(e.code)
    e.preventDefault()
  }
})
window.addEventListener('keyup', (e) => held.delete(e.code))
window.addEventListener('blur', () => held.clear())

let lastPoll = 0

function pollKeys(now: number) {
  // Seconds since the last frame: the camera turns by time, not by frames
  // (Minigolf, #184).
  const dt = lastPoll ? Math.min(0.1, (now - lastPoll) / 1000) : 0
  lastPoll = now
  const open = !hud.helpOpen()
  const on = (code: string) => open && held.has(code)
  if (game.mode() === 'yard') {
    const clamp = (v: number) => Math.max(-1, Math.min(1, v))
    const thumb = open && stick.on
    game.steer({
      forward: clamp((on('KeyW') ? 1 : 0) - (on('KeyS') ? 1 : 0) + (thumb ? stick.forward : 0)),
      strafe: clamp((on('KeyD') ? 1 : 0) - (on('KeyA') ? 1 : 0) + (thumb ? stick.strafe : 0)),
      jump: on('Space') || (open && jumpHeld),
    })
    const turn = LOOK_RATE * dt
    game.look(
      ((on('ArrowLeft') ? 1 : 0) - (on('ArrowRight') ? 1 : 0)) * turn,
      ((on('ArrowUp') ? 1 : 0) - (on('ArrowDown') ? 1 : 0)) * turn,
    )
  } else {
    // Held arrows stop turning when How to play opens over the plot.
    const yaw = (on('ArrowRight') ? KEY_STEP : 0) - (on('ArrowLeft') ? KEY_STEP : 0)
    const pitch = (on('ArrowUp') ? KEY_STEP : 0) - (on('ArrowDown') ? KEY_STEP : 0)
    if (yaw || pitch) game.orbit(yaw, pitch)
  }
  requestAnimationFrame(pollKeys)
}
requestAnimationFrame(pollKeys)
