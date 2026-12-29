// The one game/shared module that touches the YouTube Playables SDK (#231).
//
// Every Playables lifecycle rule — ready signals, cloud saves, pause/resume,
// host audio gate, scoring, and health logging — goes through `window.ytgame`,
// which YouTube injects via `https://www.youtube.com/game_api/v1`. Keeping all
// access here buys two things:
//
//   1. Behind the build-time constant `__PLAYABLES__` (`false` in the website's
//      `vite.config.ts`, `true` in `#222`'s Playables build), the bundler folds
//      every Playables branch out of `dist/`, so the website ships zero
//      references to `ytgame` or its methods.
//   2. Ready-signal ordering (`firstFrameReady` once before `gameReady`, each
//      at most once), score validation, and rejection handling are enforced in
//      one place rather than re-implemented in every game.
//
// Hand-written types for the subset of `ytgame` v1 used here, matching the
// published SDK reference (`index.d.ts` is not copied into the repo). Zero
// Phaser or three.js imports so `shared/playables_test.ts` runs directly under
// `tsx`.

export type UnsetCallback = () => void

export interface Score {
  readonly value: number
}

export interface YtGameSdk {
  readonly IN_PLAYABLES_ENV: boolean
  readonly game: {
    firstFrameReady(): void
    gameReady(): void
    loadData(): Promise<string>
    saveData(data: string): Promise<void>
  }
  readonly system: {
    isAudioEnabled(): boolean
    onAudioEnabledChange(callback: (isAudioEnabled: boolean) => void): UnsetCallback
    onPause(callback: () => void): UnsetCallback
    onResume(callback: () => void): UnsetCallback
  }
  readonly engagement: {
    sendScore(score: Score): Promise<void>
  }
  readonly health: {
    logError(): void
    logWarning(): void
  }
}

declare global {
  /**
   * Build-time constant set to `false` by `vite.config.ts` and `true` by the
   * Playables build (#222). Declared globally so any game or shared module can
   * branch on it for dead-code elimination without naming `ytgame`.
   */
  const __PLAYABLES__: boolean

  /**
   * Build-time constant set to `false` by `vite.config.ts` and `true` by both
   * the Playables build (#222) and generic standalone portal builds
   * (`portal:zip`). Strips hub-only chrome (like `← Games`) without enabling
   * YouTube Playables SDK behavior.
   */
  const __STANDALONE__: boolean
}

declare const ytgame: YtGameSdk | undefined

const NOOP: UnsetCallback = () => {}

/**
 * Returns the live SDK when running inside YouTube's environment, or `null`.
 * Callers guard with `typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__`
 * inline so Rolldown/Rollup eliminates each Playables branch completely when
 * `vite.config.ts` defines `__PLAYABLES__: false`, while remaining safe under
 * `tsx` where Vite's `define` does not run.
 */
function liveSdk(): YtGameSdk | null {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return null
  if (typeof ytgame === 'undefined' || !ytgame?.IN_PLAYABLES_ENV) return null
  return ytgame
}

/** True only in a Playables build running inside YouTube's environment. */
export function inPlayables(): boolean {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return false
  return liveSdk() !== null
}

// ------------------------------------------------------------ ready signals

let firstFrameSent = false
let gameReadySent = false
const readyListeners = new Set<() => void>()

/**
 * Registers a callback fired once `ready()` emits `gameReady()` in Playables
 * (or immediately if `gameReady()` has already been sent). No-op outside
 * Playables. Used by `shared/music.ts` (#233) to attempt unlocking audio at
 * `gameReady`.
 */
export function onGameReady(callback: () => void): UnsetCallback {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return NOOP
  if (!inPlayables()) return NOOP
  if (gameReadySent) {
    callback()
    return NOOP
  }
  readyListeners.add(callback)
  return () => {
    readyListeners.delete(callback)
  }
}

/**
 * Signals that the first visual frame is drawn. Reaches the SDK at most once,
 * and does nothing outside Playables.
 */
export function firstFrame(): void {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return
  const yt = liveSdk()
  if (!yt || firstFrameSent) return
  firstFrameSent = true
  yt.game.firstFrameReady()
}

/**
 * Signals that the game is interactive. Reaches the SDK at most once, and
 * always emits `firstFrameReady()` first if the game has not called
 * `firstFrame()` yet.
 */
export function ready(): void {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return
  const yt = liveSdk()
  if (!yt || gameReadySent) return
  if (!firstFrameSent) {
    firstFrameSent = true
    yt.game.firstFrameReady()
  }
  gameReadySent = true
  yt.game.gameReady()
  for (const fn of [...readyListeners]) {
    readyListeners.delete(fn)
    try {
      fn()
    } catch {
      // Ready hooks are best-effort and must not disrupt startup.
    }
  }
}

// -------------------------------------------------------------- cloud saves

export function loadData(): Promise<string> {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return Promise.resolve('')
  const yt = liveSdk()
  if (!yt) return Promise.resolve('')
  return yt.game.loadData()
}

export function saveData(data: string): Promise<void> {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return Promise.resolve()
  const yt = liveSdk()
  if (!yt) return Promise.resolve()
  return yt.game.saveData(data)
}

// ------------------------------------------------------------------- system

export function onPause(callback: () => void): UnsetCallback {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return NOOP
  const yt = liveSdk()
  if (!yt) return NOOP
  return yt.system.onPause(callback)
}

export function onResume(callback: () => void): UnsetCallback {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return NOOP
  const yt = liveSdk()
  if (!yt) return NOOP
  return yt.system.onResume(callback)
}

export function isAudioEnabled(): boolean {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return true
  const yt = liveSdk()
  if (!yt) return true
  return yt.system.isAudioEnabled()
}

export function onAudioEnabledChange(
  callback: (isAudioEnabled: boolean) => void,
): UnsetCallback {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return NOOP
  const yt = liveSdk()
  if (!yt) return NOOP
  return yt.system.onAudioEnabledChange(callback)
}

// --------------------------------------------------------------- engagement

/** True when `value` is a non-negative safe integer accepted by `sendScore`. */
export function isValidScore(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER
  )
}

/**
 * Submits a score to YouTube. Invalid values are refused without calling the
 * SDK, and SDK rejections are caught and reported via `logError()` so they
 * never surface as unhandled promise rejections.
 */
export function sendScore(score: Score): Promise<void> {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return Promise.resolve()
  const yt = liveSdk()
  if (!yt || !score || !isValidScore(score.value)) return Promise.resolve()
  // Normalize `-0` to `0` before crossing the SDK boundary.
  const value = score.value === 0 ? 0 : score.value
  try {
    return Promise.resolve(yt.engagement.sendScore({ value })).catch(() => {
      logError()
    })
  } catch {
    logError()
    return Promise.resolve()
  }
}

// ------------------------------------------------------------------- health

export function logError(): void {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return
  const yt = liveSdk()
  if (!yt) return
  try {
    yt.health.logError()
  } catch {
    // Best-effort telemetry must never break gameplay.
  }
}

export function logWarning(): void {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return
  const yt = liveSdk()
  if (!yt) return
  try {
    yt.health.logWarning()
  } catch {
    // Best-effort telemetry must never break gameplay.
  }
}

let errorReportingCleanup: UnsetCallback | null = null

/**
 * Wires global `error` and `unhandledrejection` listeners to `logError()` in
 * Playables without calling `preventDefault()`, so browser consoles and QA
 * suites still observe every error. Idempotent; returns an unsubscribe hook.
 */
export function installErrorReporting(): UnsetCallback {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return NOOP
  if (!inPlayables() || typeof window === 'undefined') return NOOP
  if (errorReportingCleanup) return errorReportingCleanup

  const onError = () => {
    logError()
  }
  window.addEventListener('error', onError)
  window.addEventListener('unhandledrejection', onError)

  const cleanup: UnsetCallback = () => {
    window.removeEventListener('error', onError)
    window.removeEventListener('unhandledrejection', onError)
    if (errorReportingCleanup === cleanup) errorReportingCleanup = null
  }
  errorReportingCleanup = cleanup
  return cleanup
}

/**
 * Resets module-level once-only guards (`firstFrame`, `ready`, and error
 * reporting) between unit-test cases. Not called by games.
 */
export function resetPlayablesForTest(): void {
  firstFrameSent = false
  gameReadySent = false
  readyListeners.clear()
  errorReportingCleanup?.()
  errorReportingCleanup = null
}
