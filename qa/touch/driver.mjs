// A phone-shaped browser with real, trusted touch.
//
// Playwright's own helpers cannot express what these games need. `mouse` is
// not touch at all; `page.touchscreen.tap` is a single contact with no drag;
// and PointerEvents dispatched from `evaluate()` are untrusted, so
// `setPointerCapture` rejects them — and pointer capture is precisely the
// mechanism shared/dpad.ts is built on. CDP's Input.dispatchTouchEvent
// produces genuine trusted touch, so capture, the dead zone and the edge slop
// all behave the way they do under a thumb.
import { chromium } from 'playwright-core'
import { browserLaunchOptions } from '../harness.mjs'

/** A mid-size phone in portrait — the case the on-screen controls exist for. */
export const PHONE = { width: 390, height: 844 }

/** Base URL of the games, without a trailing game segment. */
export const BASE_URL = process.env.QA_URL ?? `http://localhost:${process.env.QA_PORT ?? '5178'}/games/`

export function gameUrl(name) {
  return new URL(`${name}/`, BASE_URL.endsWith('/') ? BASE_URL : `${BASE_URL}/`).toString()
}

const AUDIO_PROBE = `
/**
 * Listens to what the games actually put out, for #136.
 *
 * Three touch suites check the sound control by asserting the *label* changed,
 * and nothing anywhere asserted a sound. \`playBlip\` wired to nothing, a context
 * left suspended, a master gain stuck at 0, or a toggle that flips the label and
 * not the gain — every one of those passed. The last is the sharp case, because
 * a label changing is exactly what a broken toggle also does.
 *
 * So this measures the signal rather than the intent. Installed before any page
 * script runs, it replaces the \`destination\` getter every game reaches for with
 * an \`AnalyserNode\` that forwards to the real output, and keeps the peak RMS
 * seen since the last reset.
 *
 * An analyser rather than a count of \`createOscillator\` calls, deliberately:
 * counting calls measures what the game meant to do, and a master gain at 0 —
 * which is what a half-wired mute looks like — leaves the count untouched and
 * the room silent. The samples are the only thing that knows the difference.
 *
 * It is a pass-through, so nothing about what a player would hear changes; and
 * it exists only under this driver, never in a shipped page.
 *
 * Peak-held rather than sampled on demand: the shortest sound in the repo is a
 * 55 ms ring clear, so a single read after the fact would usually land in
 * silence and report a game that had just made a noise as mute.
 */
;(() => {
  try {
    const proto = window.BaseAudioContext?.prototype ?? window.AudioContext?.prototype
    if (!proto) return
    const real = Object.getOwnPropertyDescriptor(proto, 'destination')
    if (!real?.get) return

    /** Samples per RMS reading — the size AUDIBLE was calibrated at. */
    const WINDOW = 2048
    /** Samples of history read each tick: the largest an analyser holds. */
    const HISTORY = 32768
    const state = { analysers: [], peak: 0, contexts: 0, resetAt: new Map() }
    window.__audio = {
      /** Peak RMS across every context since the last reset, up to now. */
      peak() {
        // Not only what the frames have read: a page too busy to draw one
        // since the reset has read nothing, and that is not silence.
        read()
        return state.peak
      },
      /** How many contexts the page built — 0 means nothing even tried. */
      contexts: () => state.contexts,
      reset() {
        state.peak = 0
        // Each analyser holds 0.7 s of history, so without this the first
        // read after a reset would count sound from before it — a mute check
        // would hear the game as it was before the mute.
        for (const a of state.analysers) state.resetAt.set(a, a.context.currentTime)
      },
    }

    Object.defineProperty(proto, 'destination', {
      configurable: true,
      get() {
        const output = real.get.call(this)
        // \`createAnalyser\` can reach for \`destination\` itself; without this the
        // getter recurses until the stack gives out.
        if (this.__probing) return output
        if (!this.__probe) {
          this.__probing = true
          try {
            const analyser = this.createAnalyser()
            analyser.fftSize = HISTORY
            analyser.connect(output)
            this.__probe = analyser
            state.analysers.push(analyser)
            state.contexts++
          } catch {
            this.__probe = null
          } finally {
            this.__probing = false
          }
        }
        return this.__probe ?? output
      },
    })

    // Each tick reads the analyser's whole history — about 0.7 s, the most an
    // AnalyserNode keeps — and takes the loudest WINDOW-sample stretch in it.
    // It used to read one WINDOW per animation frame, which covered the
    // timeline only while frames came faster than a window lasts (~45 ms). On
    // a machine rendering WebGL in software, at 10 frames a second, it covered
    // under half of it, and a short blip could fall between two reads: Tube
    // Runner's retry blip read 0.0000 under load. The measure is unchanged —
    // RMS over WINDOW samples, which is what AUDIBLE is calibrated against —
    // and now no sound is missed unless frames are 0.7 s apart.
    const buf = new Float32Array(HISTORY)
    const read = () => {
      for (const a of state.analysers) {
        try {
          a.getFloatTimeDomainData(buf)
        } catch {
          continue
        }
        // Only what was heard since the last reset: the history ends now, so
        // the newest samples are at the end and the reset falls this far back.
        const since = (a.context.currentTime - (state.resetAt.get(a) ?? 0)) * a.context.sampleRate
        const from = Math.max(0, buf.length - Math.floor(since))
        for (let end = buf.length; end - WINDOW >= from; end -= WINDOW) {
          let sum = 0
          for (let i = end - WINDOW; i < end; i++) sum += buf[i] * buf[i]
          const rms = Math.sqrt(sum / WINDOW)
          if (rms > state.peak) state.peak = rms
        }
      }
    }
    const tick = () => {
      read()
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  } catch {
    // A driver that breaks the page it is measuring is worse than one that
    // measures nothing, and \`window.__audio\` being absent is a loud failure in
    // the checks that use it.
  }
})()

`

let sharedBrowser = null

/**
 * Connects to the runner's shared Chromium server when `QA_BROWSER_WS` is set,
 * or launches a standalone browser otherwise. Callers own `browser.close()`.
 */
export async function openBrowser() {
  try {
    return process.env.QA_BROWSER_WS
      ? await chromium.connect(process.env.QA_BROWSER_WS)
      : await chromium.launch(browserLaunchOptions())
  } catch (e) {
    throw new Error(
      'could not start a browser for the touch run. Set QA_BROWSER to a ' +
        `Chromium binary, or install Chrome.\n  underlying error: ${e.message}`,
    )
  }
}

async function getSharedBrowser() {
  if (sharedBrowser?.isConnected()) return sharedBrowser
  sharedBrowser = await openBrowser()
  return sharedBrowser
}

/**
 * @param url the game to open
 * @param options.reducedMotion 'reduce' to emulate the media preference (#138)
 */
export async function launchTouch(url, options = {}) {
  const realBrowser = await getSharedBrowser()
  const context = await realBrowser.newContext({
    // A check may ask for another size: the crop #183 fixed was worst on a
    // short screen.
    viewport: options.viewport ?? PHONE,
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 3,
    // Emulated at the context, so `matchMedia` answers before any game script
    // runs — `shared/motion.ts` is read during `create()` in two of the four
    // games, and a preference applied after load would arrive too late.
    ...(options.reducedMotion ? { reducedMotion: options.reducedMotion } : {}),
  })
  // Installed before any page script, so the games' own `new AudioContext()`
  // already sees the patched `destination`. See `AUDIO_PROBE`.
  await context.addInitScript(AUDIO_PROBE)
  const page = await context.newPage()
  // Playwright gives a page 30 s to load. A dev server's first page can take
  // longer while the machine is busy, and that lost the whole suite, twice in
  // one baseline run. This only decides how late a dead page is reported.
  page.setDefaultNavigationTimeout(120_000)
  const log = []
  page.on('pageerror', (e) => log.push({ kind: 'pageerror', text: e.message }))
  page.on('console', (m) => {
    // "Failed to load resource" is the console echo of a failed request, and
    // it carries no URL — so it cannot be told apart from a third-party
    // failure here. The requestfailed handler below does that properly, by
    // origin, which is why dropping these is safe rather than blind.
    //
    // Chrome's own audio thread giving up on a busy machine is not the game's
    // error either. A game left silent by it still fails the checks that listen.
    const chromeAudio = m.text().startsWith('The AudioContext encountered an error from the audio device')
    if (m.type() === 'error' && !chromeAudio && !m.text().startsWith('Failed to load resource')) {
      log.push({ kind: 'console.error', text: m.text() })
    }
  })
  // Every failed request is the game's problem now.
  //
  // This used to ignore anything not from the game's own origin, because the
  // analytics tag was the one third party on these pages and an offline or
  // proxied machine fails it on every run — so the suite had to look past it.
  // #102 removed the tag, so nothing external is requested at all and the
  // filter would only be hiding a genuine regression. Measured: a clean run
  // across all five games now reports zero failed requests of any origin.
  //
  // Without *some* handler here the suite noticed nothing at all: the console
  // echo above is dropped wholesale, so a 404 on a game asset passed silently.
  page.on('requestfailed', (req) => {
    // ERR_ABORTED is a cancellation, not a failure — a reload cancels
    // in-flight requests, and the Static suite reloads to seed its save.
    const why = req.failure()?.errorText ?? 'unknown'
    if (why.includes('ERR_ABORTED')) return
    log.push({ kind: 'requestfailed', text: `${req.url()} — ${why}` })
  })
  // A 404 on a game asset is *not* a requestfailed — that fires for network
  // failures, not error statuses, so a missing sprite or map used to sail
  // through both suites silently. Same-origin error statuses are always the
  // game's problem. Measured across all five games: a clean run produces none.
  page.on('response', (res) => {
    if (!res.url().startsWith(new URL(BASE_URL).origin)) return
    if (res.status() < 400) return
    log.push({ kind: 'badstatus', text: `${res.status()} ${res.url()}` })
  })

  const cdp = await context.newCDPSession(page)

  // The games only publish window.__game when asked (#98).
  const u = new URL(url)
  u.searchParams.set('qa', '1')
  await page.goto(u.toString(), { waitUntil: 'load' })

  // Multi-touch. A platformer needs a thumb parked on the d-pad while the
  // other hand taps A or B, so contacts are tracked here and the live set is
  // re-sent on every event.
  const live = new Map()
  const points = () => [...live.entries()].map(([id, p]) => ({ x: p.x, y: p.y, id }))

  const hand = {
    async down(id, x, y) {
      live.set(id, { x, y })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points() })
    },
    async move(id, x, y) {
      live.set(id, { x, y })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points() })
    },
    async up(id) {
      const p = live.get(id)
      if (!p) return
      live.delete(id)
      // touchEnd carries the contacts being *released*, not the ones that
      // remain. Sending the remainder lifts the wrong finger — which presents
      // exactly like the game dropping a held direction, and cost an
      // afternoon before it was spotted.
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [{ x: p.x, y: p.y, id }],
      })
    },
    /**
     * Wait until the page has been handed the moves sent so far.
     *
     * A touch move is delivered with the next frame, not when it is sent. A
     * check that reads the game straight after `move` passes at 60 frames a
     * second and, on a slow renderer, reads the position before the move: a
     * 120 pixel drag measured as 50. Two frames is one to deliver and one for
     * the game to act on it.
     */
    async settle() {
      await settle(page)
    },
    /** Press, hold, release: the shape of a normal button press. */
    async tap(id, x, y, holdMs = 120) {
      await hand.down(id, x, y)
      await page.waitForTimeout(holdMs)
      await hand.up(id)
      await page.waitForTimeout(60)
    },
    /** Lift everything still down. */
    async release() {
      for (const id of [...live.keys()]) await hand.up(id)
    },
  }

  // Close only this isolated context so the browser process stays warm across
  // calls; `qa/touch/run.mjs` shuts down the shared browser server on exit.
  const browser = { close: () => context.close().catch(() => {}) }
  return { browser, context, page, cdp, hand, log }
}

/** Centre point of a selector, in client coordinates. */
export async function centreOf(page, selector) {
  const box = await page.locator(selector).boundingBox()
  if (!box) throw new Error(`no element matching ${selector}`)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box }
}

/**
 * A point on the canvas, from normalised 0..1 coordinates.
 *
 * The counterpart to `canvasSpace` in `grid.mjs` for games that are not
 * 160 pixels wide. A standalone 3D game (#118) sizes its canvas to whatever
 * the viewport gives it, so a suite cannot convert game-space to client-space
 * the way the GameBoy games can — but it can still say "a third of the way
 * across, near the bottom", which is what a gesture is actually described in.
 */
export async function canvasPoint(page, nx, ny, selector = 'canvas') {
  const box = await page.locator(selector).boundingBox()
  if (!box) throw new Error(`no element matching ${selector}`)
  return { x: box.x + box.width * nx, y: box.y + box.height * ny, box }
}

/**
 * The GameBoy shell's controls, with a helper for aiming at a d-pad arm.
 *
 * The five Phaser games and the two GameBoy-styled 3D ones share this markup,
 * so one lookup serves those suites. Standalone 3D games (#118) have none of
 * it — no pad, no A/B, no system buttons — and drive `canvasPoint` above
 * against their own gestures instead.
 */
export async function controls(page) {
  const pad = await centreOf(page, '.d-pad')
  const third = pad.box.width / 3
  return {
    pad,
    A: await centreOf(page, '.a-btn[data-key="KeyZ"]'),
    B: await centreOf(page, '.a-btn[data-key="KeyX"]'),
    arm: (dir) =>
      ({
        ArrowUp: { x: pad.x, y: pad.y - third },
        ArrowDown: { x: pad.x, y: pad.y + third },
        ArrowLeft: { x: pad.x - third, y: pad.y },
        ArrowRight: { x: pad.x + third, y: pad.y },
      })[dir],
  }
}

/** Touch ids, named so a two-handed sequence reads as one. */
export const PAD = 1
export const ACT = 2

/** Minimal pass/fail collector shared by the suites. */
export function checker() {
  const results = []
  return {
    check(name, ok, note) {
      results.push(!!ok)
      console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
    },
    /** Page and console errors count as failures, same as the static suite. */
    finish(log) {
      if (log?.length) {
        console.log(`  FAIL page reported errors — ${JSON.stringify(log)}`)
        results.push(false)
      }
      return results.every(Boolean)
    },
  }
}

/** Two frames of the page: one to deliver an input, one for the game to act on it. */
export async function settle(page) {
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  )
}

/**
 * Reads until `ok(value)` or `ms` is up, and returns the last value read.
 *
 * For something the game is about to do. A wait of 120 ms and one reading asks
 * how fast this machine is as well: at a few frames a second the press has not
 * been seen yet, or what it did is already over.
 */
export async function until(read, ok, ms = 3000) {
  const deadline = Date.now() + ms
  for (;;) {
    const value = await read()
    if (ok(value) || Date.now() > deadline) return value
    await new Promise((r) => setTimeout(r, 15))
  }
}

/**
 * Writes down the player's body on every frame from now on, in the page.
 *
 * Start it before the press. A jump's rise is a fraction of a second, and on a
 * busy machine it can be over between two reads from out here: Windup's was,
 * in 5 of 48 loads with the CPU kept busy. What it returns waits for a frame
 * that was `ok`, and gives that frame, or the last one if none was.
 */
export async function recordBody(page, scene) {
  await page.evaluate((key) => {
    const frames = (window.__body = [])
    const until = performance.now() + 15000
    const tick = () => {
      const s = window.__game.scene.getScene(key)
      const b = s.player?.body
      if (b) {
        frames.push({ vx: b.velocity.x, vy: b.velocity.y, grounded: b.blocked.down, jumpsLeft: s.jumpsLeft })
      }
      if (window.__body === frames && performance.now() < until) requestAnimationFrame(tick)
    }
    tick()
  }, scene)
  return async (ok, ms = 3000) => {
    const frames = await until(() => page.evaluate(() => window.__body), (all) => all.some(ok), ms)
    return frames.find(ok) ?? frames.at(-1)
  }
}

/** Peak RMS the page has put out since `resetAudio`, and how many contexts exist. */
export async function audioPeak(page) {
  return page.evaluate(() => {
    if (!window.__audio) return { missing: true }
    return { peak: window.__audio.peak(), contexts: window.__audio.contexts() }
  })
}

/**
 * The same reading, for a sound that is meant to be there: listens until it is
 * heard, and gives up after `ms`.
 *
 * A fixed wait and one reading failed five checks in one run of a loaded
 * machine, each with a peak of exactly 0: the sound was not late by design,
 * the audio thread had simply not been run yet. A silent game is still caught,
 * only later. Never use it to show that something is silent.
 */
export async function heard(page, ms = 8000) {
  const until = Date.now() + ms
  for (;;) {
    const got = await audioPeak(page)
    if (got.missing || got.peak >= AUDIBLE || Date.now() > until) return got
    await page.waitForTimeout(50)
  }
}

/** Zeroes the peak hold, so the next reading covers only what follows it. */
export async function resetAudio(page) {
  await page.evaluate(() => window.__audio?.reset())
}

/**
 * The peak RMS above which the page is making a sound rather than not.
 *
 * Calibrated, not chosen. Peak RMS through `AUDIO_PROBE` while each game is
 * playing normally, against the same measurement with its sound turned off:
 *
 *   game            playing   muted
 *   anomaly-room     0.0162     0
 *   tube-runner      0.0286     0
 *   tower-stacker    0.0866     0
 *
 * 0.004 sits a factor of four below the quietest game that is audible and well
 * clear of the silence, which is exact in all three.
 */
export const AUDIBLE = 0.004

/**
 * How long to wait after the mute control before measuring silence.
 *
 * Not padding. Anomaly Room fades its master gain with
 * `setTargetAtTime(0, now, 0.05)`, which approaches zero exponentially and
 * never arrives, and its drone is continuous — so a check that zeroes the peak
 * hold the instant the button is clicked measures the *ramp* and reports a leak.
 * It read 2.9e-3 that way, most of the way to `AUDIBLE`, which would have
 * looked like a flaky threshold rather than a mismeasurement. At 300 ms — six
 * time constants — every game reads exactly 0.
 */
export const MUTE_SETTLE_MS = 300

/**
 * Checks a game's sound control by listening to it (#136).
 *
 * The three suites with a sound button each asserted that its *label* changed,
 * and nothing asserted a sound. That passes for a `playBlip` wired to nothing,
 * a context left suspended, a master gain stuck at 0, and — the sharp case — a
 * toggle that flips the label and not the gain, because a label changing is
 * exactly what a broken toggle also does.
 *
 * `play` is the game's own way of making a noise, supplied by the caller: the
 * driver has no idea which gesture is loud in which game, and guessing is how a
 * check ends up asserting silence against a game nobody asked to make a sound.
 *
 * Shared rather than copied into three suites because `MUTE_SETTLE_MS` is a
 * trap worth solving once.
 */
export async function checkSound({ page, check, selector, play, toggle, label }) {
  // A selector covers the three standalone games, whose control is a button
  // whose text is its state. `toggle` and `label` cover the rest (#142): a
  // control that is a key or a menu item, and a state read off the game.
  const text =
    label ?? (() => page.evaluate((s) => document.querySelector(s)?.textContent, selector))
  const click = toggle ?? (() => page.evaluate((s) => document.querySelector(s).click(), selector))
  const measure = async (read) => {
    await resetAudio(page)
    await play()
    return read(page)
  }

  const on = await text()
  const loud = await measure(heard)
  check(
    'the game makes a sound at all',
    !loud.missing && loud.peak >= AUDIBLE,
    loud.missing
      ? 'window.__audio is absent — the probe did not install'
      : `peak ${loud.peak.toFixed(4)} over ${loud.contexts} context(s), floor ${AUDIBLE}`,
  )

  await click()
  const off = await text()
  check('the control reports it off', off !== on, `${on} -> ${off}`)
  await page.waitForTimeout(MUTE_SETTLE_MS)
  const quiet = await measure(audioPeak)
  check(
    'and nothing comes out of it',
    quiet.peak < AUDIBLE,
    `peak ${quiet.peak.toExponential(2)} against floor ${AUDIBLE}`,
  )

  await click()
  check('the control reports it back on', (await text()) === on, on)
  await page.waitForTimeout(MUTE_SETTLE_MS)
  const again = await measure(heard)
  check(
    'and the sound comes back',
    again.peak >= AUDIBLE,
    `peak ${again.peak.toFixed(4)} — a mute that cannot be undone passes the label checks too`,
  )
}
