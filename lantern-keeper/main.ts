import Phaser from 'phaser'
import { BootScene } from './scenes/BootScene'
import { MapScene } from './scenes/MapScene'
import { MenuScene } from './scenes/MenuScene'
import { PlayScene } from './scenes/PlayScene'
import { HudScene } from './scenes/HudScene'
import { EndScene } from './scenes/EndScene'
import { GBC_WIDTH, GBC_HEIGHT, PLAYABLES, STANDALONE } from './constants'
import { ensureCtx, isMuted, music, ownMute, setMuted, sfx } from './audio'
import { ignoreInputWhilePaused, pauseWithHost, takeKeyboardOnPress } from './hostPause'
import { setupDpad } from '../shared/dpad'
import { setupButtons } from '../shared/buttons'
import { exposeForQA, exposeSoundForQA } from '../shared/devtools'
import { leavePressKeysToControls, nameGame } from '../shared/pageControls'
import { PHASER_START } from '../shared/phaserStart'
import { installErrorReporting } from '../shared/playables'
import { preventZoomGestures } from '../shared/noZoom'
import '../shared/shell.css'
import './shell.css'
import { shellLayout, type Box, type ShellLayout } from './shell'

// YouTube Playables (#222 to #224) and standalone web portals (itch.io /
// CrazyGames). Both drop the grey handheld casing for a sleek dark frame.
installErrorReporting()
ignoreInputWhilePaused()
takeKeyboardOnPress()
if (PLAYABLES || STANDALONE) document.body.classList.add('lk-playables')

const isDesktopPortal = () =>
  STANDALONE &&
  !PLAYABLES &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(hover: hover) and (pointer: fine)').matches

/** Puts an element on a box of `shellLayout`'s, in CSS pixels. */
function place(el: Element | null, box: Box) {
  if (!(el instanceof HTMLElement)) return
  el.style.left = `${box.x}px`
  el.style.top = `${box.y}px`
  el.style.width = `${box.w}px`
  el.style.height = `${box.h}px`
}

/**
 * Places the shell for the view as it is now (#221) and returns the layout.
 * Run before the game is made, so it starts at its size, and on every resize,
 * which changes the size of the picture and never the game in it.
 */
function placeShell(): ShellLayout {
  const hideControls = isDesktopPortal()
  document.body.classList.toggle('lk-desktop-portal', hideControls)
  const l = shellLayout(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1, {
    hideControls,
  })
  const game = document.getElementById('game')
  if (game) {
    // The picture is the content box; the frame is its border.
    place(game, { x: l.frame.x, y: l.frame.y, w: l.picture.w, h: l.picture.h })
    game.style.borderWidth = `${l.bezel}px`
    // The inner corner keeps the 25 it had with the full frame. It is the
    // handheld's, so the plain dark frame has four alike.
    game.style.borderRadius = PLAYABLES || STANDALONE ? '10px' : `10px 10px ${l.bezel + 25}px 10px`
  }
  place(document.querySelector('.lk-bar'), l.bar)
  document.querySelector('.lk-logo')?.classList.toggle('lk-hidden', !l.title)
  if (!hideControls) {
    place(document.querySelector('.d-pad'), l.pad)
    place(document.querySelector('.a-btn[data-key="KeyX"]'), l.b)
    place(document.querySelector('.a-btn[data-key="KeyZ"]'), l.a)
    place(document.getElementById('btn-select')?.parentElement ?? null, l.select)
    place(document.getElementById('btn-start')?.parentElement ?? null, l.start)
  }
  document.body.dataset.arrangement = l.arrangement
  document.body.classList.add('lk-placed')
  return l
}

let game: Phaser.Game

function createGame() {
  game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    width: GBC_WIDTH,
    height: GBC_HEIGHT,
    zoom: placeShell().scale,
    pixelArt: true,
    ...PHASER_START,
    // Phaser opens an AudioContext no sound here goes through, and it would
    // have to be stopped for YouTube's pause as well. And it takes the page's
    // focus, which a frame from another origin is refused, with an error.
    ...(PLAYABLES ? { audio: { noAudio: true }, autoFocus: false } : {}),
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
  // A resize changes the size of the picture and nothing in the game: the
  // stage, the keeper and the lanterns are as they were (#221).
  window.addEventListener('resize', () => game.scale.setZoom(placeShell().scale))
  pauseWithHost(game)
  exposeForQA(game)
  nameGame(game, 'Lantern Keeper, a platformer in a dark forest. The arrow keys are the pad, Z is A and X is B.')
  exposeSoundForQA({ muted: isMuted, effect: () => sfx.jump(), silence: () => music.stop() })
}

// The shell shows at once, while the font loads.
placeShell()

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
let infoFromPause = false

const soundBarBtn = document.getElementById('btn-sound') as HTMLButtonElement | null
const barPauseBtn = document.getElementById('btn-bar-pause') as HTMLButtonElement | null
const barControlsBtn = document.getElementById('btn-bar-controls') as HTMLButtonElement | null

function syncSoundUi() {
  if (soundBarBtn) {
    soundBarBtn.hidden = !ownMute
    soundBarBtn.textContent = isMuted() ? '♪ off' : '♪ on'
    soundBarBtn.setAttribute('aria-pressed', String(isMuted()))
  }
  const pauseSoundBtn = document.getElementById('btn-pause-sound')
  if (pauseSoundBtn) {
    pauseSoundBtn.innerText = soundLabel()
    updatePauseMenuSelection()
  }
}

if (soundBarBtn) {
  soundBarBtn.hidden = !ownMute
  soundBarBtn.addEventListener('click', (e) => {
    if (!ownMute) return
    ensureCtx()
    setMuted(!isMuted())
    if (!isMuted()) sfx.jump()
    syncSoundUi()
    if (e.detail > 0) soundBarBtn.blur()
  })
}
barPauseBtn?.addEventListener('click', (e) => {
  toggleOverlay('pause')
  if (e.detail > 0) barPauseBtn.blur()
})
barControlsBtn?.addEventListener('click', (e) => {
  toggleOverlay('info')
  if (e.detail > 0) barControlsBtn.blur()
})

let pauseSelectedIndex = 0
/**
 * The pause overlay's buttons, in order. One list, read by the markup's
 * keyboard navigation and its selection marker alike: the count was written
 * out as 3 in two places, which a fourth item (#143) would have left behind.
 */
const PAUSE_BUTTONS = ['btn-pause-resume', 'btn-pause-controls', ...(ownMute ? ['btn-pause-sound'] : []), 'btn-pause-menu']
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
syncSoundUi()

function toggleOverlay(mode: 'pause' | 'info', fromPause = false) {
  if (!overlay || !overlayText) return
  if (!game || !game.scene.isActive('play') && !game.scene.isPaused('play')) return
  if (overlayMode === mode) {
    game.scene.resume('play')
    overlay.classList.add('hidden')
    overlayMode = null
    infoFromPause = false
  } else {
    if (!game.scene.isPaused('play')) game.scene.pause('play')
    overlay.classList.remove('hidden')
    overlayMode = mode
    infoFromPause = mode === 'info' ? fromPause : false
    
    if (mode === 'pause') {
      overlayText.innerHTML = `
        <h2>PAUSED</h2>
        <div style="display:flex; flex-direction:column; gap:12px; margin-top:20px; align-items:center;">
          <button id="btn-pause-resume" class="overlay-btn">Resume</button>
          <button id="btn-pause-controls" class="overlay-btn">Controls</button>
          ${ownMute ? `<button id="btn-pause-sound" class="overlay-btn">${soundLabel()}</button>` : ''}
          <button id="btn-pause-menu" class="overlay-btn">Main Menu</button>
        </div>
      `
      
      document.getElementById('btn-pause-resume')?.addEventListener('click', () => {
        toggleOverlay('pause')
      })
      
      document.getElementById('btn-pause-controls')?.addEventListener('click', () => {
        toggleOverlay('info', true)
      })
      
      // The only mute a phone can reach inside the pause menu (#143).
      document.getElementById('btn-pause-sound')?.addEventListener('click', () => {
        setMuted(!isMuted())
        if (!isMuted()) sfx.jump()
        pauseSelectedIndex = PAUSE_BUTTONS.indexOf('btn-pause-sound')
        syncSoundUi()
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
      const desktop = isDesktopPortal()
      overlayText.innerHTML = `
        <h2>LANTERN KEEPER</h2>
        <p style="font-size:9px; color:#86b06a;">Light lanterns to unlock abilities.<br/><br/>
        <b>Controls</b><br/>
        ${desktop ? 'Arrows: Move<br/>Z or Up: Jump<br/>X: Dash<br/>' : 'Arrows / D-Pad: Move &amp; Jump<br/>D-Pad corner: Run + Jump<br/>Z / A Button: Jump<br/>X / B Button: Dash<br/>'}
        ${ownMute ? 'Sound: Top bar, Pause, or M<br/>' : ''}<br/>
        Press ${desktop ? 'Shift or Esc' : 'SELECT or Shift'} to resume.</p>
        <div style="margin-top:15px;">
          <button id="btn-info-back" class="overlay-btn">Back</button>
        </div>
      `
      
      document.getElementById('btn-info-back')?.addEventListener('click', () => {
        if (infoFromPause) toggleOverlay('pause')
        else toggleOverlay('info')
      })
    }
  }
}
(window as any).toggleOverlay = toggleOverlay;
(window as any).syncSoundUi = syncSoundUi;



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
    if (e.key === 'Escape' || e.key === 'Shift') {
      toggleOverlay('info')
    } else if (e.key === 'Enter' || e.key === 'z' || e.key === 'Z' || e.key === 'KeyZ' || e.key === 'x' || e.key === 'X' || e.key === 'KeyX') {
      if (infoFromPause) toggleOverlay('pause')
      else toggleOverlay('info')
    }
  } else if (ownMute && e.code === 'KeyM') {
    // Keep top-bar mute label synchronized when M is pressed in MenuScene or PlayScene.
    queueMicrotask(syncSoundUi)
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
leavePressKeysToControls()

const initAudio = () => {
  ensureCtx()
  document.removeEventListener('click', initAudio)
  document.removeEventListener('keydown', initAudio)
  document.removeEventListener('touchstart', initAudio)
}
document.addEventListener('click', initAudio, { once: true })
document.addEventListener('keydown', initAudio, { once: true })
document.addEventListener('touchstart', initAudio, { once: true, passive: true })
