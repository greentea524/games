/**
 * Potion Sort's entrypoint, HUD wiring, persistence, audio, and input
 * handlers (#190, #191).
 */
import { exposeForQA, exposeSoundForQA } from '../shared/devtools'
import { preventZoomGestures } from '../shared/noZoom'
import '../shared/stage3d.css'
import { createGame } from './game'
import { createHud } from './hud'
import { chapterOf, LEVELS } from './levels'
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

const game = createGame(parent)
exposeForQA(game)
exposeSoundForQA({
  muted: isMuted,
  effect: () => playSelect(),
  silence: stopMusic,
})
preventZoomGestures()

let save = loadPotionSave()
if (save.reached > 0 && save.reached < LEVELS.length && !save.completed) {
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
        hud.refresh()
      }
    } else {
      const levelIndex = game.level()
      if (recordedCampaignLevel !== levelIndex) {
        recordedCampaignLevel = levelIndex
        save = recordLevelClear(levelIndex, game.state().moves)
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
  if (hud.helpOpen() || hud.levelsOpen()) return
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

  if (e.code === 'KeyM') {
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
