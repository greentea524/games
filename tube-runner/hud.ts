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
import { LIVES, type CrashCause, type TubeGame } from './game'
import { SPEED_CAP, TRACKS, type TrackId } from './course'
import { ZONES, ZONE_LENGTH, zoneAt, zoneIndexAt } from './zones'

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

/** One coloured segment per place, for the route strip and the map. */
const zoneSegments = (className: string): HTMLSpanElement[] =>
  ZONES.map((zone) => {
    const segment = el('span', className)
    segment.style.background = zone.map
    return segment
  })

export function createHud(game: TubeGame, hooks: HudHooks): void {
  const overlay = game.stage.overlay

  // A soft edge to the frame, screen-space rather than a scene object: it costs
  // nothing per frame and it does not care what the camera is doing. Appended
  // first so it sits *under* the HUD.
  overlay.append(el('div', 'tr-vignette'))

  // The best-crossing flash. Appended here, under every control and the panel,
  // so it tints the road rather than the text.
  const flash = el('div', 'tr-flash')
  overlay.append(flash)

  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) {
    const back = el('a', 'stage3d-back', '← Games')
    back.href = `${import.meta.env.BASE_URL}`
    overlay.append(back)
  }

  const sound = el('button', 'tr-btn tr-sound')
  sound.type = 'button'
  sound.title = 'Toggle sound (M)'
  sound.onclick = (e) => {
    hooks.setMuted(!hooks.muted())
    refresh()
    if (e.detail > 0) sound.blur()
  }
  overlay.append(sound)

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
  coins.append(coinDot, coinCount)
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
  routeTrack.append(...zoneSegments('tr-route-segment'), routeBest, routeMarker)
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
  panelBtn.onclick = () => game.press()

  // The track picker. Buttons, not links: a switch keeps the page and the
  // scene, and only re-reads the chosen track's record. `aria-pressed` is the
  // selected state; the caller mirrors the choice into the URL.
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
      hooks.setTrack(track.id)
      // A pointer click should not leave the button focused: Space starts a
      // run, and on a focused track button it would only choose the track
      // again. A keyboard activation keeps focus, for Tab users.
      if (e.detail > 0) button.blur()
    }
    tracks.append(button)
    return { id: track.id, button }
  })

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

  panel.append(panelTitle, panelBody, map, panelHint, tracks, panelBtn)
  overlay.append(panel)

  const hint = el(
    'p',
    'tr-hint',
    'Tap a side or use the arrow keys — swipe up/down or Space/↓ to jump and slide.',
  )
  overlay.append(hint)

  let flashTimer = 0
  let bannerTimer = 0
  let shownZone = -1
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
    window.clearTimeout(flashTimer)
    flashTimer = window.setTimeout(() => {
      flash.classList.remove('on')
      score.classList.remove('hit')
    }, 650)
  })

  function refresh() {
    const screen = game.screen()
    const travelled = game.distance()
    const bestDistance = game.best()
    const place = zoneAt(travelled)
    const placeIndex = zoneIndexAt(travelled)
    sound.textContent = hooks.muted() ? '♪ off' : '♪ on'
    sound.setAttribute('aria-pressed', String(hooks.muted()))

    score.hidden = screen !== 'run'
    distance.textContent = `${Math.floor(travelled)} m`
    const left = game.lives()
    lives.hidden = screen !== 'run'
    pips.forEach((pip, i) => pip.classList.toggle('spent', i >= left))
    // Only when it changes: this refresh runs every 120 ms, and a live region
    // relabelled that often chatters at a screen reader.
    const label = `${left} of ${LIVES} lives left`
    if (lives.getAttribute('aria-label') !== label) lives.setAttribute('aria-label', label)
    const showBest = screen === 'run' && bestDistance > 0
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
    const coinLabel = `${taken} coin${taken === 1 ? '' : 's'}`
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
      routeMarker.style.left = routePercent(travelled)
      routeBest.hidden = bestDistance <= 0
      routeBest.style.left = routePercent(bestDistance)
      routeZone.textContent = place.name
      const next = ZONES[(placeIndex + 1) % ZONES.length]
      routeNext.textContent =
        travelled >= ROUTE_LENGTH
          ? 'the route loops'
          : `next ${next.name} · ${(placeIndex + 1) * ZONE_LENGTH} m`
      route.setAttribute('aria-valuenow', String(Math.floor(Math.min(travelled, ROUTE_LENGTH))))
      route.setAttribute('aria-valuetext', `${place.name}, ${Math.floor(travelled)} metres`)

      // The banner follows the furthest place the run has reached, so a
      // crash placement does not announce the zone it steps into.
      if (placeIndex !== shownZone) {
        shownZone = placeIndex
        bannerName.textContent = ZONES[placeIndex].name
        bannerPlace.textContent = `Zone ${placeIndex + 1} of ${ZONES.length}`
        banner.classList.remove('on')
        void banner.offsetWidth
        banner.classList.add('on')
        window.clearTimeout(bannerTimer)
        bannerTimer = window.setTimeout(() => banner.classList.remove('on'), 2200)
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
    if (screen !== 'run') {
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
    if (screen === 'title') {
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
  }

  /**
   * Says what took a life, in the over panel's own headline and advice.
   *
        * The pip going out was the only sign a crash had cost something, and the
     * run going on says less about it than the thing the runner hit. It is held
     * for a couple of seconds; a later death restarts the hold, so the cause
     * left on screen is the last one.
   */
  let lossTimer = 0
  game.onLifeLost((why) => {
    lossTitle.textContent = CAUSE_TITLE[why]
    const advice = CAUSE_HINT[why]
    lossHint.hidden = !advice
    lossHint.textContent = advice ?? ''
    loss.classList.remove('on')
    // Reflow, so a second life lost inside the same hold fades in again.
    void loss.offsetWidth
    loss.classList.add('on')
    window.clearTimeout(lossTimer)
    lossTimer = window.setTimeout(() => loss.classList.remove('on'), 2400)
  })

  game.onChange(refresh)
  // The distance and the hint's one-way hide change without an event.
  window.setInterval(refresh, 120)
  refresh()
}
