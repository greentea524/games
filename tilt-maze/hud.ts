// Tilt Maze's HUD, as DOM (#112, #118).
//
// Real elements rather than pixels drawn into the frame, which is the freedom
// the standalone stage buys: with no fixed-resolution upscale to stay in step
// with, text is crisp at any size, a button is a real button, and a screen
// reader can find both. The GameBoy games have to paint their HUD into the
// render target; this one does not.
import { CHAPTERS, LEVELS, chapterOf } from './levels'
import type { TiltGame } from './game'

export interface Hud {
  refresh(): void
}

export interface HudHooks {
  muted(): boolean
  setMuted(muted: boolean): void
  onRestart(): void
}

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

export function createHud(game: TiltGame, onNext: () => void, hooks: HudHooks): Hud {
  const overlay = game.stage.overlay

  if (
    (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) &&
    (typeof __STANDALONE__ === 'undefined' || !__STANDALONE__)
  ) {
    const back = el('a', 'stage3d-back', '← Games')
    back.href = `${import.meta.env.BASE_URL}`
    overlay.append(back)
  }

  // Distinct class (not `.tm-btn`) so the Restart button stays first in `.tm-btn` queries.
  const soundBtn = el('button', 'tm-sound-btn')
  soundBtn.type = 'button'
  soundBtn.title = 'Toggle sound (M)'
  soundBtn.onclick = (e) => {
    hooks.setMuted(!hooks.muted())
    refresh()
    if (e.detail > 0) soundBtn.blur()
  }
  overlay.append(soundBtn)

  const status = el('div', 'tm-status')
  const levelLabel = el('span', 'tm-level')
  const dropLabel = el('span', 'tm-drops')
  const restart = el('button', 'tm-btn', 'Restart')
  restart.type = 'button'
  restart.addEventListener('click', (e) => {
    hooks.onRestart()
    game.restart()
    if (e.detail > 0) restart.blur()
  })
  status.append(levelLabel, dropLabel, restart)
  overlay.append(status)

  const FIRST_HINT =
    'Drag to tilt the board — or use the arrow keys. Bring the marble to rest on the green tile.'
  const hint = el('p', 'tm-hint', FIRST_HINT)
  overlay.append(hint)

  const panel = el('div', 'tm-panel')
  const panelTitle = el('h2', 'tm-panel-title')
  const panelBody = el('p', 'tm-panel-body')
  const panelBtn = el('button', 'tm-btn tm-btn-primary')
  panelBtn.type = 'button'
  // Once every board is done, any chapter can be played again from its start.
  const chapters = el('div', 'tm-chapters')
  for (const chapter of CHAPTERS) {
    const btn = el('button', 'tm-btn', chapter.name)
    btn.type = 'button'
    btn.addEventListener('click', () => game.goTo(chapter.start))
    chapters.append(btn)
  }
  panel.append(panelTitle, panelBody, panelBtn, chapters)
  overlay.append(panel)

  function refresh() {
    soundBtn.textContent = hooks.muted() ? '♪ off' : '♪ on'
    soundBtn.setAttribute('aria-pressed', String(hooks.muted()))
    const level = game.level()
    levelLabel.textContent = `${level + 1} / ${LEVELS.length}  ${game.levelName()}`
    const drops = game.drops()
    dropLabel.textContent = drops ? `${drops} drop${drops === 1 ? '' : 's'}` : ''
    // The hint earns its place on the first level and stops earning it after,
    // so it goes rather than lingering as furniture. A chapter that brings a
    // new surface says what it does on its first board, and only there.
    const chapter = CHAPTERS[chapterOf(level)]
    if (level === 0) hint.textContent = FIRST_HINT
    else if (level === chapter.start && chapter.intro) hint.textContent = `${chapter.name}. ${chapter.intro}`
    hint.hidden = !(level === 0 || (level === chapter.start && chapter.intro))
    chapters.hidden = true

    const phase = game.phase()
    panel.hidden = phase === 'playing'
    if (phase === 'won') {
      panelTitle.textContent = 'Cleared'
      panelBody.textContent = drops
        ? `${LEVELS[level].name} — ${drops} drop${drops === 1 ? '' : 's'}`
        : `${LEVELS[level].name} — clean run`
      // Crossing into a new chapter is said, since the board is about to
      // change under the player.
      const next = CHAPTERS[chapterOf(level + 1)]
      panelBtn.textContent = next.start === level + 1 ? `On to the ${next.name}` : 'Next level'
      panelBtn.onclick = onNext
    } else if (phase === 'complete') {
      panelTitle.textContent = 'All clear'
      panelBody.textContent = `Every one of the ${LEVELS.length} boards, done.`
      panelBtn.textContent = 'Play again'
      panelBtn.onclick = () => game.goTo(0)
      chapters.hidden = false
    }
  }

  game.onChange(refresh)
  refresh()
  return { refresh }
}
