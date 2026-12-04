// Tube Runner's HUD (#111, #120, #189), as DOM over the canvas.
//
// The score is distance. The best is distance too, under save version 2; a v1
// best counted rings and is not shown. Every obstacle and a bend's gate ends a
// run, so the over panel is where the distance is read and the cause named,
// and it says when the run set a new best.
import type { CrashCause, TubeGame } from './game'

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

/** The over panel's headline for each way a run can end. */
const CAUSE_TITLE: Record<CrashCause, string> = {
  hurdle: 'Hit a hurdle',
  arch: 'Clipped an arch',
  pit: 'Fell in a pit',
  barrel: 'Hit a barrel',
  gate: 'Clipped a gate',
  fork: 'Took the dead branch',
  gap: 'Fell through the split',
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
      const best = game.runs() > 0 ? ` Best ${game.best()} m.` : ''
      panelBody.textContent = `Run the deck. Jump hurdles and pits, slide arches, dodge barrels, take the bends and pick the open fork.${best}`
      panelBtn.textContent = 'Run'
    } else if (screen === 'over') {
      const cause = game.cause()
      panelTitle.textContent = cause ? CAUSE_TITLE[cause] : 'Run over'
      const best = game.lastRecord()
        ? ' A new best!'
        : game.best() > 0
          ? ` Best ${game.best()} m.`
          : ''
      panelBody.textContent = `You ran ${Math.floor(game.distance())} m.${best}`
      panelBtn.textContent = 'Again'
    }
  }

  game.onChange(refresh)
  // The distance and the hint's one-way hide change without an event.
  window.setInterval(refresh, 120)
  refresh()
}
