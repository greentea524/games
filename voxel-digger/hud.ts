// Deep Signal's HUD (#115, #118, #204, #205), as DOM over the canvas.
//
// Along the top: the charges left out of the round's twelve, a chip for each
// cache that lights when it is found, and the score so far. Every round buries
// one of each kind, so the chips say which is still down there, and that is
// worth knowing: the gem is always near the middle, and a reading measures
// only to the caches not yet found.
//
// At the end of a round a card lists each cache found or missed, the bonus
// for charges left when all three were found, the score and the best. The
// caches missed glow on the block where they were, so the card must not cover
// any of it: it stands at the foot of an upright screen and at the right of a
// wide one, and the game frames the block in the space it leaves.
//
// Under the way back, How to play (#205): the readings, the rock, the
// charges and the score, by touch and by keyboard. H opens it too.
//
// The round is recorded here, once, as it ends; the save is `save.ts`.
// The reading markers are drawn by `game.ts`, which knows where each hole is,
// and the keyboard's sight by `main.ts`, which moves it.
import type { VoxelGame } from './game'
import {
  CACHE_SPECS,
  CHARGES,
  CLEAR_BONUS,
  DRILL_DEPTH,
  READING_RANGE,
  type CacheKind,
} from './hunt'
import { CACHE, css } from './palette'
import { loadDiggerSave, recordRound, type Recorded } from './save'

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
 * a retuned charge count or cache value cannot leave this saying the old one.
 */
export const HOW_TO_PLAY: { heading: string; lines: string[] }[] = [
  {
    heading: 'The hunt',
    lines: [
      `Three caches are buried in the block: ${CACHE_SPECS.map((s) => `a ${s.name.toLowerCase()} worth ${s.value}`)
        .join(', ')
        .replace(/, (?=[^,]*$)/, ' and ')}. The gem is always near the middle. You have ${CHARGES} drill charges.`,
    ],
  },
  {
    heading: 'Drilling',
    lines: [
      `A tap spends a charge and drills a 3×3 core ${DRILL_DEPTH} cubes in from the face you tap. Tap the bottom of a hole to go deeper. A cache is found once any of it shows.`,
    ],
  },
  {
    heading: 'The readings',
    lines: [
      `Each drill reads how far the bottom of its hole is from the nearest cache not yet found, in steps from cube to cube: red 1–2, amber 3–4, blue 5–6, and a dash for nothing within ${READING_RANGE}.`,
      'Readings stay in their holes: turn the block to line them up. Once a cache is found, new readings point to the rest.',
    ],
  },
  {
    heading: 'The rock',
    lines: [
      'Brown soil drills freely. Grey granite stops a drill that meets it; drill on the granite to go through. Dark, striped bedrock cannot be drilled, and nothing is sealed behind it.',
    ],
  },
  {
    heading: 'Scoring',
    lines: [`Each cache scores its value. Find all three and every charge left adds ${CLEAR_BONUS}.`],
  },
  {
    heading: 'Controls',
    lines: [
      'Tap or click to drill. Drag to turn the block; pinch or scroll to zoom. In descend, drag to look and the bottom-left stick walks on a phone.',
      'Keys: the arrows turn and + − zoom. WASD moves a sight and Space or Enter drills under it, or deals the next round once one ends. H opens this; Esc closes it.',
    ],
  },
]

export interface Hud {
  /** Whether How to play is open over the block: nothing is played behind it. */
  helpOpen(): boolean
}

/** What the HUD's buttons ask of the controls, which know where the sight is. */
export interface HudActions {
  /** Into descend, or back to the survey (#208). */
  toggleView(): void
  /** Reports touch walking-stick deflection, each axis in −1..1. */
  stickMove(forward: number, strafe: number): void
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

export function createHud(game: VoxelGame, actions: HudActions): Hud {
  const overlay = game.stage.overlay

  const back = el('a', 'stage3d-back', '← Games')
  back.href = `${import.meta.env.BASE_URL}`
  overlay.append(back)

  // ----------------------------------------------------------- how to play

  const helpBtn = el('button', 'vd-help-btn', 'How to play')
  helpBtn.type = 'button'
  helpBtn.title = 'How to play (H)'
  helpBtn.setAttribute('aria-expanded', 'false')
  overlay.append(helpBtn)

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
    helpBtn.setAttribute('aria-expanded', String(open))
    drawStick()
    if (open) {
      helpClose.focus()
    } else {
      // Focus is let go, not handed back to the button: Space drills, and on
      // a focused button it would press it and open this again (Minigolf).
      ;(document.activeElement as HTMLElement | null)?.blur()
    }
  }
  helpBtn.onclick = () => setHelp(!helpShown)
  helpClose.onclick = () => setHelp(false)
  // The dimmed block round the card closes it too, on the click and not the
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
  // a pointer's click, or Space, which drills, would press it again (Anomaly
  // Room, #185); a click the keyboard made keeps focus, for Tab users. Space
  // jumps in descend (#212) and is let alone on a focused button too.

  const viewBtn = el('button', 'vd-view-btn')
  viewBtn.type = 'button'
  overlay.append(viewBtn)
  viewBtn.onclick = (e) => {
    actions.toggleView()
    if (e.detail > 0) viewBtn.blur()
  }
  function drawView() {
    const inside = game.mode() === 'descend'
    viewBtn.textContent = inside ? 'Survey' : 'Descend'
    viewBtn.title = inside ? 'Back to the block from outside (V)' : 'Into the block as the miner (V)'
    viewBtn.setAttribute('aria-pressed', String(inside))
    viewBtn.hidden = game.phase() !== 'hunting'
  }

  // ------------------------------------------------------ walking stick
  //
  // Virtual thumbstick for walking the miner in descend, on coarse-pointer
  // (touch) devices only — the same stick the Anomaly Room uses for walking.
  // The `(pointer: coarse)` gate mirrors `lookBtn`'s fine-pointer gate there,
  // so a desktop laptop with a touchscreen does not show a phone stick over
  // WASD. A drag on the block still turns the view, and a tap still drills.

  const hasTouch = window.matchMedia('(pointer: coarse)').matches
  const stick = el('div', 'vd-stick')
  stick.setAttribute('aria-label', 'Walk')
  const stickKnob = el('div', 'vd-stick-knob')
  stick.append(stickKnob)
  stick.hidden = true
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
    actions.stickMove(0, 0)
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
      actions.stickMove(0, 0)
      return
    }
    const norm = Math.min(1, (dist - STICK_DEAD) / (STICK_RADIUS - STICK_DEAD))
    // Up on screen (-y) walks forward (+forward), right (+x) strafes right (+strafe).
    actions.stickMove(-Math.sin(angle) * norm, Math.cos(angle) * norm)
  }

  stick.addEventListener('pointerdown', (e) => {
    if (stickId !== null) return
    stickId = e.pointerId
    const rect = stick.getBoundingClientRect()
    stickOriginX = rect.left + rect.width / 2
    stickOriginY = rect.top + rect.height / 2
    stick.classList.add('is-active')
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
  window.addEventListener('blur', () => {
    if (stickId !== null) resetStick()
  })

  /** Shown only while the miner can walk and no panel covers the screen. */
  function drawStick() {
    const walking = game.mode() === 'descend' && game.phase() === 'hunting' && !helpShown
    stick.hidden = !hasTouch || !walking
    if (stick.hidden && stickId !== null) resetStick()
  }

  // ------------------------------------------------------------ the status

  const status = el('div', 'vd-status')
  const chargeLabel = el('span', 'vd-charges')
  const chargeCount = el('b', '')
  chargeLabel.append(chargeCount, `/${CHARGES} charges`)
  const scoreLabel = el('span', 'vd-score')
  const chips = el('span', 'vd-chips')
  chips.setAttribute('role', 'group')
  status.append(chargeLabel, chips, scoreLabel)
  overlay.append(status)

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

  // -------------------------------------------------------------- the hint

  const foot = el('div', 'vd-foot')
  const hint = el(
    'p',
    'vd-hint',
    'Tap the block to drill: each drill reads how far the nearest treasure is. Drag or use the arrow keys to turn it; WASD aims and Space drills. H for how to play.',
  )
  foot.append(hint)
  overlay.append(foot)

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

  /** Pixels between the card and the block the game frames beside it. */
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
    panelTitle.textContent = cleared ? 'All three found' : 'Out of charges'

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
    if (bonus > 0) {
      const left = game.charges()
      const row = el('li', 'vd-row vd-row-bonus')
      row.append(
        el('span', 'vd-row-name', left === 1 ? '1 charge left' : `${left} charges left`),
        el('span', 'vd-row-value', `+${bonus}`),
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
    const charges = game.charges()
    const found = game.found()
    const count = found.filter(Boolean).length
    const { treasure, total } = game.tally()
    chargeCount.textContent = String(charges)
    chargeLabel.setAttribute('aria-label', `${charges} of ${CHARGES} charges left`)
    chipEls.forEach((chip, i) => chip.classList.toggle('is-found', found[i]))
    chips.setAttribute('aria-label', `${count} of ${found.length} found, worth ${treasure}`)
    scoreLabel.textContent = `Score ${total}`
    hint.hidden = game.digs() > 0

    panel.hidden = !over
    foot.hidden = over
    drawView()
    drawStick()
    if (over) showEnd()
    clearForPanel()
  }

  game.onChange(refresh)
  refresh()

  return { helpOpen: () => helpShown }
}
