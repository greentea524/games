// The two panels over the game: the story and the options.
//
// They are the page's own and not drawn on the canvas, so that they are read
// out, scroll on a short screen and keep the keyboard, with no work of theirs.
// Only the story's pictures are drawn.
import { STEPS, type Options } from './options'
import { STILL, drawStill } from './stills'
import type { Page } from './story'
import { holdInDialog, letGoAt } from '../shared/pageControls'

export interface MenuOptions {
  overlay: HTMLElement
  /** The game's picture, which takes the keyboard while nothing is open. */
  canvas: HTMLCanvasElement
  options: Options
  /** The device asks for less motion, so there is no shake to turn off. */
  calm(): boolean
  onOptions(options: Options, changed: keyof Options): void
  /** The other floor's name, where the title had no room for the sign to it. */
  floor(): string | null
  onFloor(): void
  /** The story's pages for this player, and which to open at. */
  pages(): { pages: Page[]; at: number }
  say(words: string): void
  /** Told as the last panel closes. */
  onClosed(): void
}
export type Menus = ReturnType<typeof createMenus>

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag)
  made.className = className
  made.textContent = text
  return made
}
function button(className: string, text: string, press: () => void): HTMLButtonElement {
  const made = el('button', className, text)
  made.type = 'button'
  made.addEventListener('click', press)
  return made
}

export function createMenus({ overlay, canvas, options, calm, onOptions, floor, onFloor, pages, say, onClosed }: MenuOptions) {
  let open: HTMLElement | null = null
  let opener: HTMLElement | null = null

  function panel(kind: string, label: string) {
    const back = el('div', `ding-panel ding-panel--${kind}`)
    back.hidden = true
    back.dataset.interactive = ''
    const card = el('div', 'ding-card')
    card.setAttribute('role', 'dialog')
    card.setAttribute('aria-modal', 'true')
    card.setAttribute('aria-label', label)
    // The card takes the focus as it opens, and not a button on it: the key
    // that opened the panel may still be down, and would press that.
    card.tabIndex = -1
    back.append(card)
    overlay.append(back)
    // On the click and not the press, or the tap goes on to what is behind (#200).
    back.addEventListener('click', (e) => e.target === back && close())
    return { back, card }
  }
  function show(next: { back: HTMLElement; card: HTMLElement }, from: HTMLElement | null) {
    if (open) open.hidden = true
    else opener = from
    open = next.back
    open.hidden = false
    open.scrollTop = 0
    holdInDialog(overlay, open)
    canvas.inert = true
    next.card.focus({ preventScroll: true })
  }
  function close() {
    if (!open) return
    open.hidden = true
    open = null
    holdInDialog(overlay, null)
    canvas.inert = false
    if (opener) letGoAt(opener)
    onClosed()
  }

  // ---- the story ----

  const story = panel('story', 'Story')
  const tabs = el('div', 'ding-tabs')
  tabs.setAttribute('role', 'group')
  tabs.setAttribute('aria-label', 'Pages')
  const still = el('canvas', 'ding-still')
  still.setAttribute('role', 'img')
  still.setAttribute('aria-label', "A picture of this page's room")
  const words = el('div', 'ding-pages')
  const nextButton = button('ding-button ding-button--red', 'Next', () => turn(1))
  const foot = el('div', 'ding-foot')
  // To the first page of the other floor. Next goes there too, in the end.
  const floorButton = button('ding-button ding-button--floor', '', () => {
    const to = told[at].floor ? 0 : 1
    turn(told.findIndex((page) => page.floor === to) - at)
  })
  foot.append(button('ding-button', 'Close', close), floorButton, nextButton)
  const side = el('div', 'ding-side')
  side.append(tabs, words, foot)
  story.card.append(still, side)

  let told: Page[] = []
  let at = 0
  function turnTo(i: number) {
    if (i < 0 || i >= told.length) return
    at = i
    const page = told[i]
    for (const [k, tab] of ([...tabs.children] as HTMLElement[]).entries()) {
      tab.setAttribute('aria-current', k === i ? 'page' : 'false')
      tab.hidden = told[k].floor !== page.floor
    }
    floorButton.textContent = page.floor ? 'Upstairs' : 'Downstairs'
    for (const [k, text] of [...words.children].entries()) text.classList.toggle('is-on', k === i)
    // Kept in its place, so that Close does not move from under a finger.
    nextButton.style.visibility = i === told.length - 1 ? 'hidden' : ''
    story.back.scrollTop = 0
    still.setAttribute('aria-label', page.locked ? `${page.title}, not open yet` : `A picture of ${page.title.toLowerCase()}`)
    const ratio = Math.min(2, window.devicePixelRatio || 1)
    still.width = Math.round(STILL.w * ratio)
    still.height = Math.round(STILL.h * ratio)
    const c = still.getContext('2d')
    if (!c) return
    c.scale(ratio, ratio)
    drawStill(c, page)
  }
  const turn = (by: number) => {
    const was = at
    turnTo(at + by)
    if (at !== was) say([told[at].title.toLowerCase(), told[at].locked ?? told[at].text].join('. '))
  }
  function openStory(from: HTMLElement | null) {
    const now = pages()
    told = now.pages
    tabs.replaceChildren(
      ...told.map((page, i) => {
        const tab = button('ding-tab', page.tab, () => turn(i - at))
        tab.setAttribute('aria-label', page.stage ? `Stage ${page.tab}` : page.tab)
        tab.classList.toggle('is-locked', page.locked !== null)
        return tab
      }),
    )
    // All of them at once, one on another: the card is as tall as the longest,
    // and nothing on it moves as a page is turned.
    words.replaceChildren(
      ...told.map((page) => {
        const text = el('div', 'ding-page')
        text.append(el('h2', 'ding-said', page.title.toLowerCase()), el('p', 'ding-text', page.locked ?? page.text))
        if (page.tip && !page.locked) text.append(el('p', 'ding-tip', page.tip))
        return text
      }),
    )
    show(story, from)
    turnTo(now.at)
  }

  // ---- the options ----

  const choices = panel('options', 'Options')
  const rows: (() => void)[] = []
  const change = <K extends keyof Options>(key: K, to: Options[K]) => {
    options[key] = to
    for (const update of rows) update()
    onOptions(options, key)
  }
  function row(name: string): HTMLElement {
    const made = el('div', 'ding-row')
    made.append(el('span', 'ding-name', name))
    choices.card.append(made)
    return made
  }
  function volume(key: 'music' | 'sounds', name: string) {
    const made = row(name)
    const by = (step: number) => change(key, Math.max(0, Math.min(STEPS, options[key] + step)))
    const less = button('ding-step', '−', () => by(-1))
    less.setAttribute('aria-label', `${name} quieter`)
    const more = button('ding-step', '+', () => by(1))
    more.setAttribute('aria-label', `${name} louder`)
    const meter = el('div', 'ding-meter')
    meter.setAttribute('role', 'meter')
    meter.setAttribute('aria-label', name)
    meter.setAttribute('aria-valuemin', '0')
    meter.setAttribute('aria-valuemax', String(STEPS))
    meter.append(...Array.from({ length: STEPS }, () => el('i', '')))
    made.append(less, meter, more)
    rows.push(() => {
      const now = options[key]
      meter.setAttribute('aria-valuenow', String(now))
      meter.setAttribute('aria-valuetext', now ? `${now} of ${STEPS}` : 'Off')
      for (const [i, pip] of [...meter.children].entries()) pip.className = i < now ? 'is-on' : ''
      // Not `disabled`, which would drop the focus of whoever has just pressed it.
      less.setAttribute('aria-disabled', String(now === 0))
      more.setAttribute('aria-disabled', String(now === STEPS))
    })
  }
  function toggle(key: 'film' | 'shake', name: string): HTMLElement {
    const made = row(name)
    const press = button('ding-switch', '', () => change(key, !options[key]))
    press.setAttribute('role', 'switch')
    press.setAttribute('aria-label', name)
    made.append(press)
    rows.push(() => {
      press.setAttribute('aria-checked', String(options[key]))
      press.textContent = options[key] ? 'On' : 'Off'
    })
    return made
  }
  choices.card.append(el('h2', 'ding-heading', 'Options'))
  volume('music', 'Music')
  volume('sounds', 'Sounds')
  toggle('film', 'Old film look')
  const shakeRow = toggle('shake', 'Screen shake')
  const stairs = button('ding-button ding-button--wide', '', () => {
    close()
    onFloor()
  })
  choices.card.append(stairs)
  const under = el('div', 'ding-foot')
  under.append(button('ding-button', 'Read the story', () => openStory(null)), button('ding-button ding-button--red', 'Done', close))
  choices.card.append(under)
  for (const update of rows) update()

  return {
    openStory,
    openOptions(from: HTMLElement | null) {
      shakeRow.hidden = calm()
      const other = floor()
      stairs.hidden = other === null
      stairs.textContent = `Go ${other}`
      show(choices, from)
    },
    close,
    isOpen: () => open !== null,
    /** Turns the story's page, if that is what is open. */
    turn(by: number) {
      if (open === story.back) turn(by)
    },
  }
}
