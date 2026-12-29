// Ding!'s page: the canvas, the film over it, and the player's hands.
//
//   rules.ts     a fight, with no page       stages.ts     what each boss does, as tables
//   bosses.ts    who is on in which stage    trunk.ts, lift.ts and the rest: each boss
//   scene.ts     where everything is         poses.ts      how it is held
//   ink.ts       the line and the limbs      art.ts        the bell, and what flies
//   paint.ts     the brushes                 lobby.ts, rooms.ts, desk.ts, downstairs.ts   the backdrops
//   songs.ts     the tunes                   instruments.ts   what they are played on
//   band.ts      who plays when, and the noises
//   cards.ts     the title and the end card  lettering.ts  the letters
//   picture.ts   puts it on the screen       save.ts       the best of each stage
//   game.ts      the clock, and what each thing in a fight looks and sounds like
//   menus.ts     the two panels            options.ts    what can be turned down or off
//   story.ts     what the story says       stills.ts     and its pictures
//
// It draws on a plain 2D canvas, with no engine and no picture files. It uses
// `shared/stage3d.css` for the page and none of the 3D stage.
import { createBand } from './band'
import { createGame } from './game'
import type { Fight } from './rules'
import { createMenus } from './menus'
import { loadOptions, loudness, saveOptions } from './options'
import { layoutView, type Box } from './scene'
import { isOpen } from './save'
import { A_FLOOR, DEFAULT_LEVEL, FLOORS, LEVELS, STAGES, floorOf } from './stages'
import { openAt, pageOf, storyPages } from './story'
import { exposeForQA, exposeSoundForQA } from '../shared/devtools'
import { prefersReducedMotion } from '../shared/motion'
import { preventZoomGestures } from '../shared/noZoom'
import { leavePressKeysToControls } from '../shared/pageControls'
import { readSetting, writeSetting } from '../shared/storage'
import '../shared/stage3d.css'
import './style.css'

function part<T extends Element>(selector: string): T {
  const found = document.querySelector<T>(selector)
  if (!found) throw new Error(`${selector} is missing from the page`)
  return found
}
const stage = part<HTMLElement>('#stage')
const canvas = part<HTMLCanvasElement>('#game')
const back = part<HTMLAnchorElement>('.stage3d-back')
const buttons = part<HTMLElement>('.ding-buttons')
const muteButton = part<HTMLButtonElement>('#mute')
const pauseButton = part<HTMLButtonElement>('#pause')
const optionsButton = part<HTMLButtonElement>('#options')
const storyButton = part<HTMLButtonElement>('#story')
const floorButton = part<HTMLButtonElement>('#floor')
const pausedButtons = part<HTMLElement>('#paused')
const leaveButton = part<HTMLButtonElement>('#leave')
const pausedOptions = part<HTMLButtonElement>('#paused-options')
const levels = part<HTMLElement>('#level')
const levelButtons = LEVELS.map((level) => ({ level, button: part<HTMLButtonElement>(`#level [data-level=${level}]`) }))
const said = part<HTMLElement>('#said')
const grain = part<HTMLElement>('#grain')

const MUTED_KEY = 'ding_muted'
const options = loadOptions()
const volume = () => ({ music: loudness(options.music), sounds: loudness(options.sounds) })
const band = createBand(readSetting(MUTED_KEY) === '1', volume())
const LEVEL_KEY = 'ding_level'

const box = (el: Element): Box => {
  const r = el.getBoundingClientRect()
  return { x: r.x, y: r.y, w: r.width, h: r.height }
}
const look = () =>
  layoutView(Math.max(1, stage.clientWidth), Math.max(1, stage.clientHeight), window.devicePixelRatio, box(back), box(buttons), box(levels))

const game = createGame({
  canvas,
  band,
  view: look(),
  level: LEVELS.find((level) => level === readSetting(LEVEL_KEY)) ?? DEFAULT_LEVEL,
  onMode: () => showButtons(),
  steady: () => !options.shake,
  calm: prefersReducedMotion,
  say: (words) => (said.textContent = words),
})
// The backdrop is painted again for every size, so only for a new one.
new ResizeObserver(() => {
  const now = look()
  const was = game.view()
  if (now.w === was.w && now.h === was.h && now.dpr === was.dpr) return
  game.resize(now)
  game.draw()
  showButtons()
}).observe(stage)

// ---- frames ----

let before = 0
let frozen = false
requestAnimationFrame(function frame(now) {
  requestAnimationFrame(frame)
  const dt = before ? Math.min((now - before) / 1000, 0.1) : 0
  before = now
  if (frozen) return
  if (!game.paused()) game.advance(dt)
  game.draw()
})

// ---- hands ----

function showButtons() {
  const mode = game.mode()
  // Out of sight but still laid out, because the title is planned round it.
  levels.style.visibility = mode === 'title' ? '' : 'hidden'
  const { story, floor } = game.plan()
  const { s, w } = game.view()
  for (const [button, at] of [[storyButton, story], [floorButton, floor]] as const) {
    button.hidden = mode !== 'title' || !at
    if (!at) continue
    button.style.left = `${Math.round(w / 2 + at.x * s)}px`
    button.style.top = `${Math.round(at.y * s)}px`
  }
  // What is on the sign is where it goes, as on any stairs.
  const { save, i } = game.pick()
  const down = floorOf(i) === 0
  const shut = down && !isOpen(save, STAGES[A_FLOOR].id)
  floorButton.textContent = otherFloor()
  floorButton.classList.toggle('is-up', !down)
  floorButton.classList.toggle('is-locked', shut)
  floorButton.setAttribute('aria-label', `${otherFloor()}${shut ? ', locked' : ''}`)
  // There is nothing to pause but a fight, so the options have its place.
  pauseButton.hidden = mode !== 'play'
  optionsButton.hidden = mode === 'play'
  muteButton.setAttribute('aria-pressed', String(band.muted()))
  pauseButton.setAttribute('aria-pressed', String(game.paused()))
  pauseButton.setAttribute('aria-label', game.paused() ? 'Go on' : 'Pause')
  for (const { level, button } of levelButtons) button.setAttribute('aria-pressed', String(level === game.level()))
  // Under the words that are drawn on the canvas, wherever they have come.
  pausedButtons.hidden = !game.paused()
  pausedButtons.style.top = `${Math.round(stage.clientHeight / 2 + 118 * game.view().s)}px`
}
/** What the sign to the other floor says. */
function otherFloor(): string {
  const name = FLOORS[floorOf(game.pick().i) ? 0 : 1]
  return name[0].toUpperCase() + name.slice(1)
}
function mute() {
  band.mute(!band.muted())
  writeSetting(MUTED_KEY, band.muted() ? '1' : '0')
  showButtons()
}
function pause(on: boolean) {
  game.pause(on)
  showButtons()
}

const menus = createMenus({
  overlay: part<HTMLElement>('.stage3d-overlay'),
  canvas,
  options,
  calm: prefersReducedMotion,
  onOptions(now, changed) {
    saveOptions(now)
    showFilm()
    if (changed !== 'music' && changed !== 'sounds') return
    band.volume(volume())
    // Turned up from a page that is muted, it is wanted.
    if (band.muted() && now[changed]) mute()
    void band.wake().then(() => band.play(changed === 'music' ? 'taste' : 'ring'))
  },
  floor: () => (game.mode() === 'title' && !game.plan().floor ? otherFloor().toLowerCase() : null),
  onFloor: () => changeFloor(),
  pages: () => {
    const { save, i } = game.pick()
    return { pages: storyPages(save), at: game.mode() === 'title' ? openAt(save, i) : pageOf(STAGES.findIndex(({ id }) => id === game.fight().stage.id)) }
  },
  say: (words) => (said.textContent = words),
  // What was woken to be listened to goes back to sleep with the fight.
  onClosed: () => game.paused() && band.rest(),
})
function changeFloor() {
  game.changeFloor()
  showButtons()
}
floorButton.addEventListener('click', changeFloor)
storyButton.addEventListener('click', () => menus.openStory(storyButton))
optionsButton.addEventListener('click', () => menus.openOptions(optionsButton))
pausedOptions.addEventListener('click', () => menus.openOptions(pausedOptions))

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault()
  // Or a button reached with Tab would go on taking the player's Space.
  canvas.focus({ preventScroll: true })
  game.tap(e.clientX, e.clientY)
  showButtons()
})
canvas.addEventListener('contextmenu', (e) => e.preventDefault())

const RING = 0
const KEYS: Partial<Record<string, number>> = {
  ArrowLeft: -1, KeyA: -1, ArrowRight: 1, KeyD: 1,
  Space: RING, Enter: RING, NumpadEnter: RING, ArrowUp: RING, KeyW: RING,
}
// A focused button or link keeps its own Enter and Space.
leavePressKeysToControls()
window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return
  // A panel has the keyboard while it is open. Nothing is played behind it.
  if (menus.isOpen()) {
    if (e.code === 'Escape') menus.close()
    else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') menus.turn(e.code === 'ArrowLeft' ? -1 : 1)
    return
  }
  if (e.code === 'KeyM' || e.code === 'KeyP' || e.code === 'Escape') {
    // Escape is never cancelled: it may belong to the page round the game.
    if (e.code !== 'Escape') e.preventDefault()
    if (e.repeat) return
    if (e.code === 'KeyM') mute()
    else pause(!game.paused())
    return
  }
  const dir = KEYS[e.code]
  if (dir === undefined) return
  e.preventDefault()
  if (e.repeat) return
  if (dir === RING) game.ring()
  else game.move(dir)
  showButtons()
})

muteButton.addEventListener('click', mute)
pauseButton.addEventListener('click', () => pause(!game.paused()))
for (const { level, button } of levelButtons) {
  button.addEventListener('click', () => {
    game.setLevel(level)
    writeSetting(LEVEL_KEY, level)
    showButtons()
  })
}
leaveButton.addEventListener('click', () => {
  game.leave()
  // It has gone, and the keys are the game's again.
  canvas.focus({ preventScroll: true })
  showButtons()
})
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return
  pause(true)
  band.rest()
})
preventZoomGestures()
showButtons()

// ---- film ----

/** A square of dust and scratches, laid over the picture and moved about. */
function dust(size: number): string {
  const tile = document.createElement('canvas')
  tile.width = tile.height = size
  const c = tile.getContext('2d')
  if (!c) return 'none'
  const image = c.createImageData(size, size)
  for (let i = 0; i < image.data.length; i += 4) {
    const v = Math.random() < 0.5 ? 20 : 245
    image.data.set([v, v * 0.96, v * 0.88, Math.random() ** 2 * 150], i)
  }
  c.putImageData(image, 0, 0)
  return `url(${tile.toDataURL()})`
}
grain.style.backgroundImage = dust(220)
function showFilm() {
  stage.classList.toggle('is-clean', !options.film)
}
showFilm()
setInterval(() => {
  if (frozen || !options.film || document.hidden || prefersReducedMotion()) return
  const by = () => `${Math.round(Math.random() * 78)}px`
  grain.style.transform = `translate(${by()}, ${by()})`
}, 90)

// ---- for checks ----

exposeForQA({
  ...game,
  /** Holds the page's own frames, so a check can hand them out. */
  freeze(on = true) {
    frozen = on
  },
  /** Moves the game on, asking `act` what to do before each frame. */
  run(seconds: number, act?: (fight: Fight) => void, dt = 1 / 60) {
    for (let t = 0; t < seconds; t += dt) {
      act?.(game.fight())
      game.advance(dt)
    }
    game.draw()
  },
})
exposeSoundForQA({ muted: band.muted, effect: () => band.play('ring'), silence: band.hush })
