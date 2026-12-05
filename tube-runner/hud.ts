// Tube Runner's HUD (#111, #120, #189), as DOM over the canvas.
//
// The score is distance. The best is distance too, under save version 2; a v1
// best counted rings and is not shown. The saved best carries its own coin
// haul beside it, which is a second record rather than the haul of the
// best-distance run. Every obstacle and a bend's gate ends a run, so the over
// panel is where the distance is read and the cause named, and it says when the
// run set a new best. The fork's two ways out also get a
// line of advice: both end at the same bend, and the title alone says which
// one happened, not what the branch was. In a run the saved best sits beside
// the distance, and reaching it is the one celebration on the panel: a short
// tint and a chime, keyed off the game's crossing callback.
import { LIVES, type CrashCause, type TubeGame } from './game'
import { TRACKS, type TrackId } from './course'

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
  setTrack(id: TrackId): void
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

/**
 * What the over panel says to do differently, for the causes that need it.
 *
 * Only the fork's two deaths are here. Every other cause is answered by one of
 * the verbs the hint teaches, so naming it is enough; the fork is a choice
 * between two branches of the same bend, and a player who has just met it needs
 * to know which branch was the open one.
 */
const CAUSE_HINT: Partial<Record<CrashCause, string>> = {
  fork: 'The open branch is the outside of the bend. The inside one is walled.',
  gap: 'The middle lane is the split. Keep to an outer branch.',
}

/** "1 coin" / "3 coins", for the best haul and the run's total. */
const coinsLabel = (count: number): string => `${count} coin${count === 1 ? '' : 's'}`

export function createHud(game: TubeGame, hooks: HudHooks): void {
  const overlay = game.stage.overlay

  // A soft edge to the frame, screen-space rather than a scene object: it costs
  // nothing per frame and it does not care what the camera is doing. Appended
  // first so it sits *under* the HUD.
  overlay.append(el('div', 'tr-vignette'))

  // The best-crossing flash. Appended here, under every control and the panel,
  // so it tints the road rather than the text.
  const flash = el('div', 'tr-flash')
  overlay.append(flash)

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
  const bestLabel = el('span', 'tr-best')
  // The run's coins, after the best. The disc is decoration; the container's
  // label is the count, set only when it changes. Not a live region: a pickup
  // happens every few metres and would chatter at a screen reader.
  const coins = el('span', 'tr-coins')
  const coinDot = el('span', 'tr-coin-dot')
  coinDot.setAttribute('aria-hidden', 'true')
  const coinCount = el('span', 'tr-coin-count')
  coins.append(coinDot, coinCount)
  score.append(distance, bestLabel, coins)
  overlay.append(score)

  // Lives, under the score: one pip each, the spent ones dimmed. The over
  // panel is the only place a run's end is explained, so during a run the pips
  // are how a player knows a crash cost something.
  const lives = el('div', 'tr-lives')
  lives.setAttribute('role', 'status')
  const pips = Array.from({ length: LIVES }, () => el('span', 'tr-pip'))
  lives.append(...pips)
  overlay.append(lives)

  const panel = el('div', 'tr-panel')
  const panelTitle = el('h1', 'tr-panel-title')
  const panelBody = el('p', 'tr-panel-body')
  const panelHint = el('p', 'tr-panel-hint')
  const panelBtn = el('button', 'tr-btn tr-btn-primary')
  panelBtn.type = 'button'
  panelBtn.onclick = () => game.press()

  // The track picker. Buttons, not links: a switch keeps the page and the
  // scene, and only re-reads the chosen track's record. `aria-pressed` is the
  // selected state; the caller mirrors the choice into the URL.
  const tracks = el('div', 'tr-tracks')
  tracks.setAttribute('role', 'group')
  tracks.setAttribute('aria-label', 'Track')
  const trackLabel = el('span', 'tr-track-label', 'Track')
  trackLabel.setAttribute('aria-hidden', 'true')
  tracks.append(trackLabel)
  const trackButtons = TRACKS.map((track) => {
    const button = el('button', 'tr-btn tr-track', track.label)
    button.type = 'button'
    button.onclick = (e) => {
      hooks.setTrack(track.id)
      // A pointer click should not leave the button focused: Space starts a
      // run, and on a focused track button it would only choose the track
      // again. A keyboard activation keeps focus, for Tab users.
      if (e.detail > 0) button.blur()
    }
    tracks.append(button)
    return { id: track.id, button }
  })

  panel.append(panelTitle, panelBody, panelHint, tracks, panelBtn)
  overlay.append(panel)

  const hint = el(
    'p',
    'tr-hint',
    'Tap a side or use the arrow keys — swipe up/down or Space/↓ to jump and slide.',
  )
  overlay.append(hint)

  let flashTimer = 0
  // The game fires this at the crossing, so the flash does not wait for the
  // 120 ms refresh or need a transition flag. The label shares the pill's
  // class rather than being wired separately.
  game.onBestCrossed(() => {
    flash.classList.remove('on')
    score.classList.remove('hit')
    // Reflow, so a second crossing in the same page restarts the animation.
    void flash.offsetWidth
    flash.classList.add('on')
    score.classList.add('hit')
    window.clearTimeout(flashTimer)
    flashTimer = window.setTimeout(() => {
      flash.classList.remove('on')
      score.classList.remove('hit')
    }, 650)
  })

  function refresh() {
    const screen = game.screen()
    sound.textContent = hooks.muted() ? '♪ off' : '♪ on'
    sound.setAttribute('aria-pressed', String(hooks.muted()))

    score.hidden = screen !== 'run'
    distance.textContent = `${Math.floor(game.distance())} m`
    const left = game.lives()
    lives.hidden = screen !== 'run'
    pips.forEach((pip, i) => pip.classList.toggle('spent', i >= left))
    // Only when it changes: this refresh runs every 120 ms, and a live region
    // relabelled that often chatters at a screen reader.
    const label = `${left} of ${LIVES} lives left`
    if (lives.getAttribute('aria-label') !== label) lives.setAttribute('aria-label', label)
    const showBest = screen === 'run' && game.best() > 0
    bestLabel.hidden = !showBest
    bestLabel.textContent = showBest ? `best ${game.best()} m` : ''
    const taken = game.coins()
    coins.hidden = screen !== 'run'
    coinCount.textContent = String(taken)
    const coinLabel = `${taken} coin${taken === 1 ? '' : 's'}`
    if (coins.getAttribute('aria-label') !== coinLabel) {
      coins.setAttribute('aria-label', coinLabel)
    }
    // Until the first arch at 86: the hint has to survive long enough to
    // teach the slide, as it survived to teach the gate at 30.
    hint.hidden = screen !== 'run' || game.distance() > 90

    panel.hidden = screen === 'run'
    const track = game.track()
    for (const { id, button } of trackButtons) {
      button.setAttribute('aria-pressed', String(id === track))
    }
    if (screen === 'title') {
      panelTitle.textContent = 'Tube Runner'
      const best =
        game.runs() > 0
          ? ` Best ${game.best()} m · best haul ${coinsLabel(game.bestCoins())}.`
          : ''
      panelBody.textContent = `Run the deck. Jump hurdles and pits, slide arches, dodge barrels, take the bends and pick the open fork.${best}`
      // The title is also reached by switching tracks from the over panel;
      // `showTitle` clears the last crash's advice, and this is the same node.
      panelHint.hidden = true
      panelHint.textContent = ''
      panelBtn.textContent = 'Run'
    } else if (screen === 'over') {
      const cause = game.cause()
      panelTitle.textContent = cause ? CAUSE_TITLE[cause] : 'Run over'
      const best = game.lastRecord()
        ? ` A new best! Best ${game.best()} m · best haul ${coinsLabel(game.bestCoins())}.`
        : game.best() > 0
          ? ` Best ${game.best()} m · best haul ${coinsLabel(game.bestCoins())}.`
          : ''
      const took = coinsLabel(game.coins())
      panelBody.textContent = `You ran ${Math.floor(game.distance())} m and took ${took}.${best}`
      const advice = cause ? CAUSE_HINT[cause] : undefined
      panelHint.hidden = !advice
      panelHint.textContent = advice ?? ''
      panelBtn.textContent = 'Again'
    }
  }

  game.onChange(refresh)
  // The distance and the hint's one-way hide change without an event.
  window.setInterval(refresh, 120)
  refresh()
}
