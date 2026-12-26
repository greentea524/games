// Headless Chromium QA harness for YouTube Playables bundles (#235).
//
// Serves `dist-playables/<game>/` (or any staged folder) from a strict static
// HTTP server (real 404s, YouTube's exact CSP header including `sandbox`),
// frames it inside a cross-origin host page, answers
// `https://www.youtube.com/game_api/v1` with an instrumented mock `ytgame`
// SDK, and provides generic Playables checks plus reusable helpers (mouse
// alone, touch alone, mid-play resize, saveData inspection) for game suites.
import fs from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { chromium } from 'playwright-core'
import { browserLaunchOptions } from '../harness.mjs'
import { AUDIBLE, MUTE_SETTLE_MS } from '../touch/driver.mjs'

export { AUDIBLE, MUTE_SETTLE_MS }

export const SDK_URL = 'https://www.youtube.com/game_api/v1'

/**
 * Exact Content-Security-Policy header published in YouTube's Playables Test
 * Suite Guide, including `sandbox allow-pointer-lock allow-same-origin allow-scripts`.
 */
export const YOUTUBE_CSP =
  "default-src 'none'; " +
  "script-src 'report-sample' 'self' 'unsafe-eval' 'unsafe-inline' blob: " +
  'https://www.youtube.com/game_api/v0 https://www.youtube.com/game_api/v0/ ' +
  'https://www.youtube.com/game_api/v1 https://www.youtube.com/game_api/v1/; ' +
  "object-src 'none'; " +
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
  "img-src 'self' blob: data:; " +
  "media-src 'self' blob:; " +
  "font-src 'self' data: https://fonts.googleapis.com https://fonts.gstatic.com; " +
  "connect-src 'self' blob: data:; " +
  'sandbox allow-pointer-lock allow-same-origin allow-scripts; ' +
  "base-uri 'self'; " +
  "manifest-src 'self'; " +
  "worker-src 'self' blob:"

/** Required Playables layout viewports after a 0x0 initial boot (#235). */
export const PLAYABLES_VIEWPORTS = [
  { width: 390, height: 844, label: '390x844 (portrait phone)' },
  { width: 844, height: 390, label: '844x390 (landscape phone)' },
  { width: 700, height: 700, label: '700x700 (square)' },
  { width: 225, height: 800, label: '225x800 (narrow)' },
  { width: 1600, height: 450, label: '1600x450 (ultrawide)' },
]

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.map': 'application/json; charset=utf-8',
}

/**
 * Generates the JavaScript served for `https://www.youtube.com/game_api/v1`.
 *
 * Exposes `window.ytgame` matching the v1 SDK surface and `window.__ytMock`
 * for the QA harness to inspect calls, release/fail `loadData()`, and drive
 * `onPause`, `onResume`, and `onAudioEnabledChange`.
 */
export function buildMockSdkScript({
  initialAudioEnabled = true,
  loadDataMode = 'resolve',
  initialData = '',
} = {}) {
  const cfg = JSON.stringify({ initialAudioEnabled, loadDataMode, initialData })
  return `;(() => {
  const cfg = ${cfg};
  let audioEnabled = Boolean(cfg.initialAudioEnabled);
  let paused = false;
  let loadState = 'idle'; // 'idle' | 'pending' | 'resolved' | 'failed'
  const pendingLoads = [];
  const pauseListeners = new Set();
  const resumeListeners = new Set();
  const audioListeners = new Set();
  const readyOrder = [];
  const calls = [];
  const saveDataCalls = [];
  const sendScoreCalls = [];
  let firstFrameReadyCount = 0;
  let gameReadyCount = 0;
  let loadDataCount = 0;
  let logErrorCount = 0;
  let logWarningCount = 0;
  let storedData = String(cfg.initialData ?? '');

  function record(method, extra) {
    calls.push({ method, t: performance.now(), ...(extra || {}) });
  }

  window.ytgame = {
    IN_PLAYABLES_ENV: true,
    SDK_VERSION: '1.0.0-qa-mock',
    game: {
      firstFrameReady() {
        firstFrameReadyCount += 1;
        readyOrder.push('firstFrameReady');
        record('firstFrameReady');
      },
      gameReady() {
        gameReadyCount += 1;
        readyOrder.push('gameReady');
        record('gameReady');
      },
      loadData() {
        loadDataCount += 1;
        record('loadData');
        if (cfg.loadDataMode === 'reject') {
          loadState = 'failed';
          return Promise.reject(new Error('mock loadData rejected'));
        }
        if (cfg.loadDataMode === 'hold' && loadState !== 'resolved' && loadState !== 'failed') {
          loadState = 'pending';
          return new Promise((resolve, reject) => {
            pendingLoads.push({ resolve, reject });
          });
        }
        loadState = 'resolved';
        return Promise.resolve(storedData);
      },
      saveData(data) {
        const entry = {
          data: typeof data === 'string' ? data : String(data),
          isString: typeof data === 'string',
          loadState,
          beforeLoadResolved: loadState !== 'resolved',
          afterLoadFailed: loadState === 'failed',
        };
        saveDataCalls.push(entry);
        if (typeof data === 'string' && loadState === 'resolved') storedData = data;
        record('saveData', { bytes: entry.data.length, loadState });
        return Promise.resolve();
      },
    },
    system: {
      isAudioEnabled() {
        record('isAudioEnabled');
        return audioEnabled;
      },
      onAudioEnabledChange(cb) {
        record('onAudioEnabledChange');
        if (typeof cb === 'function') audioListeners.add(cb);
        return () => audioListeners.delete(cb);
      },
      onPause(cb) {
        record('onPause');
        if (typeof cb === 'function') pauseListeners.add(cb);
        return () => pauseListeners.delete(cb);
      },
      onResume(cb) {
        record('onResume');
        if (typeof cb === 'function') resumeListeners.add(cb);
        return () => resumeListeners.delete(cb);
      },
    },
    engagement: {
      sendScore(score) {
        const value = score && typeof score === 'object' ? score.value : undefined;
        sendScoreCalls.push({ value, type: typeof value });
        record('sendScore', { value });
        return Promise.resolve();
      },
    },
    health: {
      logError() {
        logErrorCount += 1;
        record('logError');
      },
      logWarning() {
        logWarningCount += 1;
        record('logWarning');
      },
    },
  };

  window.__ytMock = {
    resolveLoad(data) {
      if (data !== undefined) storedData = String(data);
      loadState = 'resolved';
      cfg.loadDataMode = 'resolve';
      while (pendingLoads.length) {
        const p = pendingLoads.shift();
        p.resolve(storedData);
      }
    },
    rejectLoad(msg = 'mock loadData failed') {
      loadState = 'failed';
      cfg.loadDataMode = 'reject';
      while (pendingLoads.length) {
        const p = pendingLoads.shift();
        p.reject(new Error(msg));
      }
    },
    firePause() {
      paused = true;
      for (const fn of [...pauseListeners]) fn();
    },
    fireResume() {
      paused = false;
      for (const fn of [...resumeListeners]) fn();
    },
    setAudioEnabled(enabled) {
      audioEnabled = Boolean(enabled);
      for (const fn of [...audioListeners]) fn(audioEnabled);
    },
    lastSavedData() {
      return saveDataCalls.length ? saveDataCalls[saveDataCalls.length - 1].data : null;
    },
    snapshot() {
      return {
        audioEnabled,
        paused,
        loadState,
        pendingLoadCount: pendingLoads.length,
        firstFrameReadyCount,
        gameReadyCount,
        readyOrder: [...readyOrder],
        loadDataCount,
        saveDataCalls: saveDataCalls.map((s) => ({ ...s })),
        sendScoreCalls: sendScoreCalls.map((s) => ({ ...s })),
        logErrorCount,
        logWarningCount,
        pauseListeners: pauseListeners.size,
        resumeListeners: resumeListeners.size,
        audioListeners: audioListeners.size,
      };
    },
  };
})();`
}

/**
 * Installed via `context.addInitScript` before any game code runs.
 * Only instruments the game iframe (`window !== window.top`):
 *   - Web Audio `AnalyserNode` peak RMS + live `AudioContext` state tracking
 *   - `Storage.prototype` instrumentation (`localStorage` & `sessionStorage`)
 *   - Game timer (`setTimeout`/`setInterval`) and `requestAnimationFrame` fire counters
 *   - CSP `securitypolicyviolation` listener and `window.open` guard
 *   - Synthetic `visibilitychange` helper (`setHidden`)
 */
const PLAYABLES_INIT_PROBE = `;(() => {
  if (window === window.top) return;

  const realRaf = window.requestAnimationFrame.bind(window);
  const realSetTimeout = window.setTimeout.bind(window);
  const realSetInterval = window.setInterval.bind(window);

  // 1. Audio RMS probe (same calibrated WINDOW/HISTORY as qa/touch/driver.mjs)
  //    plus AudioContext state tracking.
  try {
    const proto = window.BaseAudioContext?.prototype ?? window.AudioContext?.prototype;
    if (proto) {
      const realDest = Object.getOwnPropertyDescriptor(proto, 'destination');
      if (realDest?.get) {
        const WINDOW = 2048;
        const HISTORY = 32768;
        const state = { analysers: [], contexts: [], peak: 0, resetAt: new Map() };
        window.__audio = {
          peak: () => state.peak,
          contexts: () => state.contexts.length,
          states: () => state.contexts.map((c) => c.state),
          maxTime: () => state.contexts.reduce((m, c) => Math.max(m, c.currentTime || 0), 0),
          reset() {
            state.peak = 0;
            for (const a of state.analysers) state.resetAt.set(a, a.context.currentTime);
          },
        };
        Object.defineProperty(proto, 'destination', {
          configurable: true,
          get() {
            const output = realDest.get.call(this);
            if (this.__probing) return output;
            if (!this.__probe) {
              this.__probing = true;
              try {
                const analyser = this.createAnalyser();
                analyser.fftSize = HISTORY;
                analyser.connect(output);
                this.__probe = analyser;
                state.analysers.push(analyser);
                state.contexts.push(this);
              } catch {
                this.__probe = null;
              } finally {
                this.__probing = false;
              }
            }
            return this.__probe ?? output;
          },
        });
        const buf = new Float32Array(HISTORY);
        const tick = () => {
          for (const a of state.analysers) {
            try {
              a.getFloatTimeDomainData(buf);
            } catch {
              continue;
            }
            const since = (a.context.currentTime - (state.resetAt.get(a) ?? 0)) * a.context.sampleRate;
            const from = Math.max(0, buf.length - Math.floor(since));
            for (let end = buf.length; end - WINDOW >= from; end -= WINDOW) {
              let sum = 0;
              for (let i = end - WINDOW; i < end; i++) sum += buf[i] * buf[i];
              const rms = Math.sqrt(sum / WINDOW);
              if (rms > state.peak) state.peak = rms;
            }
          }
          realRaf(tick);
        };
        realRaf(tick);
      }
    }
  } catch {
    // Missing window.__audio will fail the audio checks loudly.
  }

  // 2. Storage.prototype instrumentation (localStorage & sessionStorage)
  const storageOps = [];
  try {
    const proto = window.Storage?.prototype;
    if (proto) {
      const storageLabel = (inst) => {
        try {
          if (inst === window.localStorage) return 'localStorage';
        } catch {}
        try {
          if (inst === window.sessionStorage) return 'sessionStorage';
        } catch {}
        return 'Storage';
      };
      for (const method of ['getItem', 'setItem', 'removeItem', 'clear', 'key']) {
        const orig = proto[method];
        if (typeof orig !== 'function') continue;
        proto[method] = function (...args) {
          storageOps.push({ storage: storageLabel(this), method, args: args.map(String) });
          return orig.apply(this, args);
        };
      }
      const lenDesc = Object.getOwnPropertyDescriptor(proto, 'length');
      if (lenDesc?.get) {
        Object.defineProperty(proto, 'length', {
          configurable: true,
          get() {
            storageOps.push({ storage: storageLabel(this), method: 'length', args: [] });
            return lenDesc.get.call(this);
          },
        });
      }
    }
  } catch {
    // Ignore restricted Storage environments.
  }

  // 3. Game timer & rAF execution counters (installed after AUDIO_PROBE captured realRaf)
  let timerFires = 0;
  let rafFires = 0;

  window.setTimeout = function (fn, delay, ...args) {
    if (typeof fn === 'function') {
      const wrapped = (...cbArgs) => {
        timerFires += 1;
        return fn(...cbArgs);
      };
      return realSetTimeout(wrapped, delay, ...args);
    }
    return realSetTimeout(fn, delay, ...args);
  };

  window.setInterval = function (fn, delay, ...args) {
    if (typeof fn === 'function') {
      const wrapped = (...cbArgs) => {
        timerFires += 1;
        return fn(...cbArgs);
      };
      return realSetInterval(wrapped, delay, ...args);
    }
    return realSetInterval(fn, delay, ...args);
  };

  window.requestAnimationFrame = function (cb) {
    if (typeof cb === 'function') {
      return realRaf((ts) => {
        rafFires += 1;
        return cb(ts);
      });
    }
    return realRaf(cb);
  };

  // 4. CSP violations & window.open tracking
  const cspViolations = [];
  window.addEventListener('securitypolicyviolation', (e) => {
    cspViolations.push({
      directive: e.violatedDirective,
      blockedURI: e.blockedURI,
    });
  });

  const openCalls = [];
  const origOpen = window.open;
  window.open = function (...args) {
    openCalls.push(args.map(String));
    return origOpen ? origOpen.apply(this, args) : null;
  };

  // 5. Controlled document.hidden override for visibilitychange checks
  let hiddenOverride = null;
  const origHiddenDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');
  if (origHiddenDesc?.get) {
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get() {
        return hiddenOverride !== null ? hiddenOverride : origHiddenDesc.get.call(this);
      },
    });
  }

  window.__qaProbes = {
    resetCounters() {
      timerFires = 0;
      rafFires = 0;
    },
    fireVisibility(hidden) {
      hiddenOverride = Boolean(hidden);
      document.dispatchEvent(new Event('visibilitychange'));
    },
    snapshot() {
      return {
        storageOps: storageOps.map((o) => ({ ...o })),
        timerFires,
        rafFires,
        cspViolations: cspViolations.map((v) => ({ ...v })),
        openCalls: openCalls.map((c) => [...c]),
      };
    },
  };
})();`

/**
 * Starts two local HTTP servers on distinct origins (`127.0.0.1` with separate
 * ephemeral ports):
 *   1. Game server serving `dir` under `mount`, with real 404s and YouTube's
 *      exact CSP header (`YOUTUBE_CSP`) on every response.
 *   2. Cross-origin host page framing the game inside `<iframe name="playable-frame">`.
 */
export async function startPlayablesServers({ dir, mount = '/playables/' }) {
  const normDir = normalize(dir)
  const gameServer = createServer((req, res) => {
    const send = (code, body = '', type = 'text/plain; charset=utf-8') => {
      res.writeHead(code, {
        'content-type': type,
        'content-security-policy': YOUTUBE_CSP,
        'cache-control': 'no-store',
      })
      res.end(body)
    }

    let pathname
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname)
    } catch {
      return send(400, 'bad request')
    }

    if (!pathname.startsWith(mount)) return send(404, 'not found')
    let rel = pathname.slice(mount.length)
    if (rel === '' || rel.endsWith('/')) rel += 'index.html'
    const full = normalize(join(normDir, rel))
    if (!full.startsWith(normDir)) return send(403, 'forbidden')

    let body
    try {
      const stat = fs.statSync(full)
      if (!stat.isFile()) return send(404, 'not found')
      body = fs.readFileSync(full)
    } catch {
      return send(404, 'not found')
    }
    send(200, body, MIME_TYPES[extname(full).toLowerCase()] ?? 'application/octet-stream')
  })

  await new Promise((resolve, reject) => {
    gameServer.on('error', reject)
    gameServer.listen(0, '127.0.0.1', resolve)
  })
  const gameAddr = gameServer.address()
  const gameOrigin = `http://127.0.0.1:${gameAddr.port}`
  const gameUrl = `${gameOrigin}${mount}`

  const hostServer = createServer((req, res) => {
    const reqUrl = new URL(req.url, 'http://127.0.0.1')
    const w = Number(reqUrl.searchParams.get('w') ?? 390)
    const h = Number(reqUrl.searchParams.get('h') ?? 844)
    const gameQuery = reqUrl.searchParams.get('q') ?? ''
    const iframeSrc = gameQuery ? `${gameUrl}?${gameQuery}` : gameUrl

    const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Playables Host Shell</title>
    <style>
      html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #000; overflow: hidden; }
      #frame-wrap { width: ${w}px; height: ${h}px; position: relative; overflow: hidden; }
      #playable-frame { width: 100%; height: 100%; border: 0; display: block; }
    </style>
  </head>
  <body>
    <div id="frame-wrap">
      <iframe id="playable-frame" name="playable-frame" src="${iframeSrc}" allow="autoplay"></iframe>
    </div>
    <script>
      window.__setFrameSize = function(width, height) {
        const wrap = document.getElementById('frame-wrap');
        wrap.style.width = width + 'px';
        wrap.style.height = height + 'px';
      };
    </script>
  </body>
</html>`
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
    res.end(html)
  })

  await new Promise((resolve, reject) => {
    hostServer.on('error', reject)
    hostServer.listen(0, '127.0.0.1', resolve)
  })
  const hostAddr = hostServer.address()
  const hostOrigin = `http://127.0.0.1:${hostAddr.port}`

  return {
    gameOrigin,
    gameUrl,
    hostOrigin,
    hostUrl: `${hostOrigin}/`,
    async stop() {
      await Promise.all([
        new Promise((r) => gameServer.close(r)),
        new Promise((r) => hostServer.close(r)),
      ])
    },
  }
}

/**
 * Loads the game again with its shaders counted, and returns a reader of
 * `{ linked, beforeDraw }`: how many have been made, and how many had been when
 * the first thing was drawn.
 *
 * A frame that compiles a shader, waits for it and goes on to the next holds the
 * start up for all of them in turn; started together, the driver works on them
 * side by side. So a game that calls `renderer.compile` has made them all before
 * it draws, and one that does not has made one.
 */
export async function countShaders(session) {
  await session.page.addInitScript(() => {
    const GL = WebGL2RenderingContext.prototype
    const seen = (window.__shaders = { linked: 0, beforeDraw: null })
    const before = (name, note) => {
      const was = GL[name]
      GL[name] = function (...args) {
        note()
        return was.apply(this, args)
      }
    }
    before('linkProgram', () => seen.linked++)
    for (const draw of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
      before(draw, () => (seen.beforeDraw ??= seen.linked))
    }
  })
  await session.frame.goto(session.frame.url())
  await session.waitForGameReady(8000)
  return () => session.frame.evaluate(() => ({ ...window.__shaders }))
}

/**
 * Launches a Playables bundle inside the cross-origin host iframe under
 * YouTube's CSP and mocked `ytgame` SDK.
 *
 * Returns reusable helpers for both generic and game-specific suites:
 *   - `mouse`: mouse-only iframe-relative input
 *   - `touch`: real CDP touch-only iframe-relative input
 *   - `resizeFrame(w, h)`: mid-play iframe resize
 *   - `sdk`: drive `onPause`, `onResume`, `onAudioEnabledChange`, `resolveLoad`/`rejectLoad`
 *   - `savedData()`: inspect raw and parsed `saveData` payloads
 */
export async function launchPlayables({
  servers,
  frameSize = { width: 390, height: 844 },
  viewport = { width: 1640, height: 920 },
  hasTouch = true,
  isMobile = false,
  sdkOptions = {},
  gameQuery = '',
}) {
  let browser
  try {
    browser = await chromium.launch(browserLaunchOptions())
  } catch (e) {
    throw new Error(
      'could not start Chromium for qa:playables. Set QA_BROWSER or install Chrome.\n' +
        `  underlying error: ${e.message}`,
    )
  }

  const context = await browser.newContext({
    viewport,
    hasTouch,
    isMobile,
    deviceScaleFactor: 2,
  })

  await context.addInitScript(PLAYABLES_INIT_PROBE)

  const log = {
    pageErrors: [],
    consoleErrors: [],
    requestFailures: [],
    badStatuses: [],
    externalRequests: [],
    initialRequestUrls: [],
  }

  const sdkScript = buildMockSdkScript(sdkOptions)
  const gameOrigin = servers.gameOrigin
  const hostOrigin = servers.hostOrigin

  // Intercept every request: answer YouTube SDK with the mock script, allow
  // host/game local origins, and record + block any request to another origin.
  await context.route('**/*', async (route) => {
    const req = route.request()
    const url = req.url()
    if (url === SDK_URL || url === `${SDK_URL}/`) {
      await route.fulfill({
        status: 200,
        contentType: 'application/javascript; charset=utf-8',
        body: sdkScript,
      })
      return
    }
    if (url.startsWith('data:') || url.startsWith('blob:')) {
      await route.continue()
      return
    }
    let origin = ''
    try {
      origin = new URL(url).origin
    } catch {
      await route.abort('blockedbyclient')
      return
    }
    if (origin === hostOrigin || origin === gameOrigin) {
      if (origin === gameOrigin) log.initialRequestUrls.push(url)
      await route.continue()
      return
    }
    log.externalRequests.push(`${req.method()} ${url}`)
    await route.abort('blockedbyclient')
  })

  const page = await context.newPage()
  page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (err) => log.pageErrors.push(err.message))
  page.on('console', (msg) => {
    // Chrome's own audio thread giving up on a busy machine is not the game's
    // error. A game left silent by it still fails the checks that listen.
    const chromeAudio = msg.text().startsWith('The AudioContext encountered an error from the audio device')
    if (msg.type() === 'error' && !chromeAudio && !msg.text().startsWith('Failed to load resource')) {
      log.consoleErrors.push(msg.text())
    }
  })
  page.on('requestfailed', (req) => {
    const url = req.url()
    const why = req.failure()?.errorText ?? 'unknown'
    if (why.includes('ERR_ABORTED') || why.includes('ERR_BLOCKED_BY_CLIENT')) return
    log.requestFailures.push(`${url} — ${why}`)
  })
  page.on('response', (res) => {
    const url = res.url()
    if (!url.startsWith(gameOrigin)) return
    if (res.status() >= 400) log.badStatuses.push(`${res.status()} ${url}`)
  })

  const cdp = await context.newCDPSession(page)

  const params = new URLSearchParams({
    w: String(frameSize.width),
    h: String(frameSize.height),
  })
  if (gameQuery) params.set('q', gameQuery)
  await page.goto(`${servers.hostUrl}?${params.toString()}`, { waitUntil: 'load' })

  const frameEl = page.locator('#playable-frame')
  const frame = page.frame({ name: 'playable-frame' })
  if (!frame) throw new Error('playable-frame iframe was not created')

  async function frameOffset() {
    const box = await frameEl.boundingBox()
    if (!box) throw new Error('playable-frame has no bounding box')
    return box
  }

  // Mouse-only helper (coordinates relative to the game iframe).
  const mouse = {
    async move(x, y) {
      const box = await frameOffset()
      await page.mouse.move(box.x + x, box.y + y)
    },
    async click(x, y, opts) {
      const box = await frameOffset()
      await page.mouse.click(box.x + x, box.y + y, opts)
    },
    async drag(x0, y0, x1, y1, steps = 8) {
      const box = await frameOffset()
      await page.mouse.move(box.x + x0, box.y + y0)
      await page.mouse.down()
      await page.mouse.move(box.x + x1, box.y + y1, { steps })
      await page.mouse.up()
    },
  }

  // Real trusted CDP touch helper (coordinates relative to the game iframe).
  const liveTouches = new Map()
  const touchPoints = () => [...liveTouches.entries()].map(([id, p]) => ({ id, x: p.x, y: p.y }))
  const touch = {
    async down(id, x, y) {
      const box = await frameOffset()
      liveTouches.set(id, { x: box.x + x, y: box.y + y })
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: touchPoints(),
      })
    },
    async move(id, x, y) {
      const box = await frameOffset()
      liveTouches.set(id, { x: box.x + x, y: box.y + y })
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: touchPoints(),
      })
    },
    async up(id) {
      const p = liveTouches.get(id)
      if (!p) return
      liveTouches.delete(id)
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [{ id, x: p.x, y: p.y }],
      })
    },
    async tap(x, y, holdMs = 100, id = 1) {
      await touch.down(id, x, y)
      await page.waitForTimeout(holdMs)
      await touch.up(id)
      await page.waitForTimeout(60)
    },
    async drag(x0, y0, x1, y1, steps = 6, id = 1) {
      await touch.down(id, x0, y0)
      for (let i = 1; i <= steps; i++) {
        const t = i / steps
        await touch.move(id, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)
        await page.waitForTimeout(20)
      }
      await touch.up(id)
      await page.waitForTimeout(60)
    },
    async settle() {
      await frame.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
      )
    },
  }

  async function resizeFrame(width, height) {
    const needW = Math.max(viewport.width, width + 40)
    const needH = Math.max(viewport.height, height + 40)
    if (needW > viewport.width || needH > viewport.height) {
      viewport = { width: needW, height: needH }
      await page.setViewportSize(viewport)
    }
    await page.evaluate(
      ([w, h]) => {
        window.__setFrameSize(w, h)
      },
      [width, height],
    )
    await page.waitForTimeout(120)
    await frame.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    )
  }

  const sdk = {
    snapshot: () => frame.evaluate(() => window.__ytMock?.snapshot() ?? null),
    resolveLoad: (data) => frame.evaluate((d) => window.__ytMock?.resolveLoad(d), data),
    rejectLoad: (msg) => frame.evaluate((m) => window.__ytMock?.rejectLoad(m), msg),
    firePause: () => frame.evaluate(() => window.__ytMock?.firePause()),
    fireResume: () => frame.evaluate(() => window.__ytMock?.fireResume()),
    setAudioEnabled: (enabled) =>
      frame.evaluate((e) => window.__ytMock?.setAudioEnabled(e), enabled),
    lastSavedData: () => frame.evaluate(() => window.__ytMock?.lastSavedData() ?? null),
  }

  const audio = {
    peak: () =>
      frame.evaluate(() =>
        window.__audio
          ? {
              peak: window.__audio.peak(),
              contexts: window.__audio.contexts(),
              states: window.__audio.states(),
              maxTime: window.__audio.maxTime(),
            }
          : { missing: true, peak: 0, contexts: 0, states: [], maxTime: 0 },
      ),
    reset: () => frame.evaluate(() => window.__audio?.reset()),
    /**
     * Waits until the Web Audio render clock has actually advanced by at least
     * `advanceSec` (avoiding cold OS audio-thread startup races on Windows).
     */
    async waitForRender(advanceSec = 0.25, timeoutMs = 10_000) {
      const start = (await audio.peak()).maxTime ?? 0
      const deadline = Date.now() + timeoutMs
      while (Date.now() < deadline) {
        const cur = await audio.peak()
        if ((cur.maxTime ?? 0) >= start + advanceSec) return cur
        await page.waitForTimeout(60)
      }
      return audio.peak()
    },
  }

  const probes = {
    snapshot: () => frame.evaluate(() => window.__qaProbes?.snapshot() ?? null),
    resetCounters: () => frame.evaluate(() => window.__qaProbes?.resetCounters()),
    fireVisibility: (hidden) =>
      frame.evaluate((h) => window.__qaProbes?.fireVisibility(h), hidden),
  }

  async function savedData() {
    const snap = await sdk.snapshot()
    const all = (snap?.saveDataCalls ?? []).map((c) => c.data)
    const last = all.length ? all[all.length - 1] : null
    let parsed = null
    if (typeof last === 'string') {
      try {
        parsed = JSON.parse(last)
      } catch {
        parsed = null
      }
    }
    return { last, all, parsed }
  }

  async function waitForGameReady(timeoutMs = 5000) {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const snap = await sdk.snapshot()
      if (snap && snap.gameReadyCount >= 1) return snap
      await page.waitForTimeout(80)
    }
    return sdk.snapshot()
  }

  return {
    browser,
    context,
    page,
    frame,
    frameEl,
    cdp,
    mouse,
    touch,
    resizeFrame,
    sdk,
    audio,
    probes,
    savedData,
    waitForGameReady,
    log,
    async close() {
      await browser.close()
    },
  }
}

function isValidScoreValue(value) {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER
  )
}

/**
 * Runs every generic #235 Playables compliance check against a built bundle
 * folder (`dist-playables/<game>/` or a staged fixture directory).
 *
 * Counts every check on the final line and returns `{ ok, passed, total, checks }`
 * so a mid-run throw cannot silently pass.
 */
export async function runGenericPlayablesSuite({
  dir,
  name = dir,
  servers: existingServers = null,
  sessions = ['main', 'failed-load', 'muted-start'],
  gameQuery = '',
  interact,
  unmuteKey = 'KeyM',
  // The picture keeps its own shape and is centred across the view, as
  // Lantern Keeper's does. The others draw on the whole of it.
  letterboxed = false,
  quiet = false,
}) {
  const checks = []
  const check = (label, pass, note) => {
    checks.push({ label, pass: Boolean(pass), note })
    if (!quiet) {
      console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${label}${note ? ' — ' + note : ''}`)
    }
  }

  const defaultInteract = async (session) => {
    const box = await session.frameEl.boundingBox()
    if (box && box.width > 0 && box.height > 0) {
      await session.mouse.click(box.width * 0.5, box.height * 0.55)
    }
  }
  const doInteract = interact ?? defaultInteract

  if (!quiet) console.log(`\n### qa:playables: ${name} ###\n`)

  const servers = existingServers ?? (await startPlayablesServers({ dir }))
  const runSession = new Set(sessions)
  try {
    // ------------------------------------------------------------------
    // Session 1: 0x0 start, held loadData, 5 viewports, pause/resume,
    //            visibilitychange, YouTube mute, Esc, exit links, storage
    // ------------------------------------------------------------------
    if (runSession.has('main')) {
      const s1 = await launchPlayables({
        servers,
        frameSize: { width: 0, height: 0 },
        sdkOptions: { initialAudioEnabled: true, loadDataMode: 'hold', initialData: '' },
        gameQuery,
      })

      try {
      // Confirm cross-origin framing and YouTube CSP are genuinely active.
      const envFacts = await s1.frame.evaluate(() => {
        let crossOriginBlocked = false
        try {
          void window.top.location.href
        } catch {
          crossOriginBlocked = true
        }
        return {
          inIframe: window !== window.top,
          crossOriginBlocked,
          inPlayablesEnv: Boolean(window.ytgame?.IN_PLAYABLES_ENV),
        }
      })
      check(
        'runs inside a cross-origin iframe with mocked ytgame SDK',
        envFacts.inIframe && envFacts.crossOriginBlocked && envFacts.inPlayablesEnv,
        `iframe=${envFacts.inIframe}, crossOrigin=${envFacts.crossOriginBlocked}, sdk=${envFacts.inPlayablesEnv}`,
      )

      // While loadData() is held, no saveData() may fire.
      await s1.page.waitForTimeout(350)
      const heldSnap = await s1.sdk.snapshot()
      check(
        'no saveData before loadData resolves',
        (heldSnap?.saveDataCalls.length ?? 0) === 0,
        `saveData calls while held: ${heldSnap?.saveDataCalls.length ?? 0}`,
      )

      // Release loadData and wait for gameReady — still inside the 0x0 frame.
      await s1.sdk.resolveLoad('')
      const readySnap = await s1.waitForGameReady(5000)
      check(
        'firstFrameReady called once before gameReady, and gameReady called once',
        readySnap?.firstFrameReadyCount === 1 &&
          readySnap?.gameReadyCount === 1 &&
          readySnap.readyOrder[0] === 'firstFrameReady' &&
          readySnap.readyOrder[1] === 'gameReady',
        `order=${readySnap?.readyOrder.join(',') ?? 'none'}`,
      )

      // Verify 0x0 startup did not error, then resize through all 5 viewports.
      const zeroSizeErrors = s1.log.pageErrors.length + s1.log.consoleErrors.length
      check(
        'starts cleanly in a 0x0 frame without errors',
        zeroSizeErrors === 0,
        zeroSizeErrors ? `errors=${zeroSizeErrors}` : '0 errors at 0x0',
      )

      const badViewports = []
      for (const vp of PLAYABLES_VIEWPORTS) {
        await s1.resizeFrame(vp.width, vp.height)
        const canvasRect = await s1.frame.evaluate(() => {
          const c = document.querySelector('canvas')
          if (!c) return null
          const r = c.getBoundingClientRect()
          return {
            width: Math.round(r.width),
            height: Math.round(r.height),
            left: r.left,
            top: r.top,
            shape: c.width / c.height,
          }
        })
        const inView =
          canvasRect !== null &&
          canvasRect.width >= 100 &&
          canvasRect.left >= 0 &&
          canvasRect.top >= 0 &&
          canvasRect.top + canvasRect.height <= vp.height &&
          Math.abs(canvasRect.left * 2 + canvasRect.width - vp.width) <= 2 &&
          Math.abs(canvasRect.width / canvasRect.height - canvasRect.shape) <= 0.02
        const okSize = letterboxed
          ? inView
          : canvasRect !== null &&
            Math.abs(canvasRect.width - vp.width) <= 2 &&
            Math.abs(canvasRect.height - vp.height) <= 2
        if (!okSize) {
          badViewports.push(
            `${vp.label}: canvas=${canvasRect ? `${canvasRect.width}x${canvasRect.height}` : 'missing'}`,
          )
        }
      }
      check(
        'resizes cleanly across 390x844, 844x390, 700x700, 225x800 and 1600x450',
        badViewports.length === 0,
        badViewports.length ? badViewports.join('; ') : letterboxed ? 'whole, centred and in shape in all 5' : 'all 5 viewports matched',
      )

      // Return to portrait phone size for interactive checks.
      await s1.resizeFrame(390, 844)

      // No link or button that leaves the bundle.
      const exitOffenders = await s1.frame.evaluate(() => {
        const bad = []
        for (const el of document.querySelectorAll('a, area, button, [role="link"], form')) {
          const tag = el.tagName.toLowerCase()
          const href = el.getAttribute('href') ?? el.getAttribute('action') ?? ''
          const target = el.getAttribute('target') ?? ''
          const cls = el.className && typeof el.className === 'string' ? el.className : ''
          const text = (el.textContent ?? '').trim()
          if (cls.includes('stage3d-back') || /←\s*Games/i.test(text)) {
            bad.push(`<${tag} class="${cls}">${text}</${tag}>`)
            continue
          }
          if (target === '_blank' || target === '_top' || target === '_parent') {
            bad.push(`<${tag} target="${target}">`)
            continue
          }
          if (
            href &&
            (/^(?:https?:|\/\/|mailto:|tel:)/i.test(href) ||
              href.startsWith('/') ||
              href.includes('../'))
          ) {
            bad.push(`<${tag} href="${href}">`)
          }
        }
        return bad
      })
      check(
        'no link or button leaves the bundle',
        exitOffenders.length === 0,
        exitOffenders.length ? exitOffenders.join(', ') : 'none',
      )

      // Cancelable Escape keydown must never be defaultPrevented.
      await doInteract(s1)
      await s1.page.waitForTimeout(200)
      const escResult = await s1.frame.evaluate(() => {
        const synthetic = new KeyboardEvent('keydown', {
          key: 'Escape',
          code: 'Escape',
          cancelable: true,
          bubbles: true,
        })
        const target = document.activeElement || document.body || window
        target.dispatchEvent(synthetic)
        return { syntheticPrevented: synthetic.defaultPrevented }
      })
      // Also test a real Playwright Escape key press with a late bubble listener.
      await s1.frame.evaluate(() => {
        window.__escRealPrevented = false
        window.__escRealSeen = false
        window.__escLateListener = (e) => {
          if (e.key === 'Escape') {
            window.__escRealSeen = true
            if (e.defaultPrevented) window.__escRealPrevented = true
          }
        }
        window.addEventListener('keydown', window.__escLateListener)
      })
      await s1.page.keyboard.press('Escape')
      await s1.page.waitForTimeout(80)
      const escReal = await s1.frame.evaluate(() => {
        window.removeEventListener('keydown', window.__escLateListener)
        return { seen: window.__escRealSeen, prevented: window.__escRealPrevented }
      })
      check(
        'cancelable Escape keydown is never defaultPrevented',
        !escResult.syntheticPrevented && !escReal.prevented,
        `synthetic=${escResult.syntheticPrevented}, real=${escReal.prevented}`,
      )

      // Interact to ensure audio is running before pause checks.
      await s1.audio.reset()
      await doInteract(s1)
      const prePauseAudio = await s1.audio.waitForRender(0.3)
      check(
        'audio is audible before pause checks',
        !prePauseAudio.missing && prePauseAudio.peak >= AUDIBLE,
        `peak=${prePauseAudio.peak.toFixed(4)}, contexts=${prePauseAudio.contexts}, t=${(prePauseAudio.maxTime ?? 0).toFixed(2)}s`,
      )

      // Pause check: no frame drawn for 1s, AudioContext suspended, no timers,
      // HUD button click does nothing, visibilitychange & onAudioEnabledChange(true)
      // do not undo pause.
      const hudButtonInfo = await s1.frame.evaluate(() => {
        window.__qaHudBtnClicks = 0
        const btns = [...document.querySelectorAll('button')]
        const vis = btns.find((b) => {
          const r = b.getBoundingClientRect()
          const st = getComputedStyle(b)
          return r.width > 4 && r.height > 4 && st.display !== 'none' && st.visibility !== 'hidden'
        })
        if (!vis) return null
        vis.addEventListener('click', () => {
          window.__qaHudBtnClicks += 1
        })
        const r = vis.getBoundingClientRect()
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, text: (vis.textContent ?? '').trim() }
      })

      await s1.sdk.firePause()
      await s1.page.waitForTimeout(180)
      await s1.probes.resetCounters()
      await s1.audio.reset()

      // The last frame drawn can reach the screen a while after it was drawn, so
      // the second starts from a picture that has stopped changing by itself.
      let beforePausePng = await s1.frameEl.screenshot()
      for (let i = 0; i < 10; i++) {
        await s1.page.waitForTimeout(100)
        const next = await s1.frameEl.screenshot()
        const still = Buffer.compare(beforePausePng, next) === 0
        beforePausePng = next
        if (still) break
      }

      // Try to break pause via visibilitychange, onAudioEnabledChange(true), and HUD click.
      await s1.probes.fireVisibility(true)
      await s1.probes.fireVisibility(false)
      await s1.sdk.setAudioEnabled(false)
      await s1.sdk.setAudioEnabled(true)

      if (hudButtonInfo) {
        await s1.mouse.click(hudButtonInfo.x, hudButtonInfo.y)
      }

      // Wait out the full 1-second frozen window.
      await s1.page.waitForTimeout(1000)

      const afterPausePng = await s1.frameEl.screenshot()
      const pauseProbes = await s1.probes.snapshot()
      const pauseAudio = await s1.audio.peak()
      const hudClicksWhilePaused = await s1.frame.evaluate(() => window.__qaHudBtnClicks ?? 0)
      const canvasUnchanged = Buffer.compare(beforePausePng, afterPausePng) === 0
      const audioSuspended =
        pauseAudio.contexts > 0 && pauseAudio.states.every((st) => st === 'suspended')

      check(
        'after onPause, canvas is unchanged for 1s and zero frames or timers run (even after visibilitychange / onAudioEnabledChange)',
        canvasUnchanged && pauseProbes.rafFires === 0 && pauseProbes.timerFires === 0,
        `canvasUnchanged=${canvasUnchanged}, rafFires=${pauseProbes.rafFires}, timerFires=${pauseProbes.timerFires}`,
      )
      check(
        'after onPause, AudioContext is suspended and silent (even after onAudioEnabledChange(true))',
        audioSuspended && pauseAudio.peak < AUDIBLE,
        `states=${pauseAudio.states.join(',') || 'none'}, peak=${pauseAudio.peak.toExponential(2)}`,
      )
      check(
        'after onPause, clicking a visible HUD button does nothing',
        hudButtonInfo === null || hudClicksWhilePaused === 0,
        hudButtonInfo
          ? `button="${hudButtonInfo.text}", clicks=${hudClicksWhilePaused}`
          : 'no visible HUD buttons',
      )

      // Resume: only onResume restarts frame loop and audio.
      await s1.probes.resetCounters()
      await s1.audio.reset()
      await s1.sdk.fireResume()
      await s1.page.waitForTimeout(450)
      // A busy machine starts its audio again later than it starts its frames.
      let resumeAudio = await s1.audio.peak()
      for (let i = 0; i < 50 && !resumeAudio.states.includes('running'); i++) {
        await s1.page.waitForTimeout(100)
        resumeAudio = await s1.audio.peak()
      }
      const resumeProbes = await s1.probes.snapshot()
      check(
        'onResume restarts frame loop and resumes AudioContext',
        resumeProbes.rafFires > 0 && resumeAudio.states.some((st) => st === 'running'),
        `rafFires=${resumeProbes.rafFires}, states=${resumeAudio.states.join(',')}`,
      )

      // YouTube host mute check (also after pressing the game's own mute key).
      await s1.sdk.setAudioEnabled(false)
      await s1.page.waitForTimeout(MUTE_SETTLE_MS)
      await s1.audio.reset()
      await s1.page.keyboard.press(unmuteKey)
      await doInteract(s1)
      await s1.page.waitForTimeout(500)
      const mutedPeak = await s1.audio.peak()
      check(
        'with YouTube muted, audio stays silent even after pressing the game mute key',
        mutedPeak.peak < AUDIBLE,
        `peak=${mutedPeak.peak.toExponential(2)} against floor ${AUDIBLE}`,
      )

      // Re-enable YouTube audio (also press mute key back if the game toggled its own flag
      // on the website-unstripped test; in a real Playables game M is hidden/disabled).
      await s1.sdk.setAudioEnabled(true)
      await s1.page.waitForTimeout(500)

      // Verify favicon returns 200 (browsers don't always auto-fetch an iframe's icon).
      const faviconStatus = await s1.frame.evaluate(async () => {
        const link = document.querySelector('link[rel*="icon"]')
        const href = link?.getAttribute('href')
        if (!href) return { ok: false, note: 'no <link rel="icon">' }
        const res = await fetch(href)
        return { ok: res.ok, status: res.status, href }
      })
      check(
        'favicon resolves with HTTP 200 (no 404)',
        faviconStatus.ok,
        `${faviconStatus.href ?? 'none'} -> ${faviconStatus.status ?? faviconStatus.note}`,
      )

      // Check sendScore validity, Storage.prototype untouched, network/CSP/console cleanliness.
      const finalSnap = await s1.sdk.snapshot()
      const finalProbes = await s1.probes.snapshot()
      const invalidScores = (finalSnap?.sendScoreCalls ?? []).filter(
        (c) => !isValidScoreValue(c.value),
      )
      check(
        'every sendScore call (when called) passes a valid non-negative integer',
        invalidScores.length === 0,
        invalidScores.length
          ? `invalid: ${invalidScores.map((s) => String(s.value)).join(', ')}`
          : `${finalSnap?.sendScoreCalls.length ?? 0} call(s)`,
      )

      check(
        'localStorage and sessionStorage are never touched',
        (finalProbes?.storageOps.length ?? 0) === 0,
        finalProbes?.storageOps.length
          ? finalProbes.storageOps.map((o) => `${o.storage}.${o.method}`).join(', ')
          : '0 Storage.prototype ops',
      )

      const externalCspBlocks = (finalProbes?.cspViolations ?? [])
        .map((v) => v.blockedURI)
        .filter((uri) => {
          if (!uri || !/^https?:\/\//i.test(uri)) return false
          try {
            const origin = new URL(uri).origin
            return origin !== servers.gameOrigin && uri !== SDK_URL
          } catch {
            return true
          }
        })
      const externalAll = [...s1.log.externalRequests, ...externalCspBlocks.map((u) => `CSP-blocked ${u}`)]
      check(
        'no request to another origin and no window.open call',
        externalAll.length === 0 && (finalProbes?.openCalls.length ?? 0) === 0,
        externalAll.length
          ? externalAll.join('; ')
          : finalProbes?.openCalls.length
            ? `window.open(${finalProbes.openCalls.length})`
            : 'none',
      )

      check(
        'no 404s, failed requests, CSP violations, or console/page errors',
        s1.log.badStatuses.length === 0 &&
          s1.log.requestFailures.length === 0 &&
          (finalProbes?.cspViolations.length ?? 0) === 0 &&
          s1.log.pageErrors.length === 0 &&
          s1.log.consoleErrors.length === 0,
        JSON.stringify({
          badStatuses: s1.log.badStatuses,
          requestFailures: s1.log.requestFailures,
          cspViolations: finalProbes?.cspViolations ?? [],
          pageErrors: s1.log.pageErrors,
          consoleErrors: s1.log.consoleErrors,
        }),
      )
    } finally {
      await s1.close()
    }
    }

    // ------------------------------------------------------------------
    // Session 2: loadData() rejects -> boot must not hang, zero saveData
    // ------------------------------------------------------------------
    if (runSession.has('failed-load')) {
    const s2 = await launchPlayables({
      servers,
      frameSize: { width: 390, height: 844 },
      sdkOptions: { initialAudioEnabled: true, loadDataMode: 'reject' },
      gameQuery,
    })

    try {
      const failBootSnap = await s2.waitForGameReady(5000)
      check(
        'when loadData() fails, game still emits firstFrameReady then gameReady without hanging',
        failBootSnap?.firstFrameReadyCount === 1 &&
          failBootSnap?.gameReadyCount === 1 &&
          failBootSnap.readyOrder[0] === 'firstFrameReady' &&
          failBootSnap.readyOrder[1] === 'gameReady',
        `order=${failBootSnap?.readyOrder.join(',') ?? 'none'}`,
      )

      await doInteract(s2)
      await s2.page.waitForTimeout(250)
      await s2.sdk.firePause()
      await s2.page.waitForTimeout(250)
      const afterFailSnap = await s2.sdk.snapshot()
      const s2Probes = await s2.probes.snapshot()
      check(
        'after a failed loadData(), no saveData is sent and no Storage/page error occurs',
        (afterFailSnap?.saveDataCalls.length ?? 0) === 0 &&
          (s2Probes?.storageOps.length ?? 0) === 0 &&
          s2.log.pageErrors.length === 0 &&
          s2.log.consoleErrors.length === 0,
        `saves=${afterFailSnap?.saveDataCalls.length ?? 0}, storage=${s2Probes?.storageOps.length ?? 0}, errors=${s2.log.pageErrors.length + s2.log.consoleErrors.length}`,
      )
    } finally {
      await s2.close()
    }
    }

    // ------------------------------------------------------------------
    // Session 3: Muted-start audio unlock (isAudioEnabled() === false)
    // ------------------------------------------------------------------
    if (runSession.has('muted-start')) {
    const s3 = await launchPlayables({
      servers,
      frameSize: { width: 390, height: 844 },
      sdkOptions: { initialAudioEnabled: false, loadDataMode: 'resolve', initialData: '' },
      gameQuery,
    })

    try {
      await s3.waitForGameReady(5000)
      await s3.audio.reset()
      await doInteract(s3)
      // Wait for the audio clock to move rather than a fixed 450 ms (#240). A
      // game that wakes its context at gameReady, as `shared/music.ts` does,
      // has it created before any gesture and resumed by the click, and that
      // took 640 ms to start here; a context created in the click starts at
      // once. A context that is never resumed never advances, so the
      // `no_muted_unlock` fixture still fails, and silence is now measured
      // over audio actually rendered. The limit is only for a context that
      // never starts: at 2.5 s, one run in four on a busy machine missed it.
      const mutedStartAudio = await s3.audio.waitForRender(0.25, 10_000)
      check(
        'starting with YouTube muted stays silent on first interaction while unlocking AudioContext',
        mutedStartAudio.peak < AUDIBLE &&
          mutedStartAudio.contexts >= 1 &&
          mutedStartAudio.states.some((st) => st === 'running'),
        `peak=${mutedStartAudio.peak.toExponential(2)}, contexts=${mutedStartAudio.contexts}, states=${mutedStartAudio.states.join(',')}`,
      )

      await s3.audio.reset()
      await s3.sdk.setAudioEnabled(true)
      const unmutedAudio = await s3.audio.waitForRender(0.3)
      check(
        'after muted start + one interaction, onAudioEnabledChange(true) produces sound without another click',
        unmutedAudio.peak >= AUDIBLE,
        `peak=${unmutedAudio.peak.toFixed(4)} against floor ${AUDIBLE}`,
      )
    } finally {
      await s3.close()
    }
    }
  } finally {
    if (!existingServers) await servers.stop()
  }

  const passed = checks.filter((c) => c.pass).length
  const total = checks.length
  const ok = passed === total && total > 0
  if (!quiet) {
    console.log(`\n${passed} of ${total} Playables checks passed`)
  }
  return { ok, passed, total, checks }
}
