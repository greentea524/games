// Deck Runner's HUD (#111, #120, #189), as DOM over the canvas.
//
// The score is distance. The best is distance too, under save version 2; a v1
// best counted rings and is not shown. The saved best carries its own coin
// haul beside it, which is a second record rather than the haul of the
// best-distance run. Every obstacle and a bend's gate ends a run, so the over
// panel is where the distance is read and the cause named, and it says when the
// run set a new best. A run carries three lives, and a crash that only costs
// one names its cause in the same words for a couple of seconds, so a crash is
// not silent. The fork's two ways out also get a
// line of advice: both end at the same bend, and the title alone says which
// one happened, not what the branch was. In a run the saved best sits beside
// the distance, and reaching it is the one celebration on the panel: a short
// tint and a chime, keyed off the game's crossing callback.
//
// The panel has five faces (#253, #254). A stage has the picker before a run and
// the result card after it; Endless has the title and the over panel it always
// had. The fifth is the end screen, which says there are no more stages: it
// follows the card of the first clear of the last stage, and the picker opens it
// again. The card and the picker are answered by their buttons, or by Space and
// Enter through `confirm`, and never by a tap on the road behind them.
//
// Over either title the outfits can be opened (#258). A tile is tried on by the
// runner behind the panel, and put on if it is owned; the first button buys it.
import { after, every, type CancelTimer } from '../shared/pausable'
import { ensureCtx, playBought } from './audio'
import { LIVES, type CrashCause, type StageResult, type TubeGame } from './game'
import { SPEED_CAP, TRACKS, type TrackId } from './course'
import { ZONES, ZONE_LENGTH, zoneAt, zoneIndexAt } from './zones'
import { OUTFITS, outfitById, type OutfitId } from './outfits'
import { isStageOpen, lastCleared, ownsOutfit, stageRecord } from './save'
import { campaignScore, CLEAR_POINTS, LIFE_POINTS, STAGES } from './stages'

/**
 * How long the result card is up before it can be answered, in ms.
 *
 * It arrives while a player is still tapping to steer and pressing Space to
 * jump, and either would otherwise answer it before it was read. The end screen
 * waits as long, because its first button comes up under the card's.
 */
const CARD_GUARD_MS = 450

/** One full five-place route, in metres. */
const ROUTE_LENGTH = ZONES.length * ZONE_LENGTH

/** Where a distance sits on the route, as a CSS percentage. */
const routePercent = (distance: number): string =>
  `${(Math.min(distance, ROUTE_LENGTH) / ROUTE_LENGTH) * 100}%`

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
  /** Select a stage, or Endless with null. */
  setStage(number: number | null): void
  /** Buys an outfit and puts it on. False if it cannot be. */
  buy(id: OutfitId): boolean
  /** Puts on an outfit that is owned. */
  wear(id: OutfitId): boolean
}

export interface Hud {
  /** What Space and Enter do off a run: the panel's first button. */
  confirm(): void
  /** Move the picker's selection by `by` stages. False when it is not up. */
  step(by: number): boolean
  /** Whether the outfits are up, when the road behind takes no press. */
  dressing(): boolean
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

/** "1,230", the same in every locale, so a score is one string to check. */
const points = (value: number): string => String(value).replace(/\B(?=(\d{3})+$)/g, ',')

/** Three stars, the first `count` of them lit. The label says the number. */
function setStars(node: HTMLElement, count: number): void {
  if (node.childElementCount === 0) {
    node.append(...Array.from({ length: 3 }, () => el('span', 'tr-star', '★')))
  }
  Array.from(node.children).forEach((star, i) => star.classList.toggle('lit', i < count))
}

/** One coloured segment per place, for the route strip and the map. */
const zoneSegments = (className: string): HTMLSpanElement[] =>
  ZONES.map((zone) => {
    const segment = el('span', className)
    segment.style.background = zone.map
    return segment
  })

export function createHud(game: TubeGame, hooks: HudHooks): Hud {
  const overlay = game.stage.overlay

  // A soft edge to the frame, screen-space rather than a scene object: it costs
  // nothing per frame and it does not care what the camera is doing. Appended
  // first so it sits *under* the HUD.
  overlay.append(el('div', 'tr-vignette'))

  // The best-crossing flash. Appended here, under every control and the panel,
  // so it tints the road rather than the text.
  const flash = el('div', 'tr-flash')
  overlay.append(flash)

  if (
    (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) &&
    (typeof __STANDALONE__ === 'undefined' || !__STANDALONE__)
  ) {
    const back = el('a', 'stage3d-back', '← Games')
    back.href = `${import.meta.env.BASE_URL}`
    overlay.append(back)
  }

  // YouTube's mute is the only one in the Playables build (#243).
  let sound: HTMLButtonElement | null = null
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) {
    const node = el('button', 'tr-btn tr-sound')
    node.type = 'button'
    node.title = 'Toggle sound (M)'
    node.onclick = (e) => {
      hooks.setMuted(!hooks.muted())
      refresh()
      if (e.detail > 0) node.blur()
    }
    overlay.append(node)
    sound = node
  }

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
  // What a coin is worth on a stage's streak (#257), from x2 up.
  const worth = el('span', 'tr-worth')
  worth.setAttribute('aria-hidden', 'true')
  coins.append(coinDot, coinCount, worth)
  score.append(distance, bestLabel, coins)
  overlay.append(score)

  // The speedometer, left under the route: the road's real pace against its
  // cap. The distance says how far the run got, not how fast it is going, and
  // the rate is what gives a hazard its notice. It falls to nothing while the
  // runner is down and builds back after a crash, so the dial and the deck
  // agree. A dial rather than one more word in the pill, because the arc shows
  // the climb to the cap at a glance.
  const speedo = el('div', 'tr-speedo')
  speedo.setAttribute('role', 'meter')
  speedo.setAttribute('aria-label', 'Speed')
  speedo.setAttribute('aria-valuemin', '0')
  speedo.setAttribute('aria-valuemax', String(SPEED_CAP))
  const dial = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  dial.setAttribute('class', 'tr-speedo-dial')
  dial.setAttribute('viewBox', '0 0 88 58')
  dial.setAttribute('aria-hidden', 'true')
  const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs')
  const ramp = document.createElementNS('http://www.w3.org/2000/svg', 'linearGradient')
  ramp.setAttribute('id', 'tr-speedo-ramp')
  ramp.setAttribute('x1', '0')
  ramp.setAttribute('y1', '0')
  ramp.setAttribute('x2', '1')
  ramp.setAttribute('y2', '0')
  for (const [offset, colour] of [
    ['0', '#8fd3ff'],
    ['1', '#ffcf99'],
  ] as const) {
    const stop = document.createElementNS('http://www.w3.org/2000/svg', 'stop')
    stop.setAttribute('offset', offset)
    stop.setAttribute('stop-color', colour)
    ramp.append(stop)
  }
  defs.append(ramp)
  dial.append(defs)
  // A half circle from the left end to the right, drawn as one path with
  // `pathLength` 100 so the fill's offset is the rate's share of the cap and
  // does not depend on the arc's real length.
  const arc = 'M10 46 A34 34 0 0 1 78 46'
  const arcPath = (className: string): SVGPathElement => {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    path.setAttribute('class', className)
    path.setAttribute('d', arc)
    path.setAttribute('pathLength', '100')
    return path
  }
  const speedFill = arcPath('tr-speedo-fill')
  dial.append(arcPath('tr-speedo-track'), speedFill)
  const speedValue = el('span', 'tr-speedo-value', '0.0')
  const speedUnit = el('span', 'tr-speedo-unit', 'm/s')
  speedo.append(dial, speedValue, speedUnit)
  overlay.append(speedo)

  // Lives, under the score: one pip each, the spent ones dimmed. The over
  // panel is the only place a run's end is explained, so during a run the pips
  // are how a player knows a crash cost something.
  const lives = el('div', 'tr-lives')
  lives.setAttribute('role', 'status')
  const pips = Array.from({ length: LIVES }, () => el('span', 'tr-pip'))
  lives.append(...pips)
  overlay.append(lives)

  // The route strip, under the lives: the five places as one journey, with
  // the run's marker and the saved best's tick. It is a progressbar rather
  // than decoration, so the place and the distance are also spoken. The
  // marker clamps at the end of the route: after Deep Orbit the road loops,
  // and the strip is the shape of the journey, not an odometer.
  const route = el('div', 'tr-route')
  route.setAttribute('role', 'progressbar')
  route.setAttribute('aria-label', 'Route')
  route.setAttribute('aria-valuemin', '0')
  route.setAttribute('aria-valuemax', String(ROUTE_LENGTH))
  const routeTrack = el('div', 'tr-route-track')
  routeTrack.setAttribute('aria-hidden', 'true')
  const routeMarker = el('span', 'tr-route-marker')
  const routeBest = el('span', 'tr-route-best')
  const routeSegments = zoneSegments('tr-route-segment')
  routeTrack.append(...routeSegments, routeBest, routeMarker)
  const routeText = el('div', 'tr-route-text')
  const routeZone = el('span', 'tr-route-zone')
  const routeNext = el('span', 'tr-route-next')
  routeText.append(routeZone, routeNext)
  route.append(routeTrack, routeText)
  overlay.append(route)

  // Announced once when a run reaches a new place. Polite rather than
  // assertive: the road ahead is the emergency, the name of the place is not.
  const banner = el('div', 'tr-zone-banner')
  banner.setAttribute('role', 'status')
  const bannerName = el('span', 'tr-zone-name')
  const bannerPlace = el('span', 'tr-zone-place')
  banner.append(bannerName, bannerPlace)
  overlay.append(banner)

  // What took a life, when the run goes on. Under the zone banner, the one
  // other message that can be up during a run: the two never share a row, so
  // a boundary crossed just before a crash says both.
  const loss = el('div', 'tr-loss')
  loss.setAttribute('role', 'status')
  const lossTitle = el('span', 'tr-loss-title')
  const lossHint = el('p', 'tr-loss-hint')
  loss.append(lossTitle, lossHint)
  overlay.append(loss)

  const panel = el('div', 'tr-panel')
  const panelTitle = el('h1', 'tr-panel-title')
  const panelBody = el('p', 'tr-panel-body')
  const panelHint = el('p', 'tr-panel-hint')
  const panelBtn = el('button', 'tr-btn tr-btn-primary')
  panelBtn.type = 'button'
  // Every button here wakes the audio, as a press on the road does. A stage is
  // played from the panel, so on a phone the first tap may never touch the road,
  // and iOS starts sound only from a tap.
  panelBtn.onclick = (e) => {
    ensureCtx()
    confirm()
    if (e.detail > 0) panelBtn.blur()
  }
  const button = (className: string, label: string, act: () => void): HTMLButtonElement => {
    const node = el('button', `tr-btn ${className}`, label)
    node.type = 'button'
    node.onclick = (e) => {
      ensureCtx()
      if (guarded()) return
      act()
      // As for the tracks below: a pointer's click must not keep Space.
      if (e.detail > 0) node.blur()
    }
    return node
  }
  const retryBtn = button('tr-retry', 'Retry', () => game.press())
  const stagesBtn = button('tr-to-stages', 'Stages', () => {
    if (ending) {
      ending = false
      refresh()
    } else if (game.stageNumber() === null) hooks.setStage(nextStage())
    else game.toTitle()
  })
  const endlessBtn = button('tr-to-endless', 'Endless', () => hooks.setStage(null))
  const actions = el('div', 'tr-actions')
  const outfitsBtn = button('tr-to-outfits', 'Outfits', () => {
    dressing = true
    chosen = game.progress().outfit
    refresh()
  })
  const backBtn = button('tr-outfits-back', 'Back', closeOutfits)
  actions.append(panelBtn, retryBtn, endlessBtn, stagesBtn, outfitsBtn, backBtn)

  // The track picker. Buttons, not links: a switch keeps the page and the
  // scene, and only re-reads the chosen track's record. `aria-pressed` is the
  // selected state; the caller keeps the choice, in the URL or in the save.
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
      ensureCtx()
      hooks.setTrack(track.id)
      // A pointer click should not leave the button focused: Space starts a
      // run, and on a focused track button it would only choose the track
      // again. A keyboard activation keeps focus, for Tab users.
      if (e.detail > 0) button.blur()
    }
    tracks.append(button)
    return { id: track.id, button }
  })

  // The stage picker: ten tiles in two rows of five, a row to a track, so a
  // column is one zone. A tile selects its stage and the road behind changes
  // to it; the panel's first button plays it.
  const picker = el('div', 'tr-stages')
  const tiles = STAGES.map((stage) => {
    if (stage.number % 5 === 1) {
      const label = TRACKS.find((track) => track.id === stage.track)?.label ?? ''
      const row = el('div', 'tr-stage-row')
      row.setAttribute('role', 'group')
      row.setAttribute('aria-label', `${label} track`)
      picker.append(el('span', 'tr-stage-track', `${label} track`), row)
    }
    const node = el('button', 'tr-stage')
    node.type = 'button'
    node.dataset.stage = String(stage.number)
    node.style.setProperty('--zone', ZONES[stage.zone].map)
    const stars = el('span', 'tr-stars')
    const lock = el('span', 'tr-lock')
    node.append(el('span', 'tr-stage-number', String(stage.number)), stars, lock)
    node.onclick = (e) => {
      ensureCtx()
      hooks.setStage(stage.number)
      if (e.detail > 0) node.blur()
    }
    picker.lastElementChild?.append(node)
    return { stage, node, stars, lock }
  })

  // Under the tiles once every stage is cleared: the campaign's score, and the
  // way back to the end screen.
  const campaign = button('tr-campaign', '', showEnding)
  picker.append(campaign)

  // The outfits: two rows of three, each with its colours, its name and either
  // its price or that it is owned.
  const wardrobe = el('div', 'tr-outfits')
  wardrobe.setAttribute('role', 'group')
  wardrobe.setAttribute('aria-label', 'Outfits')
  const outfitTiles = OUTFITS.map((outfit) => {
    const node = el('button', 'tr-outfit')
    node.type = 'button'
    node.dataset.outfit = outfit.id
    const swatch = el('span', 'tr-outfit-swatch')
    swatch.setAttribute('aria-hidden', 'true')
    for (const part of ['hair', 'jacket', 'pack', 'trousers'] as const) {
      const band = el('span', `tr-outfit-${part}`)
      band.style.background = `#${outfit.colours[part].toString(16).padStart(6, '0')}`
      swatch.append(band)
    }
    const state = el('span', 'tr-outfit-state')
    node.append(swatch, el('span', 'tr-outfit-name', outfit.name), state)
    node.onclick = (e) => {
      ensureCtx()
      choose(outfit.id)
      if (e.detail > 0) node.blur()
    }
    wardrobe.append(node)
    return { outfit, node, state }
  })

  // The end screen: that there is no more, and what the whole campaign came to.
  const end = el('div', 'tr-ending')
  const endScore = el('span', 'tr-ending-score')
  const endStars = el('span', 'tr-ending-stars')
  end.append(el('span', 'tr-ending-label', 'Campaign score'), endScore, endStars)

  // The result card: the stars, then the score and what it is made of.
  const card = el('div', 'tr-result')
  const cardStars = el('div', 'tr-stars tr-result-stars')
  const cardRows = el('dl', 'tr-result-rows')
  const cardRow = (className: string, name: string) => {
    const term = el('dt', className, name)
    const value = el('dd', className)
    cardRows.append(term, value)
    return { term, value }
  }
  const rowClear = cardRow('tr-row-clear', 'Stage cleared')
  const rowCoins = cardRow('tr-row-coins', 'Coins')
  const rowLives = cardRow('tr-row-lives', 'Lives left')
  const rowScore = cardRow('tr-row-score', 'Score')
  const rowBest = cardRow('tr-row-best', 'Best')
  card.append(cardStars, cardRows)

  // The journey map on the title and over panels. The run's marker is shown
  // on the over panel; the best is a tick on both. The labels are the five
  // places with their thresholds, so the map says what lies past the next
  // boundary rather than only how far the run got.
  const map = el('div', 'tr-map')
  const mapTrack = el('div', 'tr-map-track')
  mapTrack.setAttribute('aria-hidden', 'true')
  const mapMarker = el('span', 'tr-map-marker')
  const mapBest = el('span', 'tr-map-best')
  mapTrack.append(...zoneSegments('tr-map-segment'), mapBest, mapMarker)
  const mapLabels = el('div', 'tr-map-labels')
  mapLabels.setAttribute('aria-hidden', 'true')
  for (const [i, zone] of ZONES.entries()) {
    const label = el('span', 'tr-map-label')
    const name = el('span', 'tr-map-name', zone.name)
    const start = el('span', 'tr-map-start', `${i * ZONE_LENGTH} m`)
    label.append(name, start)
    mapLabels.append(label)
  }
  const mapNote = el('p', 'tr-map-note')
  map.append(mapTrack, mapLabels, mapNote)

  panel.append(panelTitle, panelBody, picker, wardrobe, card, end, map, panelHint, tracks, actions)
  overlay.append(panel)

  const hint = el(
    'p',
    'tr-hint',
    'Tap or click a side to move, swipe or drag up/down to jump and slide — or use the arrow keys and Space.',
  )
  overlay.append(hint)

  // Pausable timers (#234), so a message is not over before a player whom
  // YouTube paused comes back to it.
  let cancelFlash: CancelTimer | null = null
  let cancelBanner: CancelTimer | null = null
  /** What the pill last said a coin is worth. */
  let shownWorth = 1
  /** The place last announced: a zone in Endless, or a stage. */
  let shownPlace = ''
  /** When the result card or the end screen came up, or -1 while both are down. */
  let cardAt = -1
  /** Whether the end screen is up. The game is on the last stage's title. */
  let ending = false
  /** Whether the outfits are up, and the one selected there. */
  let dressing = false
  let chosen: OutfitId = game.progress().outfit
  /** The last stage has been cleared for the first time and the end not shown. */
  let endOwed = false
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
    cancelFlash?.()
    cancelFlash = after(650, () => {
      flash.classList.remove('on')
      score.classList.remove('hit')
    })
  })

  const guarded = (): boolean => cardAt >= 0 && performance.now() - cardAt < CARD_GUARD_MS

  /** The first stage still to clear, or the last once they all are. */
  function nextStage(): number {
    const save = game.progress()
    const open = STAGES.find((stage) => !stageRecord(save, stage.number).cleared)
    return (open ?? STAGES[STAGES.length - 1]).number
  }

  /** What the panel's first button is, on whichever face is up. */
  function primary(): 'play' | 'next' | 'stages' | 'end' | 'endless' {
    if (ending) return 'endless'
    const result = game.screen() === 'over' ? game.result() : null
    if (!result?.cleared) return 'play'
    if (result.number < STAGES.length) return 'next'
    return endOwed ? 'end' : 'stages'
  }

  /** Off a run, the end screen, over the last stage's road. */
  function showEnding(): void {
    if (game.screen() === 'run') return
    ending = true
    endOwed = false
    cardAt = performance.now()
    hooks.setStage(STAGES.length)
    game.toTitle()
    refresh()
  }

  /** Selects an outfit: the runner tries it on, and wears it if it is owned. */
  function choose(id: OutfitId): void {
    chosen = id
    if (!hooks.wear(id)) game.tryOn(id)
    refresh()
  }

  function closeOutfits(): void {
    dressing = false
    refresh()
  }

  function confirm(): void {
    if (game.screen() === 'run' || guarded()) return
    if (dressing) {
      const save = game.progress()
      if (save.outfit === chosen) closeOutfits()
      else if (hooks.buy(chosen)) playBought()
      return
    }
    const action = primary()
    if (action === 'stages') {
      game.toTitle()
      return
    }
    if (action === 'end') {
      showEnding()
      return
    }
    if (action === 'endless') {
      hooks.setStage(null)
      return
    }
    if (action === 'next') hooks.setStage((game.stageNumber() ?? 0) + 1)
    game.press()
  }

  function step(by: number): boolean {
    if (dressing) {
      // Rows of three here, where the stages are in rows of five.
      const to = OUTFITS.findIndex(({ id }) => id === chosen) + (Math.abs(by) > 1 ? 3 * Math.sign(by) : by)
      if (OUTFITS[to]) choose(OUTFITS[to].id)
      return true
    }
    const number = game.stageNumber()
    if (game.screen() !== 'title' || number === null) return false
    // The picker is not up, so there is nothing to walk.
    if (ending) return true
    const to = number + by
    if (to >= 1 && to <= STAGES.length && isStageOpen(game.progress(), to)) hooks.setStage(to)
    return true
  }

  function refresh() {
    const screen = game.screen()
    const stageNumber = game.stageNumber()
    const stage = stageNumber === null ? null : STAGES[stageNumber - 1]
    // A stage is run to a line, so what counts is where the runner is. The
    // furthest metre leaves out the steps a crash skips, and would come up
    // short of the finish.
    const travelled = stage ? Math.min(game.position(), game.finish()) : game.distance()
    const bestDistance = game.best()
    const placeIndex = stage ? stage.zone : zoneIndexAt(travelled)
    const place = stage ? ZONES[stage.zone] : zoneAt(travelled)
    const result = screen === 'over' ? game.result() : null
    if (screen !== 'title' || !stage) ending = false
    if (screen !== 'title') dressing = false
    // Whatever was only tried on comes off as the outfits close.
    if (!dressing) game.tryOn(game.progress().outfit)
    if (result?.isFirst && result.number === STAGES.length) endOwed = true
    if (!result && !ending) cardAt = -1
    else if (cardAt < 0) cardAt = performance.now()
    if (sound) {
      sound.textContent = hooks.muted() ? '♪ off' : '♪ on'
      sound.setAttribute('aria-pressed', String(hooks.muted()))
    }

    score.hidden = screen !== 'run'
    distance.textContent = `${Math.floor(travelled)} m`
    const left = game.lives()
    lives.hidden = screen !== 'run'
    pips.forEach((pip, i) => pip.classList.toggle('spent', i >= left))
    // Only when it changes: this refresh runs every 120 ms, and a live region
    // relabelled that often chatters at a screen reader.
    const label = `${left} of ${LIVES} lives left`
    if (lives.getAttribute('aria-label') !== label) lives.setAttribute('aria-label', label)
    const showBest = screen === 'run' && !stage && bestDistance > 0
    bestLabel.hidden = !showBest
    bestLabel.textContent = showBest ? `best ${bestDistance} m` : ''
    speedo.hidden = screen !== 'run'
    if (screen === 'run') {
      const rate = game.speed()
      const metres = Math.round(rate * 10) / 10
      speedValue.textContent = metres.toFixed(1)
      // A share of the cap. A crash empties it; a fresh run starts at the
      // opening speed, a half dial.
      const share = Math.min(1, Math.max(0, rate / SPEED_CAP))
      speedFill.style.strokeDashoffset = String(100 - share * 100)
      speedo.setAttribute('aria-valuenow', String(metres))
      speedo.setAttribute('aria-valuetext', `${metres.toFixed(1)} metres per second`)
    }
    const taken = game.coins()
    coins.hidden = screen !== 'run'
    coinCount.textContent = String(taken)
    const each = screen === 'run' ? game.worth() : 1
    worth.hidden = each === 1
    if (each !== shownWorth) {
      worth.textContent = `×${each}`
      // Rising only: a crash takes it away, and says so itself.
      worth.classList.remove('up')
      if (each > shownWorth) {
        // Reflow, so x3 pulses again soon after x2 did.
        void worth.offsetWidth
        worth.classList.add('up')
      }
      shownWorth = each
    }
    const coinLabel = `${taken} coin${taken === 1 ? '' : 's'}${each > 1 ? `, now worth ×${each}` : ''}`
    if (coins.getAttribute('aria-label') !== coinLabel) {
      coins.setAttribute('aria-label', coinLabel)
    }
    // Until the first arch at 86: the hint has to survive long enough to
    // teach the slide, as it survived to teach the gate at 30.
    hint.hidden = screen !== 'run' || travelled > 90

    // The route only exists while a run does. Its marker is the run's own
    // furthest metre, and the saved best is the same kind of tick as on the
    // map, so a player can see a record coming before the flash.
    route.hidden = screen !== 'run'
    if (screen === 'run') {
      // A stage's strip is one place, from its first metre to its finish.
      const end = stage ? game.finish() : ROUTE_LENGTH
      const name = stage ? `Stage ${stage.number} · ${place.name}` : place.name
      route.classList.toggle('staged', stage !== null)
      routeSegments.forEach((segment, i) => {
        segment.style.background = (stage ? place : ZONES[i]).map
      })
      routeMarker.style.left = `${(Math.min(travelled, end) / end) * 100}%`
      routeBest.hidden = stage !== null || bestDistance <= 0
      routeBest.style.left = routePercent(bestDistance)
      routeZone.textContent = name
      const next = ZONES[(placeIndex + 1) % ZONES.length]
      routeNext.textContent = stage
        ? `finish ${end} m`
        : travelled >= ROUTE_LENGTH
          ? 'the route loops'
          : `next ${next.name} · ${(placeIndex + 1) * ZONE_LENGTH} m`
      route.setAttribute('aria-valuemax', String(end))
      route.setAttribute('aria-valuenow', String(Math.floor(Math.min(travelled, end))))
      route.setAttribute('aria-valuetext', `${name}, ${Math.floor(travelled)} metres`)

      // The banner follows the furthest place the run has reached, so a
      // crash placement does not announce the zone it steps into.
      const placeKey = stage ? `stage ${stage.number}` : `zone ${placeIndex}`
      if (placeKey !== shownPlace) {
        shownPlace = placeKey
        bannerName.textContent = place.name
        bannerPlace.textContent = stage
          ? `Stage ${stage.number} of ${STAGES.length}`
          : `Zone ${placeIndex + 1} of ${ZONES.length}`
        banner.classList.remove('on')
        void banner.offsetWidth
        banner.classList.add('on')
        cancelBanner?.()
        cancelBanner = after(2200, () => banner.classList.remove('on'))
      }
    } else {
      banner.classList.remove('on')
      // The over panel names the cause that ended the run itself, and a title
      // is not a crash at all, so the brief notice belongs to the run only.
      loss.classList.remove('on')
    }

    // The title and over panels carry the whole journey. The over panel adds
    // the marker at the distance the run reached; the title has no marker,
    // because no run is being shown.
    map.hidden = stage !== null || dressing
    if (screen !== 'run' && !stage) {
      mapBest.hidden = bestDistance <= 0
      mapBest.style.left = routePercent(bestDistance)
      mapMarker.hidden = screen !== 'over'
      if (screen === 'over') {
        mapMarker.style.left = routePercent(travelled)
        mapNote.textContent = `${Math.floor(travelled)} m · ${place.name}${bestDistance > 0 ? ` · best ${bestDistance} m` : ''}`
      } else {
        mapNote.textContent =
          bestDistance > 0
            ? `Five places, every ${ZONE_LENGTH} m. The amber tick is this track's best.`
            : `Five places, every ${ZONE_LENGTH} m.`
      }
    }

    panel.hidden = screen === 'run'
    const track = game.track()
    for (const { id, button } of trackButtons) {
      button.setAttribute('aria-pressed', String(id === track))
    }
    loss.classList.toggle('staged', stage !== null)
    tracks.hidden = stage !== null || dressing
    picker.hidden = !stage || screen !== 'title' || ending || dressing
    wardrobe.hidden = !dressing
    outfitsBtn.hidden = screen !== 'title' || ending || dressing
    backBtn.hidden = !dressing || game.progress().outfit === chosen
    panelBtn.disabled = false
    end.hidden = !ending
    card.hidden = !result
    retryBtn.hidden = !result?.cleared
    endlessBtn.hidden = !stage || screen !== 'title' || ending || dressing
    // The end screen's card leaves to the end screen, which has its own Stages.
    stagesBtn.hidden =
      dressing || (stage && !ending ? !result || primary() === 'stages' || primary() === 'end' : false)
    if (dressing) {
      refreshOutfits()
    } else if (ending) {
      refreshEnding()
    } else if (stage && screen === 'title') {
      refreshPicker(stage.number)
      panelTitle.textContent = 'Deck Runner'
      const record = stageRecord(game.progress(), stage.number)
      panelBody.textContent =
        `Stage ${stage.number} · ${place.name}` +
        (record.cleared ? ` · best ${points(record.score)}` : '')
      panelHint.hidden = true
      panelHint.textContent = ''
      panelBtn.textContent = `Play stage ${stage.number}`
    } else if (result) {
      refreshCard(result, place.name)
    } else if (screen === 'title') {
      panelTitle.textContent = 'Deck Runner'
      const best =
        game.runs() > 0
          ? ` Best ${bestDistance} m · best haul ${coinsLabel(game.bestCoins())}.`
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
        ? ` A new best! Best ${bestDistance} m · best haul ${coinsLabel(game.bestCoins())}.`
        : bestDistance > 0
          ? ` Best ${bestDistance} m · best haul ${coinsLabel(game.bestCoins())}.`
          : ''
      const took = coinsLabel(game.coins())
      panelBody.textContent = `You ran ${Math.floor(travelled)} m and took ${took}.${best}`
      const advice = cause ? CAUSE_HINT[cause] : undefined
      panelHint.hidden = !advice
      panelHint.textContent = advice ?? ''
      panelBtn.textContent = 'Again'
    }
    game.setClearance(panelShare())
  }

  /** Each stage's best added up, and the stars beside it. */
  function campaignTotals(): { score: number; stars: number } {
    const { stages } = game.progress()
    return {
      score: campaignScore(stages.map((stage) => stage.score)),
      stars: stages.reduce((sum, stage) => sum + stage.stars, 0),
    }
  }

  function refreshEnding(): void {
    const { score: total, stars } = campaignTotals()
    panelTitle.textContent = 'Every zone cleared'
    panelBody.textContent =
      `You have cleared all ${STAGES.length} stages, and there are no more. ` +
      'Endless is open: the same deck, with no finish.'
    panelHint.hidden = true
    panelHint.textContent = ''
    endScore.textContent = points(total)
    endStars.textContent = `${stars} of ${STAGES.length * 3} stars`
    panelBtn.textContent = 'Endless'
  }

  function refreshOutfits(): void {
    const save = game.progress()
    panelTitle.textContent = 'Outfits'
    panelBody.textContent = `${coinsLabel(save.purse)} to spend. Take more on any run.`
    panelHint.hidden = true
    panelHint.textContent = ''
    for (const { outfit, node, state } of outfitTiles) {
      const label =
        save.outfit === outfit.id
          ? 'Wearing'
          : ownsOutfit(save, outfit.id)
            ? 'Owned'
            : `${outfit.price} coins`
      state.textContent = label
      node.classList.toggle('owned', ownsOutfit(save, outfit.id))
      node.setAttribute('aria-pressed', String(outfit.id === chosen))
      node.setAttribute('aria-label', `${outfit.name}, ${label}`)
    }
    const short = (outfitById(chosen)?.price ?? 0) - save.purse
    if (save.outfit === chosen) {
      panelBtn.textContent = 'Done'
    } else {
      panelBtn.disabled = short > 0
      panelBtn.textContent = short > 0 ? `${coinsLabel(short)} short` : 'Buy'
    }
  }

  function refreshPicker(selected: number): void {
    const save = game.progress()
    campaign.hidden = lastCleared(save) < STAGES.length
    campaign.textContent = `Every zone cleared · ${points(campaignTotals().score)}`
    for (const { stage, node, stars, lock } of tiles) {
      const record = stageRecord(save, stage.number)
      const open = isStageOpen(save, stage.number)
      node.disabled = !open
      node.setAttribute('aria-pressed', String(stage.number === selected))
      node.setAttribute(
        'aria-label',
        `Stage ${stage.number}, ${ZONES[stage.zone].name}, ` +
          (open ? `${record.stars} of 3 stars` : 'locked'),
      )
      stars.hidden = !open
      lock.hidden = open
      setStars(stars, record.stars)
    }
  }

  function refreshCard(result: StageResult, zoneName: string): void {
    const cause = game.cause()
    panelTitle.textContent = result.cleared
      ? `Stage ${result.number} cleared`
      : cause
        ? CAUSE_TITLE[cause]
        : 'Run over'
    panelBody.textContent = result.cleared
      ? zoneName
      : `Stage ${result.number} · ${zoneName} · not cleared`
    cardStars.hidden = !result.cleared
    setStars(cardStars, result.stars)
    cardStars.setAttribute('role', 'img')
    cardStars.setAttribute('aria-label', `${result.stars} of 3 stars`)
    // A stage that was not cleared scores nothing, so there is no sum to show.
    for (const { term, value } of [rowClear, rowCoins, rowLives, rowScore]) {
      term.hidden = !result.cleared
      value.hidden = !result.cleared
    }
    rowClear.value.textContent = points(CLEAR_POINTS)
    rowCoins.term.textContent =
      `Coins ${result.coins} of ${result.coinTotal}` +
      (result.bestWorth > 1 ? ` · up\u00a0to\u00a0×${result.bestWorth}` : '')
    rowCoins.value.textContent = points(result.coinPoints)
    rowLives.term.textContent = `Lives left ${result.livesLeft}`
    rowLives.value.textContent = points(result.livesLeft * LIFE_POINTS)
    rowScore.value.textContent = points(result.score)
    rowBest.term.textContent = result.isRecord ? 'New best' : 'Best'
    rowBest.value.textContent = result.best > 0 ? points(result.best) : 'none yet'
    const advice = cause ? CAUSE_HINT[cause] : undefined
    panelHint.hidden = !advice
    panelHint.textContent = advice ?? ''
    const action = primary()
    panelBtn.textContent =
      action === 'next'
        ? 'Next stage'
        : action === 'stages'
          ? 'Stages'
          : action === 'end'
            ? 'Continue'
            : 'Retry'
  }

  /**
   * How much of the screen's foot the panel takes, for the game to frame the
   * runner above. None when the panel is a column at the side.
   */
  function panelShare(): number {
    if (panel.hidden || panel.getBoundingClientRect().top <= 0) return 0
    const height = overlay.clientHeight
    return height > 0 ? 1 - panelTitle.getBoundingClientRect().top / height : 0
  }

  /**
   * Says what took a life, in the over panel's own headline and advice.
   *
        * The pip going out was the only sign a crash had cost something, and the
     * run going on says less about it than the thing the runner hit. It is held
     * for a couple of seconds; a later death restarts the hold, so the cause
     * left on screen is the last one.
   */
  let cancelLoss: CancelTimer | null = null
  game.onLifeLost((why) => {
    lossTitle.textContent = CAUSE_TITLE[why]
    const advice = CAUSE_HINT[why]
    lossHint.hidden = !advice
    lossHint.textContent = advice ?? ''
    loss.classList.remove('on')
    // Reflow, so a second life lost inside the same hold fades in again.
    void loss.offsetWidth
    loss.classList.add('on')
    cancelLoss?.()
    cancelLoss = after(2400, () => loss.classList.remove('on'))
  })

  game.onChange(refresh)
  // The distance and the hint's one-way hide change without an event.
  every(120, refresh)
  refresh()
  return { confirm, step, dressing: () => dressing }
}
