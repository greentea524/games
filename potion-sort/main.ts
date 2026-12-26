/**
 * Potion Sort's entrypoint, HUD wiring, persistence, audio, and input
 * handlers (#190, #191).
 */
import { exposeForQA, exposeSoundForQA } from '../shared/devtools'
import { preventZoomGestures } from '../shared/noZoom'
import { isPaused } from '../shared/pausable'
import { firstFrame, installErrorReporting, ready, sendScore } from '../shared/playables'
import '../shared/stage3d.css'
import { flushSaves, storageReady } from '../shared/storage'
import { createGame } from './game'
import { createHud } from './hud'
import { chapterOf, LEVELS } from './levels'
import { levelsCleared } from './levelselect'
import {
  loadPotionSave,
  recordDailyClear,
  recordLevelClear,
} from './save'
import {
  ensureCtx,
  isMuted,
  playSelect,
  setMusicChapter,
  stopMusic,
  toggleMuted,
} from './sound'
import './style.css'

const parent = document.getElementById('stage')
if (!parent) throw new Error('#stage is missing from the page')

// On YouTube Playables (#240) errors are reported to YouTube, and the save
// lives in YouTube's cloud: it is loaded before anything reads it, so the
// first frame is the level the player reached. The website resolves at once.
installErrorReporting()
if (typeof __PLAYABLES__ !== 'undefined' && __PLAYABLES__) {
  document.documentElement.classList.add('ps-playables')
}
await storageReady()

const game = createGame(parent)
exposeForQA(game)
exposeSoundForQA({
  muted: isMuted,
  effect: () => playSelect(),
  silence: stopMusic,
})
preventZoomGestures()

let save = loadPotionSave()
if (save.reached > 0 && save.reached < LEVELS.length) {
  game.goTo(save.reached)
}

let recordedCampaignLevel = -1
let recordedDailyKey = ''

const hud = createHud(game, {
  getSave: () => save,
  onMuteToggle: () => {
    toggleMuted()
    hud.refresh()
  },
})

// Reopening a completed campaign (#255): show the completed-campaign dialog
// rather than silently dropping the player back on level 1.
if (save.completed) {
  hud.openComplete()
}

function syncMusic(): void {
  if (game.mode() === 'daily') {
    const key = game.dailyDate()
    let sum = 0
    for (let i = 0; i < key.length; i++) sum += key.charCodeAt(i)
    setMusicChapter(sum % 5)
  } else {
    setMusicChapter(chapterOf(game.level()))
  }
}

syncMusic()

game.onChange(() => {
  syncMusic()
  if (game.isSolved() && !game.isAnimating()) {
    if (game.mode() === 'daily') {
      const dateKey = game.dailyDate()
      if (recordedDailyKey !== dateKey) {
        recordedDailyKey = dateKey
        save = recordDailyClear(dateKey, game.state().moves)
        void flushSaves()
        hud.refresh()
      }
    } else {
      const levelIndex = game.level()
      if (recordedCampaignLevel !== levelIndex) {
        recordedCampaignLevel = levelIndex
        const before = levelsCleared(save)
        save = recordLevelClear(levelIndex, game.state().moves)
        void flushSaves()
        // YouTube's score is the levels cleared, as Level Select counts them.
        // A replay clears nothing new, and the Daily is not a level: neither
        // sends one.
        const cleared = levelsCleared(save)
        if (cleared > before) void sendScore({ value: cleared })
        hud.refresh()
      }
    }
  } else if (!game.isSolved()) {
    recordedCampaignLevel = -1
    recordedDailyKey = ''
  }
})

// ------------------------------------------------------------------- pointer

const canvas = game.stage.renderer.domElement

canvas.addEventListener('pointerdown', (e) => {
  // While YouTube has the Playable paused nothing is played (#240).
  if (isPaused()) return
  if (hud.helpOpen() || hud.levelsOpen() || hud.completeOpen()) return
  e.preventDefault()
  ensureCtx()
  const hit = game.pickAtClientPoint(e.clientX, e.clientY)
  if (hit !== null) {
    game.selectOrPour(hit)
  } else {
    game.deselect()
  }
})

// ------------------------------------------------------------------- keyboard

window.addEventListener('keydown', (e) => {
  if (isPaused()) return
  // Level Select has the keyboard while it is open (#200). Its own handler
  // moves through tabs and tiles; Space and Enter press the focused one, so
  // they are left alone here.
  //
  // Esc is never cancelled anywhere in this handler: YouTube Playables
  // forbids it, since the page around the game may need it (#239). It still
  // closes Level Select and How to play, and puts a lifted flask down.
  if (hud.levelsOpen()) {
    if (e.code === 'Escape' || e.code === 'KeyL') {
      if (e.code === 'KeyL') e.preventDefault()
      if (!e.repeat) hud.closeLevels()
    }
    return
  }

  if (hud.completeOpen()) {
    if (e.code === 'Escape') {
      if (!e.repeat) hud.closeComplete()
    } else if (e.code === 'Space' || e.code === 'Enter') {
      const onBtn =
        e.target instanceof HTMLElement && e.target.tagName === 'BUTTON'
      if (!onBtn) {
        e.preventDefault()
        if (!e.repeat) {
          ensureCtx()
          hud.closeComplete()
          game.enterDaily()
        }
      }
    }
    return
  }

  if (e.code === 'KeyL' && !hud.helpOpen()) {
    e.preventDefault()
    if (!e.repeat) {
      ensureCtx()
      hud.toggleLevels()
    }
    return
  }

  if (e.key === '?') {
    e.preventDefault()
    if (!e.repeat) {
      ensureCtx()
      hud.toggleHelp()
    }
    return
  }

  if (hud.helpOpen()) {
    if (e.code === 'Escape') hud.closeHelp()
    return
  }

  if (e.code === 'KeyH') {
    e.preventDefault()
    if (!e.repeat) {
      ensureCtx()
      game.requestHint()
    }
    return
  }

  if (e.code === 'KeyF') {
    e.preventDefault()
    if (!e.repeat) {
      ensureCtx()
      game.addExtraFlask()
    }
    return
  }

  // YouTube's own mute is the only one in the Playables build (#240): a
  // second, the game's, could leave a player muted with YouTube's sound on.
  if (e.code === 'KeyM' && (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__)) {
    e.preventDefault()
    if (!e.repeat) {
      ensureCtx()
      toggleMuted()
      hud.refresh()
    }
    return
  }

  const target = e.target
  const onControl =
    target instanceof HTMLElement &&
    (target.tagName === 'BUTTON' || target.tagName === 'A')

  switch (e.code) {
    case 'ArrowLeft':
    case 'KeyA':
      e.preventDefault()
      ensureCtx()
      game.moveFocus(-1, 0)
      break
    case 'ArrowRight':
    case 'KeyD':
      e.preventDefault()
      ensureCtx()
      game.moveFocus(1, 0)
      break
    case 'ArrowUp':
    case 'KeyW':
      e.preventDefault()
      ensureCtx()
      game.moveFocus(0, -1)
      break
    case 'ArrowDown':
    case 'KeyS':
      e.preventDefault()
      ensureCtx()
      game.moveFocus(0, 1)
      break
    case 'Space':
    case 'Enter':
      if (onControl) return
      e.preventDefault()
      if (!e.repeat) {
        ensureCtx()
        if (game.isSolved() && !game.isAnimating()) {
          hud.advancePanel()
        } else {
          game.activateFocused()
        }
      }
      break
    case 'Escape':
      if (!e.repeat) game.deselect()
      break
    case 'KeyZ':
      e.preventDefault()
      if (!e.repeat) {
        ensureCtx()
        game.undo()
      }
      break
    case 'KeyR':
      e.preventDefault()
      if (!e.repeat) {
        ensureCtx()
        game.restart()
      }
      break
  }
})

// The first frame, with the saved level on it, then the board taking taps.
// Each reaches YouTube once, in that order, and nothing outside Playables.
void game.firstFrameDrawn().then(() => {
  firstFrame()
  ready()
})
