// Minigolf's HUD and scorecard, as DOM (#113, #118), and since #197 the
// course picker.
import { COURSES, type Course } from './holes'
import type { MinigolfGame } from './game'
import { bestOn, loadGolfSave } from './save'
import { TERRAINS } from './terrain'
import { holdInDialog, letGoAt } from '../shared/pageControls'

/**
 * A course's swatch: its turf, and the ground it is known by. The Courses
 * button shows all three, so there being more than one course is visible
 * before it is pressed.
 */
function swatch(course: Course, current = false): HTMLSpanElement {
  const t = TERRAINS[course.id]
  const [r, g, b] = t.turf.light
  const turf = `rgb(${r}, ${g}, ${b})`
  const ground = Object.values(t.grounds)[0]
  const other = ground === undefined ? t.turf.collar : ground
  const dot = el('span', current ? 'mg-swatch mg-swatch-current' : 'mg-swatch')
  dot.style.background = `linear-gradient(135deg, ${turf} 50%, #${other.toString(16).padStart(6, '0')} 50%)`
  dot.setAttribute('aria-hidden', 'true')
  return dot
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

/** Golf's own vocabulary for a score, which is most of the reward. */
function scoreName(strokes: number, par: number): string {
  const diff = strokes - par
  if (strokes === 1) return 'Hole in one'
  if (diff <= -2) return 'Eagle'
  if (diff === -1) return 'Birdie'
  if (diff === 0) return 'Par'
  if (diff === 1) return 'Bogey'
  return `${diff} over`
}

function scoreTone(strokes: number, par: number): 'eagle' | 'birdie' | 'par' | 'bogey' {
  const diff = strokes - par
  if (strokes === 1 || diff <= -2) return 'eagle'
  if (diff === -1) return 'birdie'
  if (diff === 0) return 'par'
  return 'bogey'
}

function formatParDelta(diff: number): string {
  if (diff === 0) return 'E'
  return diff > 0 ? `+${diff}` : `${diff}`
}

/**
 * How to play, as headed sections: what the game asks, how to putt by touch
 * and by keyboard, the rules, and the names a score is given. The one-line
 * hint on the first hole was the only instruction the game had.
 */
export const HOW_TO_PLAY: { heading: string; lines: string[] }[] = [
  {
    heading: 'The aim',
    lines: ['Sink the ball in the cup in as few strokes as you can. Each hole has a par: the strokes a good player takes.'],
  },
  {
    heading: 'Courses',
    lines: [
      `${COURSES.map((c) => `${c.name} (${c.holes.length} holes)`).join(', ')}. The Course button under How to play, or C, picks one.`,
      'Ice glides and snow drags the ball to a stop. Sand is a bunker: it takes a firm putt to get out.',
    ],
  },
  {
    heading: 'By touch or mouse',
    lines: [
      'Press on the course and drag back, away from where the ball should go, like a slingshot.',
      'Pull further for more power; the line from the ball turns red near full. Let go to putt, or let go without pulling to cancel.',
    ],
  },
  {
    heading: 'By keyboard',
    lines: ['← → or A D aim. Hold Space and let go when the power is right. V shows the whole hole; C picks a course; H opens this.'],
  },
  {
    heading: 'Rules',
    lines: ['Putt again once the ball has stopped. Off the course costs a stroke and a return to the tee. Too firm or off the middle and the ball can lip out of the cup.'],
  },
  {
    heading: 'Scoring',
    lines: ['One under par is a birdie, two an eagle; one over is a bogey. Your best round on each course is kept.'],
  },
]

export interface Hud {
  /**
   * Whether a panel over the course is open — how to play, or the courses —
   * so the keyboard does not putt behind it.
   */
  helpOpen(): boolean
  refresh(): void
}

export interface HudHooks {
  muted(): boolean
  setMuted(muted: boolean): void
}

const parOf = (course: Course) => course.holes.reduce((a, h) => a + h.par, 0)

export function createHud(game: MinigolfGame, hooks: HudHooks): Hud {
  const overlay = game.stage.overlay

  if (
    (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) &&
    (typeof __STANDALONE__ === 'undefined' || !__STANDALONE__)
  ) {
    const back = el('a', 'stage3d-back', '← Games')
    back.href = `${import.meta.env.BASE_URL}`
    overlay.append(back)
  }

  const status = el('div', 'mg-status')
  const holeLabel = el('span', 'mg-hole')
  const strokeLabel = el('span', 'mg-strokes')
  const deltaLabel = el('span', 'mg-delta')
  deltaLabel.hidden = true
  const viewBtn = el('button', 'mg-view-btn', 'Overview')
  viewBtn.type = 'button'
  viewBtn.title = 'Toggle course overview (V)'
  viewBtn.onclick = () => game.toggleView()
  status.append(holeLabel, strokeLabel, deltaLabel, viewBtn)
  overlay.append(status)

  // How to play: a button under the way back, and a panel over the course.
  // The panel takes pointer events, so a drag on it is not a putt beneath.
  const helpBtn = el('button', 'mg-help-btn', 'How to play')
  helpBtn.type = 'button'
  helpBtn.title = 'How to play (H)'
  overlay.append(helpBtn)

  // It names the course being played and shows a swatch for each, with a
  // caret: a plain "Courses" read as one more page of help, not as a choice.
  const coursesBtn = el('button', 'mg-courses-btn')
  coursesBtn.type = 'button'
  coursesBtn.title = 'Choose a course (C)'
  coursesBtn.setAttribute('aria-haspopup', 'dialog')
  const coursesName = el('span', 'mg-courses-name')
  const coursesDots = el('span', 'mg-swatches')
  coursesBtn.append(el('span', 'mg-courses-kicker', 'Course'), coursesName, coursesDots, el('span', 'mg-caret', '▾'))
  overlay.append(coursesBtn)

  const soundBtn = el('button', 'mg-sound-btn')
  soundBtn.type = 'button'
  soundBtn.title = 'Toggle sound (M)'
  soundBtn.onclick = (e) => {
    hooks.setMuted(!hooks.muted())
    refresh()
    if (e.detail > 0) soundBtn.blur()
  }
  overlay.append(soundBtn)

  const help = el('div', 'mg-help')
  help.dataset.interactive = ''
  help.setAttribute('role', 'dialog')
  help.setAttribute('aria-modal', 'true')
  help.setAttribute('aria-labelledby', 'mg-help-title')
  const helpCard = el('div', 'mg-help-card')
  const helpTitle = el('h2', 'mg-help-title', 'How to play')
  helpTitle.id = 'mg-help-title'
  helpCard.append(helpTitle)
  for (const section of HOW_TO_PLAY) {
    helpCard.append(el('h3', 'mg-help-heading', section.heading))
    for (const line of section.lines) helpCard.append(el('p', 'mg-help-line', line))
  }
  const helpClose = el('button', 'mg-btn mg-btn-primary mg-help-close', 'Got it')
  helpClose.type = 'button'
  helpCard.append(helpClose)
  help.append(helpCard)
  help.hidden = true

  // The courses: a card like how to play's, with a button for each course
  // saying what it is and the best round on it.
  const picker = el('div', 'mg-picker')
  picker.dataset.interactive = ''
  picker.setAttribute('role', 'dialog')
  picker.setAttribute('aria-modal', 'true')
  picker.setAttribute('aria-labelledby', 'mg-picker-title')
  const pickerCard = el('div', 'mg-picker-card')
  const pickerTitle = el('h2', 'mg-help-title', 'Choose a course')
  pickerTitle.id = 'mg-picker-title'
  const pickerList = el('div', 'mg-picker-list')
  const pickerClose = el('button', 'mg-btn mg-picker-close', 'Close')
  pickerClose.type = 'button'
  pickerCard.append(pickerTitle, pickerList, pickerClose)
  picker.append(pickerCard)
  picker.hidden = true

  let pickerShown = false
  const setPicker = (open: boolean) => {
    if (open && helpShown) setHelp(false)
    pickerShown = open
    picker.hidden = !open
    coursesBtn.setAttribute('aria-expanded', String(open))
    holdInDialog(overlay, open ? picker : null)
    if (open) {
      game.cancelAim()
      const save = loadGolfSave()
      pickerList.replaceChildren(
        ...COURSES.map((c) => {
          const b = el('button', 'mg-course')
          b.type = 'button'
          b.dataset.course = c.id
          const best = bestOn(save, c)
          const playing = c.id === game.course().id
          b.setAttribute('aria-current', String(playing))
          const name = el('span', 'mg-course-name')
          name.append(swatch(c), c.name)
          b.append(
            name,
            el('span', 'mg-course-meta', `${c.holes.length} holes · par ${parOf(c)}${best ? ` · best ${best}` : ''}`),
          )
          if (c.intro) b.append(el('span', 'mg-course-intro', c.intro))
          b.onclick = () => {
            setPicker(false)
            game.selectCourse(c.id)
          }
          return b
        }),
      )
      ;(pickerList.querySelector<HTMLButtonElement>('[aria-current="true"]') ?? pickerClose).focus()
    } else {
      letGoAt(coursesBtn)
    }
  }
  coursesBtn.onclick = () => setPicker(!pickerShown)
  pickerClose.onclick = () => setPicker(false)
  // On the backdrop's click, not its pointerdown: closed on pointerdown, the
  // tap's click lands on whatever is behind (#200).
  picker.addEventListener('click', (e) => {
    if (e.target === picker) setPicker(false)
  })

  let helpShown = false
  const setHelp = (open: boolean) => {
    if (open && pickerShown) setPicker(false)
    helpShown = open
    help.hidden = !open
    helpBtn.setAttribute('aria-expanded', String(open))
    holdInDialog(overlay, open ? help : null)
    if (open) {
      game.cancelAim()
      helpClose.focus()
    } else {
      // Focus is let go, not handed back to the button: Space is the putt,
      // and on a focused button it would press it and open this again.
      letGoAt(helpBtn)
    }
  }
  helpBtn.onclick = () => setHelp(!helpShown)
  helpClose.onclick = () => setHelp(false)
  // A click on the dimmed course round the card closes it too (click, not
  // pointerdown, so the tap's click cannot land on the canvas behind it, #200).
  help.addEventListener('click', (e) => {
    if (e.target === help) setHelp(false)
  })
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyH') {
      setHelp(!helpShown)
      e.preventDefault()
    } else if (e.code === 'KeyC') {
      setPicker(!pickerShown)
      e.preventDefault()
    } else if (e.code === 'Escape' && (helpShown || pickerShown)) {
      if (helpShown) setHelp(false)
      if (pickerShown) setPicker(false)
      e.preventDefault()
    }
  })

  const HINT =
    'Drag back from the ball to putt — or use the arrow keys and hold Space. H for how to play.'
  const hint = el('p', 'mg-hint', HINT)
  overlay.append(hint)

  // Shown while the ball is still moving, because the commonest confusion in a
  // putting game is pulling back and nothing happening. Saying why is cheaper
  // than a player concluding the controls are broken.
  const waiting = el('p', 'mg-waiting', 'Waiting for the ball to stop…')
  overlay.append(waiting)

  const panel = el('div', 'mg-panel')
  const panelTitle = el('h2', 'mg-panel-title')
  const panelBody = el('p', 'mg-panel-body')
  const panelBadge = el('p', 'mg-panel-badge')
  panelBadge.hidden = true
  const cardList = el('ul', 'mg-card')
  const panelBtn = el('button', 'mg-btn mg-btn-primary')
  panelBtn.type = 'button'
  const panelNextCourse = el('button', 'mg-btn mg-btn-next')
  panelNextCourse.type = 'button'
  panelNextCourse.hidden = true
  const panelOther = el('button', 'mg-btn', 'Choose a course')
  panelOther.type = 'button'
  panelOther.onclick = () => setPicker(true)
  const panelButtons = el('div', 'mg-panel-buttons')
  panelButtons.append(panelBtn, panelNextCourse, panelOther)
  panel.append(panelTitle, panelBody, panelBadge, cardList, panelButtons)
  overlay.append(panel)
  // Last, so they lie over the hint, the waiting line and the hole's panel.
  overlay.append(help, picker)

  /** Latched once when a round reaches the scorecard, before `recordRound` overwrites the best. */
  let cardBest: { isNew: boolean; best: number } | null = null

  function refresh() {
    soundBtn.textContent = hooks.muted() ? '♪ off' : '♪ on'
    soundBtn.setAttribute('aria-pressed', String(hooks.muted()))
    const holeNo = game.hole()
    const par = game.par()
    const course = game.course()
    if (coursesName.textContent !== course.name) {
      coursesName.textContent = course.name
      coursesBtn.setAttribute('aria-label', `Course: ${course.name}. Choose a course`)
      coursesDots.replaceChildren(...COURSES.map((c) => swatch(c, c.id === course.id)))
    }
    holeLabel.textContent = `${course.name} ${holeNo + 1}/${course.holes.length} · ${game.holeName()} · Par ${par}`
    const strokes = game.strokes()
    strokeLabel.textContent = strokes === 1 ? '1 stroke' : `${strokes} strokes`

    // Cumulative +/- vs par across holes finished so far in this round.
    const card = game.card()
    let finishedStrokes = 0
    let finishedPar = 0
    for (let i = 0; i < course.holes.length; i++) {
      const s = card[i]
      if (typeof s === 'number' && s > 0) {
        finishedStrokes += s
        finishedPar += course.holes[i].par
      }
    }
    if (finishedPar > 0) {
      const diff = finishedStrokes - finishedPar
      deltaLabel.hidden = false
      deltaLabel.textContent = formatParDelta(diff)
      deltaLabel.className = `mg-delta ${diff < 0 ? 'mg-delta--under' : diff > 0 ? 'mg-delta--over' : 'mg-delta--even'}`
      deltaLabel.title = 'Round score vs par'
    } else {
      deltaLabel.hidden = true
    }

    const isOverview = game.viewMode() === 'overview'
    viewBtn.textContent = isOverview ? 'Ball view' : 'Overview'
    viewBtn.setAttribute('aria-pressed', String(isOverview))
    hint.hidden = holeNo > 0 || strokes > 0
    // On a new course's first tee, say what its ground does (#197).
    const hintText = course.intro ?? HINT
    if (hint.textContent !== hintText) hint.textContent = hintText

    const phase = game.phase()
    // "Rolling" is not the same as "cannot putt": the ball can come to rest
    // and the phase flip to aiming on the same frame, so the prompt follows
    // the gate the stroke actually uses.
    waiting.hidden = phase !== 'rolling' || game.canPutt()

    panel.hidden = phase !== 'holed' && phase !== 'card'
    panel.classList.toggle('mg-panel--holed', phase === 'holed')
    panelTitle.className = 'mg-panel-title'
    panelBadge.hidden = true
    panelNextCourse.hidden = true
    cardList.replaceChildren()
    if (phase !== 'card') cardBest = null

    if (phase === 'holed') {
      const tone = scoreTone(strokes, par)
      panelTitle.textContent = scoreName(strokes, par)
      if (tone === 'eagle') panelTitle.classList.add('mg-title--eagle')
      else if (tone === 'birdie') panelTitle.classList.add('mg-title--birdie')
      panelBody.textContent = `${game.holeName()} in ${strokes} — par ${par}`
      panelBtn.textContent = holeNo >= course.holes.length - 1 ? 'See the card' : 'Next hole'
      panelBtn.onclick = () => game.nextHole()
      panelOther.hidden = true
    } else if (phase === 'card') {
      const total = card.reduce((a, b) => a + (typeof b === 'number' ? b : 0), 0)
      const parTotal = parOf(course)
      if (!cardBest && total > 0) {
        const prev = bestOn(loadGolfSave(), course)
        cardBest = {
          isNew: prev === 0 || total < prev,
          best: prev === 0 ? total : Math.min(prev, total),
        }
      }
      panelTitle.textContent = `${course.name} scorecard`
      const diff = total - parTotal
      panelBody.textContent =
        diff === 0 ? `${total} — level par` : `${total} — ${diff > 0 ? `${diff} over` : `${-diff} under`} par`
      if (cardBest) {
        panelBadge.hidden = false
        panelBadge.textContent = cardBest.isNew ? `★ New best — ${cardBest.best}` : `Course best: ${cardBest.best}`
        panelBadge.className = `mg-panel-badge${cardBest.isNew ? ' mg-panel-badge--new' : ''}`
      }
      course.holes.forEach((h, i) => {
        const s = card[i]
        const row = el('li', 'mg-card-row')
        const scoreEl = el('span', 'mg-card-score', s !== undefined ? String(s) : '—')
        if (typeof s === 'number' && s > 0) {
          scoreEl.classList.add(`mg-score--${scoreTone(s, h.par)}`)
        }
        row.append(
          el('span', 'mg-card-hole', h.name),
          el('span', 'mg-card-par', `par ${h.par}`),
          scoreEl,
        )
        cardList.append(row)
      })
      panelBtn.textContent = 'Play again'
      panelBtn.onclick = () => game.restartCourse()
      const nextIdx = (COURSES.findIndex((c) => c.id === course.id) + 1) % COURSES.length
      const nextCourse = COURSES[nextIdx]
      panelNextCourse.hidden = false
      panelNextCourse.textContent = `Next: ${nextCourse.name} →`
      panelNextCourse.onclick = () => game.selectCourse(nextCourse.id)
      panelOther.hidden = false
    }
  }

  game.onChange(refresh)
  // The waiting prompt depends on the at-rest detector, which changes without
  // any event — so it is polled rather than driven, at a rate that is cheap
  // and still feels immediate.
  window.setInterval(refresh, 100)
  refresh()

  return { helpOpen: () => helpShown || pickerShown, refresh }
}
