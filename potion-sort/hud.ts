/**
 * Potion Sort's DOM HUD, How to play dialog, deadlock banner, and completion
 * panels (#191).
 */
import type { PotionSortGame } from './game'
import { chapterOf, LEVELS } from './levels'
import {
  campaignSummary,
  gridStep,
  levelSelect,
  type ChapterTab,
  type LevelTile,
} from './levelselect'
import { MAX_EXTRA_FLASKS, type Difficulty } from './puzzle'
import type { PotionSortSave } from './save'

const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
}
import { ensureCtx, isMuted } from './sound'
import { holdInDialog, letGoAt } from '../shared/pageControls'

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

export const HOW_TO_PLAY: readonly {
  readonly heading: string
  readonly lines: readonly string[]
}[] = [
  {
    heading: 'The goal',
    lines: [
      `Sort the colored potions across all ${LEVELS.length} levels until every non-empty flask holds four matching layers of one color.`,
    ],
  },
  {
    heading: 'By touch or mouse',
    lines: [
      'Tap a flask to lift it, then tap an empty flask or one whose top color matches and has room.',
      'Tap the same flask or empty space to put it back down.',
    ],
  },
  {
    heading: 'By keyboard',
    lines: [
      'Use arrow keys or WASD to move between flasks, and press Space or Enter to lift or pour.',
      'Space or Enter also advances once a level is complete.',
    ],
  },
  {
    heading: 'Controls',
    lines: [
      // The Playables build has no mute of its own; YouTube's is the one (#240).
      typeof __PLAYABLES__ !== 'undefined' && __PLAYABLES__
        ? 'H highlights a suggested pour, F adds one empty helper flask per level, Z undoes with no limit, R restarts, and ? opens this guide.'
        : 'H highlights a suggested pour, F adds one empty helper flask per level, Z undoes with no limit, R restarts, M mutes sound, and ? opens this guide.',
      'L, or tapping the level label, opens Level Select: every level you have reached, by chapter, with your best for each.',
    ],
  },
]

export interface Hud {
  helpOpen(): boolean
  levelsOpen(): boolean
  completeOpen(): boolean
  openComplete(): void
  closeComplete(): void
  toggleLevels(): void
  closeLevels(): void
  toggleHelp(): void
  closeHelp(): void
  advancePanel(): boolean
  refresh(): void
}

export interface HudOptions {
  readonly getSave: () => PotionSortSave
  readonly onMuteToggle: () => void
}

function focusIfAllowed(node: HTMLElement): void {
  // Inside a cross-origin iframe (YouTube Playables), calling .focus() before
  // user activation logs a Permissions Policy violation console error.
  if (window !== window.top && !navigator.userActivation?.hasBeenActive) return
  node.focus({ preventScroll: true })
}

function wireClick(btn: HTMLButtonElement, fn: () => void): void {
  btn.addEventListener('click', (e) => {
    ensureCtx()
    fn()
    // Release pointer focus so Space acts on the board rather than re-clicking
    // the HUD button (#185).
    if (e.detail > 0) btn.blur()
  })
}

export function createHud(game: PotionSortGame, options: HudOptions): Hud {
  const overlay = game.stage.overlay

  if (
    (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) &&
    (typeof __STANDALONE__ === 'undefined' || !__STANDALONE__)
  ) {
    const back = el('a', 'stage3d-back', '← Games')
    back.href = `${import.meta.env.BASE_URL}`
    overlay.append(back)
  }

  const helpBtn = el('button', 'ps-help-btn', 'How to play')
  helpBtn.type = 'button'
  helpBtn.title = 'How to play (?)'
  helpBtn.setAttribute('aria-expanded', 'false')
  overlay.append(helpBtn)

  const modeToggle = el('div', 'ps-mode-toggle')
  modeToggle.setAttribute('role', 'group')
  modeToggle.setAttribute('aria-label', 'Game mode')
  const campaignBtn = el(
    'button',
    'ps-mode-btn ps-mode-campaign',
    'Campaign',
  )
  campaignBtn.type = 'button'
  wireClick(campaignBtn, () => game.enterCampaign())
  const dailyBtn = el('button', 'ps-mode-btn ps-mode-daily', 'Daily')
  dailyBtn.type = 'button'
  wireClick(dailyBtn, () => game.enterDaily())
  modeToggle.append(campaignBtn, dailyBtn)
  overlay.append(modeToggle)

  // The level label is the way into Level Select (#200): it is already on
  // every screen, where a new button would not fit a phone's top rows.
  const status = el('button', 'ps-status')
  status.type = 'button'
  status.title = 'Choose a level (L)'
  status.setAttribute('aria-haspopup', 'dialog')
  status.setAttribute('aria-expanded', 'false')
  const levelLabel = el('span', 'ps-level')
  // Tier and moves travel together, so a phone can put them on a second line.
  const meta = el('span', 'ps-meta')
  const diffBadge = el('span', 'ps-diff')
  const movesLabel = el('span', 'ps-moves')
  meta.append(diffBadge, movesLabel)
  const caret = el('span', 'ps-caret', '▾')
  caret.setAttribute('aria-hidden', 'true')
  const labelRow = el('span', 'ps-level-row')
  labelRow.append(levelLabel, caret)
  status.append(labelRow, meta)
  overlay.append(status)

  const actions = el('div', 'ps-actions')
  const undoBtn = el('button', 'ps-btn ps-btn-sm', 'Undo')
  undoBtn.type = 'button'
  undoBtn.title = 'Undo last pour (Z)'
  wireClick(undoBtn, () => game.undo())

  const restartBtn = el('button', 'ps-btn ps-btn-sm', 'Restart')
  restartBtn.type = 'button'
  restartBtn.title = 'Restart level (R)'
  wireClick(restartBtn, () => game.restart())

  actions.append(undoBtn, restartBtn)

  // YouTube's mute is the only one in the Playables build (#240).
  let soundBtn: HTMLButtonElement | null = null
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) {
    soundBtn = el('button', 'ps-btn ps-btn-sm ps-sound-btn', 'Sound: On')
    soundBtn.type = 'button'
    soundBtn.title = 'Toggle sound (M)'
    wireClick(soundBtn, () => options.onMuteToggle())
    actions.append(soundBtn)
  }
  overlay.append(actions)

  const stuckBanner = el('div', 'ps-stuck')
  stuckBanner.dataset.interactive = ''
  stuckBanner.hidden = true
  const stuckText = el('span', 'ps-stuck-text', 'No moves left')
  const stuckUndoBtn = el('button', 'ps-btn ps-btn-sm', 'Undo')
  stuckUndoBtn.type = 'button'
  wireClick(stuckUndoBtn, () => game.undo())
  const stuckAddFlaskBtn = el(
    'button',
    'ps-btn ps-btn-sm ps-btn-primary',
    '+ Flask',
  )
  stuckAddFlaskBtn.type = 'button'
  wireClick(stuckAddFlaskBtn, () => game.addExtraFlask())
  const stuckRestartBtn = el(
    'button',
    'ps-btn ps-btn-sm',
    'Restart',
  )
  stuckRestartBtn.type = 'button'
  wireClick(stuckRestartBtn, () => game.restart())
  stuckBanner.append(stuckText, stuckUndoBtn, stuckAddFlaskBtn, stuckRestartBtn)
  overlay.append(stuckBanner)

  const noticeBanner = el('div', 'ps-notice')
  noticeBanner.dataset.interactive = ''
  noticeBanner.hidden = true
  const noticeText = el('span', 'ps-notice-text')
  const noticeUndoBtn = el('button', 'ps-btn ps-btn-sm', 'Undo')
  noticeUndoBtn.type = 'button'
  wireClick(noticeUndoBtn, () => game.undo())
  const noticeAddFlaskBtn = el(
    'button',
    'ps-btn ps-btn-sm ps-btn-primary',
    '+ Flask',
  )
  noticeAddFlaskBtn.type = 'button'
  wireClick(noticeAddFlaskBtn, () => game.addExtraFlask())
  noticeBanner.append(noticeText, noticeUndoBtn, noticeAddFlaskBtn)
  overlay.append(noticeBanner)

  const assistBar = el('div', 'ps-assist-bar')
  assistBar.dataset.interactive = ''
  const hintBtn = el('button', 'ps-btn ps-btn-sm ps-hint-btn', 'Hint')
  hintBtn.type = 'button'
  hintBtn.title = 'Highlight a suggested pour (H)'
  wireClick(hintBtn, () => game.requestHint())
  const addFlaskBtn = el(
    'button',
    'ps-btn ps-btn-sm ps-add-flask-btn',
    `+ Flask (${MAX_EXTRA_FLASKS})`,
  )
  addFlaskBtn.type = 'button'
  addFlaskBtn.title = 'Add one empty helper flask this level (F)'
  wireClick(addFlaskBtn, () => game.addExtraFlask())
  assistBar.append(hintBtn, addFlaskBtn)
  overlay.append(assistBar)

  const hint = el(
    'p',
    'ps-hint',
    'Tap flasks or arrows + Space to pour · H hint · F +flask · Z undo · ? help',
  )
  overlay.append(hint)

  const panel = el('div', 'ps-panel')
  panel.dataset.interactive = ''
  panel.hidden = true
  const panelCard = el('div', 'ps-panel-card')
  const panelTitle = el('h2', 'ps-panel-title')
  const panelBody = el('p', 'ps-panel-body')
  const panelActions = el('div', 'ps-panel-actions')
  const primaryBtn = el('button', 'ps-btn ps-btn-primary')
  primaryBtn.type = 'button'
  const secondaryBtn = el('button', 'ps-btn')
  secondaryBtn.type = 'button'
  const tertiaryBtn = el('button', 'ps-btn')
  tertiaryBtn.type = 'button'
  tertiaryBtn.hidden = true
  panelActions.append(primaryBtn, secondaryBtn, tertiaryBtn)
  panelCard.append(panelTitle, panelBody, panelActions)
  panel.append(panelCard)
  overlay.append(panel)

  // Reopened completed-campaign dialog (#255): shown on load when
  // `save.completed === true` instead of silently dropping onto level 1.
  const complete = el('div', 'ps-complete')
  complete.dataset.interactive = ''
  complete.setAttribute('role', 'dialog')
  complete.setAttribute('aria-modal', 'true')
  complete.setAttribute('aria-labelledby', 'ps-complete-title')
  complete.hidden = true
  const completeCard = el('div', 'ps-complete-card')
  const completeTitle = el('h2', 'ps-panel-title', 'Campaign Complete!')
  completeTitle.id = 'ps-complete-title'
  const completeBody = el(
    'p',
    'ps-panel-body ps-complete-body',
    `All ${LEVELS.length} campaign levels are complete — there are no more campaign levels. Play today’s Daily Puzzle, choose any level, or replay from level 1.`,
  )
  const completeActions = el('div', 'ps-panel-actions')
  const completeDailyBtn = el('button', 'ps-btn ps-btn-primary', 'Play Daily')
  completeDailyBtn.type = 'button'
  const completeLevelsBtn = el('button', 'ps-btn', 'Choose a level')
  completeLevelsBtn.type = 'button'
  const completeReplayBtn = el('button', 'ps-btn', 'Replay from level 1')
  completeReplayBtn.type = 'button'
  completeActions.append(completeDailyBtn, completeLevelsBtn, completeReplayBtn)
  completeCard.append(completeTitle, completeBody, completeActions)
  complete.append(completeCard)
  overlay.append(complete)

  const help = el('div', 'ps-help')
  help.dataset.interactive = ''
  help.setAttribute('role', 'dialog')
  help.setAttribute('aria-modal', 'true')
  help.setAttribute('aria-labelledby', 'ps-help-title')
  const helpCard = el('div', 'ps-help-card')
  const helpTitle = el('h2', 'ps-help-title', 'How to play')
  helpTitle.id = 'ps-help-title'
  helpCard.append(helpTitle)
  for (const section of HOW_TO_PLAY) {
    helpCard.append(el('h3', 'ps-help-heading', section.heading))
    for (const line of section.lines) {
      helpCard.append(el('p', 'ps-help-line', line))
    }
  }
  const helpClose = el('button', 'ps-btn ps-btn-primary ps-help-close', 'Got it')
  helpClose.type = 'button'
  helpCard.append(helpClose)
  help.append(helpCard)
  help.hidden = true
  overlay.append(help)

  // ------------------------------------------------ Level Select (#200)

  const levels = el('div', 'ps-levels')
  levels.dataset.interactive = ''
  levels.setAttribute('role', 'dialog')
  levels.setAttribute('aria-modal', 'true')
  levels.setAttribute('aria-labelledby', 'ps-levels-title')
  levels.hidden = true
  const levelsCard = el('div', 'ps-levels-card')
  const levelsHead = el('div', 'ps-levels-head')
  const levelsTitleGroup = el('div', 'ps-levels-title-group')
  const levelsTitle = el('h2', 'ps-levels-title', 'Levels')
  levelsTitle.id = 'ps-levels-title'
  const levelsSummary = el('p', 'ps-levels-summary')
  levelsTitleGroup.append(levelsTitle, levelsSummary)
  const levelsClose = el('button', 'ps-btn ps-btn-sm ps-levels-close', 'Close')
  levelsClose.type = 'button'
  levelsHead.append(levelsTitleGroup, levelsClose)
  const tabList = el('div', 'ps-levels-tabs')
  tabList.setAttribute('role', 'tablist')
  tabList.setAttribute('aria-label', 'Chapters')
  const chapterLine = el('p', 'ps-levels-chapter')
  const grid = el('div', 'ps-levels-grid')
  grid.id = 'ps-levels-grid'
  grid.setAttribute('role', 'tabpanel')
  levelsCard.append(levelsHead, tabList, chapterLine, grid)
  levels.append(levelsCard)
  overlay.append(levels)

  let levelsShown = false
  let tabs: ChapterTab[] = []
  let shownTab = 0
  const tabButtons: HTMLButtonElement[] = []
  let tileButtons: HTMLButtonElement[] = []

  function tileLabel(t: LevelTile): string {
    const state = t.locked
      ? 'locked'
      : t.cleared
        ? `cleared, best ${t.best} moves`
        : 'not cleared yet'
    const now = t.current ? ', playing now' : ''
    return `Level ${t.number}, ${t.name}, ${DIFFICULTY_LABEL[t.difficulty]}, ${state}${now}`
  }

  function showTab(index: number): void {
    shownTab = index
    const tab = tabs[index]
    tabButtons.forEach((b, i) => {
      const selected = i === index
      b.setAttribute('aria-selected', String(selected))
      b.tabIndex = selected ? 0 : -1
    })
    grid.setAttribute('aria-labelledby', tabButtons[index].id)
    chapterLine.textContent = `${tab.name} · ${tab.cleared} of ${tab.total} cleared`

    grid.replaceChildren()
    tileButtons = tab.tiles.map((t) => {
      const b = el('button', 'ps-tile')
      b.type = 'button'
      b.tabIndex = -1
      b.dataset.index = String(t.index)
      b.setAttribute('aria-label', tileLabel(t))
      b.title = t.locked ? `${t.name} (locked)` : t.name
      // Locked tiles stay focusable so the arrow keys keep the grid's shape.
      if (t.locked) b.setAttribute('aria-disabled', 'true')
      if (t.cleared) b.dataset.cleared = ''
      if (t.current) b.setAttribute('aria-current', 'true')
      const diff = el('span', 'ps-diff ps-tile-diff', DIFFICULTY_LABEL[t.difficulty])
      diff.dataset.difficulty = t.difficulty
      const foot = t.locked ? 'Locked' : t.cleared ? `✓ Best ${t.best}` : 'Not cleared'
      b.append(el('span', 'ps-tile-num', String(t.number)), diff, el('span', 'ps-tile-foot', foot))
      b.addEventListener('click', () => {
        ensureCtx()
        chooseLevel(t)
      })
      grid.append(b)
      return b
    })
    // One tile is in the tab order; the arrow keys move within the grid.
    const start = tab.tiles.findIndex((t) => t.current)
    const entry = tileButtons[Math.max(0, start)]
    if (entry) entry.tabIndex = 0
    grid.scrollTop = 0
  }

  function renderLevels(): void {
    const save = options.getSave()
    levelsSummary.textContent = campaignSummary(save)
    levelsSummary.dataset.complete = save.completed ? 'true' : 'false'
    tabs = levelSelect(save, game.level())
    tabButtons.length = 0
    tabList.replaceChildren()
    for (const tab of tabs) {
      const b = el('button', 'ps-levels-tab')
      b.type = 'button'
      b.id = `ps-levels-tab-${tab.index}`
      b.setAttribute('role', 'tab')
      b.setAttribute('aria-controls', grid.id)
      b.setAttribute(
        'aria-label',
        `${tab.name}, levels ${tab.range.slice(1)}, ${tab.cleared} of ${tab.total} cleared`,
      )
      b.append(
        el('span', 'ps-levels-range', tab.range),
        el('span', 'ps-levels-count', `${tab.cleared}/${tab.total}`),
      )
      b.addEventListener('click', () => showTab(tab.index))
      tabList.append(b)
      tabButtons.push(b)
    }
  }

  function chooseLevel(t: LevelTile): void {
    if (t.locked) return
    const sameLevel = game.mode() === 'campaign' && game.level() === t.index
    setLevels(false)
    // The level already on the board keeps the pours made so far; any other
    // level (or re-picking a solved level from the clear panel) starts fresh.
    if (!sameLevel || game.isSolved()) game.goTo(t.index)
  }

  function setLevels(open: boolean): void {
    levelsShown = open
    levels.hidden = !open
    status.setAttribute('aria-expanded', String(open))
    if (open) {
      if (helpShown) setHelp(false)
      if (completeShown) setComplete(false)
      holdInDialog(overlay, levels)
      game.deselect()
      renderLevels()
      showTab(chapterOf(game.level()))
      const entry = tileButtons.find((b) => b.tabIndex === 0)
      entry?.focus({ preventScroll: true })
      entry?.scrollIntoView({ block: 'nearest' })
    } else {
      // Let go of focus rather than hand it back to the label: Space is the
      // pour, and on a focused label it would open the dialog again (#185).
      holdInDialog(overlay, null)
      letGoAt(status)
    }
  }

  /** Columns the grid is drawn in, read from where the tiles landed. */
  function gridColumns(): number {
    const top = tileButtons[0]?.offsetTop
    const n = tileButtons.findIndex((b) => b.offsetTop !== top)
    return n < 0 ? tileButtons.length : n
  }

  const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  }

  levels.addEventListener('keydown', (e) => {
    const step = ARROWS[e.key]
    if (!step) return
    e.preventDefault()
    const onTab = tabButtons.indexOf(e.target as HTMLButtonElement)
    const onTile = tileButtons.indexOf(e.target as HTMLButtonElement)
    const [dx, dy] = step
    if (onTab >= 0) {
      if (dy === 1) tileButtons.find((b) => b.tabIndex === 0)?.focus()
      if (dx === 0) return
      const next = (onTab + dx + tabButtons.length) % tabButtons.length
      showTab(next)
      tabButtons[next].focus()
    } else if (onTile >= 0) {
      const columns = gridColumns()
      if (dy === -1 && onTile < columns) {
        tabButtons[shownTab].focus()
        return
      }
      const next = gridStep(onTile, tileButtons.length, columns, dx, dy)
      tileButtons[onTile].tabIndex = -1
      tileButtons[next].tabIndex = 0
      tileButtons[next].focus()
    } else {
      tileButtons.find((b) => b.tabIndex === 0)?.focus()
    }
  })

  wireClick(status, () => setLevels(!levelsShown))
  wireClick(levelsClose, () => setLevels(false))
  // A dialog's backdrop closes it on click, never on pointerdown: closed on
  // the way down, the same tap's click lands on whatever was behind, and on a
  // phone that is + Flask.
  levels.addEventListener('click', (e) => {
    if (e.target === levels) setLevels(false)
  })

  let helpShown = false
  let completeShown = false
  let clearShown = false
  let panelAction: (() => void) | null = null
  let secondaryAction: (() => void) | null = null
  let tertiaryAction: (() => void) | null = null

  function setHelp(open: boolean): void {
    helpShown = open
    help.hidden = !open
    helpBtn.setAttribute('aria-expanded', String(open))
    if (open) {
      if (levelsShown) setLevels(false)
      if (completeShown) setComplete(false)
      holdInDialog(overlay, help)
      game.deselect()
      helpClose.focus()
    } else {
      holdInDialog(overlay, null)
      letGoAt(helpBtn)
    }
  }

  function setComplete(open: boolean): void {
    completeShown = open
    complete.hidden = !open
    if (open) {
      if (helpShown) setHelp(false)
      if (levelsShown) setLevels(false)
      holdInDialog(overlay, complete)
      game.deselect()
      focusIfAllowed(completeDailyBtn)
    } else {
      holdInDialog(overlay, null)
      ;(document.activeElement as HTMLElement | null)?.blur()
    }
  }

  function wireArrowCycle(
    container: HTMLElement,
    getButtons: () => readonly HTMLButtonElement[],
  ): void {
    container.addEventListener('keydown', (e) => {
      const dir =
        e.key === 'ArrowRight' || e.key === 'ArrowDown'
          ? 1
          : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
            ? -1
            : 0
      if (dir === 0) return
      const btns = getButtons()
      if (btns.length === 0) return
      e.preventDefault()
      e.stopPropagation()
      const idx = btns.indexOf(document.activeElement as HTMLButtonElement)
      const next = idx < 0 ? 0 : (idx + dir + btns.length) % btns.length
      btns[next].focus()
    })
  }

  wireArrowCycle(complete, () => [completeDailyBtn, completeLevelsBtn, completeReplayBtn])
  wireArrowCycle(panel, () =>
    [primaryBtn, secondaryBtn, tertiaryBtn].filter((b) => !b.hidden),
  )

  wireClick(completeDailyBtn, () => {
    setComplete(false)
    game.enterDaily()
  })
  wireClick(completeLevelsBtn, () => {
    setComplete(false)
    setLevels(true)
  })
  wireClick(completeReplayBtn, () => {
    setComplete(false)
    game.restartCampaign()
  })
  complete.addEventListener('click', (e) => {
    if (e.target === complete) setComplete(false)
  })

  wireClick(helpBtn, () => setHelp(!helpShown))
  wireClick(helpClose, () => setHelp(false))
  help.addEventListener('click', (e) => {
    if (e.target === help) setHelp(false)
  })

  wireClick(primaryBtn, () => {
    panelAction?.()
  })
  wireClick(secondaryBtn, () => {
    secondaryAction?.()
  })
  wireClick(tertiaryBtn, () => {
    tertiaryAction?.()
  })

  function refresh(): void {
    const mode = game.mode()
    const levelIndex = game.level()
    const state = game.state()
    const animating = game.isAnimating()
    const solved = game.isSolved()
    const stuck = game.isStuck()
    const save = options.getSave()

    campaignBtn.setAttribute('aria-pressed', String(mode === 'campaign'))
    dailyBtn.setAttribute('aria-pressed', String(mode === 'daily'))

    if (mode === 'daily') {
      levelLabel.textContent = `Daily · ${game.dailyLabel()}`
      diffBadge.hidden = true
      delete diffBadge.dataset.difficulty
      movesLabel.textContent =
        save.daily.streak > 0
          ? `Moves ${state.moves} · Streak ${save.daily.streak}`
          : `Moves ${state.moves}`
    } else {
      const diff = game.levelDifficulty()
      levelLabel.textContent = `Level ${levelIndex + 1}/${LEVELS.length} · ${game.levelName()}`
      diffBadge.hidden = false
      diffBadge.textContent = DIFFICULTY_LABEL[diff]
      diffBadge.dataset.difficulty = diff
      movesLabel.textContent = `Moves ${state.moves}`
    }

    undoBtn.disabled = animating || state.history.length === 0
    restartBtn.disabled = animating

    if (soundBtn) {
      const mutedNow = isMuted()
      soundBtn.textContent = mutedNow ? 'Sound: Off' : 'Sound: On'
      soundBtn.setAttribute('aria-pressed', String(mutedNow))
    }

    const remainingExtra = Math.max(0, MAX_EXTRA_FLASKS - game.extraFlasksUsed())
    const canAddExtra = game.canAddExtraFlask()
    hintBtn.disabled = animating || solved
    addFlaskBtn.textContent = `+ Flask (${remainingExtra})`
    addFlaskBtn.disabled = animating || !canAddExtra

    stuckBanner.hidden = !stuck || animating
    stuckUndoBtn.disabled = animating || state.history.length === 0
    stuckAddFlaskBtn.disabled = animating || !canAddExtra

    const notice = !stuck ? game.hintNotice() : null
    noticeBanner.hidden = !notice || animating || solved
    if (notice) {
      noticeText.textContent = notice
      noticeUndoBtn.disabled = animating || state.history.length === 0
      noticeAddFlaskBtn.disabled = animating || !canAddExtra
    }

    const showClear = solved && !animating
    const clearChanged = showClear !== clearShown
    clearShown = showClear
    assistBar.hidden = showClear
    panel.hidden = !showClear
    if (showClear) {
      const solveNote = game.usedAssist() ? 'Assisted' : 'Clean solve'
      if (mode === 'daily') {
        panelTitle.textContent = 'Daily Complete!'
        panelBody.textContent = `${game.dailyLabel()} sorted in ${state.moves} moves (${solveNote}) · Streak ${save.daily.streak} (Best ${save.daily.bestStreak}).`
        primaryBtn.textContent = 'Back to campaign'
        secondaryBtn.textContent = 'Replay daily'
        tertiaryBtn.hidden = true
        panelAction = () => game.enterCampaign()
        secondaryAction = () => game.restart()
        tertiaryAction = null
      } else {
        const diffLabel = DIFFICULTY_LABEL[game.levelDifficulty()]
        const best = save.bestMoves[String(levelIndex)]
        const bestNote = best ? ` · Best ${best}` : ''
        const lastLevel = levelIndex >= LEVELS.length - 1
        if (lastLevel) {
          panelTitle.textContent = 'All Potions Sorted!'
          panelBody.textContent = `All ${LEVELS.length} campaign levels are cleared — there are no more campaign levels. Final level (${diffLabel}) in ${state.moves} moves (${solveNote})${bestNote}.`
          primaryBtn.textContent = 'Play Daily'
          secondaryBtn.textContent = 'Levels'
          tertiaryBtn.textContent = 'Play again'
          tertiaryBtn.hidden = false
          panelAction = () => game.enterDaily()
          secondaryAction = () => setLevels(true)
          tertiaryAction = () => game.restartCampaign()
        } else {
          panelTitle.textContent = 'Level Complete'
          panelBody.textContent = `${game.levelName()} (${diffLabel}) sorted in ${state.moves} moves (${solveNote})${bestNote}.`
          primaryBtn.textContent = 'Next level'
          secondaryBtn.textContent = 'Replay'
          tertiaryBtn.hidden = true
          panelAction = () => game.nextLevel()
          secondaryAction = () => game.restart()
          tertiaryAction = null
        }
      }
      if (clearChanged && !levelsShown && !helpShown) {
        focusIfAllowed(primaryBtn)
      }
    } else {
      panelAction = null
      secondaryAction = null
      tertiaryAction = null
      tertiaryBtn.hidden = true
      if (clearChanged && panel.contains(document.activeElement)) {
        ;(document.activeElement as HTMLElement | null)?.blur()
      }
    }
  }

  game.onChange(refresh)
  refresh()

  return {
    helpOpen: () => helpShown,
    levelsOpen: () => levelsShown,
    completeOpen: () => completeShown,
    openComplete: () => setComplete(true),
    closeComplete: () => {
      if (completeShown) setComplete(false)
    },
    toggleLevels: () => setLevels(!levelsShown),
    closeLevels: () => {
      if (levelsShown) setLevels(false)
    },
    toggleHelp: () => setHelp(!helpShown),
    closeHelp: () => {
      if (helpShown) setHelp(false)
    },
    advancePanel() {
      if (!game.isSolved() || game.isAnimating() || !panelAction) return false
      panelAction()
      return true
    },
    refresh,
  }
}
