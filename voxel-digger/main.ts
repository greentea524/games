// Deep Signal's controls (#115, #118, #205).
//
// #115 calls the cursor "the hard part" and spends a paragraph choosing
// between two ways to move a 3D cursor with a d-pad. None of that survived the
// change of shell: with a canvas and a pointer a tap raycasts straight to a
// cube. The keyboard's sight (#205) is a cursor again, but over the screen
// rather than the block, so it moves like a pointer and needs neither of
// #115's schemes.
//
//   Touch     one finger drags to orbit, two fingers pinch to zoom, a tap digs.
//   Desktop   drag to orbit, wheel to zoom, click to dig.
//   Keyboard  arrows orbit, + and - zoom, WASD moves a sight, Space drills.
//
// A tap and a drag arrive through the same events and are told apart by how
// far the pointer moved — no time limit, for the reason written up in
// `qa/touch/README.md`: a deliberate tap from someone who does not hurry takes
// longer than any threshold worth setting.
import { createGame } from './game'
import { createHud } from './hud'
import { BLOCK, key } from './block'
import { exposeForQA } from '../shared/devtools'
import { preventZoomGestures } from '../shared/noZoom'
import '../shared/stage3d.css'
import './style.css'

const parent = document.getElementById('stage')
if (!parent) throw new Error('#stage is missing from the page')

const game = createGame(parent)
exposeForQA(game)
preventZoomGestures()
const hud = createHud(game)

const canvas = game.stage.renderer.domElement

/** Radians of orbit per CSS pixel of drag. */
const ORBIT_PER_PIXEL = 0.008
/** A press that stays within this many pixels is a tap, not a drag. */
const TAP_SLOP = 10

interface Contact {
  x: number
  y: number
}

const contacts = new Map<number, Contact>()
let downX = 0
let downY = 0
let travelled = 0
/** Distance between the two fingers when a pinch started. */
let pinchFrom = 0

const spread = (): number => {
  const [a, b] = [...contacts.values()]
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
}

canvas.addEventListener('pointerdown', (e) => {
  // A pointer on the block is aiming for itself.
  hideSight()
  contacts.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (contacts.size === 1) {
    downX = e.clientX
    downY = e.clientY
    travelled = 0
  } else if (contacts.size === 2) {
    pinchFrom = spread()
  }
  try {
    canvas.setPointerCapture(e.pointerId)
  } catch {
    // Safari has thrown here for pointers that ended in the same frame.
  }
  e.preventDefault()
})

canvas.addEventListener('pointermove', (e) => {
  const contact = contacts.get(e.pointerId)
  if (!contact) return
  const dx = e.clientX - contact.x
  const dy = e.clientY - contact.y
  contact.x = e.clientX
  contact.y = e.clientY

  if (contacts.size >= 2) {
    // Pinching, not orbiting. Two fingers moving together would otherwise spin
    // the block while they zoom, which makes the zoom feel broken.
    const now = spread()
    if (pinchFrom > 0 && now > 0) {
      game.zoom(pinchFrom / now)
      pinchFrom = now
    }
    travelled += Math.hypot(dx, dy)
    e.preventDefault()
    return
  }

  travelled += Math.hypot(dx, dy)
  // Negated, because a drag turns the *block*: pull left and its right side
  // comes round to face you.
  game.orbit(-dx * ORBIT_PER_PIXEL, dy * ORBIT_PER_PIXEL)
  e.preventDefault()
})

const endContact = (e: PointerEvent) => {
  if (!contacts.has(e.pointerId)) return
  const wasAlone = contacts.size === 1
  contacts.delete(e.pointerId)
  if (contacts.size < 2) pinchFrom = 0
  if (!wasAlone) return
  const moved = Math.hypot(e.clientX - downX, e.clientY - downY)
  if (moved > TAP_SLOP || travelled > TAP_SLOP * 2) return
  const rect = canvas.getBoundingClientRect()
  game.dig((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height)
}
canvas.addEventListener('pointerup', endContact)
canvas.addEventListener('pointercancel', endContact)

canvas.addEventListener(
  'wheel',
  (e) => {
    game.zoom(e.deltaY > 0 ? 1.1 : 1 / 1.1)
    e.preventDefault()
  },
  { passive: false },
)

// ------------------------------------------------------------- the sight
//
// A keyboard player aims with a sight (#205). WASD moves it a cube at a time
// over the screen, and Space or Enter drills whatever is under it, exactly as
// a tap there would: `dig` is given the sight's point. It stays where it is on
// the screen while the arrow keys turn the block under it, as a finger held
// still would.
//
// The first key that aims or drills only shows it. Space pressed before the
// sight is on screen would spend a charge somewhere the player never chose.
// A pointer on the block hides it again, and it is never shown on the end
// card, where Space deals another round.

const sight = { nx: 0.5, ny: 0.5, shown: false, placed: false }
const sightEl = document.createElement('div')
sightEl.className = 'vd-sight'
sightEl.hidden = true
sightEl.setAttribute('aria-hidden', 'true')
// Four ticks round an open middle, under every other part of the HUD. A
// drill's reading is pinned to the bottom of its hole, right beside where the
// sight drilled it, and a ring over the middle hid the number.
const ticks = ['0,-15 0,-7', '0,7 0,15', '-15,0 -7,0', '7,0 15,0']
  .map((line) => `<polyline points="${line}"/>`)
  .join('')
sightEl.innerHTML =
  `<svg viewBox="-17 -17 34 34" width="34" height="34">` +
  `<g class="vd-sight-edge">${ticks}<circle r="1.6"/></g>` +
  `<g class="vd-sight-ink">${ticks}<circle r="1.6"/></g></svg>`
game.stage.overlay.prepend(sightEl)

/** What the sight was last checked against, so it is probed only after a change. */
let sightLooked = ''

function drawSight() {
  sightEl.hidden = !sight.shown || game.phase() !== 'hunting'
  sightEl.style.left = `${sight.nx * 100}%`
  sightEl.style.top = `${sight.ny * 100}%`
  sightLooked = ''
}

function showSight() {
  if (!sight.placed) {
    // It starts on the middle of the top face, which is on screen and on
    // rock from the angle the game opens at.
    const mid = Math.floor(BLOCK.size / 2)
    const p = game.pointOf(key(BLOCK, mid, BLOCK.size - 1, mid), 1, -1)
    sight.nx = p.nx
    sight.ny = p.ny
    sight.placed = true
  }
  sight.shown = true
  drawSight()
}

function hideSight() {
  if (!sight.shown) return
  sight.shown = false
  drawSight()
}

/**
 * Dims the sight while there is nothing under it to drill: the background, a
 * found cache, or bedrock. Space would do nothing there, and the player
 * should not have to press it to find out.
 */
function checkSight() {
  if (sightEl.hidden) return
  const v = game.view()
  const looked = `${v.yaw} ${v.pitch} ${v.distance} ${game.dug()} ${sight.nx} ${sight.ny} ${innerWidth} ${innerHeight}`
  if (looked === sightLooked) return
  sightLooked = looked
  const hit = game.probe(sight.nx, sight.ny)
  sightEl.classList.toggle('is-idle', hit?.kind !== 'rock')
}

game.onChange(drawSight)

// ------------------------------------------------------------- keyboard
//
// Arrows orbit and +/- zoom; WASD aims the sight and Space or Enter drills.
// There is no undo to bind (#202): it would let a player take back a drill
// after seeing what it read. Space or Enter on the end card deals another
// round (#204), as its button does.

const KEY_STEP = 0.08
const held = new Set<string>()

const ORBIT_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'])

/** Which way each aiming key moves the sight across the screen. */
const AIM_KEYS: Record<string, [number, number]> = {
  KeyW: [0, -1],
  KeyS: [0, 1],
  KeyA: [-1, 0],
  KeyD: [1, 0],
}

/** Keys that drill under the sight, and on the end card deal another round. */
const ACT_KEYS = new Set(['Space', 'Enter', 'NumpadEnter'])

/** How near the screen's edge the sight may go, as a share of it. */
const SIGHT_MARGIN = 0.02

window.addEventListener('keydown', (e) => {
  // Nothing is drilled, turned or dealt behind How to play.
  if (hud.helpOpen()) return
  if (ACT_KEYS.has(e.code)) {
    // A focused button or link keeps these keys for itself (Anomaly Room,
    // #185). Acting here cancels the key, so Enter on a focused way back
    // would act on the block and never follow the link.
    const target = e.target instanceof Element ? e.target : null
    if (target?.closest('button, a, input, select, textarea')) return
    e.preventDefault()
    // A held key repeats. Through the drill that ends a round it would deal
    // past the card, and in play each repeat would spend a charge.
    if (e.repeat) return
    if (game.phase() === 'over') game.restart()
    else if (!sight.shown) showSight()
    else game.dig(sight.nx, sight.ny)
    return
  }
  const aim = AIM_KEYS[e.code]
  if (aim) {
    e.preventDefault()
    if (game.phase() !== 'hunting') return
    if (!sight.shown) {
      showSight()
      return
    }
    // Held, it goes on moving at the key's repeat rate, a cube a repeat.
    const step = game.cubeOnScreen()
    const clamp = (v: number) => Math.max(SIGHT_MARGIN, Math.min(1 - SIGHT_MARGIN, v))
    sight.nx = clamp(sight.nx + aim[0] * step.nx)
    sight.ny = clamp(sight.ny + aim[1] * step.ny)
    drawSight()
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
  if (ORBIT_KEYS.has(e.code)) {
    held.add(e.code)
    e.preventDefault()
  }
})
window.addEventListener('keyup', (e) => held.delete(e.code))
window.addEventListener('blur', () => held.clear())

function pollKeys() {
  let yaw = 0
  let pitch = 0
  // Held arrows stop turning when How to play opens over the block.
  if (!hud.helpOpen()) {
    if (held.has('ArrowLeft')) yaw -= KEY_STEP
    if (held.has('ArrowRight')) yaw += KEY_STEP
    if (held.has('ArrowUp')) pitch += KEY_STEP
    if (held.has('ArrowDown')) pitch -= KEY_STEP
  }
  if (yaw || pitch) game.orbit(yaw, pitch)
  checkSight()
  requestAnimationFrame(pollKeys)
}
requestAnimationFrame(pollKeys)
