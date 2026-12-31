// Pure unit tests for the shared procedural music sequencer and audio bus
// (`shared/music.ts`, #233).
//
//   npx tsx shared/music_test.ts
import {
  createAudioBus,
  createMusicEngine,
  midiToHz,
  parseNote,
  seq,
  stepDurationSec,
  trackCycleSteps,
  type MusicTrack,
} from './music'
import { ready, resetPlayablesForTest, type YtGameSdk } from './playables'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const throws = (fn: () => unknown): boolean => {
  try {
    fn()
    return false
  } catch {
    return true
  }
}

console.log('\nshared/music_test.ts')

// --- pitch & tempo arithmetic ------------------------------------------------

check(
  'midiToHz maps A4 (69) to 440 Hz and octaves double cleanly',
  Math.abs(midiToHz(69) - 440) < 1e-9 &&
    Math.abs(midiToHz(81) - 880) < 1e-9 &&
    Math.abs(midiToHz(57) - 220) < 1e-9 &&
    Math.abs(midiToHz(60) - 261.6255653) < 1e-5,
  `C4=${midiToHz(60).toFixed(2)} Hz, A4=${midiToHz(69)} Hz`,
)

check(
  'parseNote handles naturals, sharps, flats, and case',
  parseNote('C4') === 60 &&
    parseNote('A4') === 69 &&
    parseNote('F#3') === 54 &&
    parseNote('Gb3') === 54 &&
    parseNote('bb2') === 46 &&
    parseNote('C0') === 12,
  `C4=${parseNote('C4')}, F#3=${parseNote('F#3')}, Bb2=${parseNote('bb2')}`,
)

check(
  'parseNote rejects malformed note names',
  throws(() => parseNote('H4')) && throws(() => parseNote('C')) && throws(() => parseNote('')),
)

check(
  'stepDurationSec computes beat subdivisions accurately',
  Math.abs(stepDurationSec(120, 2) - 0.25) < 1e-9 &&
    Math.abs(stepDurationSec(120, 4) - 0.125) < 1e-9 &&
    Math.abs(stepDurationSec(90, 3) - 60 / 90 / 3) < 1e-9,
  `120bpm/8th=${stepDurationSec(120, 2)}s`,
)

check(
  'stepDurationSec rejects non-positive tempo or subdivision',
  throws(() => stepDurationSec(0, 2)) && throws(() => stepDurationSec(120, 0)),
)

// --- step pattern parser -----------------------------------------------------

{
  const steps = seq('C4 - E4 . | G4:0.6 - - _')
  check(
    'seq parses notes, ties, rests, velocities, and barlines',
    steps.length === 8 &&
      steps[0]?.midi === 60 &&
      steps[0]?.steps === 2 &&
      steps[0]?.vel === 1 &&
      steps[1] === null &&
      steps[2]?.midi === 64 &&
      steps[2]?.steps === 1 &&
      steps[3] === null &&
      steps[4]?.midi === 67 &&
      steps[4]?.steps === 3 &&
      Math.abs((steps[4]?.vel ?? 0) - 0.6) < 1e-9 &&
      steps[5] === null &&
      steps[6] === null &&
      steps[7] === null,
    `${steps.length} steps`,
  )

  const transposed = seq('C4 G4', 12)
  check(
    'seq applies optional semitone transposition',
    transposed[0]?.midi === 72 && transposed[1]?.midi === 79,
    `C5=${transposed[0]?.midi}, G5=${transposed[1]?.midi}`,
  )

  check(
    'seq rejects invalid velocity suffixes',
    throws(() => seq('C4:-1')) && throws(() => seq('C4:abc')),
  )
}

// --- track validation & headless engine state --------------------------------

{
  const a: MusicTrack = {
    id: 'alpha',
    bpm: 108,
    stepsPerBeat: 2,
    voices: [
      { wave: 'triangle', gain: 0.04, steps: seq('C4 E4 G4 B4') },
      { wave: 'sine', gain: 0.04, steps: seq('C3 - G2 - A2 -') },
    ],
  }
  const b: MusicTrack = {
    id: 'beta',
    bpm: 128,
    stepsPerBeat: 4,
    voices: [{ wave: 'sawtooth', gain: 0.03, steps: seq('A2 . A2 . | C3 . E3 .') }],
  }

  check(
    'trackCycleSteps computes LCM across polymetric voices',
    trackCycleSteps(a) === 12 && trackCycleSteps(b) === 8,
    `alpha=${trackCycleSteps(a)}, beta=${trackCycleSteps(b)}`,
  )

  check(
    'trackCycleSteps rejects empty voices or tracks',
    throws(() => trackCycleSteps({ id: 'empty', bpm: 100, voices: [] })) &&
      throws(() =>
        trackCycleSteps({ id: 'blank', bpm: 100, voices: [{ wave: 'sine', gain: 0.02, steps: [] }] }),
      ),
  )

  const engine = createMusicEngine([a, b], 'alpha')
  check(
    'music engine tracks state cleanly before AudioContext attaches',
    engine.currentTrack() === 'alpha' && !engine.isPlaying(),
  )
  engine.start()
  engine.setTrack('beta')
  engine.setLayer(2)
  engine.setCutoff(900)
  check(
    'start, setTrack, setLayer, setCutoff update engine safely headless',
    engine.isPlaying() && engine.currentTrack() === 'beta',
  )
  engine.stop()
  check('stop halts playback flag cleanly', !engine.isPlaying())
  engine.dispose()
}

// --- every game's soundtrack validates cleanly -------------------------------

const GAME_TRACKS: readonly [string, () => Promise<{ TRACKS: readonly MusicTrack[] }>, number][] = [
  ['tower-stacker', () => import('../tower-stacker/audio'), 2],
  ['tube-runner', () => import('../tube-runner/audio'), 6],
  ['potion-sort', () => import('../potion-sort/sound'), 5],
  ['minigolf', () => import('../minigolf/audio'), 3],
  ['tilt-maze', () => import('../tilt-maze/audio'), 3],
  ['voxel-digger', () => import('../voxel-digger/audio'), 1],
  ['lantern-keeper', () => import('../lantern-keeper/audio'), 2],
]

for (const [name, load, expectedCount] of GAME_TRACKS) {
  const { TRACKS } = await load()
  const ids = new Set(TRACKS.map((t) => t.id))
  const cycles = TRACKS.map((t) => trackCycleSteps(t))
  check(
    `${name}: soundtrack defines ${expectedCount} valid unique track(s)`,
    TRACKS.length === expectedCount && ids.size === expectedCount && cycles.every((c) => c > 0),
    TRACKS.map((t, i) => `${t.id}@${t.bpm}bpm(${cycles[i]})`).join(', '),
  )
}

// --- #233: Playables audio gate, pause/resume, iOS states, website visibility

interface FakeAudioParam {
  value: number
  lastTarget: number
  setValueAtTime(v: number, _t: number): void
  linearRampToValueAtTime(v: number, _t: number): void
  exponentialRampToValueAtTime(v: number, _t: number): void
  setTargetAtTime(v: number, _t: number, _tc: number): void
  cancelScheduledValues(_t: number): void
}

function makeParam(initial = 0): FakeAudioParam {
  return {
    value: initial,
    lastTarget: initial,
    setValueAtTime(v: number) {
      this.value = v
      this.lastTarget = v
    },
    linearRampToValueAtTime(v: number) {
      this.lastTarget = v
    },
    exponentialRampToValueAtTime(v: number) {
      this.lastTarget = v
    },
    setTargetAtTime(v: number) {
      this.value = v
      this.lastTarget = v
    },
    cancelScheduledValues() {},
  }
}

interface FakeNode {
  connectedTo: unknown[]
  disconnected: boolean
  connect<T>(dest: T): T
  disconnect(): void
}

function makeNode(): FakeNode {
  return {
    connectedTo: [],
    disconnected: false,
    connect<T>(dest: T): T {
      this.connectedTo.push(dest)
      return dest
    },
    disconnect() {
      this.disconnected = true
    },
  }
}

interface FakeGainNode extends FakeNode {
  gain: FakeAudioParam
}

interface FakeFilterNode extends FakeNode {
  type: BiquadFilterType
  frequency: FakeAudioParam
  Q: FakeAudioParam
}

interface FakeScheduledNode extends FakeNode {
  startedAt: number | null
  stoppedAt: number | null
  stoppedImmediate: boolean
  onended: (() => void) | null
  start(when?: number, _offset?: number): void
  stop(when?: number): void
}

type FakeCtxState = 'running' | 'suspended' | 'interrupted' | 'closed'
type ResumeMode = 'resolve' | 'reject' | 'stay-suspended'

interface FakeAudioContextInstance {
  state: FakeCtxState
  currentTime: number
  sampleRate: number
  destination: FakeNode
  suspendCalls: number
  resumeCalls: number
  gains: FakeGainNode[]
  oscillatorsStarted: number
  noiseSourcesStarted: number
  stoppedNodes: number
  resumeMode: ResumeMode
  createGain(): FakeGainNode
  createBiquadFilter(): FakeFilterNode
  createOscillator(): FakeScheduledNode & {
    type: OscillatorType
    frequency: FakeAudioParam
    detune: FakeAudioParam
  }
  createBuffer(_channels: number, length: number, _sampleRate: number): {
    getChannelData(_ch: number): Float32Array
  }
  createBufferSource(): FakeScheduledNode & { buffer: unknown; loop: boolean }
  suspend(): Promise<void>
  resume(): Promise<void>
}

interface FakeEnv {
  contexts: FakeAudioContextInstance[]
  nextInitialState: FakeCtxState
  nextResumeMode: ResumeMode
  windowListeners: Map<string, Set<() => void>>
  documentListeners: Map<string, Set<() => void>>
  activeIntervals: Map<number, () => void>
  setHidden(next: boolean): void
  dispatchWindow(type: string): void
  tickIntervals(): void
  setAudio(enabled: boolean): void
  firePause(): void
  fireResume(): void
  sdkCalls: string[]
  sdkPauseCount(): number
  sdkResumeCount(): number
  sdkAudioCount(): number
  restore(): void
}

const globals = globalThis as {
  __PLAYABLES__?: boolean
  ytgame?: YtGameSdk
  window?: unknown
  document?: unknown
  setInterval: typeof setInterval
  clearInterval: typeof clearInterval
}

function setupFakeEnv(opts: {
  playables: boolean
  inEnv?: boolean
  initialAudioEnabled?: boolean
  initialCtxState?: FakeCtxState
  initialResumeMode?: ResumeMode
  initialHidden?: boolean
}): FakeEnv {
  resetPlayablesForTest()
  const prevPlayables = globals.__PLAYABLES__
  const prevYtgame = globals.ytgame
  const prevWindow = globals.window
  const prevDocument = globals.document
  const prevSetInterval = globals.setInterval
  const prevClearInterval = globals.clearInterval

  const contexts: FakeAudioContextInstance[] = []
  let nextInitialState: FakeCtxState = opts.initialCtxState ?? 'running'
  let nextResumeMode: ResumeMode = opts.initialResumeMode ?? 'resolve'

  class FakeAudioContext implements FakeAudioContextInstance {
    state: FakeCtxState = nextInitialState
    currentTime = 1.0
    sampleRate = 48000
    destination: FakeNode = makeNode()
    suspendCalls = 0
    resumeCalls = 0
    gains: FakeGainNode[] = []
    oscillatorsStarted = 0
    noiseSourcesStarted = 0
    stoppedNodes = 0
    resumeMode: ResumeMode = nextResumeMode

    constructor() {
      contexts.push(this)
    }

    createGain(): FakeGainNode {
      const node: FakeGainNode = { ...makeNode(), gain: makeParam(1) }
      this.gains.push(node)
      return node
    }

    createBiquadFilter(): FakeFilterNode {
      return {
        ...makeNode(),
        type: 'lowpass',
        frequency: makeParam(350),
        Q: makeParam(1),
      }
    }

    createOscillator() {
      const node = {
        ...makeNode(),
        type: 'sine' as OscillatorType,
        frequency: makeParam(440),
        detune: makeParam(0),
        startedAt: null as number | null,
        stoppedAt: null as number | null,
        stoppedImmediate: false,
        onended: null as (() => void) | null,
        start: (when = 0) => {
          node.startedAt = when
          this.oscillatorsStarted += 1
        },
        stop: (when?: number) => {
          if (when === undefined) {
            node.stoppedImmediate = true
            this.stoppedNodes += 1
          } else {
            node.stoppedAt = when
          }
        },
      }
      return node
    }

    createBuffer(_channels: number, length: number) {
      const buf = new Float32Array(length)
      return {
        getChannelData() {
          return buf
        },
      }
    }

    createBufferSource() {
      const node = {
        ...makeNode(),
        buffer: null as unknown,
        loop: false,
        startedAt: null as number | null,
        stoppedAt: null as number | null,
        stoppedImmediate: false,
        onended: null as (() => void) | null,
        start: (when = 0) => {
          node.startedAt = when
          this.noiseSourcesStarted += 1
        },
        stop: (when?: number) => {
          if (when === undefined) {
            node.stoppedImmediate = true
            this.stoppedNodes += 1
          } else {
            node.stoppedAt = when
          }
        },
      }
      return node
    }

    suspend(): Promise<void> {
      this.suspendCalls += 1
      this.state = 'suspended'
      return Promise.resolve()
    }

    resume(): Promise<void> {
      this.resumeCalls += 1
      if (this.resumeMode === 'reject') {
        return Promise.reject(new Error('not allowed without gesture'))
      }
      if (this.resumeMode === 'stay-suspended') {
        return Promise.resolve()
      }
      this.state = 'running'
      return Promise.resolve()
    }
  }

  const windowListeners = new Map<string, Set<() => void>>()
  const documentListeners = new Map<string, Set<() => void>>()
  const activeIntervals = new Map<number, () => void>()
  let nextIntervalId = 1

  const fakeWindow = {
    AudioContext: FakeAudioContext,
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
    hidden: opts.initialHidden ?? false,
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

  let audioEnabled = opts.initialAudioEnabled ?? true
  const pauseListeners = new Set<() => void>()
  const resumeListeners = new Set<() => void>()
  const audioListeners = new Set<(enabled: boolean) => void>()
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
      isAudioEnabled() {
        return audioEnabled
      },
      onAudioEnabledChange(cb) {
        audioListeners.add(cb)
        return () => audioListeners.delete(cb)
      },
      onPause(cb) {
        pauseListeners.add(cb)
        return () => pauseListeners.delete(cb)
      },
      onResume(cb) {
        resumeListeners.add(cb)
        return () => resumeListeners.delete(cb)
      },
    },
    engagement: {
      sendScore: () => Promise.resolve(),
    },
    health: {
      logError() {},
      logWarning() {},
    },
  }

  globals.__PLAYABLES__ = opts.playables
  globals.ytgame = sdk
  globals.window = fakeWindow
  globals.document = fakeDocument
  globals.setInterval = ((fn: () => void) => {
    const id = nextIntervalId++
    activeIntervals.set(id, fn)
    return id as unknown as ReturnType<typeof setInterval>
  }) as typeof setInterval
  globals.clearInterval = ((id: ReturnType<typeof setInterval>) => {
    activeIntervals.delete(id as unknown as number)
  }) as typeof clearInterval

  return {
    contexts,
    get nextInitialState() {
      return nextInitialState
    },
    set nextInitialState(s: FakeCtxState) {
      nextInitialState = s
    },
    get nextResumeMode() {
      return nextResumeMode
    },
    set nextResumeMode(m: ResumeMode) {
      nextResumeMode = m
    },
    windowListeners,
    documentListeners,
    activeIntervals,
    setHidden(next: boolean) {
      fakeDocument.hidden = next
      for (const fn of [...(documentListeners.get('visibilitychange') ?? [])]) fn()
    },
    dispatchWindow(type: string) {
      for (const fn of [...(windowListeners.get(type) ?? [])]) fn()
    },
    tickIntervals() {
      for (const fn of [...activeIntervals.values()]) fn()
    },
    setAudio(enabled: boolean) {
      audioEnabled = enabled
      for (const fn of [...audioListeners]) fn(enabled)
    },
    firePause() {
      for (const fn of [...pauseListeners]) fn()
    },
    fireResume() {
      for (const fn of [...resumeListeners]) fn()
    },
    sdkCalls,
    sdkPauseCount: () => pauseListeners.size,
    sdkResumeCount: () => resumeListeners.size,
    sdkAudioCount: () => audioListeners.size,
    restore() {
      resetPlayablesForTest()
      if (prevPlayables === undefined) delete globals.__PLAYABLES__
      else globals.__PLAYABLES__ = prevPlayables
      if (prevYtgame === undefined) delete globals.ytgame
      else globals.ytgame = prevYtgame
      if (prevWindow === undefined) delete globals.window
      else globals.window = prevWindow
      if (prevDocument === undefined) delete globals.document
      else globals.document = prevDocument
      globals.setInterval = prevSetInterval
      globals.clearInterval = prevClearInterval
    },
  }
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}

const TEST_TRACKS: readonly MusicTrack[] = [
  {
    id: 'one',
    bpm: 120,
    stepsPerBeat: 2,
    voices: [{ wave: 'sine', gain: 0.05, steps: seq('C4 E4 G4 B4') }],
  },
  {
    id: 'two',
    bpm: 120,
    stepsPerBeat: 2,
    voices: [{ wave: 'triangle', gain: 0.05, steps: seq('A4 G4 E4 C4') }],
  },
]

// A. Playables YouTube mute gate: player controls cannot override host mute.
{
  const env = setupFakeEnv({ playables: true, initialAudioEnabled: false })
  try {
    const bus = createAudioBus()
    check('Playables muted start: bus reports isMuted() === true', bus.isMuted())

    bus.ensureCtx()
    const ctx = env.contexts[0]
    const masterGain = ctx?.gains[0]
    check(
      'Playables muted start: ensureCtx unlocks AudioContext at masterGain 0',
      !!ctx && ctx.state === 'running' && masterGain?.gain.value === 0,
      `state=${ctx?.state}, gain=${masterGain?.gain.value}`,
    )

    bus.tone({ freq: 440, durationMs: 80, type: 'sine', gain: 0.1 })
    bus.noise({ durationMs: 60, gain: 0.1, filterHz: 1200 })
    check(
      'Playables muted: tone() and noise() emit nothing',
      ctx.oscillatorsStarted === 0 && ctx.noiseSourcesStarted === 0,
    )

    bus.setMuted(false)
    const toggledOnce = bus.toggleMuted()
    const toggledTwice = bus.toggleMuted()
    bus.setMuted(false)
    bus.tone({ freq: 440, durationMs: 80, type: 'sine', gain: 0.1 })
    check(
      'Playables muted: player setMuted(false) / toggleMuted() cannot raise gain or unmute',
      bus.isMuted() &&
        toggledOnce === true &&
        toggledTwice === true &&
        masterGain.gain.value === 0 &&
        ctx.oscillatorsStarted === 0,
      `muted=${bus.isMuted()}, gain=${masterGain.gain.value}, osc=${ctx.oscillatorsStarted}`,
    )

    // Host unmutes -> sound works immediately on the already-unlocked context.
    env.setAudio(true)
    bus.tone({ freq: 440, durationMs: 80, type: 'sine', gain: 0.1 })
    check(
      'Playables host unmute: raises gain to 1 immediately without recreating context',
      !bus.isMuted() &&
        env.contexts.length === 1 &&
        masterGain.gain.value === 1 &&
        ctx.oscillatorsStarted === 1,
      `ctxs=${env.contexts.length}, gain=${masterGain.gain.value}, osc=${ctx.oscillatorsStarted}`,
    )

    // Host mutes again -> gain drops to 0; player mute + host unmute still stays muted (AND gate).
    env.setAudio(false)
    check(
      'Playables host mute: drops gain to 0 immediately',
      bus.isMuted() && masterGain.gain.value === 0,
    )
    bus.setMuted(true)
    env.setAudio(true)
    check(
      'Playables AND gate: playerMuted stays silent even after host unmutes',
      bus.isMuted() && masterGain.gain.value === 0,
    )
    bus.setMuted(false)
    check(
      'Playables AND gate: audible once both host and player are unmuted',
      !bus.isMuted() && masterGain.gain.value === 1,
    )

    bus.dispose()
  } finally {
    env.restore()
  }
}

// B. Playables pause/resume: ignores visibilitychange, suspends ctx, stops scheduler,
//    and stays strictly orthogonal to mute / ensureCtx / start / setTrack.
{
  const env = setupFakeEnv({ playables: true, initialAudioEnabled: true })
  try {
    const bus = createAudioBus()
    const music = createMusicEngine(TEST_TRACKS, 'one')
    bus.onWake((ac, master) => {
      music.attach(ac, master)
      if (!music.isPlaying()) music.start()
    })

    check(
      'Playables registers zero visibilitychange/blur/focus listeners',
      (env.documentListeners.get('visibilitychange')?.size ?? 0) === 0 &&
        (env.windowListeners.get('blur')?.size ?? 0) === 0 &&
        (env.windowListeners.get('focus')?.size ?? 0) === 0,
    )

    bus.ensureCtx()
    const ctx = env.contexts[0]
    const masterGain = ctx.gains[0]
    const musicBusGain = ctx.gains[1]
    check(
      'Playables playback starts context, gain, and 60ms scheduler',
      ctx.state === 'running' &&
        masterGain.gain.value === 1 &&
        musicBusGain.gain.value > 0 &&
        env.activeIntervals.size === 1 &&
        ctx.oscillatorsStarted > 0,
    )

    // visibilitychange must change nothing in Playables.
    const oscBeforeVis = ctx.oscillatorsStarted
    env.setHidden(true)
    ctx.currentTime += 0.25
    env.tickIntervals()
    check(
      'Playables ignores visibilitychange (ctx stays running, scheduler keeps ticking)',
      ctx.state === 'running' &&
        ctx.suspendCalls === 0 &&
        masterGain.gain.value === 1 &&
        musicBusGain.gain.value > 0 &&
        env.activeIntervals.size === 1 &&
        ctx.oscillatorsStarted > oscBeforeVis,
    )

    // onPause suspends AudioContext, zeroes gains, kills active nodes, stops scheduler.
    env.firePause()
    check(
      'Playables onPause suspends ctx, zeroes master & music gains, stops scheduler',
      ctx.state === 'suspended' &&
        ctx.suspendCalls === 1 &&
        masterGain.gain.value === 0 &&
        musicBusGain.gain.value === 0 &&
        env.activeIntervals.size === 0 &&
        ctx.stoppedNodes > 0,
      `state=${ctx.state}, suspends=${ctx.suspendCalls}, intervals=${env.activeIntervals.size}`,
    )

    // While paused, nothing may wake, resume, raise gain, or restart scheduler.
    const resumesBefore = ctx.resumeCalls
    const oscBeforePausedCalls = ctx.oscillatorsStarted
    const ensuredWhilePaused = bus.ensureCtx()
    bus.tone({ freq: 520, durationMs: 80, type: 'sine', gain: 0.1 })
    bus.noise({ durationMs: 60, gain: 0.1, filterHz: 900 })
    music.start('two')
    music.setTrack('one')
    music.setVolume(1)
    env.setAudio(false)
    env.setAudio(true)
    check(
      'Playables while paused: ensureCtx/tone/start/setTrack/onAudioEnabledChange(true) do not resume or wake audio',
      ensuredWhilePaused === null &&
        ctx.state === 'suspended' &&
        ctx.resumeCalls === resumesBefore &&
        masterGain.gain.value === 0 &&
        musicBusGain.gain.value === 0 &&
        env.activeIntervals.size === 0 &&
        ctx.oscillatorsStarted === oscBeforePausedCalls,
      `state=${ctx.state}, resumes=${ctx.resumeCalls}, intervals=${env.activeIntervals.size}`,
    )

    // Advance clock by 10 seconds while paused, then onResume must snap to now (no burst).
    ctx.currentTime += 10
    const oscBeforeResume = ctx.oscillatorsStarted
    env.fireResume()
    await flushMicrotasks()
    const oscAfterResume = ctx.oscillatorsStarted - oscBeforeResume
    check(
      'Playables onResume resumes ctx, restores gains, restarts scheduler without bursting missed steps',
      ctx.state === 'running' &&
        ctx.resumeCalls === resumesBefore + 1 &&
        masterGain.gain.value === 1 &&
        musicBusGain.gain.value > 0 &&
        env.activeIntervals.size === 1 &&
        oscAfterResume >= 1 &&
        oscAfterResume <= 2,
      `state=${ctx.state}, oscAfterResume=${oscAfterResume}, intervals=${env.activeIntervals.size}`,
    )

    // Pause while YouTube muted -> onResume must keep gain 0 and not resume ctx until unmuted.
    env.setAudio(false)
    env.firePause()
    const resumesWhileMuted = ctx.resumeCalls
    env.fireResume()
    await flushMicrotasks()
    check(
      'Playables onResume while YouTube muted keeps gain 0 and ctx suspended',
      masterGain.gain.value === 0 &&
        ctx.state === 'suspended' &&
        ctx.resumeCalls === resumesWhileMuted,
    )
    env.setAudio(true)
    await flushMicrotasks()
    check(
      'Playables unmuting after resumed-while-muted raises gain and resumes ctx',
      masterGain.gain.value === 1 &&
        ctx.state === 'running' &&
        ctx.resumeCalls === resumesWhileMuted + 1,
    )

    bus.dispose()
    music.dispose()
    check(
      'Playables dispose cleans up all SDK pause/resume/audio subscriptions',
      env.sdkPauseCount() === 0 && env.sdkResumeCount() === 0 && env.sdkAudioCount() === 0,
    )
  } finally {
    env.restore()
  }
}

// C. iOS WebKit 'interrupted' state, rejected resume gesture retry, and muted-start SFX unlock.
{
  const env = setupFakeEnv({
    playables: true,
    initialAudioEnabled: true,
    initialCtxState: 'interrupted',
  })
  try {
    const bus = createAudioBus()
    bus.ensureCtx()
    await flushMicrotasks()
    const ctx = env.contexts[0]
    check(
      'iOS interrupted state: ensureCtx resumes interrupted AudioContext to running',
      ctx.state === 'running' && ctx.resumeCalls === 1,
      `state=${ctx.state}, resumes=${ctx.resumeCalls}`,
    )

    // Backgrounding interrupts context -> onResume resumes it even from 'interrupted'.
    env.firePause()
    ctx.state = 'interrupted'
    env.fireResume()
    await flushMicrotasks()
    check(
      'iOS interrupted state: onResume resumes interrupted AudioContext to running',
      ctx.state === 'running' && ctx.resumeCalls === 2,
      `state=${ctx.state}, resumes=${ctx.resumeCalls}`,
    )

    // Rejected ctx.resume() outside a user gesture arms one-shot pointerdown/keydown retry.
    env.firePause()
    ctx.resumeMode = 'reject'
    env.fireResume()
    await flushMicrotasks()
    check(
      'rejected resume on onResume arms pointerdown/keydown retry listeners',
      ctx.state === 'suspended' &&
        (env.windowListeners.get('pointerdown')?.size ?? 0) === 1 &&
        (env.windowListeners.get('keydown')?.size ?? 0) === 1,
    )

    ctx.resumeMode = 'resolve'
    env.dispatchWindow('pointerdown')
    await flushMicrotasks()
    check(
      'next pointerdown gesture retries resume, transitions to running, and disarms listeners',
      ctx.state === 'running' &&
        (env.windowListeners.get('pointerdown')?.size ?? 0) === 0 &&
        (env.windowListeners.get('keydown')?.size ?? 0) === 0,
    )

    // Pause while gesture retry is armed must disarm it so pointerdown during pause does not wake.
    env.firePause()
    ctx.resumeMode = 'reject'
    env.fireResume()
    await flushMicrotasks()
    env.firePause()
    ctx.resumeMode = 'resolve'
    const resumesAtPause = ctx.resumeCalls
    env.dispatchWindow('pointerdown')
    await flushMicrotasks()
    check(
      'onPause disarms gesture retry so pointerdown while paused cannot resume ctx',
      (env.windowListeners.get('pointerdown')?.size ?? 0) === 0 &&
        ctx.state === 'suspended' &&
        ctx.resumeCalls === resumesAtPause,
    )

    bus.dispose()
  } finally {
    env.restore()
  }
}

// C2. Muted-start unlock via SFX tone() on first gesture, then YouTube host unmute.
{
  const env = setupFakeEnv({
    playables: true,
    initialAudioEnabled: false,
    initialCtxState: 'suspended',
  })
  try {
    const bus = createAudioBus()
    bus.tone({ freq: 660, durationMs: 60, type: 'sine', gain: 0.1 })
    await flushMicrotasks()
    const ctx = env.contexts[0]
    const masterGain = ctx?.gains[0]
    check(
      'muted-start tone() unlocks AudioContext at gain 0 without emitting an oscillator',
      !!ctx &&
        ctx.state === 'running' &&
        masterGain.gain.value === 0 &&
        ctx.oscillatorsStarted === 0,
    )

    env.setAudio(true)
    await flushMicrotasks()
    check(
      'muted-start: later onAudioEnabledChange(true) raises gain to 1 immediately',
      !bus.isMuted() && masterGain.gain.value === 1 && ctx.state === 'running',
    )
    bus.dispose()
  } finally {
    env.restore()
  }
}

// D. Playables gameReady auto-start (and deferred start if paused at gameReady).
{
  const env = setupFakeEnv({ playables: true, initialAudioEnabled: true })
  try {
    const bus = createAudioBus()
    check('before gameReady, AudioContext is not yet created', bus.context() === null)
    ready()
    await flushMicrotasks()
    check(
      'Playables ready() auto-attempts AudioContext startup at gameReady',
      bus.context() !== null && env.contexts.length === 1 && env.contexts[0].state === 'running',
    )
    bus.dispose()
  } finally {
    env.restore()
  }

  const envPaused = setupFakeEnv({ playables: true, initialAudioEnabled: true })
  try {
    const bus = createAudioBus()
    envPaused.firePause()
    ready()
    await flushMicrotasks()
    check(
      'Playables ready() while paused does not create AudioContext',
      bus.context() === null && envPaused.contexts.length === 0,
    )
    envPaused.fireResume()
    await flushMicrotasks()
    check(
      'Playables onResume after paused gameReady starts AudioContext cleanly',
      bus.context() !== null && envPaused.contexts.length === 1 && envPaused.contexts[0].state === 'running',
    )
    bus.dispose()
  } finally {
    envPaused.restore()
  }
}

// E. Website build: visibilitychange still silences and resumes music as before.
{
  const env = setupFakeEnv({ playables: false, initialAudioEnabled: false })
  try {
    const bus = createAudioBus()
    const music = createMusicEngine(TEST_TRACKS, 'one')
    bus.onWake((ac, master) => {
      music.attach(ac, master)
      if (!music.isPlaying()) music.start()
    })

    check(
      'website ignores ytgame mute and registers visibilitychange listeners',
      !bus.isMuted() &&
        (env.documentListeners.get('visibilitychange')?.size ?? 0) > 0 &&
        env.sdkPauseCount() === 0 &&
        env.sdkAudioCount() === 0,
    )

    bus.ensureCtx()
    const ctx = env.contexts[0]
    const musicBusGain = ctx.gains[1]
    check(
      'website music starts audible with active scheduler',
      musicBusGain.gain.value > 0 && env.activeIntervals.size === 1,
    )

    env.setHidden(true)
    check(
      'website hidden tab silences music busGain to 0 and stops scheduler',
      musicBusGain.gain.value === 0 && env.activeIntervals.size === 0 && ctx.stoppedNodes > 0,
    )

    ctx.currentTime += 8
    const oscBeforeShow = ctx.oscillatorsStarted
    env.setHidden(false)
    const oscAfterShow = ctx.oscillatorsStarted - oscBeforeShow
    check(
      'website visible tab restores music busGain and scheduler without bursting missed notes',
      musicBusGain.gain.value > 0 &&
        env.activeIntervals.size === 1 &&
        oscAfterShow >= 1 &&
        oscAfterShow <= 2,
      `oscAfterShow=${oscAfterShow}`,
    )

    music.dispose()
    bus.dispose()
    check(
      'website dispose removes visibilitychange listeners',
      (env.documentListeners.get('visibilitychange')?.size ?? 0) === 0,
    )
  } finally {
    env.restore()
  }
}

// F. Website/standalone bus visibility suspend & muteKey persistence (ignored in Playables).
{
  const env = setupFakeEnv({ playables: false, initialAudioEnabled: true })
  const store = new Map<string, string>()
  const prevLS = (globalThis as { localStorage?: unknown }).localStorage
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  }
  try {
    const bus1 = createAudioBus({ muteKey: 'test_game_muted' })
    check('muteKey starts unmuted when unset', !bus1.isMuted())
    bus1.ensureCtx()
    const ctx = env.contexts[0]
    env.setHidden(true)
    check(
      'website bus suspends AudioContext and zeroes masterGain when tab hides',
      ctx.state === 'suspended' && ctx.gains[0].gain.value === 0,
    )
    env.setHidden(false)
    check(
      'website bus resumes AudioContext and restores masterGain when tab returns',
      ctx.state === 'running' && ctx.gains[0].gain.value === 1,
    )

    bus1.setMuted(true)
    check('muteKey writes "1" to storage on mute', store.get('test_game_muted') === '1')
    bus1.dispose()

    const bus2 = createAudioBus({ muteKey: 'test_game_muted' })
    check('new bus restores persisted mute state from muteKey', bus2.isMuted())
    bus2.setMuted(false)
    check('unmuting writes "0" to storage', store.get('test_game_muted') === '0')
    bus2.dispose()
  } finally {
    if (prevLS === undefined) delete (globalThis as { localStorage?: unknown }).localStorage
    else (globalThis as { localStorage?: unknown }).localStorage = prevLS
    env.restore()
  }
}

console.log(ok ? '\nALL MUSIC CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
