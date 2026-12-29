// The stage a standalone 3D game runs on (#118).
//
// There used to be a second one, `shared/gb3d.ts`, which put a 3D game inside
// the GameBoy shell: a fixed 160x144 target, a four-tone palette pass, an 8px
// HUD composited into the same grid. It was written for Tower Stacker and
// Tube Runner on the assumption that a 3D game belonged in the bezel, and this
// module exists because that assumption was wrong — these are additional games
// in the hub, not more GBC games. #119 and #120 moved both of those games
// here and the other stage was deleted.
//
// Full resolution, full colour, no palette, no bezel: a canvas that fills its
// container and keeps up with it, and an overlay element the game puts its own
// HUD in.
//
// What is deliberately *not* here: the camera, the lighting, the HUD's
// contents, and the controls. Those differ per game — a minigolf camera and a
// tilt-maze camera have nothing in common — and a module that tried to serve
// both would be a worse version of three.js. What is here is only the part
// every one of them would otherwise write identically and get subtly wrong.
import * as THREE from 'three'
import { nameCanvas } from './pageControls'
import { isPaused, onPauseChange } from './pausable'
import { logError } from './playables'
import { createStillness } from './stillness'

/** Maximum frame delta passed to `stage.loop` callbacks (seconds). */
const MAX_FRAME_DT = 0.05

/**
 * Ceiling on the device pixel ratio.
 *
 * A phone at DPR 3 asks for nine times the fragments of DPR 1 for a difference
 * almost nobody can see on a moving 3D scene, and these games have to hold a
 * frame rate on hardware that is not a workstation. Two is the usual place to
 * stop.
 */
const MAX_PIXEL_RATIO = 2

/**
 * Whether a stage on a screen of this pixel ratio asks for antialiasing.
 *
 * Multisampling was the largest cost the renderer's own settings controlled:
 * measured on Deck Runner on an integrated GPU, it took 27% of the frame's
 * GPU time (2.6 ms against 1.9). At a pixel ratio of two or more a stair-step
 * is half a CSS pixel or less, which on a moving scene is very hard to see,
 * and those screens are the phones that have least to spare. Below two, as on
 * most laptops at 1 to 1.5, the edges show and it stays on.
 *
 * It is decided once, when the context is made, because a WebGL context
 * cannot change it afterwards: a window dragged to another monitor keeps what
 * it started with.
 */
export function antialiasFor(devicePixelRatio: number): boolean {
  return Math.min(devicePixelRatio || 1, MAX_PIXEL_RATIO) < 2
}

/**
 * What a light's intensity must be multiplied by before it reaches three.
 *
 * `BRDF_Lambert` is `RECIPROCAL_PI * diffuseColor`, and three applies it to
 * the ambient term as well as the direct one, so a light of intensity `i`
 * contributes `i / PI` to the image. A rig written from the brightness you
 * actually want comes out at a third of it — a scene that looks like night
 * when it was meant to look like a lit room.
 *
 * This has now cost four games. Tower Stacker found it first, by measuring a
 * framebuffer that had collapsed to a single tone; Tube Runner inherited the
 * fix; Tilt Maze rediscovered it as a board too dark to see; Minigolf met it
 * again. Every one of them looked like a lighting choice rather than a bug,
 * which is why the helper exists at all — a rig written from the brightness
 * you want is right, and this is what makes it so.
 *
 * **Calling it is not optional, and `shared/stage3d_test.ts` is what makes
 * that true (#133).** The helper being correct never stopped anyone reaching
 * past it: `new THREE.AmbientLight(0xffffff, 0.55)` compiles, runs, and looks
 * — that example survives here only because the check strips comments before
 * scanning, which it learned to do in #139 after reporting this very line —
 * plausibly-but-wrongly dark, which is how a fix that had existed since the
 * first game went on costing three more. Under `npm run qa:units`, every light
 * built by a file on this stage must take its intensity from here.
 *
 * The factor is right for every lit material three ships, and that is read off
 * the shipped GLSL rather than assumed: `BRDF_Lambert` is applied to both
 * `directDiffuse` and `indirectDiffuse` in the lambert, phong, physical and
 * toon chunks alike. So it corrects the whole of a Lambert or Phong material's
 * response and the diffuse half of a Standard or Physical one — a specular
 * lobe is not scaled by it and sits on top, which is a reason to re-tune a rig
 * that adds specularity rather than to skip the factor. `MeshBasicMaterial`
 * ignores lights and has nothing to correct.
 */
export function lambertIntensity(fraction: number): number {
  return fraction * Math.PI
}

export interface Stage3DOptions {
  /** The element the canvas fills. Must be able to size itself. */
  parent: HTMLElement
  /** What the picture is, for a screen reader: a canvas says nothing itself. */
  label?: string
  /** Clear colour. Defaults to a near-black that is not pure black. */
  background?: number
  /** Called after a resize, with the new CSS size. */
  onResize?: (width: number, height: number) => void
  /**
   * Leaves out the draw in `render` when the picture would be the one already
   * on screen. Off unless asked for.
   *
   * For a game that waits for its player: one where something is always
   * moving pays for the looking and never gets a frame back. Tilt Maze is one:
   * its ball rolls on, and with this it drew fewer frames on a slow phone. The
   * loop runs as before, and nothing has to be told that something moved: `stillness.ts`
   * reads the scene. It must draw once a frame, to the screen, and have no
   * video and nothing drawn into a texture, which only the once-a-second draw
   * would show changing.
   */
  drawOnChange?: boolean
  /** Optional pre-built renderer (used by headless unit tests). */
  renderer?: THREE.WebGLRenderer
}

export interface Stage3D {
  renderer: THREE.WebGLRenderer
  /**
   * A DOM layer above the canvas, for the game's HUD.
   *
   * DOM rather than a drawn overlay, which is the freedom this stage buys over
   * the one it replaced: with no pixelated upscale to stay in step with, text
   * can be real text — crisp at any resolution, selectable, and reachable by a
   * screen reader. It is `pointer-events: none` by default so it cannot eat
   * the canvas's input; put `pointer-events: auto` on the individual controls
   * that need it.
   */
  overlay: HTMLElement
  /** Current CSS size of the canvas. */
  size(): { width: number; height: number }
  /**
   * Keeps `camera`'s aspect in step with the canvas.
   *
   * The single most-forgotten line in a three.js resize handler, and its
   * symptom — everything subtly stretched — is easy to look at without seeing.
   */
  track(camera: THREE.PerspectiveCamera | THREE.OrthographicCamera): void
  /** Draws a frame, or with `drawOnChange` keeps the one on screen when this would be it again. */
  render(scene: THREE.Scene, camera: THREE.Camera): void
  /**
   * Runs the stage's single `requestAnimationFrame` chain (#234), passing frame
   * delta in seconds (clamped to 50 ms; 0 on the first frame and on the first
   * frame after `onResume` or `webglcontextrestored`) and the rAF timestamp.
   *
   * Calling `loop` again replaces any previous callback. Returns a stop hook.
   */
  loop(frame: (dt: number, now: number) => void): () => void
  /**
   * The frame as RGBA, rows bottom-up, at drawing-buffer resolution.
   *
   * It draws the last frame again to read it, since the stage does not keep
   * the drawing buffer. So it shows the scene as it stands at the call.
   */
  readPixels(): { data: Uint8Array; width: number; height: number }
  /** Releases the context and stops observing. */
  dispose(): void
}

export function createStage3D(options: Stage3DOptions): Stage3D {
  const { parent, background = 0x0b0f14, onResize, drawOnChange = false } = options

  // No `preserveDrawingBuffer`. It was here so the QA suites could read a
  // frame after the fact, and it made every player pay for that with a copy
  // of the whole frame each time it was shown — on a phone's tiled GPU, a
  // store and a load of every tile. `readPixels` draws the last frame again
  // and reads it in the same task instead, before the browser can discard it.
  const renderer =
    options.renderer ??
    new THREE.WebGLRenderer({
      antialias: antialiasFor(window.devicePixelRatio),
    })
  renderer.setClearColor(background, 1)

  const canvas = renderer.domElement
  canvas.style.display = 'block'
  canvas.style.width = '100%'
  canvas.style.height = '100%'
  // Touch gestures on the canvas are the game's input, not the browser's
  // scroll and zoom. The page-level guard in `shared/noZoom.ts` still applies;
  // this is the part that has to be on the element itself.
  canvas.style.touchAction = 'none'
  if (options.label) nameCanvas(canvas, options.label)
  parent.appendChild(canvas)

  const overlay = document.createElement('div')
  overlay.className = 'stage3d-overlay'
  parent.appendChild(overlay)
  if (
    (typeof __PLAYABLES__ !== 'undefined' && __PLAYABLES__) ||
    (typeof __STANDALONE__ !== 'undefined' && __STANDALONE__)
  ) {
    parent.classList.add('stage3d-standalone')
  }

  const tracked: (THREE.PerspectiveCamera | THREE.OrthographicCamera)[] = []
  /** What `render` last drew, so `readPixels` can draw it again. */
  let last: { scene: THREE.Scene; camera: THREE.Camera } | null = null
  let width = 0
  let height = 0
  let disposed = false
  let contextLost = false
  let paused =
    typeof __PLAYABLES__ !== 'undefined' && __PLAYABLES__ ? isPaused() : false
  let needsRedraw = false
  let shadersStarted = false
  let loopFrame: ((dt: number, now: number) => void) | null = null
  let rafId: number | null = null
  let lastFrameTime: number | null = null

  function syncPauseDom(): void {
    overlay.inert = paused
    parent.classList.toggle('is-paused', paused)
  }
  if (paused) syncPauseDom()

  const stillness = drawOnChange ? createStillness(renderer) : null
  /** Has the next frame drawn, whatever it is. A browser may have let go of the picture of a page it put away. */
  const drawNext = () => stillness?.forget()
  if (stillness) {
    document.addEventListener('visibilitychange', drawNext)
    window.addEventListener('pageshow', drawNext)
  }

  function stopLoopRaf(): void {
    if (rafId !== null) {
      cancelAnimationFrame(rafId)
      rafId = null
    }
    lastFrameTime = null
  }

  function step(now: number): void {
    rafId = null
    if (disposed || paused || contextLost || !loopFrame) return
    const dt =
      lastFrameTime === null
        ? 0
        : Math.min(MAX_FRAME_DT, Math.max(0, (now - lastFrameTime) / 1000))
    lastFrameTime = now
    const fn = loopFrame
    fn(dt, now)
    if (!disposed && !paused && !contextLost && loopFrame === fn && rafId === null) {
      rafId = requestAnimationFrame(step)
    }
  }

  /**
   * Every shader is started here, before the first frame asks for one. Drawing
   * compiles them one at a time and waits for each; started together, the
   * driver works on them side by side. It is at the first frame and not when a
   * game is made, because opening a saved level can build a scene again in
   * between, and a program nothing uses any more is thrown away.
   */
  function draw(scene: THREE.Scene, camera: THREE.Camera): void {
    if (!shadersStarted) {
      shadersStarted = true
      renderer.compile(scene, camera)
    }
    renderer.render(scene, camera)
  }

  function resumeRendering(): void {
    if (disposed || paused || contextLost) return
    if (needsRedraw && last) {
      needsRedraw = false
      draw(last.scene, last.camera)
      drawNext()
    }
    if (loopFrame && rafId === null) {
      lastFrameTime = null
      rafId = requestAnimationFrame(step)
    }
  }

  function applySize() {
    // `clientWidth` rather than `getBoundingClientRect`: a CSS transform on an
    // ancestor would scale the rect and ask for a drawing buffer that does not
    // match the pixels the element actually occupies.
    const w = Math.max(1, parent.clientWidth)
    const h = Math.max(1, parent.clientHeight)
    if (w === width && h === height) return
    width = w
    height = h
    // A canvas given a size is blank until it is drawn on.
    drawNext()

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO))
    renderer.setSize(w, h, false)

    for (const camera of tracked) {
      if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
        const perspective = camera as THREE.PerspectiveCamera
        perspective.aspect = w / h
        perspective.updateProjectionMatrix()
      } else {
        // An orthographic camera has no aspect of its own: its frustum is in
        // world units, so the height is kept and the width follows the canvas.
        // Games set the height they want by assigning top/bottom before
        // tracking; this preserves that and only ever rewrites left/right.
        const ortho = camera as THREE.OrthographicCamera
        const halfHeight = (ortho.top - ortho.bottom) / 2
        const halfWidth = halfHeight * (w / h)
        ortho.left = -halfWidth
        ortho.right = halfWidth
        ortho.updateProjectionMatrix()
      }
    }
    if (paused || contextLost) needsRedraw = true
    onResize?.(w, h)
  }

  function onContextLost(e: Event): void {
    e.preventDefault()
    if (disposed || contextLost) return
    contextLost = true
    needsRedraw = true
    stopLoopRaf()
    if (typeof __PLAYABLES__ !== 'undefined' && __PLAYABLES__) {
      logError()
    }
  }

  function onContextRestored(): void {
    if (disposed || !contextLost) return
    contextLost = false
    needsRedraw = true
    resumeRendering()
  }

  canvas.addEventListener('webglcontextlost', onContextLost)
  canvas.addEventListener('webglcontextrestored', onContextRestored)

  const unPauseChange =
    typeof __PLAYABLES__ !== 'undefined' && __PLAYABLES__
      ? onPauseChange((nextPaused) => {
          if (disposed || paused === nextPaused) return
          paused = nextPaused
          syncPauseDom()
          if (paused) {
            stopLoopRaf()
          } else {
            resumeRendering()
          }
        })
      : () => {}

  // A ResizeObserver, not a window `resize` listener. The parent can change
  // size without the window doing so — a sidebar opening, an orientation
  // change that keeps the same area, the element itself being restyled — and
  // a window listener sleeps through all of it.
  const observer = new ResizeObserver(applySize)
  observer.observe(parent)
  applySize()

  return {
    renderer,
    overlay,
    size: () => ({ width, height }),
    track(camera) {
      tracked.push(camera)
      applySize()
      // `applySize` returns early when the size has not changed, which on the
      // first call after construction it usually has not — so a camera
      // registered later would keep whatever aspect it was built with.
      if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
        const perspective = camera as THREE.PerspectiveCamera
        perspective.aspect = width / height
        perspective.updateProjectionMatrix()
      }
    },
    render(scene, camera) {
      last = { scene, camera }
      if (disposed || paused || contextLost) {
        needsRedraw = true
        return
      }
      if (stillness && !stillness.mustDraw(scene, camera)) return
      needsRedraw = false
      draw(scene, camera)
    },
    loop(frame) {
      stopLoopRaf()
      if (disposed) return () => {}
      loopFrame = frame
      if (!paused && !contextLost) {
        rafId = requestAnimationFrame(step)
      }
      return () => {
        if (loopFrame !== frame) return
        loopFrame = null
        stopLoopRaf()
      }
    },
    readPixels() {
      // The buffer is only defined until the frame is composited, and a check
      // calls this from a task of its own, long after. So draw the last frame
      // again here and read it before returning. It is the same scene through
      // the same camera, so it is the picture the player was shown, as it
      // stands now. Every game renders once a frame, to the screen, through
      // `render`; one that drew several passes would need more than this.
      if (last) renderer.render(last.scene, last.camera)
      // A check may have staged what it read, and it is on screen now.
      drawNext()
      const gl = renderer.getContext()
      const w = gl.drawingBufferWidth
      const h = gl.drawingBufferHeight
      const data = new Uint8Array(w * h * 4)
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data)
      return { data, width: w, height: h }
    },
    dispose() {
      if (disposed) return
      disposed = true
      loopFrame = null
      stopLoopRaf()
      unPauseChange()
      canvas.removeEventListener('webglcontextlost', onContextLost)
      canvas.removeEventListener('webglcontextrestored', onContextRestored)
      if (stillness) {
        document.removeEventListener('visibilitychange', drawNext)
        window.removeEventListener('pageshow', drawNext)
      }
      if (paused) {
        paused = false
        syncPauseDom()
      }
      observer.disconnect()
      renderer.dispose()
      canvas.remove()
      overlay.remove()
    },
  }
}
