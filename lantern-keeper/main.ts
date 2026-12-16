import Phaser from 'phaser'
import { BootScene } from './scenes/BootScene'
import { MapScene } from './scenes/MapScene'
import { MenuScene } from './scenes/MenuScene'
import { PlayScene } from './scenes/PlayScene'
import { HudScene } from './scenes/HudScene'
import { EndScene } from './scenes/EndScene'
import { GBC_WIDTH, GBC_HEIGHT } from './constants'
import { ensureCtx, isMuted, music, setMuted, sfx } from './audio'
import { setupDpad } from '../shared/dpad'
import { setupButtons } from '../shared/buttons'
import { exposeForQA, exposeSoundForQA } from '../shared/devtools'
import { preventZoomGestures } from '../shared/noZoom'
import '../shared/shell.css'

/**
 * How much the canvas is enlarged, in CSS pixels to the game pixel.
 *
 * Must match the #game box sizing in index.html's pre-init script. Counted in
 * device pixels since #171, as the other games are: at 240 wide a whole CSS
 * multiple gives a phone a 1x box, where the 160-wide screen got 2x.
 */
function integerZoom(): number {
  const isDesktop = window.matchMedia('(hover: hover) and (pointer: fine)').matches
  const availableHeight = window.innerHeight - (isDesktop ? 250 : 380)
  const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 4))
  return (
    Math.max(
      1,
      Math.min(
        Math.floor(((window.innerWidth - 40) * dpr) / GBC_WIDTH),
        Math.floor((availableHeight * dpr) / GBC_HEIGHT),
      ),
    ) / dpr
  )
}

let game: Phaser.Game

function createGame() {
  game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    width: GBC_WIDTH,
    height: GBC_HEIGHT,
    zoom: integerZoom(),
    pixelArt: true,
    backgroundColor: '#0f1a12',
    physics: {
      default: 'arcade',
      arcade: { gravity: { x: 0, y: 500 } },
    },
    // Phaser's `inputWindowEvents` default adds window-level touch handlers so
    // it can track pointers that begin outside the canvas. Every game here
    // puts its d-pad and A/B buttons in the DOM beside the canvas, so that
    // default feeds every button press into the game's pointer system: one
    // pointer sticks `isDown`, and the next real tap on the game is swallowed
    // reconciling it. Touches outside the canvas are button presses here, not
    // game input (#97).
    input: { windowEvents: false },
    scene: [BootScene, MenuScene, MapScene, PlayScene, HudScene, EndScene],
  })
  window.addEventListener('resize', () => {
    const zoom = integerZoom()
    game.scale.setZoom(zoom)
    const preStyle = document.getElementById('pre-init-game-style')
    if (preStyle) {
      preStyle.innerHTML = `#game { width: ${GBC_WIDTH * zoom}px; height: ${GBC_HEIGHT * zoom}px; }`
    }
  })
  exposeForQA(game)
  exposeSoundForQA({ muted: isMuted, effect: () => sfx.jump(), silence: () => music.stop() })
}

// Load the pixel font before booting so canvas text renders with it from
// the first frame; boot anyway if the font fails (offline etc.).
document.fonts
  .load('8px "Press Start 2P"')
  .catch(() => {})
  .finally(createGame)

const SIMULATED_KEYS: Record<string, { key: string; code: string; keyCode: number }> = {
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
  KeyX: { key: 'x', code: 'KeyX', keyCode: 88 },
  KeyZ: { key: 'z', code: 'KeyZ', keyCode: 90 },
  Enter: { key: 'Enter', code: 'Enter', keyCode: 13 },
  Shift: { key: 'Shift', code: 'Shift', keyCode: 16 },
}

const dispatchSimulatedKey = (type: 'keydown' | 'keyup', keyName: string) => {
  const info = SIMULATED_KEYS[keyName] ?? { key: keyName, code: keyName, keyCode: 0 }
  const event = new KeyboardEvent(type, { code: info.code, key: info.key, bubbles: true })
  Object.defineProperty(event, 'keyCode', { get: () => info.keyCode })
  window.dispatchEvent(event)
}

// Set up mobile on-screen controls. The d-pad is driven as one control by
// setupDpad below, not as four buttons.
setupButtons({ dispatch: (type, code) => dispatchSimulatedKey(type, code) })

// With diagonals (#219): a mouse is one pointer, and the pad's upper corners
// are how it runs and jumps at once. Up jumps in this game.
setupDpad({ dispatch: dispatchSimulatedKey, diagonals: true })

// Overlay logic for Pause and Info
const overlay = document.getElementById('overlay')
const overlayText = document.getElementById('overlay-text')
let overlayMode: 'pause' | 'info' | null = null

let pauseSelectedIndex = 0
/**
 * The pause overlay's buttons, in order. One list, read by the markup's
 * keyboard navigation and its selection marker alike: the count was written
 * out as 3 in two places, which a fourth item (#143) would have left behind.
 */
const PAUSE_BUTTONS = ['btn-pause-resume', 'btn-pause-controls', 'btn-pause-sound', 'btn-pause-menu']
/** Sound's label carries its state, as Static's does (#143). */
const soundLabel = () => `Sound: ${isMuted() ? 'OFF' : 'ON'}`
const updatePauseMenuSelection = () => {
  PAUSE_BUTTONS.forEach((id, index) => {
    const btn = document.getElementById(id)
    if (btn) {
      if (index === pauseSelectedIndex) {
        btn.style.color = '#e0f8cf'
        if (!btn.innerText.startsWith('> ')) btn.innerText = '> ' + btn.innerText.replace('> ', '')
      } else {
        btn.style.color = '#86b06a'
        btn.innerText = btn.innerText.replace('> ', '')
      }
    }
  })
}

function toggleOverlay(mode: 'pause' | 'info') {
  if (!overlay || !overlayText) return
  if (game.scene.isActive('menu')) return
  if (overlayMode === mode) {
    game.scene.resume('play')
    overlay.classList.add('hidden')
    overlayMode = null
  } else {
    game.scene.pause('play')
    overlay.classList.remove('hidden')
    overlayMode = mode
    
    if (mode === 'pause') {
      overlayText.innerHTML = `
        <h2>PAUSED</h2>
        <div style="display:flex; flex-direction:column; gap:12px; margin-top:20px; align-items:center;">
          <button id="btn-pause-resume" class="overlay-btn">Resume</button>
          <button id="btn-pause-controls" class="overlay-btn">Controls</button>
          <button id="btn-pause-sound" class="overlay-btn">${soundLabel()}</button>
          <button id="btn-pause-menu" class="overlay-btn">Main Menu</button>
        </div>
      `
      
      document.getElementById('btn-pause-resume')?.addEventListener('click', () => {
        toggleOverlay('pause')
      })
      
      document.getElementById('btn-pause-controls')?.addEventListener('click', () => {
        toggleOverlay('info')
      })
      
      // The only mute a phone can reach: M was the only one this game had (#143).
      document.getElementById('btn-pause-sound')?.addEventListener('click', () => {
        setMuted(!isMuted())
        if (!isMuted()) sfx.jump()
        const btn = document.getElementById('btn-pause-sound')
        if (btn) btn.innerText = soundLabel()
        pauseSelectedIndex = PAUSE_BUTTONS.indexOf('btn-pause-sound')
        updatePauseMenuSelection()
      })

      // It goes to the title, and says so (#218): Playables forbids an
      // in-game exit or quit button, and this one never left the game.
      document.getElementById('btn-pause-menu')?.addEventListener('click', () => {
        toggleOverlay('pause') // close overlay
        game.scene.stop('play')
        game.scene.start('menu')
      })
      
      pauseSelectedIndex = 0
      updatePauseMenuSelection()
    } else {
      overlayText.innerHTML = `
        <h2>LANTERN KEEPER</h2>
        <p style="font-size:9px; color:#86b06a;">Light lanterns to unlock abilities.<br/><br/>
        <b>Controls</b><br/>
        Arrows / D-Pad: Move & Jump<br/>
        D-Pad corner: Run + Jump<br/>
        Z / A Button: Jump<br/>
        X / B Button: Dash<br/>
        Sound: Pause menu, or M<br/><br/>
        Press SELECT or Shift to resume.</p>
        <div style="margin-top:15px;">
          <button id="btn-info-back" class="overlay-btn">Back</button>
        </div>
      `
      
      document.getElementById('btn-info-back')?.addEventListener('click', () => {
        toggleOverlay('info')
      })
    }
  }
}
(window as any).toggleOverlay = toggleOverlay;



/**
 * Keys the overlays act on are kept from the page, so an arrow does not
 * scroll it. Esc never is (#218): Playables forbids cancelling it, because
 * Safari leaves full screen on it.
 */
const keepFromPage = (e: KeyboardEvent) => {
  if (e.key !== 'Escape') e.preventDefault()
  e.stopPropagation()
}

window.addEventListener('keydown', (e) => {
  if (e.repeat) return

  if (overlayMode === 'pause') {
    keepFromPage(e)
    if (e.key === 'ArrowUp') {
      pauseSelectedIndex = (pauseSelectedIndex - 1 + PAUSE_BUTTONS.length) % PAUSE_BUTTONS.length
      updatePauseMenuSelection()
    } else if (e.key === 'ArrowDown') {
      pauseSelectedIndex = (pauseSelectedIndex + 1) % PAUSE_BUTTONS.length
      updatePauseMenuSelection()
    } else if (e.key === 'Enter' || e.key === 'z' || e.key === 'Z' || e.key === 'KeyZ') {
       document.getElementById(PAUSE_BUTTONS[pauseSelectedIndex])?.click()
    } else if (e.key === 'Escape') {
       toggleOverlay('pause')
    }
  } else if (overlayMode === 'info') {
    keepFromPage(e)
    if (e.key === 'Enter' || e.key === 'Escape' || e.key === 'Shift' || e.key === 'z' || e.key === 'Z' || e.key === 'KeyZ' || e.key === 'x' || e.key === 'X' || e.key === 'KeyX') {
       toggleOverlay('info')
    }
  }
})

window.addEventListener('keydown', (e) => {
  let btn: Element | null = document.querySelector(`[data-key="${e.code}"]`)
  if (e.code === 'Enter') btn = document.getElementById('btn-start')
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') btn = document.getElementById('btn-select')
  if (btn) btn.classList.add('active-kb')
})

window.addEventListener('keyup', (e) => {
  let btn: Element | null = document.querySelector(`[data-key="${e.code}"]`)
  if (e.code === 'Enter') btn = document.getElementById('btn-start')
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') btn = document.getElementById('btn-select')
  if (btn) btn.classList.remove('active-kb')
})

// This copy was missing the touchend guard, which is the part that actually
// stops Safari zooming — so Lantern Keeper had the bug too, just unreported.
preventZoomGestures()

const initAudio = () => {
  ensureCtx()
  document.removeEventListener('click', initAudio)
  document.removeEventListener('keydown', initAudio)
  document.removeEventListener('touchstart', initAudio)
}
document.addEventListener('click', initAudio, { once: true })
document.addEventListener('keydown', initAudio, { once: true })
document.addEventListener('touchstart', initAudio, { once: true, passive: true })
