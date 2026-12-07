/**
 * Potion Sort's DOM HUD, How to play dialog, deadlock banner, and completion
 * panels (#191).
 */
import type { PotionSortGame } from './game'
import { LEVELS } from './levels'
import { MAX_EXTRA_FLASKS, type Difficulty } from './puzzle'
import type { PotionSortSave } from './save'

const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
}
import { ensureCtx, isMuted } from './sound'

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
      'H highlights a suggested pour, F adds one empty helper flask per level, Z undoes with no limit, R restarts, M mutes sound, and ? opens this guide.',
    ],
  },
]

export interface Hud {
  helpOpen(): boolean
  toggleHelp(): void
  closeHelp(): void
  advancePanel(): boolean
  refresh(): void
}

export interface HudOptions {
  readonly getSave: () => PotionSortSave
  readonly onMuteToggle: () => void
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

  const back = el('a', 'stage3d-back', '← Games')
  back.href = `${import.meta.env.BASE_URL}`
  overlay.append(back)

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

  const status = el('div', 'ps-status')
  const levelLabel = el('span', 'ps-level')
  // Tier and moves travel together, so a phone can put them on a second line.
  const meta = el('span', 'ps-meta')
  const diffBadge = el('span', 'ps-diff')
  const movesLabel = el('span', 'ps-moves')
  meta.append(diffBadge, movesLabel)
  status.append(levelLabel, meta)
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

  const soundBtn = el('button', 'ps-btn ps-btn-sm ps-sound-btn', 'Sound: On')
  soundBtn.type = 'button'
  soundBtn.title = 'Toggle sound (M)'
  wireClick(soundBtn, () => options.onMuteToggle())

  actions.append(undoBtn, restartBtn, soundBtn)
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
  panelActions.append(primaryBtn, secondaryBtn)
  panelCard.append(panelTitle, panelBody, panelActions)
  panel.append(panelCard)
  overlay.append(panel)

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

  let helpShown = false
  let panelAction: (() => void) | null = null

  function setHelp(open: boolean): void {
    helpShown = open
    help.hidden = !open
    helpBtn.setAttribute('aria-expanded', String(open))
    if (open) {
      game.deselect()
      helpClose.focus()
    } else {
      ;(document.activeElement as HTMLElement | null)?.blur()
    }
  }

  wireClick(helpBtn, () => setHelp(!helpShown))
  wireClick(helpClose, () => setHelp(false))
  help.addEventListener('pointerdown', (e) => {
    if (e.target === help) setHelp(false)
  })

  wireClick(primaryBtn, () => {
    panelAction?.()
  })
  wireClick(secondaryBtn, () => {
    game.restart()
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

    const mutedNow = isMuted()
    soundBtn.textContent = mutedNow ? 'Sound: Off' : 'Sound: On'
    soundBtn.setAttribute('aria-pressed', String(mutedNow))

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
    assistBar.hidden = showClear
    panel.hidden = !showClear
    if (showClear) {
      const solveNote = game.usedAssist() ? 'Assisted' : 'Clean solve'
      if (mode === 'daily') {
        panelTitle.textContent = 'Daily Complete!'
        panelBody.textContent = `${game.dailyLabel()} sorted in ${state.moves} moves (${solveNote}) · Streak ${save.daily.streak} (Best ${save.daily.bestStreak}).`
        primaryBtn.textContent = 'Back to campaign'
        secondaryBtn.textContent = 'Replay daily'
        panelAction = () => game.enterCampaign()
      } else {
        const diffLabel = DIFFICULTY_LABEL[game.levelDifficulty()]
        const best = save.bestMoves[String(levelIndex)]
        const bestNote = best ? ` · Best ${best}` : ''
        const lastLevel = levelIndex >= LEVELS.length - 1
        if (lastLevel) {
          panelTitle.textContent = 'All Potions Sorted!'
          panelBody.textContent = `You completed all ${LEVELS.length} levels! Final level (${diffLabel}) in ${state.moves} moves (${solveNote})${bestNote}.`
          primaryBtn.textContent = 'Play again'
          secondaryBtn.textContent = 'Replay level'
          panelAction = () => game.restartCampaign()
        } else {
          panelTitle.textContent = 'Level Complete'
          panelBody.textContent = `${game.levelName()} (${diffLabel}) sorted in ${state.moves} moves (${solveNote})${bestNote}.`
          primaryBtn.textContent = 'Next level'
          secondaryBtn.textContent = 'Replay'
          panelAction = () => game.nextLevel()
        }
      }
    } else {
      panelAction = null
    }
  }

  game.onChange(refresh)
  refresh()

  return {
    helpOpen: () => helpShown,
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
