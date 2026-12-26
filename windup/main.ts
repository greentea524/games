import Phaser from 'phaser'
import { GBC_WIDTH, GBC_HEIGHT } from './constants'
import { GameState } from './state'
import { BootScene } from './scenes/BootScene'
import { MainMenuScene } from './scenes/MainMenuScene'
import { PlatformerScene } from './scenes/PlatformerScene'
import { UIScene } from './scenes/UIScene'
import { PauseScene } from './scenes/PauseScene'
import { setupDpad } from '../shared/dpad'
import { setupButtons } from '../shared/buttons'
import { exposeForQA, exposeSoundForQA } from '../shared/devtools'
import { leavePressKeysToControls, nameGame } from '../shared/pageControls'
import { PHASER_START } from '../shared/phaserStart'
import { isMuted, music, sfx } from './audio'
import { preventZoomGestures } from '../shared/noZoom'
import '../shared/shell.css'

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game',
  width: GBC_WIDTH,
  height: GBC_HEIGHT,
  pixelArt: true,
  ...PHASER_START,
  physics: {
    default: 'arcade',
    arcade: {
      gravity: { x: 0, y: 0 },
      debug: false,
    },
  },
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
    // Phaser's `inputWindowEvents` default adds window-level touch handlers so
    // it can track pointers that begin outside the canvas. Every game here
    // puts its d-pad and A/B buttons in the DOM beside the canvas, so that
    // default feeds every button press into the game's pointer system: one
    // pointer sticks `isDown`, and the next real tap on the game is swallowed
    // reconciling it. Touches outside the canvas are button presses here, not
    // game input (#97).
    input: { windowEvents: false },
  scene: [BootScene, MainMenuScene, PlatformerScene, UIScene, PauseScene],
}

export const game = new Phaser.Game(config)
exposeForQA(game)
nameGame(game, 'Windup, a platformer about a clockwork toy. The arrow keys are the pad, Z is A and X is B.')
exposeSoundForQA({ muted: isMuted, effect: () => sfx.pickup(), silence: () => music.stop() })

const dispatchKey = (code: string, type: 'keydown' | 'keyup') => {
  const keyMap: Record<string, string> = {
    ArrowUp: 'ArrowUp',
    ArrowDown: 'ArrowDown',
    ArrowLeft: 'ArrowLeft',
    ArrowRight: 'ArrowRight',
    KeyZ: 'z',
    KeyX: 'x',
  }
  const event = new KeyboardEvent(type, {
    key: keyMap[code] || code,
    code: code,
    bubbles: true,
    cancelable: true,
  })

  const keyCodeMap: Record<string, number> = {
    ArrowUp: 38,
    ArrowDown: 40,
    ArrowLeft: 37,
    ArrowRight: 39,
    KeyZ: 90,
    KeyX: 88,
    Enter: 13,
    Escape: 27,
    Space: 32,
  }
  Object.defineProperty(event, 'keyCode', { get: () => keyCodeMap[code] || 0 })
  Object.defineProperty(event, 'which', { get: () => keyCodeMap[code] || 0 })

  window.dispatchEvent(event)
}

// The d-pad arms are excluded: setupDpad below drives them as one control.
setupButtons({ dispatch: (type, code) => dispatchKey(code, type) })

// A double tap in the dead space around the d-pad used to zoom the shell in,
// with no way to zoom back out — the page has nothing scrollable to double-tap
// on. Static and Lantern Keeper each had their own copy of the fix; this game
// never did.
preventZoomGestures()
leavePressKeysToControls()

setupDpad({ dispatch: (type, code) => dispatchKey(code, type) })

const togglePalette = (e?: Event) => {
  if (e) e.preventDefault()
  GameState.setPaletteMode(GameState.paletteMode === 'gbc' ? 'dmg' : 'gbc')
  // Whichever screen is showing takes the new palette (#170). The title and
  // the pause panel are built in one palette, so they are built again; the
  // level is recoloured in place, paused or not, so it is right behind the
  // pause panel and when play resumes. Only the level was handled before,
  // and only while running, as Static's switch once was (#181).
  const scene = game.scene.getScene('platformer') as PlatformerScene
  if (scene && (scene.sys.isActive() || scene.sys.isPaused())) {
    scene.reloadPalette()
  }
  for (const key of ['mainmenu', 'pause']) {
    if (game.scene.isActive(key)) game.scene.getScene(key).scene.restart()
  }
}

document.getElementById('btn-palette')?.addEventListener('click', togglePalette)
document.getElementById('btn-palette')?.addEventListener('touchstart', togglePalette, { passive: false })
document.getElementById('btn-select')?.addEventListener('click', togglePalette)
document.getElementById('btn-select')?.addEventListener('touchstart', togglePalette, { passive: false })
