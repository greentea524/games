// Tilt Maze's HUD, as DOM (#112, #118).
//
// Real elements rather than pixels drawn into the frame, which is the freedom
// the standalone stage buys: with no fixed-resolution upscale to stay in step
// with, text is crisp at any size, a button is a real button, and a screen
// reader can find both. The GameBoy games have to paint their HUD into the
// render target; this one does not.
import { CHAPTERS, LEVELS, chapterOf } from './levels'
import { loadTiltSave } from './save'
import type { TiltGame } from './game'

export interface Hud {
  refresh(): void
  drawerOpen(): boolean
  closeDrawer(): void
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

function formatSeconds(sec: number): string {
  return `${Math.max(0.1, sec).toFixed(1)}s`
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
  // Distinct class (not `.tm-btn`) so `document.querySelector('.tm-btn')` still hits Restart.
  const levelBtn = el('button', 'tm-level-btn')
  levelBtn.type = 'button'
  levelBtn.title = 'Choose an unlocked board'
  levelBtn.setAttribute('aria-expanded', 'false')
  const levelLabel = el('span', 'tm-level')
  const levelCaret = el('span', 'tm-level-caret', '▾')
  levelCaret.setAttribute('aria-hidden', 'true')
  levelBtn.append(levelLabel, levelCaret)

  const dropLabel = el('span', 'tm-drops')
  const restart = el('button', 'tm-btn', 'Restart')
  restart.type = 'button'
  restart.addEventListener('click', (e) => {
    hooks.onRestart()
    game.restart()
    if (e.detail > 0) restart.blur()
  })
  status.append(levelBtn, dropLabel, restart)
  overlay.append(status)

  const FIRST_HINT =
    'Drag to tilt the board — or use the arrow keys. Rest the marble on the green tile.'
  const hint = el('p', 'tm-hint', FIRST_HINT)
  overlay.append(hint)

  const panel = el('div', 'tm-panel')
  const panelTitle = el('h2', 'tm-panel-title')
  const panelBody = el('p', 'tm-panel-body')
  const panelActions = el('div', 'tm-panel-actions')
  const panelBtn = el('button', 'tm-btn tm-btn-primary')
  panelBtn.type = 'button'
  const replayBtn = el('button', 'tm-panel-secondary', 'Replay')
  replayBtn.type = 'button'
  replayBtn.addEventListener('click', () => {
    hooks.onRestart()
    game.restart()
  })
  panelActions.append(panelBtn, replayBtn)
  // Once every board is done, any chapter can be played again from its start.
  const chapters = el('div', 'tm-chapters')
  for (const chapter of CHAPTERS) {
    const btn = el('button', 'tm-btn', chapter.name)
    btn.type = 'button'
    btn.addEventListener('click', () => game.goTo(chapter.start))
    chapters.append(btn)
  }
  panel.append(panelTitle, panelBody, panelActions, chapters)
  overlay.append(panel)

  // Level-select drawer: lets players jump back to any unlocked board or chapter.
  const drawer = el('div', 'tm-drawer')
  drawer.setAttribute('role', 'dialog')
  drawer.setAttribute('aria-modal', 'true')
  drawer.setAttribute('aria-label', 'Select board')
  drawer.hidden = true
  const drawerCard = el('div', 'tm-drawer-card')
  const drawerHead = el('div', 'tm-drawer-head')
  const drawerTitle = el('h2', 'tm-drawer-title', 'Boards')
  const drawerClose = el('button', 'tm-drawer-close', 'Close')
  drawerClose.type = 'button'
  drawerHead.append(drawerTitle, drawerClose)
  const drawerBody = el('div', 'tm-drawer-body')
  drawerCard.append(drawerHead, drawerBody)
  drawer.append(drawerCard)
  overlay.append(drawer)

  let drawerShown = false
  function setDrawer(open: boolean) {
    drawerShown = open
    drawer.hidden = !open
    levelBtn.setAttribute('aria-expanded', String(open))
    if (open) renderDrawer()
  }

  function renderDrawer() {
    const save = loadTiltSave()
    const current = game.level()
    const unlocked = save.completed ? LEVELS.length - 1 : Math.max(save.reached, current)
    const cleanSet = new Set(save.clean)
    drawerBody.replaceChildren()

    for (const chapter of CHAPTERS) {
      const section = el('div', 'tm-drawer-section')
      section.append(el('h3', 'tm-drawer-chapter', chapter.name))
      const grid = el('div', 'tm-drawer-grid')
      for (let i = chapter.start; i < chapter.start + chapter.count; i++) {
        const item = el('button', 'tm-board-tile')
        item.type = 'button'
        const isCurrent = i === current
        const isLocked = i > unlocked
        item.disabled = isLocked
        item.classList.toggle('is-current', isCurrent)
        item.classList.toggle('is-clean', cleanSet.has(i))
        const num = el('span', 'tm-board-num', `${i + 1}`)
        const name = el('span', 'tm-board-name', LEVELS[i].name)
        const star = el('span', 'tm-board-star', cleanSet.has(i) ? '★' : '')
        item.append(num, name, star)
        item.addEventListener('click', () => {
          setDrawer(false)
          game.goTo(i)
        })
        grid.append(item)
      }
      section.append(grid)
      drawerBody.append(section)
    }
  }

  levelBtn.addEventListener('click', (e) => {
    setDrawer(!drawerShown)
    if (e.detail > 0) levelBtn.blur()
  })
  drawerClose.addEventListener('click', () => setDrawer(false))
  drawer.addEventListener('click', (e) => {
    if (e.target === drawer) setDrawer(false)
  })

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
    if (phase !== 'playing' && drawerShown) setDrawer(false)
    panel.hidden = phase === 'playing'
    replayBtn.hidden = phase !== 'won'
    if (phase === 'won') {
      panelTitle.textContent = 'Cleared'
      const time = formatSeconds(game.elapsedSeconds())
      panelBody.textContent = drops
        ? `${LEVELS[level].name} — ${time} · ${drops} drop${drops === 1 ? '' : 's'}`
        : `${LEVELS[level].name} — ${time} · ★ Clean run`
      // Crossing into a new chapter is said, since the board is about to
      // change under the player.
      const next = CHAPTERS[chapterOf(level + 1)]
      panelBtn.textContent = next.start === level + 1 ? `On to the ${next.name}` : 'Next level'
      panelBtn.onclick = onNext
    } else if (phase === 'complete') {
      panelTitle.textContent = 'All clear'
      const save = loadTiltSave()
      const cleanCount = save.clean.length
      panelBody.textContent =
        cleanCount > 0
          ? `Every one of the ${LEVELS.length} boards, done · ${cleanCount}/${LEVELS.length} ★ clean.`
          : `Every one of the ${LEVELS.length} boards, done.`
      panelBtn.textContent = 'Play again'
      panelBtn.onclick = () => game.goTo(0)
      chapters.hidden = false
    }
  }

  game.onChange(refresh)
  refresh()
  return {
    refresh,
    drawerOpen: () => drawerShown,
    closeDrawer: () => setDrawer(false),
  }
}
