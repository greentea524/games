// Tube Runner's HUD (#111, #120, #189), as DOM over the canvas.
//
// The score is distance now. The old best counted rings, and the save returns
// with the score in milestone 5, versioned, rather than showing a ring count
// against a run that no longer measures rings. A hurdle or a bend's gate ends
// a run, so the over panel is where the distance is read and the cause named.
import type { TubeGame } from './game'

export type Screen = 'title' | 'run' | 'over'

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
  muted(): boolean
  setMuted(muted: boolean): void
}

export function createHud(game: TubeGame, hooks: HudHooks): void {
  const overlay = game.stage.overlay

  // A soft edge to the frame, screen-space rather than a scene object: it costs
  // nothing per frame and it does not care what the camera is doing. Appended
  // first so it sits *under* the HUD.
  overlay.append(el('div', 'tr-vignette'))

  const back = el('a', 'stage3d-back', '← Games')
  back.href = `${import.meta.env.BASE_URL}`
  overlay.append(back)

  const sound = el('button', 'tr-btn tr-sound')
  sound.type = 'button'
  sound.onclick = () => {
    hooks.setMuted(!hooks.muted())
    refresh()
  }
  overlay.append(sound)

  const score = el('div', 'tr-score')
  const distance = el('span', 'tr-distance')
  score.append(distance)
  overlay.append(score)

  const panel = el('div', 'tr-panel')
  const panelTitle = el('h1', 'tr-panel-title')
  const panelBody = el('p', 'tr-panel-body')
  const panelBtn = el('button', 'tr-btn tr-btn-primary')
  panelBtn.type = 'button'
  panelBtn.onclick = () => game.press()
  panel.append(panelTitle, panelBody, panelBtn)
  overlay.append(panel)

  const hint = el(
    'p',
    'tr-hint',
    'Tap a side or use the arrow keys — swipe up/down or Space/↓ to jump and slide.',
  )
  overlay.append(hint)

  function refresh() {
    const screen = game.screen()
    sound.textContent = hooks.muted() ? '♪ off' : '♪ on'
    sound.setAttribute('aria-pressed', String(hooks.muted()))

    score.hidden = screen !== 'run'
    distance.textContent = `${Math.floor(game.distance())} m`
    // Until the first arch at 86: the hint has to survive long enough to
    // teach the slide, as it survived to teach the gate at 30.
    hint.hidden = screen !== 'run' || game.distance() > 90

    panel.hidden = screen === 'run'
    if (screen === 'title') {
      panelTitle.textContent = 'Tube Runner'
      panelBody.textContent = 'Run the deck. Jump the hurdles, slide the arches, take the bends.'
      panelBtn.textContent = 'Run'
    } else if (screen === 'over') {
      panelTitle.textContent =
        game.cause() === 'gate'
          ? 'Clipped a gate'
          : game.cause() === 'arch'
            ? 'Clipped an arch'
            : 'Hit a hurdle'
      panelBody.textContent = `You ran ${Math.floor(game.distance())} m.`
      panelBtn.textContent = 'Again'
    }
  }

  game.onChange(refresh)
  // The distance and the hint's one-way hide change without an event.
  window.setInterval(refresh, 120)
  refresh()
}
