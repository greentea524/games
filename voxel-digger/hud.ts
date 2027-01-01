// Deep Signal's HUD (#115, #118, #204, #205, #215), as DOM over the canvas.
//
// Along the top: the digs made, a chip for each cache that lights when it is
// found, and the score so far. Every round buries
// one of each kind, so the chips say which is still down there, and that is
// worth knowing: the gem is always near the middle, and a reading measures
// only to the caches not yet found.
//
// At the end of a round a card lists each cache found or missed, the digs a
// clear took and its bonus for those under par, the score and the best. The
// caches missed glow in the plot where they were, so the card must not cover
// any of it: it stands at the foot of an upright screen and at the right of a
// wide one, and the game frames the plot in the space it leaves.
//
// Under the way back, How to play (#205): the readings, the rock, the digs
// and the score, by touch and by keyboard. H opens it too.
//
// The yard is played from behind the digger or through its eyes, and a button
// says which it would change to. Through its eyes a small dot marks the middle
// of the picture, which is where a dig is aimed.
//
// In the yard (#213, #215), on a touch screen, a Jump and a Dig button at the
// right thumb, and with a mouse, a line saying a click looks round. In the
// survey, Give up: a round has no limit on its digs, so this is the way out of
// one a player is stuck in.
//
// The round is recorded here, once, as it ends; the save is `save.ts`.
// The reading markers are drawn by `game.ts`, which knows where each hole is.
import type { VoxelGame } from './game'
import { CACHE_SPECS, PAR, READING_RANGE, SCOOP_BONUS, type CacheKind } from './hunt'
import { CACHE, READING, bandOf, css, readingLabel } from './palette'
import { loadDiggerSave, recordRound, type Recorded } from './save'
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

/**
 * How to play, as headed sections (#205). The numbers are the rules' own, so
 * a retuned par or cache value cannot leave this saying the old one.
 */
export const HOW_TO_PLAY: { heading: string; lines: string[] }[] = [
  {
    heading: 'The hunt',
    lines: [
      `Three caches are buried in the plot: ${CACHE_SPECS.map((s) => `a ${s.name.toLowerCase()} worth ${s.value}`)
        .join(', ')
        .replace(/, (?=[^,]*$)/, ' and ')}. The gem is always near the middle. Dig as much as you like: the round ends when all three are found.`,
    ],
  },
  {
    heading: 'Digging',
    lines: [
      'A dig takes out the one cube your spade reaches: the spot marked dark, under your feet or just ahead. Dig the floor of a hole to go deeper. A cache is found once any of it shows.',
    ],
  },
  {
    heading: 'The readings',
    lines: [
      `Each dig reads how many cubes the spot is from the nearest cache not yet found, and its hole takes the colour: red 1–2, orange 3–4, blue 5–6, and plain for nothing within ${READING_RANGE}. The number shows for a moment and stays at the top; V shows the latest on stakes. Line readings up to pin a cache down.`,
    ],
  },
  {
    heading: 'The rock and the score',
    lines: [
      'Soil digs freely. Grey granite stones crack on one dig and come out on the next. Dark bedrock cannot be dug.',
      `Each cache scores its value. Find all three in under ${PAR} digs and each one under adds ${SCOOP_BONUS}. Stuck? Give up, in the survey, shows what is left.`,
    ],
  },
  {
    heading: 'Controls',
    lines: [
      'Touch: left thumb walks, right thumb turns, tap or Dig digs. Mouse: click to look round, click to dig, Esc lets go. Keys: WASD walks, arrows turn, Space jumps, F digs.',
      'C plays it in first person, or from behind again. V shows the plot cut open, to read it: drag, pinch or scroll to turn and zoom.',
    ],
  },
]

export interface Hud {
  /** Whether How to play is open over the plot: nothing is played behind it. */
  helpOpen(): boolean
  refresh(): void
}

/** What the HUD's buttons ask of the controls. */
export interface HudActions {
  /** To the survey, or back to the yard (#215). */
  toggleView(): void
  /** Between the digger's own eyes and the camera behind it, in the yard. */
  toggleEyes(): void
  /** The Jump button pressed or let go of, in the yard (#213). */
  jump(down: boolean): void
  /** The Dig button, at the marked face (#215). */
  dig(): void
  /** Whether the mouse is locked to look round (#213). */
  locked(): boolean
  /** True when pointer lock was refused (e.g. sandboxed portal iframe). */
  lockRefused?(): boolean
  muted(): boolean
  setMuted(muted: boolean): void
}

/** A cache's mark, in its own colours: a pouch is round, a chest is long and a gem is a diamond. */
function icon(kind: CacheKind): HTMLElement {
  const mark = el('i', `vd-icon vd-icon-${kind}`)
  mark.style.setProperty('--body', css(CACHE[kind].body))
  mark.style.setProperty('--trim', css(CACHE[kind].trim))
  mark.setAttribute('aria-hidden', 'true')
  return mark
}

/** A label over a number, as the end card shows its score and best. */
function stat(label: string): { box: HTMLElement; value: HTMLElement; tag: HTMLElement } {
  const box = el('div', 'vd-stat')
  const value = el('b', 'vd-stat-value')
  const tag = el('span', 'vd-stat-tag')
  box.append(el('span', 'vd-stat-label', label), value, tag)
  return { box, value, tag }
}

/** The first round's hint. C goes to the view the player is not in, and the hint says which. */
const hintText = (eyes: boolean): string =>
  `Dig the dark spot: each dig reads how far the nearest treasure is. WASD walks, the arrow keys turn, F digs. ${
    eyes ? 'C to look from behind' : 'C for first person'
  }, V to switch view, H for how to play.`

export function createHud(game: VoxelGame, actions: HudActions): Hud {
  const overlay = game.stage.overlay

  if (
    (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) &&
    (typeof __STANDALONE__ === 'undefined' || !__STANDALONE__)
  ) {
    const back = el('a', 'stage3d-back', '← Games')
    back.href = `${import.meta.env.BASE_URL}`
    overlay.append(back)
  }

  // ----------------------------------------------------------- how to play

  const helpBtn = el('button', 'vd-help-btn', 'How to play')
  helpBtn.type = 'button'
  helpBtn.title = 'How to play (H)'
  helpBtn.setAttribute('aria-expanded', 'false')
  // The buttons down the side, in a column, so one that is not offered leaves
  // no gap where it was.
  const side = el('div', 'vd-side')
  side.append(helpBtn)
  overlay.append(side)

  const help = el('div', 'vd-help')
  help.dataset.interactive = ''
  help.setAttribute('role', 'dialog')
  help.setAttribute('aria-modal', 'true')
  help.setAttribute('aria-labelledby', 'vd-help-title')
  const helpCard = el('div', 'vd-help-card')
  const helpTitle = el('h2', 'vd-help-title', 'How to play')
  helpTitle.id = 'vd-help-title'
  helpCard.append(helpTitle)
  for (const section of HOW_TO_PLAY) {
    helpCard.append(el('h3', 'vd-help-heading', section.heading))
    for (const line of section.lines) helpCard.append(el('p', 'vd-help-line', line))
  }
  const helpClose = el('button', 'vd-btn vd-btn-primary vd-help-close', 'Got it')
  helpClose.type = 'button'
  helpCard.append(helpClose)
  help.append(helpCard)
  help.hidden = true
  overlay.append(help)

  let helpShown = false
  function setHelp(open: boolean) {
    helpShown = open
    help.hidden = !open
    // A panel lets the pointer go, or its button cannot be clicked (#185).
    if (open && document.pointerLockElement) {
      try {
        document.exitPointerLock()
      } catch {
        // Nothing to let go of.
      }
    }
    helpBtn.setAttribute('aria-expanded', String(open))
    holdInDialog(overlay, open ? help : null)
    if (open) {
      helpClose.focus()
    } else {
      // Focus is let go, not handed back to the button: Space jumps, and on
      // a focused button it would press it and open this again (Minigolf).
      letGoAt(helpBtn)
    }
  }
  helpBtn.onclick = () => setHelp(!helpShown)
  helpClose.onclick = () => setHelp(false)
  // The dimmed screen round the card closes it too, on the click and not the
  // press: closed on the press, the rest of the tap lands on whatever was
  // behind (Potion Sort, #200).
  help.addEventListener('click', (e) => {
    if (e.target === help) setHelp(false)
  })
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyH' && !e.repeat) {
      setHelp(!helpShown)
      e.preventDefault()
    } else if (e.code === 'Escape' && helpShown) {
      setHelp(false)
      e.preventDefault()
    }
  })

  // ------------------------------------------------------------- the view
  //
  // Under How to play (#208): the view this button goes to. Let go of after
  // a pointer's click, or Space, which jumps, would press it again (Anomaly
  // Room, #185); a click the keyboard made keeps focus, for Tab users.

  const viewBtn = el('button', 'vd-view-btn')
  viewBtn.type = 'button'
  side.append(viewBtn)
  viewBtn.onclick = (e) => {
    actions.toggleView()
    if (e.detail > 0) viewBtn.blur()
  }
  function drawView() {
    const inYard = game.mode() === 'yard'
    viewBtn.textContent = inYard ? 'Survey' : 'Yard'
    viewBtn.title = inYard ? 'See the plot from outside (V)' : 'Back to the digger (V)'
    viewBtn.setAttribute('aria-pressed', String(!inYard))
    viewBtn.hidden = game.phase() !== 'hunting'
  }

  const eyesBtn = el('button', 'vd-eyes-btn')
  eyesBtn.type = 'button'
  side.append(eyesBtn)
  eyesBtn.onclick = (e) => {
    actions.toggleEyes()
    if (e.detail > 0) eyesBtn.blur()
  }
  // The middle of the picture, in first person. Under the readings, which are
  // in the overlay already: the next one is made just above it (#205).
  const dot = el('div', 'vd-dot')
  dot.setAttribute('aria-hidden', 'true')
  overlay.prepend(dot)
  function drawEyes() {
    const playing = game.mode() === 'yard' && game.phase() === 'hunting'
    const eyes = game.eyes()
    eyesBtn.textContent = eyes ? 'From behind' : 'First person'
    eyesBtn.title = eyes ? 'Play from behind the digger (C)' : 'Play through the digger’s eyes (C)'
    eyesBtn.setAttribute('aria-pressed', String(eyes))
    eyesBtn.hidden = !playing
    dot.hidden = !(playing && eyes)
    hint.textContent = hintText(eyes)
  }

  const soundBtn = el('button', 'vd-sound-btn')
  soundBtn.type = 'button'
  soundBtn.title = 'Toggle sound (M)'
  soundBtn.onclick = (e) => {
    actions.setMuted(!actions.muted())
    drawSound()
    if (e.detail > 0) soundBtn.blur()
  }
  side.append(soundBtn)
  function drawSound() {
    soundBtn.textContent = actions.muted() ? '♪ off' : '♪ on'
    soundBtn.setAttribute('aria-pressed', String(actions.muted()))
  }

  // ------------------------------------------------------------ the status

  const status = el('div', 'vd-status')
  const digLabel = el('span', 'vd-digs')
  digLabel.title = `Find all 3 in under ${PAR} digs for a bonus`
  const digCount = el('b', '')
  const digWord = el('span', '')
  digLabel.append(digCount, digWord)
  const scoreLabel = el('span', 'vd-score')
  const chips = el('span', 'vd-chips')
  chips.setAttribute('role', 'group')
  // The latest reading (#215). In the yard its number stands over its hole
  // for a moment only, and the hole's colour says its band, so the number is
  // kept here until the next.
  const lastLabel = el('span', 'vd-last')
  const lastValue = el('b', '')
  const lastBand = el('span', 'vd-last-band')
  lastLabel.append('Reading', lastValue, lastBand)
  lastLabel.hidden = true
  status.append(digLabel, lastLabel, chips, scoreLabel)
  overlay.append(status)

  // Brief celebratory toast when a buried cache is uncovered mid-round.
  const toast = el('p', 'vd-toast')
  toast.setAttribute('role', 'status')
  toast.setAttribute('aria-live', 'polite')
  toast.hidden = true
  overlay.append(toast)
  let toastTimer: number | null = null
  let prevFound: boolean[] = []
  function clearToast() {
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer)
      toastTimer = null
    }
    toast.hidden = true
  }
  function showToast(message: string) {
    clearToast()
    toast.textContent = message
    toast.hidden = false
    toastTimer = window.setTimeout(() => {
      toast.hidden = true
      toastTimer = null
    }, 2400)
  }

  // The kinds are the same every round, but read from the game rather than
  // assumed, so a round dealt otherwise shows what it holds.
  let chipKinds = ''
  let chipEls: HTMLElement[] = []
  function buildChips() {
    const caches = game.caches()
    const kinds = caches.map((c) => c.kind).join()
    if (kinds === chipKinds) return
    chipKinds = kinds
    chipEls = caches.map(({ kind, name, value }) => {
      const chip = el('span', 'vd-chip')
      chip.dataset.kind = kind
      chip.title = `${name}, worth ${value}`
      chip.append(icon(kind), el('span', 'vd-chip-value', String(value)))
      return chip
    })
    chips.replaceChildren(...chipEls)
  }

  // ----------------------------------------------------- the digger's hands
  //
  // On a touch screen in the yard (#213, #215): the stick's rest at the left
  // thumb, and Jump and Dig at the right thumb, which also turns. Jump is held, as Space is, so it acts on the
  // press; Dig acts on the click, so two quick taps dig twice (the zoom guard
  // sends the click it cancels), the second once the spade is back. A screen
  // whose main pointer is fine gets neither: a laptop with a touch screen
  // walks on WASD.

  const coarse = window.matchMedia('(pointer: coarse)').matches
  const hands = el('div', 'vd-hands')
  const jumpBtn = el('button', 'vd-hand vd-hand-jump', 'Jump')
  jumpBtn.type = 'button'
  const digBtn = el('button', 'vd-hand vd-hand-dig', 'Dig')
  digBtn.type = 'button'
  // The stick at rest, at the left thumb, as Anomaly Room's stands, so a
  // player can see there is one. It takes no touches: a thumb anywhere on the
  // left half takes the stick (main.ts), which is drawn under it while held,
  // and this one stands empty until it comes back.
  const stickRest = el('div', 'vd-stick-rest')
  stickRest.setAttribute('aria-hidden', 'true')
  stickRest.append(el('div', 'vd-stick-knob'))
  hands.append(stickRest, jumpBtn, digBtn)

  jumpBtn.addEventListener('pointerdown', (e) => {
    actions.jump(true)
    try {
      jumpBtn.setPointerCapture(e.pointerId)
    } catch {
      // Safari has thrown here for pointers that ended in the same frame.
    }
    e.preventDefault()
  })
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    jumpBtn.addEventListener(type, () => actions.jump(false))
  }
  digBtn.addEventListener('click', (e) => {
    actions.dig()
    if (e.detail > 0) digBtn.blur()
  })

  // -------------------------------------------------------------- the hint

  const foot = el('div', 'vd-foot')
  const hint = el(
    'p',
    'vd-hint',
    hintText(game.eyes()),
  )
  // With a mouse in the yard: a click looks round, and Esc lets go (#213).
  const lookHint = el('p', 'vd-look-hint', 'Click to look round with the mouse · Esc lets go')
  // The hands stand in the foot's column, above the hint, so a hint that wraps
  // to three lines on a phone pushes them up rather than running under them.

  // The way out of a round with caches still buried: there is no running out
  // of digs. In the survey, where nothing else is pressed, and asked twice,
  // because it cannot be taken back.
  const giveUpBtn = el('button', 'vd-btn vd-give-up')
  giveUpBtn.type = 'button'
  let asked = false
  function drawGiveUp() {
    const offered = game.mode() === 'survey' && game.phase() === 'hunting' && game.digs() > 0
    if (!offered) asked = false
    giveUpBtn.hidden = !offered
    giveUpBtn.textContent = asked ? 'End the round?' : 'Give up'
    giveUpBtn.title = 'End the round, and see where the rest was'
  }
  giveUpBtn.onclick = (e) => {
    if (asked) game.giveUp()
    else {
      asked = true
      drawGiveUp()
    }
    if (e.detail > 0) giveUpBtn.blur()
  }
  foot.append(hands, giveUpBtn, hint, lookHint)
  overlay.append(foot)
  const fine = window.matchMedia('(pointer: fine)').matches
  function drawHands() {
    const inYard = game.mode() === 'yard' && game.phase() === 'hunting'
    hands.hidden = !(inYard && coarse)
    lookHint.textContent = actions.lockRefused?.()
      ? 'Drag to look round · Click to dig'
      : 'Click to look round with the mouse · Esc lets go'
    lookHint.hidden = !(inYard && fine && !actions.locked())
  }
  document.addEventListener('pointerlockchange', drawHands)

  // ------------------------------------------------------ the end of a round

  const panel = el('div', 'vd-panel')
  const panelTitle = el('h2', 'vd-panel-title')
  const panelList = el('ul', 'vd-panel-list')
  const panelNote = el('p', 'vd-panel-note', 'The caches missed glow where they were.')
  const stats = el('div', 'vd-stats')
  const scoreStat = stat('Score')
  const bestStat = stat('Best')
  stats.append(scoreStat.box, bestStat.box)
  const panelBtn = el('button', 'vd-btn vd-btn-primary', 'Dig another')
  panelBtn.type = 'button'
  panelBtn.onclick = () => game.restart()
  panel.append(panelTitle, panelList, panelNote, stats, panelBtn)
  overlay.append(panel)

  /** Pixels between the card and the plot the game frames beside it. */
  const CARD_GAP = 12

  /**
   * Tells the game what the card covers. Which edge it stands on is the
   * stylesheet's to say, in `--vd-panel-edge`, so the choice is made once.
   */
  function clearForPanel() {
    if (panel.hidden) {
      game.setClearance({ right: 0, bottom: 0 })
      return
    }
    const card = panel.getBoundingClientRect()
    const screen = overlay.getBoundingClientRect()
    const edge = getComputedStyle(panel).getPropertyValue('--vd-panel-edge').trim()
    game.setClearance(
      edge === 'right'
        ? { right: Math.ceil(screen.right - card.left + CARD_GAP), bottom: 0 }
        : { right: 0, bottom: Math.ceil(screen.bottom - card.top + CARD_GAP) },
    )
  }
  window.addEventListener('resize', clearForPanel)

  /** The round just ended, as recorded; null while one is being played. */
  let recorded: Recorded | null = null
  let wasOver = game.phase() === 'over'

  function showEnd() {
    const found = game.found()
    const cleared = found.every(Boolean)
    const { bonus, total } = game.tally()
    panelTitle.textContent = cleared ? 'All three found' : 'Round ended'

    const rows = game.caches().map(({ kind, name, value }, i) => {
      const row = el('li', found[i] ? 'vd-row vd-row-found' : 'vd-row vd-row-missed')
      // The marks are different widths; a slot of one width keeps the names in line.
      const mark = el('span', 'vd-row-mark')
      mark.append(icon(kind))
      row.append(
        mark,
        el('span', 'vd-row-name', name),
        el('span', 'vd-row-value', found[i] ? String(value) : 'missed'),
      )
      return row
    })
    if (cleared) {
      const digs = game.digs()
      const row = el('li', 'vd-row vd-row-bonus')
      row.append(
        el('span', 'vd-row-name', digs < PAR ? `${digs} digs, ${PAR - digs} under ${PAR}` : `${digs} digs`),
        el('span', 'vd-row-value', bonus > 0 ? `+${bonus}` : 'no bonus'),
      )
      rows.push(row)
    }
    panelList.replaceChildren(...rows)
    panelNote.hidden = cleared

    const best = recorded ? recorded.save.best : loadDiggerSave().best
    scoreStat.value.textContent = String(total)
    bestStat.value.textContent = best > 0 ? String(best) : '—'
    bestStat.tag.textContent = recorded?.newBest ? 'New best' : ''
    bestStat.box.classList.toggle('is-new', Boolean(recorded?.newBest))
  }

  function refresh() {
    const over = game.phase() === 'over'
    // Recorded on the change to over and only then: the game says it has
    // changed for other reasons while a round is over.
    if (over && !wasOver) {
      recorded = recordRound(game.tally().total, game.found().every(Boolean))
    } else if (!over) {
      recorded = null
    }
    wasOver = over

    buildChips()
    const digs = game.digs()
    const found = game.found()
    const count = found.filter(Boolean).length
    const { treasure, total } = game.tally()
    digCount.textContent = String(digs)
    digWord.textContent = digs === 1 ? ' dig' : ' digs'
    chipEls.forEach((chip, i) => chip.classList.toggle('is-found', found[i]))
    chips.setAttribute('aria-label', `${count} of ${found.length} found, worth ${treasure}`)
    scoreLabel.textContent = `Score ${total}`
    const latest = game.readings().at(-1)
    lastLabel.hidden = !latest
    if (latest) {
      const band = bandOf(latest.value)
      const bandWords = { hot: 'Hot', warm: 'Warm', cool: 'Cool', none: 'Cold' } as const
      lastValue.textContent = readingLabel(latest.value)
      lastValue.style.background = css(READING[band].fill)
      lastValue.style.color = css(READING[band].ink)
      lastBand.textContent = bandWords[band]
      lastLabel.setAttribute(
        'aria-label',
        latest.value === null ? `Last reading: nothing within ${READING_RANGE}` : `Last reading: ${latest.value} away`,
      )
    }

    if (over || digs === 0) {
      clearToast()
    } else if (prevFound.length === found.length) {
      const caches = game.caches()
      const newlyFound = found.findIndex((isFound, i) => isFound && !prevFound[i])
      if (newlyFound >= 0) {
        const hit = caches[newlyFound]
        const left = found.filter((f) => !f).length
        showToast(
          left > 0
            ? `★ ${hit.name} found! +${hit.value} · ${left} left`
            : `★ ${hit.name} found! +${hit.value}`,
        )
      }
    }
    prevFound = found.slice()
    // Spent, it keeps its room: the Jump and Dig buttons stand on it, and a
    // thumb on Dig must not find it gone a hint's height down after the first.
    hint.classList.toggle('is-spent', digs > 0)

    panel.hidden = !over
    foot.hidden = over
    drawView()
    drawEyes()
    drawSound()
    drawHands()
    drawGiveUp()
    if (over) showEnd()
    clearForPanel()
  }

  game.onChange(refresh)
  refresh()

  return { helpOpen: () => helpShown, refresh }
}
