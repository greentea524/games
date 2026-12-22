// Tube Runner's controls (#111, #120, #189, milestone 4).
//
// A tap on either side of the canvas asks for one lane that way, and so does a
// sideways swipe, toward the side it travelled; a swipe up jumps and a swipe
// down slides. The gesture is read on release, because a swipe begins as a
// press: acting on the press would move a lane before the player had a chance
// to commit to the vertical. The lane move is 0.267 s of walking at LANE_RATE —
// the rate the lane bound is written in — so the screen shows what the rule
// does.
//
// The keyboard keeps the same verbs: the arrow keys (or A/D) change lane,
// Space or Up jumps, Down or S slides. A lane key acts once per press, so
// holding one does not run the runner across the deck.
//
// Off a run in Endless, a press anywhere is the button, as before. A stage's
// picker and result card are answered by their own buttons, or by Space and
// Enter: they come up under a thumb that is still steering.
import { createGame, STEER_LEFT, STEER_RIGHT } from './game'
import { ALT, OPENING, TRACKS } from './course'
import { createHud } from './hud'
import { exposeForQA, exposeSoundForQA } from '../shared/devtools'
import { preventZoomGestures } from '../shared/noZoom'
import { every, isPaused, onPauseChange } from '../shared/pausable'
import { firstFrame, installErrorReporting, ready, sendScore } from '../shared/playables'
import { flushSaves, storageReady } from '../shared/storage'
import { ensureCtx, isMuted, playBlip, setMusicState, setMuted, stopMusic } from './audio'
import { lastCleared, loadTubeSave, recordTrack } from './save'
import { campaignScore, STAGES } from './stages'
import '../shared/stage3d.css'
import './style.css'

const parent = document.getElementById('stage')
if (!parent) throw new Error('#stage is missing from the page')

// On YouTube Playables (#243) errors are reported to YouTube, and the save lives
// in YouTube's cloud: it is loaded before anything reads it, so the first frame
// is the stage the player reached. The website resolves at once.
installErrorReporting()
if (typeof __PLAYABLES__ !== 'undefined' && __PLAYABLES__) {
  document.documentElement.classList.add('tr-playables')
}
await storageReady()

// The game opens on the stages, at the first one still to clear. On the website
// `?track=` opens Endless, on the track it names. The title's pickers switch in
// place and mirror the choice into the URL, so a reload or a shared link lands
// where the player was. A Playable has no URL of its own, so there the track
// Endless was left on is in the save.
let track = OPENING
let stage: number | null = Math.min(lastCleared(loadTubeSave()) + 1, STAGES.length)
if (typeof __PLAYABLES__ !== 'undefined' && __PLAYABLES__) {
  const kept = loadTubeSave().track
  track = TRACKS.find((known) => known.id === kept) ?? OPENING
} else {
  const requested = new URLSearchParams(window.location.search).get('track')
  if (requested === ALT.id) track = ALT
  if (requested !== null) stage = null
}

const game = createGame(parent, { track, stage })
exposeForQA(game)
exposeSoundForQA({
  muted: isMuted,
  effect: () => playBlip(),
  silence: stopMusic,
})
preventZoomGestures()

let lastMusicScreen = ''
let lastMusicZone = -1
function syncMusic() {
  const s = game.screen()
  const z = game.zone()
  if (s === lastMusicScreen && z === lastMusicZone) return
  lastMusicScreen = s
  lastMusicZone = z
  setMusicState(s, z)
}
game.onChange(syncMusic)
every(250, syncMusic)
syncMusic()

if (typeof __PLAYABLES__ !== 'undefined' && __PLAYABLES__) {
  // A run has just ended. Its bests are already in the save, and are sent now
  // rather than on the save's own delay. A stage's new best raises the
  // campaign's score, which is the one score this game has: Endless sends none.
  let ended = false
  game.onChange(() => {
    const over = game.screen() === 'over'
    if (over && !ended) {
      void flushSaves()
      if (game.result()?.isRecord) {
        const bests = game.progress().stages.map((record) => record.score)
        void sendScore({ value: campaignScore(bests) })
      }
    }
    ended = over
  })
}

/** A purchase reaches YouTube's cloud at once, as a run's bests do. */
function sendSave() {
  if (typeof __PLAYABLES__ !== 'undefined' && __PLAYABLES__) void flushSaves()
}

/**
 * Keeps the choice of track: in `?track=` on the website, which names the track
 * in Endless and nothing for the stages, and in the save on Playables.
 */
function mirrorMode() {
  if (typeof __PLAYABLES__ !== 'undefined' && __PLAYABLES__) {
    if (game.stageNumber() === null && loadTubeSave().track !== game.track()) {
      recordTrack(game.track())
    }
    return
  }
  const url = new URL(window.location.href)
  if (game.stageNumber() === null) url.searchParams.set('track', game.track())
  else url.searchParams.delete('track')
  try {
    window.history.replaceState(null, '', url.href)
  } catch {
    // A history this browser will not rewrite is not worth a failed switch;
    // the game has already moved to the choice.
  }
}

const hud = createHud(game, {
  muted: isMuted,
  setMuted(next) {
    setMuted(next)
    if (!next) playBlip()
  },
  setTrack(id) {
    // The picker is only offered off a run; refuse here too rather than
    // rewriting the URL for a switch the game did not make.
    if (game.screen() === 'run') return
    game.setTrack(id)
    mirrorMode()
  },
  setStage(number) {
    if (game.screen() === 'run') return
    game.setStage(number)
    mirrorMode()
  },
  buy(id) {
    const bought = game.buy(id)
    if (bought) sendSave()
    return bought
  },
  wear(id) {
    const worn = game.wear(id)
    if (worn) sendSave()
    return worn
  },
})

const canvas = game.stage.renderer.domElement

/**
 * Which way a point on the canvas asks to move: the left half toward the
 * left, the right half toward the right. See `STEER_LEFT` for why that is
 * not simply the sign of the offset.
 */
const sideOf = (clientX: number): -1 | 1 => {
  const rect = canvas.getBoundingClientRect()
  return clientX - rect.left < rect.width / 2 ? STEER_LEFT : STEER_RIGHT
}

/** How far a press must travel, in CSS pixels, before it is a swipe. */
const SWIPE = 26

interface Press {
  x: number
  y: number
  side: -1 | 1
}

/**
 * Every pointer currently down, and where it started.
 *
 * A press is only a gesture once it ends: the same touch is a tap if it stays
 * put, a lane move, and a swipe if it goes up, down or to a side. Recording
 * the start also means a thumb that moves too little to be a swipe is read by
 * where it began, not by where it happened to lift.
 */
const presses = new Map<number, Press>()

function finishPress(e: PointerEvent, clientX: number, clientY: number) {
  const start = presses.get(e.pointerId)
  if (!start) return
  presses.delete(e.pointerId)
  if (isPaused() || game.screen() !== 'run') return
  const dx = clientX - start.x
  const dy = clientY - start.y
  if (Math.abs(dy) >= SWIPE && Math.abs(dy) > Math.abs(dx)) {
    if (dy < 0) game.jump()
    else game.slide()
    return
  }
  // A sideways swipe asks for the lane it travelled toward, not the one the
  // finger started over. Falling through to the tap below read a rightward
  // swipe begun on the left half as a move *left* — the same handedness trap
  // `STEER_LEFT` records for the halves. A drag over the threshold both ways
  // counts as the longer one; the vertical test above took the more vertical
  // of those already.
  if (Math.abs(dx) >= SWIPE) {
    game.move(dx > 0 ? STEER_RIGHT : STEER_LEFT)
    return
  }
  game.move(start.side)
}

canvas.addEventListener('pointerdown', (e) => {
  // While YouTube has the Playable paused nothing is played (#243).
  if (isPaused()) return
  ensureCtx()
  if (game.screen() !== 'run') {
    // Endless's title and over panel take a press anywhere, but not while the
    // outfits are up over it.
    if (game.stageNumber() === null && !hud.dressing()) game.press()
    e.preventDefault()
    return
  }
  presses.set(e.pointerId, { x: e.clientX, y: e.clientY, side: sideOf(e.clientX) })
  try {
    canvas.setPointerCapture(e.pointerId)
  } catch {
    // Safari has thrown here for pointers that ended in the same frame.
  }
  e.preventDefault()
})

canvas.addEventListener('pointerup', (e) => {
  finishPress(e, e.clientX, e.clientY)
  e.preventDefault()
})
// A pointer whose capture is lost never sends `pointerup` here. The press is
// dropped rather than turned into a lane move it never finished asking for.
canvas.addEventListener('pointercancel', (e) => presses.delete(e.pointerId))
canvas.addEventListener('lostpointercapture', (e) => presses.delete(e.pointerId))
window.addEventListener('blur', () => presses.clear())
// A finger that was down when YouTube paused the game is not a swipe when it
// lifts after the resume.
onPauseChange(() => presses.clear())

// -------------------------------------------------------------- keyboard

const LEFT = new Set(['ArrowLeft', 'KeyA'])
const RIGHT = new Set(['ArrowRight', 'KeyD'])
const JUMP = new Set(['Space', 'ArrowUp', 'KeyW'])
const SLIDE = new Set(['ArrowDown', 'KeyS'])
const CONFIRM = new Set(['KeyZ', 'KeyX', 'Space', 'Enter', 'NumpadEnter'])

const keys = new Set<string>()

window.addEventListener('keydown', (e) => {
  if (isPaused()) return
  // YouTube's own mute is the only one in the Playables build.
  if (e.code === 'KeyM' && (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__)) {
    e.preventDefault()
    if (!e.repeat) {
      const next = !isMuted()
      setMuted(next)
      if (!next) playBlip()
    }
    return
  }
  // A focused button or link owns Space and Enter. Without this, choosing a
  // track with the keyboard would also start a run on the same press, and the
  // picker could never be used.
  const onControl = e.target instanceof HTMLElement && e.target.closest('button, a') !== null
  // Only Space and Enter activate a control; Z and X stay the game's keys.
  const controlKey =
    e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter'
  if (game.screen() === 'run' && JUMP.has(e.code)) {
    e.preventDefault()
    if (keys.has(e.code)) return
    keys.add(e.code)
    ensureCtx()
    game.jump()
    return
  }
  if (game.screen() === 'run' && SLIDE.has(e.code)) {
    e.preventDefault()
    if (keys.has(e.code)) return
    keys.add(e.code)
    ensureCtx()
    game.slide()
    return
  }
  if (game.screen() === 'run' && (LEFT.has(e.code) || RIGHT.has(e.code))) {
    e.preventDefault()
    if (keys.has(e.code)) return
    keys.add(e.code)
    ensureCtx()
    game.move(LEFT.has(e.code) ? -1 : 1)
    return
  }
  if (CONFIRM.has(e.code) && !(onControl && controlKey)) {
    e.preventDefault()
    if (e.repeat || keys.has(e.code)) return
    keys.add(e.code)
    ensureCtx()
    hud.confirm()
    return
  }
  // The stage picker is two rows of five, and the arrows walk it, as they do the
  // outfits' two rows of three.
  const by = LEFT.has(e.code)
    ? -1
    : RIGHT.has(e.code)
      ? 1
      : e.code === 'ArrowUp' || e.code === 'KeyW'
        ? -5
        : SLIDE.has(e.code)
          ? 5
          : 0
  if (by !== 0 && hud.step(by)) {
    e.preventDefault()
    return
  }
  // An arrow on the title or the over panel is still the game's key: it has
  // no job there, but the page must not scroll under the tunnel either.
  if (
    !(onControl && controlKey) &&
    (JUMP.has(e.code) || SLIDE.has(e.code) || LEFT.has(e.code) || RIGHT.has(e.code))
  ) {
    e.preventDefault()
  }
})

window.addEventListener('keyup', (e) => keys.delete(e.code))
window.addEventListener('blur', () => keys.clear())

// The first frame, on the stage the player reached, then the buttons taking
// taps. Each reaches YouTube once, in that order, and nothing on the website.
void game.firstFrameDrawn().then(() => {
  firstFrame()
  ready()
})
