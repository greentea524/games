// Playables-aware pause state and timers (#234).
//
// In a YouTube Playable, `ytgame.system.onPause` must halt all execution —
// frame loops, HUD timers, and input handlers — until `onResume`. Pause comes
// strictly from the SDK adapter (`shared/playables.ts`), never from
// `visibilitychange`, `blur`, or `focus`.
//
// Behind `__PLAYABLES__`, the website build folds every Playables branch out:
// `isPaused()` becomes `false`, and `after()` / `every()` compile down to plain
// `setTimeout` / `setInterval` handles.
import { inPlayables, onPause, onResume, type UnsetCallback } from './playables'

export type CancelTimer = () => void

const NOOP: UnsetCallback = () => {}

let paused = false
let bound = false
let unSdkPause: UnsetCallback | null = null
let unSdkResume: UnsetCallback | null = null
const pauseListeners = new Set<(isPaused: boolean) => void>()

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now()
  }
  return Date.now()
}

function ensureBound(): void {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return
  if (bound || !inPlayables()) return
  bound = true
  unSdkPause = onPause(() => {
    if (paused) return
    paused = true
    for (const fn of [...pauseListeners]) fn(true)
  })
  unSdkResume = onResume(() => {
    if (!paused) return
    paused = false
    for (const fn of [...pauseListeners]) fn(false)
  })
}

/**
 * True while YouTube has paused the Playable (`onPause` fired without a
 * matching `onResume`). Always `false` on the website.
 *
 * Input handlers check this at the top of pointer/keyboard callbacks so
 * presses cannot mutate game state while paused.
 */
export function isPaused(): boolean {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return false
  if (!inPlayables()) return false
  ensureBound()
  return paused
}

/**
 * Subscribes to Playables pause/resume transitions (`true` on pause, `false` on
 * resume). No-op outside Playables. Used by `shared/stage3d.ts` and timers so
 * every subsystem observes the exact same pause state.
 */
export function onPauseChange(callback: (nextPaused: boolean) => void): UnsetCallback {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return NOOP
  if (!inPlayables()) return NOOP
  ensureBound()
  pauseListeners.add(callback)
  return () => {
    pauseListeners.delete(callback)
  }
}

/**
 * One-shot timer that freezes its remaining delay while Playables is paused
 * and resumes with the exact time left on `onResume`.
 */
export function after(ms: number, fn: () => void): CancelTimer {
  const delay = Math.max(0, ms)
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) {
    const id = setTimeout(fn, delay)
    return () => clearTimeout(id)
  }
  if (!inPlayables()) {
    const id = setTimeout(fn, delay)
    return () => clearTimeout(id)
  }

  ensureBound()
  let remaining = delay
  let startedAt = 0
  let handle: ReturnType<typeof setTimeout> | null = null
  let done = false
  let cancelled = false

  function fire(): void {
    handle = null
    if (done || cancelled) return
    if (paused) {
      remaining = 0
      return
    }
    done = true
    unsub()
    fn()
  }

  function schedule(): void {
    if (done || cancelled || paused || handle !== null) return
    startedAt = nowMs()
    handle = setTimeout(fire, remaining)
  }

  const unsub = onPauseChange((nextPaused) => {
    if (done || cancelled) return
    if (nextPaused) {
      if (handle !== null) {
        clearTimeout(handle)
        handle = null
        const elapsed = Math.max(0, nowMs() - startedAt)
        remaining = Math.max(0, remaining - elapsed)
      }
    } else {
      schedule()
    }
  })

  if (!paused) schedule()

  return () => {
    if (cancelled) return
    cancelled = true
    if (handle !== null) {
      clearTimeout(handle)
      handle = null
    }
    unsub()
  }
}

/**
 * Repeating timer that freezes its remaining period while Playables is paused
 * and resumes with the exact time left on `onResume`, then repeats at `ms`.
 */
export function every(ms: number, fn: () => void): CancelTimer {
  const period = Math.max(0, ms)
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) {
    const id = setInterval(fn, period)
    return () => clearInterval(id)
  }
  if (!inPlayables()) {
    const id = setInterval(fn, period)
    return () => clearInterval(id)
  }

  ensureBound()
  let remaining = period
  let startedAt = 0
  let handle: ReturnType<typeof setTimeout> | null = null
  let cancelled = false

  function tick(): void {
    handle = null
    if (cancelled) return
    if (paused) {
      remaining = 0
      return
    }
    remaining = period
    fn()
    if (!cancelled && !paused) {
      schedule()
    }
  }

  function schedule(): void {
    if (cancelled || paused || handle !== null) return
    startedAt = nowMs()
    handle = setTimeout(tick, remaining)
  }

  const unsub = onPauseChange((nextPaused) => {
    if (cancelled) return
    if (nextPaused) {
      if (handle !== null) {
        clearTimeout(handle)
        handle = null
        const elapsed = Math.max(0, nowMs() - startedAt)
        remaining = Math.max(0, remaining - elapsed)
      }
    } else {
      schedule()
    }
  })

  if (!paused) schedule()

  return () => {
    if (cancelled) return
    cancelled = true
    if (handle !== null) {
      clearTimeout(handle)
      handle = null
    }
    unsub()
  }
}

/**
 * Resets module-level pause subscriptions between unit-test cases.
 * Not called by games.
 */
export function resetPausableForTest(): void {
  paused = false
  bound = false
  unSdkPause?.()
  unSdkResume?.()
  unSdkPause = null
  unSdkResume = null
  pauseListeners.clear()
}
