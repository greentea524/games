// Self-test and fail-first proof for `qa/playables` (#235).
//
//   npm run qa:playables -- --self-test
//   node qa/playables/selftest.mjs
//
// Stages a minimal Playables bundle in a temporary folder, confirms every
// generic check passes on the clean page, then enables one defect at a time
// (`?defect=...`) and proves each generic check turns red on its target defect.
// Also exercises the reusable game-suite helpers (`mouse`, `touch`,
// `resizeFrame`, and `savedData`).
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchPlayables, runGenericPlayablesSuite, startPlayablesServers } from './harness.mjs'

const FIXTURE_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link rel="icon" type="image/svg+xml" href="./favicon.svg" />
    <title>Playables Fixture</title>
    <link rel="stylesheet" href="./style.css" />
    <script src="https://www.youtube.com/game_api/v1"></script>
    <script type="module" src="./game.js"></script>
  </head>
  <body>
    <div id="stage">
      <canvas id="c"></canvas>
      <div id="overlay" class="stage3d-overlay">
        <button id="hud-btn" type="button">Action</button>
      </div>
    </div>
  </body>
</html>
`

const FIXTURE_CSS = `html, body {
  margin: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #101820;
}
#stage {
  position: relative;
  width: 100%;
  height: 100%;
}
#c {
  display: block;
  width: 100%;
  height: 100%;
}
.stage3d-overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.stage3d-overlay button,
.stage3d-overlay a {
  pointer-events: auto;
  position: absolute;
  top: 12px;
  right: 12px;
  padding: 8px 14px;
}
.is-paused,
.is-paused * {
  animation-play-state: paused !important;
  transition-duration: 0s !important;
}
`

const FIXTURE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#38bdf8"/></svg>`

const FIXTURE_JS = `const defect = new URLSearchParams(window.location.search).get('defect') || '';
const stage = document.getElementById('stage');
const canvas = document.getElementById('c');
const overlay = document.getElementById('overlay');
const hudBtn = document.getElementById('hud-btn');
const ctx2d = canvas.getContext('2d');

if (defect === 'zero_size_crash' && (window.innerWidth === 0 || window.innerHeight === 0)) {
  throw new Error('crashed on 0x0 viewport');
}

if (defect === 'exit_link') {
  const link = document.createElement('a');
  link.href = '../';
  link.textContent = 'Back';
  overlay.appendChild(link);
}

if (defect === 'local_storage') {
  window.localStorage.setItem('forbidden_key', '1');
}

if (defect === 'session_storage') {
  void window.sessionStorage.getItem('forbidden_key');
}

if (defect === 'external_request') {
  fetch('https://example.com/telemetry').catch(() => {});
}

if (defect === 'external_font_link') {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=Inter';
  document.head.appendChild(link);
}

if (defect === 'missing_asset') {
  fetch('./missing-sprite.png').catch(() => {});
}

let paused = false;
let audioEnabled = window.ytgame.system.isAudioEnabled();
let playerMuted = false;
let loadResolved = false;
let loadFailed = false;
let angle = 0;
let rafId = null;
let timerId = null;
let hudClicks = 0;
let pointerCounts = { mouse: 0, touch: 0 };

let audioCtx = null;
let masterGain = null;
let osc = null;

function applyGain() {
  if (!audioCtx || !masterGain) return;
  const audible =
    defect === 'ignore_yt_mute'
      ? !paused && !playerMuted
      : !paused && audioEnabled && !playerMuted;
  masterGain.gain.setValueAtTime(audible ? 0.12 : 0, audioCtx.currentTime);
}

function ensureAudio() {
  if (paused) return;
  if (defect === 'no_muted_unlock' && !audioEnabled) return;
  if (!audioCtx) {
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return;
    audioCtx = new Ctor();
    masterGain = audioCtx.createGain();
    masterGain.connect(audioCtx.destination);
    osc = audioCtx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(330, audioCtx.currentTime);
    osc.connect(masterGain);
    osc.start();
  }
  applyGain();
  if (audioCtx.state !== 'running') {
    void audioCtx.resume().catch(() => {});
  }
}

function sizeCanvas() {
  const w = Math.max(1, stage.clientWidth);
  const h = Math.max(1, stage.clientHeight);
  canvas.width = w;
  canvas.height = h;
}

function draw() {
  if (!ctx2d) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx2d.fillStyle = '#101820';
  ctx2d.fillRect(0, 0, w, h);
  ctx2d.fillStyle = '#38bdf8';
  const cx = w / 2 + Math.cos(angle) * Math.min(w, h) * 0.2;
  const cy = h / 2 + Math.sin(angle) * Math.min(w, h) * 0.2;
  ctx2d.beginPath();
  ctx2d.arc(cx, cy, 18, 0, Math.PI * 2);
  ctx2d.fill();
}

function step() {
  rafId = null;
  if (paused) return;
  angle += 0.08;
  draw();
  rafId = requestAnimationFrame(step);
}

function startLoop() {
  if (paused || rafId !== null) return;
  rafId = requestAnimationFrame(step);
}

function stopLoop() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function startTimer() {
  if (paused || timerId !== null) return;
  timerId = setInterval(() => {
    angle += 0.01;
  }, 150);
}

function stopTimer() {
  if (defect === 'timer_on_pause') return;
  if (timerId !== null) {
    clearInterval(timerId);
    timerId = null;
  }
}

window.ytgame.system.onPause(() => {
  paused = true;
  if (defect !== 'active_hud_on_pause') {
    overlay.inert = true;
    stage.classList.add('is-paused');
  }
  stopLoop();
  stopTimer();
  applyGain();
  if (audioCtx) void audioCtx.suspend().catch(() => {});
});

window.ytgame.system.onResume(() => {
  paused = false;
  overlay.inert = false;
  stage.classList.remove('is-paused');
  applyGain();
  if (audioCtx && audioEnabled && !playerMuted) {
    void audioCtx.resume().catch(() => {});
  }
  startLoop();
  startTimer();
});

window.ytgame.system.onAudioEnabledChange((enabled) => {
  audioEnabled = enabled;
  if (paused) return;
  applyGain();
  if (enabled && audioCtx && audioCtx.state !== 'running') {
    void audioCtx.resume().catch(() => {});
  }
});

if (defect === 'resume_on_visibility') {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && paused) {
      paused = false;
      startLoop();
      startTimer();
      if (audioCtx) void audioCtx.resume().catch(() => {});
    }
  });
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && defect === 'prevent_esc') {
    e.preventDefault();
  }
  if ((e.key === 'm' || e.key === 'M') && defect === 'ignore_yt_mute') {
    playerMuted = false;
    applyGain();
  }
});

hudBtn.addEventListener('click', () => {
  hudClicks += 1;
});

canvas.addEventListener('pointerdown', (e) => {
  if (paused) return;
  if (e.pointerType === 'touch') pointerCounts.touch += 1;
  else pointerCounts.mouse += 1;
  ensureAudio();
  if (loadResolved && !loadFailed) {
    void window.ytgame.game.saveData(JSON.stringify({ v: 1, keys: { taps: pointerCounts.mouse + pointerCounts.touch } }));
  } else if (defect === 'save_after_failed_load' && loadFailed) {
    void window.ytgame.game.saveData(JSON.stringify({ v: 1, keys: { bad: 1 } }));
  }
});

window.__fixtureState = () => ({
  pointerCounts: { ...pointerCounts },
  hudClicks,
  size: { width: canvas.width, height: canvas.height },
});

const ro = new ResizeObserver(() => {
  sizeCanvas();
  if (!paused) draw();
});
ro.observe(stage);
sizeCanvas();
draw();

if (defect === 'save_before_load') {
  void window.ytgame.game.saveData('{"v":1,"keys":{"premature":1}}');
}

const loadPromise = window.ytgame.game.loadData();
loadPromise
  .then(() => {
    loadResolved = true;
    if (defect === 'bad_ready_order') {
      window.ytgame.game.gameReady();
      window.ytgame.game.firstFrameReady();
    } else {
      window.ytgame.game.firstFrameReady();
      window.ytgame.game.gameReady();
    }
    if (defect === 'bad_score') {
      void window.ytgame.engagement.sendScore({ value: -5 });
    } else {
      void window.ytgame.engagement.sendScore({ value: 10 });
    }
    startLoop();
    startTimer();
  })
  .catch(() => {
    loadFailed = true;
    if (defect !== 'hang_on_failed_load') {
      window.ytgame.game.firstFrameReady();
      window.ytgame.game.gameReady();
      startLoop();
      startTimer();
    }
  });
`

const DEFECT_CASES = [
  {
    defect: 'resume_on_visibility',
    sessions: ['main'],
    expectFail: 'after onPause, canvas is unchanged for 1s and zero frames or timers run',
  },
  {
    defect: 'save_before_load',
    sessions: ['main'],
    expectFail: 'no saveData before loadData resolves',
  },
  {
    defect: 'save_after_failed_load',
    sessions: ['failed-load'],
    expectFail: 'after a failed loadData(), no saveData is sent',
  },
  {
    defect: 'hang_on_failed_load',
    sessions: ['failed-load'],
    expectFail: 'when loadData() fails, game still emits firstFrameReady then gameReady',
  },
  {
    defect: 'prevent_esc',
    sessions: ['main'],
    expectFail: 'cancelable Escape keydown is never defaultPrevented',
  },
  {
    defect: 'local_storage',
    sessions: ['main'],
    expectFail: 'localStorage and sessionStorage are never touched',
  },
  {
    defect: 'session_storage',
    sessions: ['main'],
    expectFail: 'localStorage and sessionStorage are never touched',
  },
  {
    defect: 'exit_link',
    sessions: ['main'],
    expectFail: 'no link or button leaves the bundle',
  },
  {
    defect: 'external_request',
    sessions: ['main'],
    expectFail: 'no request to another origin and no window.open call',
  },
  {
    defect: 'external_font_link',
    sessions: ['main'],
    expectFail: 'no request to another origin and no window.open call',
  },
  {
    defect: 'missing_asset',
    sessions: ['main'],
    expectFail: 'no 404s, failed requests, CSP violations, or console/page errors',
  },
  {
    defect: 'bad_score',
    sessions: ['main'],
    expectFail: 'every sendScore call (when called) passes a valid non-negative integer',
  },
  {
    defect: 'ignore_yt_mute',
    sessions: ['main'],
    expectFail: 'with YouTube muted, audio stays silent even after pressing the game mute key',
  },
  {
    defect: 'no_muted_unlock',
    sessions: ['muted-start'],
    expectFail: 'starting with YouTube muted stays silent on first interaction while unlocking AudioContext',
  },
  {
    defect: 'active_hud_on_pause',
    sessions: ['main'],
    expectFail: 'after onPause, clicking a visible HUD button does nothing',
  },
  {
    defect: 'timer_on_pause',
    sessions: ['main'],
    expectFail: 'after onPause, canvas is unchanged for 1s and zero frames or timers run',
  },
  {
    defect: 'bad_ready_order',
    sessions: ['main'],
    expectFail: 'firstFrameReady called once before gameReady, and gameReady called once',
  },
  {
    defect: 'zero_size_crash',
    sessions: ['main'],
    expectFail: 'starts cleanly in a 0x0 frame without errors',
  },
]

export async function runSelfTest() {
  const dir = fs.mkdtempSync(join(os.tmpdir(), 'playables-qa-fixture-'))
  fs.writeFileSync(join(dir, 'index.html'), FIXTURE_HTML, 'utf8')
  fs.writeFileSync(join(dir, 'style.css'), FIXTURE_CSS, 'utf8')
  fs.writeFileSync(join(dir, 'favicon.svg'), FIXTURE_SVG, 'utf8')
  fs.writeFileSync(join(dir, 'game.js'), FIXTURE_JS, 'utf8')

  let ok = true
  let total = 0
  let passed = 0
  const record = (label, pass, note) => {
    total += 1
    if (pass) passed += 1
    else ok = false
    console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${label}${note ? ' — ' + note : ''}`)
  }

  const servers = await startPlayablesServers({ dir })
  try {
    console.log('\n### qa:playables self-test: clean staged bundle ###\n')
    const clean = await runGenericPlayablesSuite({
      dir,
      name: 'clean staged fixture',
      servers,
    })
    record(
      'clean staged fixture passes every generic Playables check',
      clean.ok && clean.total >= 18,
      `${clean.passed}/${clean.total} checks passed`,
    )

    console.log('\n### qa:playables self-test: reusable game helpers ###\n')
    // Mouse alone (hasTouch: false) + mid-play resize + savedData inspection
    const mouseSession = await launchPlayables({
      servers,
      frameSize: { width: 390, height: 844 },
      hasTouch: false,
      isMobile: false,
      sdkOptions: { loadDataMode: 'resolve' },
    })
    try {
      await mouseSession.waitForGameReady(5000)
      await mouseSession.mouse.click(180, 420)
      await mouseSession.resizeFrame(700, 500)
      const st = await mouseSession.frame.evaluate(() => window.__fixtureState())
      const saved = await mouseSession.savedData()
      record(
        'mouse-alone helper drives pointer events, resizeFrame resizes mid-play, and savedData reads saveData',
        st.pointerCounts.mouse >= 1 &&
          st.pointerCounts.touch === 0 &&
          st.size.width === 700 &&
          st.size.height === 500 &&
          saved.parsed?.keys?.taps === 1,
        `mouse=${st.pointerCounts.mouse}, touch=${st.pointerCounts.touch}, size=${st.size.width}x${st.size.height}, saved=${saved.last}`,
      )
    } finally {
      await mouseSession.close()
    }

    // Touch alone (hasTouch: true, isMobile: true)
    const touchSession = await launchPlayables({
      servers,
      frameSize: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      sdkOptions: { loadDataMode: 'resolve' },
    })
    try {
      await touchSession.waitForGameReady(5000)
      await touchSession.touch.tap(180, 420)
      await touchSession.touch.settle()
      const st = await touchSession.frame.evaluate(() => window.__fixtureState())
      record(
        'touch-alone helper dispatches real trusted CDP touch events inside cross-origin iframe',
        st.pointerCounts.touch >= 1 && st.pointerCounts.mouse === 0,
        `touch=${st.pointerCounts.touch}, mouse=${st.pointerCounts.mouse}`,
      )
    } finally {
      await touchSession.close()
    }

    console.log('\n### qa:playables self-test: staged defect controls ###\n')
    // Four at a time: each has a browser of its own on a page that draws one
    // square, and nearly all of it is waiting to see that nothing happens.
    const found = []
    const queue = DEFECT_CASES.map((_, i) => i)
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let i = queue.shift(); i !== undefined; i = queue.shift()) {
          const tc = DEFECT_CASES[i]
          found[i] = await runGenericPlayablesSuite({
            dir,
            name: `defect:${tc.defect}`,
            servers,
            sessions: tc.sessions,
            gameQuery: `defect=${tc.defect}`,
            quiet: true,
          })
        }
      }),
    )
    for (const [i, tc] of DEFECT_CASES.entries()) {
      const res = found[i]
      const failedLabels = res.checks.filter((c) => !c.pass).map((c) => c.label)
      const caught = !res.ok && failedLabels.some((l) => l.includes(tc.expectFail))
      record(
        `staged defect "${tc.defect}" fails "${tc.expectFail}"`,
        caught,
        caught
          ? `failed ${failedLabels.length} check(s)`
          : `expected failure not seen; actual fails: ${failedLabels.join(' | ') || 'NONE'}`,
      )
    }
  } finally {
    await servers.stop()
    fs.rmSync(dir, { recursive: true, force: true })
  }

  console.log(`\n${passed} of ${total} qa:playables self-test checks passed`)
  return ok
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (isMain) {
  const ok = await runSelfTest()
  process.exit(ok ? 0 : 1)
}
