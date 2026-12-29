// The Anomaly Room's HUD (#114, #118), as DOM over the canvas.
import { MISSES, ROUNDS, type AnomalyGame } from './game'
import { DOOR_ID } from './room'
import type { RoomAudio } from './audio'
import { loadAnomalySave, recordRun, type AnomalySave } from './save'

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

export interface HudHooks {
  /** Asks the page for pointer lock. Desktop only in practice. */
  mouseLook(): void
  locked(): boolean
  /** Reports touch movement stick deflection, each axis in −1..1. */
  stickMove(forward: number, strafe: number): void
}

export function createHud(game: AnomalyGame, audio: RoomAudio, hooks: HudHooks): void {
  const overlay = game.stage.overlay

  if (
    (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) &&
    (typeof __STANDALONE__ === 'undefined' || !__STANDALONE__)
  ) {
    const back = el('a', 'stage3d-back', '← Games')
    back.href = `${import.meta.env.BASE_URL}`
    overlay.append(back)
  }

  const status = el('div', 'ar-status')
  const roundLabel = el('span', 'ar-round')
  const lives = el('span', 'ar-lives')
  status.append(roundLabel, lives)
  overlay.append(status)

  // Pointer lock behind a button rather than behind a double click on the
  // canvas. A double click on the canvas is also two flags — two guesses spent
  // — so the gesture that turns mouse look on cannot be a gesture that also
  // plays the game. The button is hidden where there is no fine pointer,
  // because a phone has nothing to lock.
  const isFine = window.matchMedia('(pointer: fine)').matches
  const leftControls = el('div', 'ar-left-controls')
  const lookBtn = el('button', 'ar-btn ar-look', 'Mouse view')
  lookBtn.type = 'button'
  lookBtn.hidden = !isFine
  lookBtn.onclick = () => hooks.mouseLook()

  // Switches between first-person (eye) and third-person (over-the-shoulder) views.
  const viewBtn = el('button', 'ar-btn ar-view', 'View: 1st')
  viewBtn.type = 'button'
  viewBtn.title = 'Switch camera view (V)'
  viewBtn.onclick = () => {
    audio.wake()
    game.toggleView()
  }

  leftControls.append(lookBtn, viewBtn)
  overlay.append(leftControls)

  // What can be chosen was never shown (#176). This outlines all of it for a
  // couple of seconds; pressing or hovering outlines one thing at a time.
  const showBtn = el('button', 'ar-btn ar-show', 'Show objects')
  showBtn.type = 'button'
  showBtn.onclick = () => game.showSelectable()
  overlay.append(showBtn)

  // The name of whatever is under the finger or mouse.
  const target = el('p', 'ar-target')
  overlay.append(target)

  const sound = el('button', 'ar-btn ar-sound')
  sound.type = 'button'
  sound.onclick = () => {
    audio.setMuted(!audio.muted())
    refresh()
  }
  overlay.append(sound)

  // Virtual thumbstick for walking on coarse-pointer (touch) devices, mirroring
  // `lookBtn`'s `(pointer: fine)` gate so desktop laptops with touchscreens do
  // not show a phone stick over WASD.
  const hasTouch = window.matchMedia('(pointer: coarse)').matches
  const stick = el('div', 'ar-stick')
  stick.setAttribute('aria-label', 'Move')
  const stickKnob = el('div', 'ar-stick-knob')
  stick.append(stickKnob)
  stick.hidden = !hasTouch
  overlay.append(stick)

  const STICK_RADIUS = 34
  const STICK_DEAD = 5
  let stickId: number | null = null
  let stickOriginX = 0
  let stickOriginY = 0

  function resetStick() {
    stickId = null
    stickKnob.style.transform = 'translate(-50%, -50%)'
    stick.classList.remove('is-active')
    hooks.stickMove(0, 0)
  }

  function updateStick(clientX: number, clientY: number) {
    const dx = clientX - stickOriginX
    const dy = clientY - stickOriginY
    const dist = Math.hypot(dx, dy)
    const clamped = Math.min(dist, STICK_RADIUS)
    const angle = Math.atan2(dy, dx)
    const kx = clamped * Math.cos(angle)
    const ky = clamped * Math.sin(angle)
    stickKnob.style.transform = `translate(calc(-50% + ${kx.toFixed(1)}px), calc(-50% + ${ky.toFixed(1)}px))`
    if (dist < STICK_DEAD) {
      hooks.stickMove(0, 0)
      return
    }
    const norm = Math.min(1, (dist - STICK_DEAD) / (STICK_RADIUS - STICK_DEAD))
    // Up on screen (-y) walks forward (+forward), right (+x) strafes right (+strafe).
    hooks.stickMove(-Math.sin(angle) * norm, Math.cos(angle) * norm)
  }

  stick.addEventListener('pointerdown', (e) => {
    if (stickId !== null) return
    stickId = e.pointerId
    const rect = stick.getBoundingClientRect()
    stickOriginX = rect.left + rect.width / 2
    stickOriginY = rect.top + rect.height / 2
    stick.classList.add('is-active')
    audio.wake()
    try {
      stick.setPointerCapture(e.pointerId)
    } catch {
      // Safari can throw if the pointer ended in the same frame.
    }
    updateStick(e.clientX, e.clientY)
    e.stopPropagation()
    e.preventDefault()
  })
  stick.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stickId) return
    updateStick(e.clientX, e.clientY)
    e.stopPropagation()
    e.preventDefault()
  })
  const endStick = (e: PointerEvent) => {
    if (e.pointerId !== stickId) return
    resetStick()
    e.stopPropagation()
  }
  stick.addEventListener('pointerup', endStick)
  stick.addEventListener('pointercancel', endStick)

  // Centre aiming dot: faint steadying mark on touch, crisper FPS crosshair
  // while desktop pointer-lock mouse view is active.
  const centre = el('div', 'ar-centre')
  overlay.append(centre)

  // Unobtrusive desktop cue while unlocked so the player knows a single click
  // enters free mouse view rather than grab-and-drag.
  const lockPrompt = el('p', 'ar-lock-prompt', 'Click room for mouse view')
  lockPrompt.hidden = true
  overlay.append(lockPrompt)

  const hint = el('p', 'ar-hint')
  overlay.append(hint)

  const panel = el('div', 'ar-panel')
  const panelTitle = el('h2', 'ar-panel-title')
  const panelBody = el('p', 'ar-panel-body')
  const panelBtn = el('button', 'ar-btn ar-btn-primary')
  panelBtn.type = 'button'
  panel.append(panelTitle, panelBody, panelBtn)
  overlay.append(panel)

  let recorded = false
  /** The save as the run that just ended left it, for the end screens. */
  let record: AnomalySave | null = null
  /** Whether that run beat the best that stood before it — not merely tied. */
  let newBest = false

  function refresh() {
    const phase = game.phase()
    roundLabel.textContent = `Round ${Math.min(game.round() + 1, ROUNDS)}/${ROUNDS}`
    const left = MISSES - game.misses()
    lives.textContent = left === 1 ? '1 guess left' : `${left} guesses left`
    const locked = hooks.locked()
    sound.textContent = audio.muted() ? '♪ off' : '♪ on'
    sound.setAttribute('aria-pressed', String(audio.muted()))
    lookBtn.textContent = locked ? 'Esc to release' : 'Mouse view'
    centre.classList.toggle('is-locked', locked)
    const isThird = game.view() === 'third'
    viewBtn.textContent = isThird ? 'View: 3rd' : 'View: 1st'
    viewBtn.setAttribute('aria-pressed', String(isThird))

    // Only while the round has armed. Phrased neutrally because some rounds
    // are normal ("nothing changed" -> use the exit door).
    hint.hidden = phase !== 'looking' || !game.armed()
    hint.textContent =
      'Check every detail. Walk with WASD, look with the mouse or arrow keys, press V to switch view, and click, tap or press Space to flag (use the exit door if nothing changed).'

    // Recorded before the panel is written, so an end screen can say how this
    // run compares with the best — including when this run is the best.
    if (phase === 'won' || phase === 'over') {
      if (!recorded) {
        recorded = true
        const before = loadAnomalySave().best
        record = recordRun(game.round(), phase === 'won')
        newBest = game.round() > before
      }
    } else {
      recorded = false
    }

    const choosing = phase === 'study' || phase === 'looking'
    showBtn.hidden = !choosing
    viewBtn.hidden = !choosing
    stick.hidden = !hasTouch || !choosing
    stick.classList.toggle('ar-stick-study', phase === 'study')
    if (!choosing && stickId !== null) resetStick()
    lockPrompt.hidden = !isFine || !choosing || locked
    lockPrompt.classList.toggle('is-study', phase === 'study')
    game.stage.renderer.domElement.classList.toggle('ar-mouse-ready', isFine && choosing && !locked)
    const label = choosing ? game.pointedLabel() : null
    target.hidden = !label
    target.textContent = label ?? ''
    target.classList.toggle('is-door', choosing && game.pointed() === DOOR_ID)

    // Re-engaging Mouse View automatically when clicking Ready / Next round /
    // Keep looking with a mouse keeps the player seamlessly in FPS view across
    // rounds, while keyboard Enter/Space presses (detail === 0) stay unlocked.
    const lockIfMouseClick = (e: MouseEvent) => {
      if (isFine && e.detail > 0) hooks.mouseLook()
    }

    panel.hidden = phase === 'looking'
    panel.classList.toggle('ar-panel-study', phase === 'study')
    const anomaly = game.anomaly()
    if (phase === 'study') {
      // The run's opening (#148). Without it the first change landed on
      // something the player had never looked at, and round one was a guess.
      // The goal is said here because nothing else said it (#150): the top
      // bar's "Round 1/8" was the only hint that a run ends at all.
      const best = loadAnomalySave().best
      panelTitle.textContent = 'Study the room'
      panelBody.textContent = [
        'Walk around and inspect every detail. Each round, something may subtly change behind your back — flag it, or use the exit door behind you if nothing changed.',
        `Clear all ${ROUNDS} rounds — ${MISSES} wrong guesses end the run.${best > 0 ? ` Your best: ${best} of ${ROUNDS}.` : ''}`,
      ].join('\n')
      panelBtn.textContent = 'Ready'
      panelBtn.onclick = (e) => {
        game.ready()
        lockIfMouseClick(e)
      }
    } else if (phase === 'right' || phase === 'won') {
      const isNormal = anomaly?.kind === 'none'
      panelTitle.textContent = phase === 'won' ? 'Room cleared' : isNormal ? 'Room was normal' : 'Found it'
      const what = anomaly?.summary ?? ''
      // The room keeps its changes — putting one back could happen in plain
      // sight — and a player who was not told so read it as a broken reset
      // (#150). So the panel says it.
      panelBody.textContent =
        phase === 'won'
          ? [what, `All ${ROUNDS} rounds cleared.${record ? ` Rooms cleared: ${record.cleared}.` : ''}`].join('\n')
          : isNormal
            ? [what, 'Good eye — stay sharp for the next round.'].join('\n')
            : [what, 'It stays that way — the next round may change something else, or nothing at all.'].join('\n')
      panelBtn.textContent = phase === 'won' ? 'Again' : 'Next round'
      panelBtn.onclick =
        phase === 'won'
          ? () => game.restart()
          : (e) => {
              game.next()
              lockIfMouseClick(e)
            }
    } else if (phase === 'wrong') {
      panelTitle.textContent = 'Not that one'
      panelBody.textContent = left === 1 ? 'One guess left.' : `${left} guesses left.`
      panelBtn.textContent = 'Keep looking'
      panelBtn.onclick = (e) => {
        game.next()
        lockIfMouseClick(e)
      }
    } else if (phase === 'over') {
      panelTitle.textContent = 'Out of guesses'
      const found = game.round()
      panelBody.textContent = [
        anomaly?.summary ?? '',
        `You cleared ${found} of ${ROUNDS}.${record ? (newBest ? ' A new best.' : ` Your best: ${record.best}.`) : ''}`,
      ].join('\n')
      panelBtn.textContent = 'Try again'
      panelBtn.onclick = () => game.restart()
    }

  }

  // A button clicked with a pointer lets go of focus (#185). Space and Enter
  // are the room's keys, and a button left focused took them for itself:
  // after Mouse look, Space on a round's panel asked for mouse look again.
  // A click the keyboard made has a `detail` of 0 and keeps focus, so a
  // player moving with Tab keeps their place.
  overlay.addEventListener('click', (e) => {
    if (e.detail === 0) return
    ;(e.target as HTMLElement).closest?.('button')?.blur()
  })

  game.onChange(refresh)
  document.addEventListener('pointerlockchange', refresh)
  refresh()
}
