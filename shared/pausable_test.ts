// Deterministic unit checks for Playables pause, timers, stage.loop, DOM pause
// freeze, and WebGL context loss (#234).
//
//   npx tsx shared/pausable_test.ts
//
// Runs with a fake monotonic clock (controlling performance.now, setTimeout,
// setInterval, requestAnimationFrame) and a mocked `ytgame` SDK — never reads
// the wall clock and never writes files.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type * as THREE from 'three'
import { ROOT } from '../qa/harness.mjs'
import { after, every, isPaused, resetPausableForTest } from './pausable'
import { resetPlayablesForTest, type YtGameSdk } from './playables'
import { createStage3D } from './stage3d'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

console.log('\nshared/pausable_test.ts')

interface FakeClassList {
  set: Set<string>
  add(name: string): void
  remove(name: string): void
  contains(name: string): boolean
  toggle(name: string, force?: boolean): boolean
}

function makeClassList(): FakeClassList {
  const set = new Set<string>()
  return {
    set,
    add(name: string) {
      set.add(name)
    },
    remove(name: string) {
      set.delete(name)
    },
    contains(name: string) {
      return set.has(name)
    },
    toggle(name: string, force?: boolean) {
      if (force === undefined) {
        if (set.has(name)) {
          set.delete(name)
          return false
        }
        set.add(name)
        return true
      }
      if (force) set.add(name)
      else set.delete(name)
      return force
    },
  }
}

interface FakeEvent {
  type: string
  defaultPrevented: boolean
  preventDefault(): void
}

function makeEvent(type: string): FakeEvent {
  return {
    type,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true
    },
  }
}

interface FakeElement {
  className: string
  classList: FakeClassList
  style: Record<string, string>
  inert: boolean
  clientWidth: number
  clientHeight: number
  children: FakeElement[]
  removed: boolean
  listeners: Map<string, Set<(e: FakeEvent) => void>>
  appendChild(child: FakeElement): FakeElement
  remove(): void
  addEventListener(type: string, fn: (e: FakeEvent) => void): void
  removeEventListener(type: string, fn: (e: FakeEvent) => void): void
  dispatch(type: string): FakeEvent
}

function makeElement(width = 390, height = 844): FakeElement {
  const listeners = new Map<string, Set<(e: FakeEvent) => void>>()
  const el: FakeElement = {
    className: '',
    classList: makeClassList(),
    style: {},
    inert: false,
    clientWidth: width,
    clientHeight: height,
    children: [],
    removed: false,
    listeners,
    appendChild(child: FakeElement) {
      el.children.push(child)
      return child
    },
    remove() {
      el.removed = true
    },
    addEventListener(type: string, fn: (e: FakeEvent) => void) {
      let set = listeners.get(type)
      if (!set) {
        set = new Set()
        listeners.set(type, set)
      }
      set.add(fn)
    },
    removeEventListener(type: string, fn: (e: FakeEvent) => void) {
      listeners.get(type)?.delete(fn)
    },
    dispatch(type: string) {
      const ev = makeEvent(type)
      for (const fn of [...(listeners.get(type) ?? [])]) fn(ev)
      return ev
    },
  }
  return el
}

interface FakeRenderer {
  domElement: FakeElement
  pixelRatio: number
  width: number
  height: number
  renderCalls: number
  /** How many draws there had been at each call of `compile`. */
  compiledAt: number[]
  clearCalls: number
  disposed: boolean
  setClearColor(_color: number, _alpha?: number): void
  setPixelRatio(r: number): void
  setSize(w: number, h: number, _updateStyle?: boolean): void
  render(_scene: unknown, _camera: unknown): void
  getContext(): { drawingBufferWidth: number; drawingBufferHeight: number; readPixels(): void }
  dispose(): void
}

function makeFakeRenderer(): FakeRenderer {
  const canvas = makeElement(390, 844)
  return {
    domElement: canvas,
    pixelRatio: 1,
    width: 0,
    height: 0,
    renderCalls: 0,
    compiledAt: [],
    clearCalls: 0,
    disposed: false,
    setClearColor() {
      this.clearCalls += 1
    },
    setPixelRatio(r: number) {
      this.pixelRatio = r
    },
    setSize(w: number, h: number) {
      this.width = w
      this.height = h
    },
    render() {
      this.renderCalls += 1
    },
    compile() {
      this.compiledAt.push(this.renderCalls)
    },
    getContext() {
      return {
        drawingBufferWidth: this.width,
        drawingBufferHeight: this.height,
        readPixels() {},
      }
    },
    dispose() {
      this.disposed = true
    },
  }
}

interface FakeCamera {
  isPerspectiveCamera: boolean
  aspect: number
  projectionUpdates: number
  updateProjectionMatrix(): void
}

function makePerspectiveCamera(): FakeCamera {
  return {
    isPerspectiveCamera: true,
    aspect: 1,
    projectionUpdates: 0,
    updateProjectionMatrix() {
      this.projectionUpdates += 1
    },
  }
}

interface ScheduledTimer {
  id: number
  at: number
  period: number | null
  fn: () => void
}

interface FakeEnv {
  now(): number
  advance(ms: number): void
  stepFrame(ms?: number): void
  pendingTimerCount(): number
  pendingRafCount(): number
  firePause(): void
  fireResume(): void
  setHidden(next: boolean): void
  triggerResize(parent: FakeElement, width: number, height: number): void
  sdkCalls: string[]
  documentListeners: Map<string, Set<() => void>>
  windowListeners: Map<string, Set<() => void>>
  restore(): void
}

const globals = globalThis as {
  __PLAYABLES__?: boolean
  ytgame?: YtGameSdk
  window?: unknown
  document?: unknown
  performance?: { now(): number }
  ResizeObserver?: unknown
  setTimeout: typeof setTimeout
  clearTimeout: typeof clearTimeout
  setInterval: typeof setInterval
  clearInterval: typeof clearInterval
  requestAnimationFrame?: typeof requestAnimationFrame
  cancelAnimationFrame?: typeof cancelAnimationFrame
}

function setupFakeEnv(opts: { playables: boolean; inEnv?: boolean }): FakeEnv {
  resetPausableForTest()
  resetPlayablesForTest()

  const prevPlayables = globals.__PLAYABLES__
  const prevYtgame = globals.ytgame
  const prevWindow = globals.window
  const prevDocument = globals.document
  const prevPerformance = globals.performance
  const prevResizeObserver = globals.ResizeObserver
  const prevSetTimeout = globals.setTimeout
  const prevClearTimeout = globals.clearTimeout
  const prevSetInterval = globals.setInterval
  const prevClearInterval = globals.clearInterval
  const prevRaf = globals.requestAnimationFrame
  const prevCancelRaf = globals.cancelAnimationFrame

  let clock = 1000
  let nextTimerId = 1
  let nextRafId = 1
  const timers = new Map<number, ScheduledTimer>()
  const rafs = new Map<number, (ts: number) => void>()

  const windowListeners = new Map<string, Set<() => void>>()
  const documentListeners = new Map<string, Set<() => void>>()
  const resizeObservers = new Set<{ cb: () => void; target: FakeElement | null }>()

  const fakeWindow = {
    devicePixelRatio: 1,
    addEventListener(type: string, fn: () => void) {
      let set = windowListeners.get(type)
      if (!set) {
        set = new Set()
        windowListeners.set(type, set)
      }
      set.add(fn)
    },
    removeEventListener(type: string, fn: () => void) {
      windowListeners.get(type)?.delete(fn)
    },
  }

  const fakeDocument = {
    hidden: false,
    createElement() {
      return makeElement(0, 0)
    },
    addEventListener(type: string, fn: () => void) {
      let set = documentListeners.get(type)
      if (!set) {
        set = new Set()
        documentListeners.set(type, set)
      }
      set.add(fn)
    },
    removeEventListener(type: string, fn: () => void) {
      documentListeners.get(type)?.delete(fn)
    },
  }

  class FakeResizeObserver {
    private entry: { cb: () => void; target: FakeElement | null }
    constructor(cb: () => void) {
      this.entry = { cb, target: null }
      resizeObservers.add(this.entry)
    }
    observe(target: FakeElement) {
      this.entry.target = target
    }
    disconnect() {
      resizeObservers.delete(this.entry)
    }
  }

  const pauseListeners = new Set<() => void>()
  const resumeListeners = new Set<() => void>()
  const sdkCalls: string[] = []

  const sdk: YtGameSdk = {
    IN_PLAYABLES_ENV: opts.inEnv ?? true,
    game: {
      firstFrameReady() {
        sdkCalls.push('firstFrameReady')
      },
      gameReady() {
        sdkCalls.push('gameReady')
      },
      loadData: () => Promise.resolve(''),
      saveData: () => Promise.resolve(),
    },
    system: {
      isAudioEnabled: () => true,
      onAudioEnabledChange: () => () => {},
      onPause(cb) {
        sdkCalls.push('onPause')
        pauseListeners.add(cb)
        return () => pauseListeners.delete(cb)
      },
      onResume(cb) {
        sdkCalls.push('onResume')
        resumeListeners.add(cb)
        return () => resumeListeners.delete(cb)
      },
    },
    engagement: {
      sendScore: () => Promise.resolve(),
    },
    health: {
      logError() {
        sdkCalls.push('logError')
      },
      logWarning() {
        sdkCalls.push('logWarning')
      },
    },
  }

  globals.__PLAYABLES__ = opts.playables
  globals.ytgame = sdk
  globals.window = fakeWindow
  globals.document = fakeDocument
  globals.performance = { now: () => clock }
  globals.ResizeObserver = FakeResizeObserver

  globals.setTimeout = ((fn: () => void, ms = 0) => {
    const id = nextTimerId++
    timers.set(id, { id, at: clock + Math.max(0, ms), period: null, fn })
    return id as unknown as ReturnType<typeof setTimeout>
  }) as typeof setTimeout

  globals.clearTimeout = ((id: ReturnType<typeof setTimeout>) => {
    timers.delete(id as unknown as number)
  }) as typeof clearTimeout

  globals.setInterval = ((fn: () => void, ms = 0) => {
    const id = nextTimerId++
    const period = Math.max(0, ms)
    timers.set(id, { id, at: clock + period, period, fn })
    return id as unknown as ReturnType<typeof setInterval>
  }) as typeof setInterval

  globals.clearInterval = ((id: ReturnType<typeof setInterval>) => {
    timers.delete(id as unknown as number)
  }) as typeof clearInterval

  globals.requestAnimationFrame = ((cb: FrameRequestCallback) => {
    const id = nextRafId++
    rafs.set(id, cb)
    return id
  }) as typeof requestAnimationFrame

  globals.cancelAnimationFrame = ((id: number) => {
    rafs.delete(id)
  }) as typeof cancelAnimationFrame

  function flushTimersUpTo(target: number): void {
    while (true) {
      let next: ScheduledTimer | null = null
      for (const t of timers.values()) {
        if (t.at <= target && (!next || t.at < next.at || (t.at === next.at && t.id < next.id))) {
          next = t
        }
      }
      if (!next) break
      clock = next.at
      if (next.period === null) {
        timers.delete(next.id)
      } else {
        next.at = clock + next.period
      }
      next.fn()
    }
    clock = target
  }

  function flushOneRafFrame(ts: number): void {
    const batch = [...rafs.entries()]
    rafs.clear()
    for (const [, cb] of batch) cb(ts)
  }

  return {
    now: () => clock,
    advance(ms: number) {
      flushTimersUpTo(clock + ms)
    },
    stepFrame(ms = 16) {
      flushTimersUpTo(clock + ms)
      flushOneRafFrame(clock)
    },
    pendingTimerCount: () => timers.size,
    pendingRafCount: () => rafs.size,
    firePause() {
      for (const fn of [...pauseListeners]) fn()
    },
    fireResume() {
      for (const fn of [...resumeListeners]) fn()
    },
    setHidden(next: boolean) {
      fakeDocument.hidden = next
      for (const fn of [...(documentListeners.get('visibilitychange') ?? [])]) fn()
    },
    triggerResize(parent: FakeElement, width: number, height: number) {
      parent.clientWidth = width
      parent.clientHeight = height
      for (const obs of [...resizeObservers]) {
        if (obs.target === parent) obs.cb()
      }
    },
    sdkCalls,
    documentListeners,
    windowListeners,
    restore() {
      resetPausableForTest()
      resetPlayablesForTest()
      if (prevPlayables === undefined) delete globals.__PLAYABLES__
      else globals.__PLAYABLES__ = prevPlayables
      if (prevYtgame === undefined) delete globals.ytgame
      else globals.ytgame = prevYtgame
      if (prevWindow === undefined) delete globals.window
      else globals.window = prevWindow
      if (prevDocument === undefined) delete globals.document
      else globals.document = prevDocument
      if (prevPerformance === undefined) delete globals.performance
      else globals.performance = prevPerformance
      if (prevResizeObserver === undefined) delete globals.ResizeObserver
      else globals.ResizeObserver = prevResizeObserver
      globals.setTimeout = prevSetTimeout
      globals.clearTimeout = prevClearTimeout
      globals.setInterval = prevSetInterval
      globals.clearInterval = prevClearInterval
      if (prevRaf === undefined) delete globals.requestAnimationFrame
      else globals.requestAnimationFrame = prevRaf
      if (prevCancelRaf === undefined) delete globals.cancelAnimationFrame
      else globals.cancelAnimationFrame = prevCancelRaf
    },
  }
}

// --- 1. Pausable timers (`after`, `every`, `isPaused`) in Playables ----------

{
  const env = setupFakeEnv({ playables: true })
  try {
    check('Playables starts unpaused', !isPaused())
    check(
      'pausable registers zero visibilitychange/blur/focus listeners',
      (env.documentListeners.get('visibilitychange')?.size ?? 0) === 0 &&
        (env.windowListeners.get('blur')?.size ?? 0) === 0 &&
        (env.windowListeners.get('focus')?.size ?? 0) === 0,
    )

    let afterHits = 0
    let everyHits = 0
    const cancelAfter = after(1000, () => {
      afterHits += 1
    })
    const cancelEvery = every(250, () => {
      everyHits += 1
    })

    // Advance 350 ms: `every(250)` fires once at 250 ms (150 ms left); `after(1000)` has 650 ms left.
    env.advance(350)
    check(
      'before pause, every fires on schedule and after waits',
      everyHits === 1 && afterHits === 0,
      `every=${everyHits}, after=${afterHits}`,
    )

    // visibilitychange alone must NOT pause timers or flip isPaused().
    env.setHidden(true)
    env.advance(50) // total 400 ms: `after` now has 600 ms left, `every` has 100 ms left
    check(
      'visibilitychange alone does not pause isPaused() or timers',
      !isPaused() && env.pendingTimerCount() === 2,
      `paused=${isPaused()}, pending=${env.pendingTimerCount()}`,
    )

    // Pause via YouTube SDK.
    env.firePause()
    check(
      'onPause sets isPaused() and clears every pending timer',
      isPaused() && env.pendingTimerCount() === 0,
      `paused=${isPaused()}, pending=${env.pendingTimerCount()}`,
    )

    // Advance 60 full seconds while paused -> nothing runs.
    env.advance(60_000)
    check(
      'while paused, neither after nor every fires no matter how much time passes',
      everyHits === 1 && afterHits === 0 && env.pendingTimerCount() === 0,
      `every=${everyHits}, after=${afterHits}`,
    )

    // visibilitychange back to visible must NOT resume while Playables is paused.
    env.setHidden(false)
    env.advance(10_000)
    check(
      'visibilitychange(visible) alone does not resume Playables pause',
      isPaused() && everyHits === 1 && afterHits === 0 && env.pendingTimerCount() === 0,
    )

    // Timer created while already paused stays dormant until resume.
    let pausedCreatedHits = 0
    const cancelWhilePaused = after(300, () => {
      pausedCreatedHits += 1
    })
    env.advance(5_000)
    check(
      'timer created while paused schedules nothing until onResume',
      pausedCreatedHits === 0 && env.pendingTimerCount() === 0,
    )

    // Resume: `every` has 100 ms left, `pausedCreated` has 300 ms left, `after` has 600 ms left.
    env.fireResume()
    check('onResume clears isPaused()', !isPaused())

    env.advance(99)
    check('every does not fire 1 ms early after resume', everyHits === 1, `every=${everyHits}`)
    env.advance(1)
    check(
      'every carries on with the exact time it had left (100 ms, not 250 ms)',
      everyHits === 2,
      `every=${everyHits}`,
    )

    // Next tick of `every` must return to full 250 ms period.
    env.advance(200) // +300 ms since resume -> pausedCreated fires, every still waiting 50 ms
    check(
      'timer created while paused fires 300 ms after resume; every uses full 250 ms period next',
      pausedCreatedHits === 1 && everyHits === 2 && afterHits === 0,
      `pausedCreated=${pausedCreatedHits}, every=${everyHits}, after=${afterHits}`,
    )
    env.advance(50) // +350 ms since resume -> every fires 3rd time
    check('every fires again one full period later', everyHits === 3, `every=${everyHits}`)

    // Pause a second time before `after` finishes: 250 ms left (600 - 350).
    env.firePause()
    env.advance(30_000)
    check(
      'second pause freezes remaining time again with zero pending timers',
      afterHits === 0 && everyHits === 3 && env.pendingTimerCount() === 0,
    )
    env.fireResume()
    env.advance(249)
    check('after does not fire 1 ms early after second resume', afterHits === 0)
    env.advance(1)
    check(
      'after fires with exact remaining time across multiple pause cycles',
      afterHits === 1,
      `after=${afterHits}`,
    )

    // Cancelling timers stops all future ticks and cleans up.
    cancelAfter()
    cancelWhilePaused()
    cancelEvery()
    const hitsAtCancel = everyHits
    env.advance(5_000)
    check(
      'cancelling timers stops future ticks and leaves zero pending timers',
      everyHits === hitsAtCancel && env.pendingTimerCount() === 0,
    )
  } finally {
    env.restore()
  }
}

// --- 2. stage.loop, DOM pause freeze (.inert + .is-paused), resize while paused

{
  const env = setupFakeEnv({ playables: true })
  try {
    const parent = makeElement(390, 844)
    const fakeRenderer = makeFakeRenderer()
    const fakeCam = makePerspectiveCamera()
    const fakeScene = {} as THREE.Scene
    const resizeCalls: [number, number][] = []

    let stageRef: ReturnType<typeof createStage3D> | null = null
    const stage = createStage3D({
      parent: parent as unknown as HTMLElement,
      renderer: fakeRenderer as unknown as THREE.WebGLRenderer,
      onResize(w, h) {
        resizeCalls.push([w, h])
        // Even if a game's resize hook calls stage.render, nothing may draw while paused.
        stageRef?.render(fakeScene, fakeCam as unknown as THREE.Camera)
      },
    })
    stageRef = stage
    stage.track(fakeCam as unknown as THREE.PerspectiveCamera)
    const overlay = stage.overlay as unknown as FakeElement

    check(
      'stage starts unpaused with overlay.inert false and no .is-paused class',
      overlay.inert === false && !parent.classList.contains('is-paused'),
    )
    check(
      'stage3d registers zero visibilitychange/blur/focus listeners',
      (env.documentListeners.get('visibilitychange')?.size ?? 0) === 0 &&
        (env.windowListeners.get('blur')?.size ?? 0) === 0 &&
        (env.windowListeners.get('focus')?.size ?? 0) === 0,
    )

    const deltas: number[] = []
    const stopLoop = stage.loop((dt) => {
      deltas.push(dt)
      stage.render(fakeScene, fakeCam as unknown as THREE.Camera)
    })

    // First frame gets dt = 0, second gets 16 ms = 0.016 s.
    env.stepFrame(16)
    env.stepFrame(16)
    check(
      'stage.loop delivers dt=0 on first frame and exact elapsed delta on next frame',
      deltas.length === 2 &&
        deltas[0] === 0 &&
        Math.abs(deltas[1] - 0.016) < 1e-9 &&
        env.pendingRafCount() === 1,
      `deltas=${deltas.map((d) => d.toFixed(4)).join(',')}`,
    )

    // visibilitychange alone does NOT stop the loop or freeze the overlay.
    env.setHidden(true)
    env.stepFrame(16)
    check(
      'visibilitychange alone does not pause stage.loop or set overlay.inert',
      deltas.length === 3 && overlay.inert === false && !parent.classList.contains('is-paused'),
    )

    // Pause via YouTube SDK.
    env.firePause()
    check(
      'onPause cancels pending rAF, sets stage.overlay.inert=true, and adds .is-paused',
      env.pendingRafCount() === 0 &&
        overlay.inert === true &&
        parent.classList.contains('is-paused'),
      `rafs=${env.pendingRafCount()}, inert=${overlay.inert}, pausedClass=${parent.classList.contains('is-paused')}`,
    )

    const framesAtPause = deltas.length
    const rendersAtPause = fakeRenderer.renderCalls
    env.stepFrame(16)
    env.stepFrame(5_000)
    env.stepFrame(30_000)
    check(
      'while paused, zero frame callbacks run and zero rAFs are scheduled',
      deltas.length === framesAtPause &&
        fakeRenderer.renderCalls === rendersAtPause &&
        env.pendingRafCount() === 0,
    )

    // Resize arriving while paused updates renderer/camera size without drawing a frame.
    const projBeforeResize = fakeCam.projectionUpdates
    env.triggerResize(parent, 844, 390)
    check(
      'resize while paused updates renderer size and camera aspect without drawing a frame',
      fakeRenderer.width === 844 &&
        fakeRenderer.height === 390 &&
        Math.abs(fakeCam.aspect - 844 / 390) < 1e-9 &&
        fakeCam.projectionUpdates > projBeforeResize &&
        fakeRenderer.renderCalls === rendersAtPause,
      `size=${fakeRenderer.width}x${fakeRenderer.height}, renders=${fakeRenderer.renderCalls} (was ${rendersAtPause})`,
    )

    // Resume: overlay.inert -> false, .is-paused removed, immediate redraw from paused resize,
    // and first rAF frame receives dt === 0.
    env.fireResume()
    check(
      'onResume restores overlay.inert=false, removes .is-paused, draws resized frame immediately, and schedules rAF',
      overlay.inert === false &&
        !parent.classList.contains('is-paused') &&
        fakeRenderer.renderCalls === rendersAtPause + 1 &&
        env.pendingRafCount() === 1,
      `inert=${overlay.inert}, renders=${fakeRenderer.renderCalls}, rafs=${env.pendingRafCount()}`,
    )

    env.stepFrame(16)
    env.stepFrame(20)
    check(
      'first frame after onResume gets dt=0, followed by normal dt=0.020',
      deltas.length === framesAtPause + 2 &&
        deltas[framesAtPause] === 0 &&
        Math.abs(deltas[framesAtPause + 1] - 0.02) < 1e-9,
      `afterResume=${deltas.slice(framesAtPause).map((d) => d.toFixed(4)).join(',')}`,
    )

    // Calling stage.loop a second time replaces the first callback (only one rAF chain).
    let secondLoopHits = 0
    const countBeforeReplace = deltas.length
    const stopSecond = stage.loop(() => {
      secondLoopHits += 1
    })
    env.stepFrame(16)
    check(
      'calling stage.loop again replaces previous loop and keeps one rAF chain',
      deltas.length === countBeforeReplace && secondLoopHits === 1 && env.pendingRafCount() === 1,
    )

    // Stale stop handle from the first loop must not kill the replacement loop.
    stopLoop()
    env.stepFrame(16)
    check('stale stop handle does not stop replacement loop', secondLoopHits === 2)

    stopSecond()
    env.stepFrame(16)
    check(
      'stop handle cancels rAF cleanly',
      secondLoopHits === 2 && env.pendingRafCount() === 0,
    )

    stage.dispose()
    check(
      'stage.dispose removes canvas/overlay and WebGL context listeners',
      fakeRenderer.disposed &&
        fakeRenderer.domElement.removed &&
        overlay.removed &&
        (fakeRenderer.domElement.listeners.get('webglcontextlost')?.size ?? 0) === 0 &&
        (fakeRenderer.domElement.listeners.get('webglcontextrestored')?.size ?? 0) === 0,
    )
  } finally {
    env.restore()
  }
}

// --- 2b. Every shader is started before the first draw, and only then ---------

for (const startPaused of [false, true]) {
  const env = setupFakeEnv({ playables: true })
  try {
    const fakeRenderer = makeFakeRenderer()
    const stage = createStage3D({
      parent: makeElement(390, 844) as unknown as HTMLElement,
      renderer: fakeRenderer as unknown as THREE.WebGLRenderer,
    })
    const draw = () =>
      stage.render({} as THREE.Scene, makePerspectiveCamera() as unknown as THREE.Camera)
    const beforeAny = fakeRenderer.compiledAt.length
    if (startPaused) {
      env.firePause()
      draw()
    }
    const whilePaused = fakeRenderer.compiledAt.length + fakeRenderer.renderCalls
    if (startPaused) env.fireResume()
    draw()
    draw()
    check(
      startPaused
        ? 'a stage paused before its first frame starts them when it resumes'
        : 'every shader is started once, before the first draw',
      beforeAny === 0 &&
        whilePaused === 0 &&
        fakeRenderer.compiledAt.join() === '0' &&
        fakeRenderer.renderCalls === (startPaused ? 3 : 2),
      `compile after ${fakeRenderer.compiledAt.join(',') || 'no'} draws, of ${fakeRenderer.renderCalls}`,
    )
    stage.dispose()
  } finally {
    env.restore()
  }
}

// --- 3. WebGL context loss & restoration (including interaction with pause) --

{
  const env = setupFakeEnv({ playables: true })
  try {
    const parent = makeElement(390, 844)
    const fakeRenderer = makeFakeRenderer()
    const fakeCam = makePerspectiveCamera()
    const fakeScene = {} as THREE.Scene

    const stage = createStage3D({
      parent: parent as unknown as HTMLElement,
      renderer: fakeRenderer as unknown as THREE.WebGLRenderer,
    })
    const deltas: number[] = []
    stage.loop((dt) => {
      deltas.push(dt)
      stage.render(fakeScene, fakeCam as unknown as THREE.Camera)
    })
    env.stepFrame(16)
    env.stepFrame(16)
    const rendersBeforeLoss = fakeRenderer.renderCalls
    const framesBeforeLoss = deltas.length

    env.sdkCalls.length = 0
    const lostEv = fakeRenderer.domElement.dispatch('webglcontextlost')
    check(
      'webglcontextlost calls preventDefault(), logs error in Playables, and stops rAF',
      lostEv.defaultPrevented &&
        env.sdkCalls.includes('logError') &&
        env.pendingRafCount() === 0,
      `prevented=${lostEv.defaultPrevented}, sdk=${env.sdkCalls.join(',')}, rafs=${env.pendingRafCount()}`,
    )

    // While context is lost, loop and direct stage.render must not draw.
    stage.render(fakeScene, fakeCam as unknown as THREE.Camera)
    env.stepFrame(16)
    env.stepFrame(1000)
    check(
      'while WebGL context is lost, rendering and loop stay paused',
      fakeRenderer.renderCalls === rendersBeforeLoss &&
        deltas.length === framesBeforeLoss &&
        env.pendingRafCount() === 0,
    )

    // Restoring while unpaused immediately redraws and restarts loop with dt = 0.
    fakeRenderer.domElement.dispatch('webglcontextrestored')
    check(
      'webglcontextrestored redraws immediately and reschedules loop',
      fakeRenderer.renderCalls === rendersBeforeLoss + 1 && env.pendingRafCount() === 1,
    )
    env.stepFrame(16)
    check(
      'first frame after webglcontextrestored receives dt=0',
      deltas.length === framesBeforeLoss + 1 && deltas[framesBeforeLoss] === 0,
    )

    // Context restored WHILE Playables is paused must stay paused until onResume.
    env.firePause()
    fakeRenderer.domElement.dispatch('webglcontextlost')
    const rendersWhilePausedLost = fakeRenderer.renderCalls
    fakeRenderer.domElement.dispatch('webglcontextrestored')
    env.stepFrame(16)
    check(
      'webglcontextrestored while paused does not draw or restart loop until onResume',
      fakeRenderer.renderCalls === rendersWhilePausedLost && env.pendingRafCount() === 0,
    )
    env.fireResume()
    check(
      'onResume after paused context restoration draws and restarts loop',
      fakeRenderer.renderCalls === rendersWhilePausedLost + 1 && env.pendingRafCount() === 1,
    )

    // onResume while context is STILL lost must not draw or restart loop until context restores.
    env.firePause()
    fakeRenderer.domElement.dispatch('webglcontextlost')
    const rendersBeforeResumeLost = fakeRenderer.renderCalls
    env.fireResume()
    env.stepFrame(16)
    check(
      'onResume while WebGL context is still lost unfreezes overlay but holds rendering until restored',
      (stage.overlay as unknown as FakeElement).inert === false &&
        fakeRenderer.renderCalls === rendersBeforeResumeLost &&
        env.pendingRafCount() === 0,
    )
    fakeRenderer.domElement.dispatch('webglcontextrestored')
    check(
      'subsequent webglcontextrestored restarts rendering',
      fakeRenderer.renderCalls === rendersBeforeResumeLost + 1 && env.pendingRafCount() === 1,
    )

    stage.dispose()
  } finally {
    env.restore()
  }
}

// --- 4. Website build (__PLAYABLES__ = false): nothing pauses, zero SDK calls

{
  const env = setupFakeEnv({ playables: false })
  try {
    const parent = makeElement(390, 844)
    const fakeRenderer = makeFakeRenderer()
    const stage = createStage3D({
      parent: parent as unknown as HTMLElement,
      renderer: fakeRenderer as unknown as THREE.WebGLRenderer,
    })

    let afterHits = 0
    let everyHits = 0
    const stopAfter = after(200, () => {
      afterHits += 1
    })
    const stopEvery = every(100, () => {
      everyHits += 1
    })
    const deltas: number[] = []
    stage.loop((dt) => {
      deltas.push(dt)
    })

    env.firePause()
    env.stepFrame(100)
    env.stepFrame(100)
    check(
      'website build never touches ytgame, never pauses, and clamps long frames to 50 ms',
      !isPaused() &&
        env.sdkCalls.length === 0 &&
        (stage.overlay as unknown as FakeElement).inert === false &&
        afterHits === 1 &&
        everyHits === 2 &&
        deltas.length === 2 &&
        deltas[0] === 0 &&
        Math.abs(deltas[1] - 0.05) < 1e-9,
      `sdk=${env.sdkCalls.join(',')}, after=${afterHits}, every=${everyHits}, deltas=${deltas.join(',')}`,
    )

    // WebGL context loss still calls preventDefault() and recovers on website without logError().
    const lost = fakeRenderer.domElement.dispatch('webglcontextlost')
    check(
      'website build still handles webglcontextlost without calling ytgame.health.logError',
      lost.defaultPrevented && env.pendingRafCount() === 0 && env.sdkCalls.length === 0,
    )
    fakeRenderer.domElement.dispatch('webglcontextrestored')
    check('website build resumes loop on webglcontextrestored', env.pendingRafCount() === 1)

    stopAfter()
    stopEvery()
    stage.dispose()
  } finally {
    env.restore()
  }
}

// --- 5. CSS pause freeze rule exists in shared/stage3d.css -------------------

{
  const css = readFileSync(join(ROOT, 'shared/stage3d.css'), 'utf8')
  check(
    'shared/stage3d.css defines .is-paused with animation-play-state: paused !important',
    /\.is-paused[\s\S]*animation-play-state:\s*paused\s*!important/.test(css),
  )
}

console.log(ok ? '\nALL PAUSABLE CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
