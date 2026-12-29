// Shared procedural Web Audio music sequencer and audio bus.
//
// Every game in this repository ships zero external audio files so CSP stays
// strict and bundles stay small. This module provides two building blocks:
//
//   1. `createAudioBus()` — owns one lazy AudioContext and one masterGain so
//      mute silences both music and SFX instantaneously (zero lingering tail
//      for RMS probes in `qa/touch/driver.mjs`). In Playables (#233), it also
//      gates output on YouTube's host audio flag (`isAudioEnabled` /
//      `onAudioEnabledChange`), suspends the AudioContext on `onPause`,
//      resumes `'suspended'` and iOS `'interrupted'` contexts on `onResume`
//      and user gestures, and attempts startup at `gameReady`.
//   2. `createMusicEngine()` — a lookahead step sequencer supporting melodic
//      voices, warm filtered pads, pitch-bent synth drums, deterministic noise
//      percussion, dynamic layers, filter cutoff sweeps, track switching, and
//      a pluggable pause source (`visibilitychange` on the website,
//      `onPause`/`onResume` in Playables).
import {
  inPlayables,
  isAudioEnabled,
  onAudioEnabledChange,
  onGameReady,
  onPause,
  onResume,
  type UnsetCallback,
} from './playables'
import { readSetting, writeSetting } from './storage'

export type MusicWave = 'sine' | 'triangle' | 'sawtooth' | 'square' | 'noise'

export interface MusicStep {
  /** MIDI note number (60 = C4, 69 = A4 = 440 Hz). */
  readonly midi: number
  /** Duration in sequencer steps (1 = single step, >1 = tied with `-`). */
  readonly steps: number
  /** Relative velocity scalar (default 1). */
  readonly vel: number
}

export interface MusicVoice {
  readonly wave: MusicWave
  readonly steps: readonly (MusicStep | null)[]
  /** Base peak amplitude before velocity and track gain. */
  readonly gain: number
  /** Attack time in seconds (default 0.01). */
  readonly attack?: number
  /** Release time in seconds after the gate closes (default 0.08). */
  readonly release?: number
  /** Share of the note's step length held before release (default 0.85). */
  readonly gate?: number
  /** Optional per-voice filter frequency in Hz. */
  readonly filterHz?: number
  /** Filter response type when `filterHz` is set (default `'lowpass'`). */
  readonly filterType?: BiquadFilterType
  /** Filter Q factor when `filterHz` is set (default 1). */
  readonly filterQ?: number
  /** Subtle detune in cents (default 0). */
  readonly detune?: number
  /** Optional pitch slide in semitones over the note duration (e.g. -16 for a kick). */
  readonly slideSemitones?: number
  /** Minimum dynamic intensity layer required for this voice to sound (default 0). */
  readonly minLayer?: number
}

export interface MusicTrack {
  readonly id: string
  readonly bpm: number
  /** Sequencer steps per quarter-note beat (default 2 = eighth notes). */
  readonly stepsPerBeat?: number
  /** Track-level amplitude trim (default 1). */
  readonly gain?: number
  /** Default low-pass bus cutoff in Hz for this track (default 7000). */
  readonly cutoffHz?: number
  readonly voices: readonly MusicVoice[]
}

// ---------------------------------------------------------------- pure theory

const NOTE_OFFSETS: Readonly<Record<string, number>> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
}

/** Converts a MIDI note number (69 = A4) to frequency in Hz. */
export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

/** Duration of one sequencer step in seconds. */
export function stepDurationSec(bpm: number, stepsPerBeat = 2): number {
  if (bpm <= 0 || stepsPerBeat <= 0) {
    throw new Error(`invalid tempo: bpm=${bpm}, stepsPerBeat=${stepsPerBeat}`)
  }
  return 60 / bpm / stepsPerBeat
}

/**
 * Parses a scientific pitch name such as `'C4'`, `'F#3'`, or `'Bb5'` into a
 * MIDI note number (`C4 = 60`, `A4 = 69`).
 */
export function parseNote(name: string): number {
  const m = /^([A-Ga-g])([#b]?)(-?\d+)$/.exec(name.trim())
  if (!m) throw new Error(`invalid note name: "${name}"`)
  const letter = m[1].toUpperCase()
  const accidental = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0
  const octave = Number(m[3])
  return (octave + 1) * 12 + NOTE_OFFSETS[letter] + accidental
}

/**
 * Parses a readable step-pattern string into sequencer steps.
 *
 * Tokens are separated by whitespace; `|` barlines are ignored:
 *   - `'C4'`, `'Eb3'`, `'F#5:0.7'` starts a note (optional `:vel` suffix)
 *   - `'-'` sustains the immediately preceding note by one more step
 *   - `'.'` or `'_'` is a rest
 */
export function seq(pattern: string, transpose = 0): (MusicStep | null)[] {
  const tokens = pattern
    .replace(/\|/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0)

  const out: ({ midi: number; steps: number; vel: number } | null)[] = []
  let activeIndex = -1

  for (const token of tokens) {
    if (token === '.' || token === '_') {
      out.push(null)
      activeIndex = -1
      continue
    }
    if (token === '-') {
      if (activeIndex >= 0 && out[activeIndex]) {
        out[activeIndex]!.steps += 1
      }
      out.push(null)
      continue
    }
    const [notePart, velPart] = token.split(':')
    const midi = parseNote(notePart) + transpose
    const vel = velPart !== undefined ? Number(velPart) : 1
    if (!Number.isFinite(vel) || vel < 0) {
      throw new Error(`invalid velocity in token "${token}"`)
    }
    activeIndex = out.length
    out.push({ midi, steps: 1, vel })
  }

  return out
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a)
  let y = Math.abs(b)
  while (y !== 0) {
    const t = x % y
    x = y
    y = t
  }
  return x || 1
}

/** Validates a track's structure and returns its full cycle length in steps. */
export function trackCycleSteps(track: MusicTrack): number {
  if (!track.id) throw new Error('music track requires a non-empty id')
  stepDurationSec(track.bpm, track.stepsPerBeat ?? 2)
  if (track.voices.length === 0) throw new Error(`track "${track.id}" has no voices`)
  let cycle = 1
  for (const voice of track.voices) {
    if (voice.steps.length === 0) {
      throw new Error(`track "${track.id}" has an empty voice`)
    }
    cycle = (cycle / gcd(cycle, voice.steps.length)) * voice.steps.length
  }
  return cycle
}

// -------------------------------------------------------------- pause sources

export interface PauseSource {
  isPaused(): boolean
  onPause(fn: () => void): UnsetCallback
  onResume(fn: () => void): UnsetCallback
}

/** Website pause source: pauses when the browser tab becomes hidden. */
export function visibilityPauseSource(): PauseSource {
  return {
    isPaused: () => typeof document !== 'undefined' && document.hidden,
    onPause(fn) {
      if (typeof document === 'undefined') return () => {}
      const onVisibility = () => {
        if (document.hidden) fn()
      }
      document.addEventListener('visibilitychange', onVisibility)
      return () => document.removeEventListener('visibilitychange', onVisibility)
    },
    onResume(fn) {
      if (typeof document === 'undefined') return () => {}
      const onVisibility = () => {
        if (!document.hidden) fn()
      }
      document.addEventListener('visibilitychange', onVisibility)
      return () => document.removeEventListener('visibilitychange', onVisibility)
    },
  }
}

/** Playables pause source: driven solely by YouTube's `onPause`/`onResume`. */
export function playablesPauseSource(): PauseSource {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) {
    return {
      isPaused: () => false,
      onPause: () => () => {},
      onResume: () => () => {},
    }
  }
  let paused = false
  const pauseListeners = new Set<() => void>()
  const resumeListeners = new Set<() => void>()
  let bound = false
  let unPause: UnsetCallback | null = null
  let unResume: UnsetCallback | null = null

  const ensureBound = () => {
    if (bound) return
    bound = true
    unPause = onPause(() => {
      if (paused) return
      paused = true
      for (const fn of [...pauseListeners]) fn()
    })
    unResume = onResume(() => {
      if (!paused) return
      paused = false
      for (const fn of [...resumeListeners]) fn()
    })
  }

  const maybeUnbind = () => {
    if (pauseListeners.size === 0 && resumeListeners.size === 0 && bound) {
      bound = false
      unPause?.()
      unResume?.()
      unPause = null
      unResume = null
    }
  }

  return {
    isPaused: () => paused,
    onPause(fn) {
      ensureBound()
      pauseListeners.add(fn)
      return () => {
        pauseListeners.delete(fn)
        maybeUnbind()
      }
    },
    onResume(fn) {
      ensureBound()
      resumeListeners.add(fn)
      return () => {
        resumeListeners.delete(fn)
        maybeUnbind()
      }
    },
  }
}

function defaultPauseSource(): PauseSource {
  if (typeof __PLAYABLES__ !== 'undefined' && __PLAYABLES__ && inPlayables()) {
    return playablesPauseSource()
  }
  return visibilityPauseSource()
}

// ------------------------------------------------------------------ audio bus

export interface AudioBusOptions {
  /** Overrides the pause source (defaults to Playables `onPause`/`onResume` in Playables, `visibilitychange` on website/portals). */
  pauseSource?: PauseSource | null
  /** Optional `localStorage` setting key to persist player mute state outside YouTube Playables. */
  muteKey?: string
}

export interface ToneOptions {
  freq: number
  endFreq?: number
  durationMs: number
  type: OscillatorType
  gain: number
  delayMs?: number
  attackMs?: number
  filterHz?: number
}

export interface NoiseBurstOptions {
  durationMs: number
  gain: number
  filterHz: number
  filterType?: BiquadFilterType
  filterQ?: number
  delayMs?: number
}

export interface AudioBus {
  /** Lazily creates or resumes the AudioContext. Safe to call on every gesture. */
  ensureCtx(): AudioContext | null
  context(): AudioContext | null
  master(): GainNode | null
  /** True whenever output is silenced (either by the player or by YouTube). */
  isMuted(): boolean
  setMuted(next: boolean): void
  toggleMuted(): boolean
  /** Registers a callback fired whenever the context is created or resumed. */
  onWake(fn: (ctx: AudioContext, master: GainNode) => void): void
  /** Synthesises one enveloped oscillator SFX routed through `masterGain`. */
  tone(opts: ToneOptions): void
  /** Synthesises a short filtered noise burst routed through `masterGain`. */
  noise(opts: NoiseBurstOptions): void
  /** Releases platform/pause listeners (used by tests). */
  dispose(): void
}

/** Deterministic white-noise buffer shared across voices and SFX. */
function buildNoiseBuffer(ac: AudioContext): AudioBuffer {
  const length = Math.max(1, Math.floor(ac.sampleRate))
  const buffer = ac.createBuffer(1, length, ac.sampleRate)
  const data = buffer.getChannelData(0)
  let seed = 0x12345678
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    data[i] = (seed / 0xffffffff) * 2 - 1
  }
  return buffer
}

export function createAudioBus(options?: AudioBusOptions): AudioBus {
  const isPlayablesEnv =
    typeof __PLAYABLES__ !== 'undefined' && __PLAYABLES__ && inPlayables()
  const muteKey = !isPlayablesEnv ? options?.muteKey : undefined
  const pauseSource: PauseSource | null =
    options && 'pauseSource' in options
      ? (options.pauseSource ?? null)
      : defaultPauseSource()

  let ctx: AudioContext | null = null
  let masterGain: GainNode | null = null
  let noiseBuf: AudioBuffer | null = null
  let playerMuted = muteKey ? readSetting(muteKey) === '1' : false
  let platformAudioEnabled = isPlayablesEnv ? isAudioEnabled() : true
  let paused = pauseSource ? pauseSource.isPaused() : false
  let needsGestureResume = false
  let gestureRetryArmed = false
  let pendingReadyWake = false
  const wakeListeners: ((ac: AudioContext, master: GainNode) => void)[] = []

  const effectiveMuted = () => playerMuted || !platformAudioEnabled

  function applyGain(): void {
    if (!ctx || !masterGain) return
    const audible = !paused && !effectiveMuted()
    masterGain.gain.cancelScheduledValues(ctx.currentTime)
    masterGain.gain.setValueAtTime(audible ? 1 : 0, ctx.currentTime)
  }

  function disarmGestureRetry(): void {
    if (!gestureRetryArmed || typeof window === 'undefined') return
    gestureRetryArmed = false
    window.removeEventListener('pointerdown', onGestureRetry, true)
    window.removeEventListener('keydown', onGestureRetry, true)
  }

  function onGestureRetry(): void {
    disarmGestureRetry()
    if (paused) return
    ensureCtx()
  }

  function armGestureRetry(): void {
    if (paused || gestureRetryArmed || typeof window === 'undefined') return
    gestureRetryArmed = true
    window.addEventListener('pointerdown', onGestureRetry, true)
    window.addEventListener('keydown', onGestureRetry, true)
  }

  /**
   * Resumes any non-running AudioContext, covering both standard `'suspended'`
   * and iOS WebKit's non-standard `'interrupted'` state after backgrounding or
   * ads. If resume fails outside a user gesture, arms a one-shot retry for the
   * next pointer/key gesture.
   */
  function tryResume(ac: AudioContext): void {
    if (paused) return
    if ((ac.state as string) === 'running') {
      needsGestureResume = false
      disarmGestureRetry()
      return
    }
    try {
      const result = ac.resume()
      if (result && typeof (result as Promise<void>).then === 'function') {
        void (result as Promise<void>)
          .then(() => {
            if (paused) {
              applyGain()
              if ((ac.state as string) === 'running' && typeof ac.suspend === 'function') {
                try {
                  void Promise.resolve(ac.suspend()).catch(() => {})
                } catch {
                  // Ignore already-closed context.
                }
              }
              return
            }
            if ((ac.state as string) === 'running') {
              needsGestureResume = false
              disarmGestureRetry()
              applyGain()
            } else {
              needsGestureResume = true
              armGestureRetry()
            }
          })
          .catch(() => {
            if (paused) return
            needsGestureResume = true
            armGestureRetry()
          })
      }
    } catch {
      needsGestureResume = true
      armGestureRetry()
    }
  }

  function ensureCtx(): AudioContext | null {
    // Pause wins over everything: never create, resume, or wake audio while paused.
    if (paused) return null
    try {
      if (!ctx) {
        const win = typeof window !== 'undefined' ? window : undefined
        const Ctor =
          win?.AudioContext ??
          (win as { webkitAudioContext?: typeof AudioContext } | undefined)?.webkitAudioContext
        if (!Ctor) return null
        ctx = new Ctor()
        masterGain = ctx.createGain()
        // Unlock at gain 0 if currently muted (e.g. YouTube starts muted) so a
        // later host unmute works immediately on iOS without another gesture.
        masterGain.gain.setValueAtTime(effectiveMuted() ? 0 : 1, ctx.currentTime)
        masterGain.connect(ctx.destination)
        noiseBuf = buildNoiseBuffer(ctx)
      }
      if ((ctx.state as string) !== 'running' || needsGestureResume) {
        tryResume(ctx)
      }
      applyGain()
      if (ctx && masterGain) {
        for (const fn of wakeListeners) fn(ctx, masterGain)
      }
      return ctx
    } catch {
      return null
    }
  }

  function setMuted(next: boolean): void {
    playerMuted = next
    if (muteKey) writeSetting(muteKey, next ? '1' : '0')
    applyGain()
  }

  const cleanups: UnsetCallback[] = []

  if (pauseSource) {
    cleanups.push(
      pauseSource.onPause(() => {
        if (paused) return
        paused = true
        disarmGestureRetry()
        applyGain()
        if (ctx && typeof ctx.suspend === 'function') {
          try {
            void Promise.resolve(ctx.suspend()).catch(() => {})
          } catch {
            // Ignore already-closed context.
          }
        }
      }),
    )
    cleanups.push(
      pauseSource.onResume(() => {
        if (!paused) return
        paused = false
        applyGain()
        if (effectiveMuted()) return
        if (ctx) {
          if ((ctx.state as string) !== 'running' || needsGestureResume) {
            tryResume(ctx)
          }
        } else if (pendingReadyWake) {
          pendingReadyWake = false
          ensureCtx()
        }
      }),
    )
  }

  if (typeof __PLAYABLES__ !== 'undefined' && __PLAYABLES__ && inPlayables()) {
    cleanups.push(
      onAudioEnabledChange((enabled) => {
        platformAudioEnabled = enabled
        if (paused) return
        applyGain()
        if (enabled && !effectiveMuted()) {
          if (ctx) tryResume(ctx)
          else ensureCtx()
        }
      }),
    )
    cleanups.push(
      onGameReady(() => {
        if (paused) {
          pendingReadyWake = true
          return
        }
        ensureCtx()
      }),
    )
  }

  function tone(opts: ToneOptions): void {
    if (paused) return
    if (effectiveMuted()) {
      // Unlock the AudioContext at gain 0 during a user gesture even when
      // YouTube starts muted so a later host unmute sounds immediately on iOS.
      if (!ctx || (ctx.state as string) !== 'running' || needsGestureResume) {
        ensureCtx()
      }
      return
    }
    const ac = ensureCtx()
    if (!ac || !masterGain) return
    const start = ac.currentTime + (opts.delayMs ?? 0) / 1000
    const dur = Math.max(0.015, opts.durationMs / 1000)
    const attack = Math.min(dur * 0.4, (opts.attackMs ?? 6) / 1000)

    const osc = ac.createOscillator()
    const amp = ac.createGain()
    osc.type = opts.type
    osc.frequency.setValueAtTime(Math.max(20, opts.freq), start)
    if (opts.endFreq !== undefined && opts.endFreq !== opts.freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.endFreq), start + dur)
    }

    amp.gain.setValueAtTime(0.0001, start)
    amp.gain.exponentialRampToValueAtTime(Math.max(0.0002, opts.gain), start + attack)
    amp.gain.exponentialRampToValueAtTime(0.0001, start + dur)

    if (opts.filterHz !== undefined) {
      const filter = ac.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.setValueAtTime(opts.filterHz, start)
      osc.connect(filter).connect(amp).connect(masterGain)
    } else {
      osc.connect(amp).connect(masterGain)
    }

    osc.start(start)
    osc.stop(start + dur + 0.02)
  }

  function noise(opts: NoiseBurstOptions): void {
    if (paused) return
    if (effectiveMuted()) {
      if (!ctx || (ctx.state as string) !== 'running' || needsGestureResume) {
        ensureCtx()
      }
      return
    }
    const ac = ensureCtx()
    if (!ac || !masterGain || !noiseBuf) return
    const start = ac.currentTime + (opts.delayMs ?? 0) / 1000
    const dur = Math.max(0.015, opts.durationMs / 1000)

    const src = ac.createBufferSource()
    src.buffer = noiseBuf
    src.loop = true

    const filter = ac.createBiquadFilter()
    filter.type = opts.filterType ?? 'bandpass'
    filter.frequency.setValueAtTime(opts.filterHz, start)
    filter.Q.setValueAtTime(opts.filterQ ?? 1.2, start)

    const amp = ac.createGain()
    amp.gain.setValueAtTime(0.0001, start)
    amp.gain.exponentialRampToValueAtTime(Math.max(0.0002, opts.gain), start + Math.min(0.008, dur * 0.3))
    amp.gain.exponentialRampToValueAtTime(0.0001, start + dur)

    src.connect(filter).connect(amp).connect(masterGain)
    src.start(start, (start * 13.7) % 0.8)
    src.stop(start + dur + 0.02)
  }

  return {
    ensureCtx,
    context: () => ctx,
    master: () => masterGain,
    isMuted: () => effectiveMuted(),
    setMuted,
    toggleMuted() {
      setMuted(!playerMuted)
      return effectiveMuted()
    },
    onWake(fn) {
      wakeListeners.push(fn)
      if (!paused && ctx && masterGain) fn(ctx, masterGain)
    },
    tone,
    noise,
    dispose() {
      disarmGestureRetry()
      for (const fn of cleanups) fn()
      cleanups.length = 0
      wakeListeners.length = 0
    },
  }
}

// --------------------------------------------------------------- music engine

const LOOKAHEAD_SEC = 0.22
const TICK_MS = 60

export interface MusicEngine {
  /** Connects the engine to a game's AudioContext and masterGain node. */
  attach(ctx: AudioContext, destination: AudioNode): void
  /** Starts (or resumes) playback, optionally selecting a track id. */
  start(trackId?: string): void
  /** Stops scheduling and immediately silences active music notes (leaves SFX untouched). */
  stop(): void
  /** Switches to another track by id. No-op if already active. */
  setTrack(trackId: string, opts?: { keepPhase?: boolean }): void
  /** Sets the dynamic intensity layer (voices with `minLayer <= layer` sound). */
  setLayer(layer: number): void
  /** Overrides the music bus low-pass filter cutoff (`null` restores track default). */
  setCutoff(hz: number | null, rampSec?: number): void
  /** Sets overall music bus gain multiplier (default 1). */
  setVolume(volume: number, rampSec?: number): void
  currentTrack(): string
  isPlaying(): boolean
  dispose(): void
}

export interface MusicEngineOptions {
  /** Pause source controlling scheduler & music gain (defaults to Playables `onPause`/`onResume` in Playables, `visibilitychange` on website). */
  pauseSource?: PauseSource
}

export function createMusicEngine(
  tracks: readonly MusicTrack[],
  initialTrackId?: string,
  options?: MusicEngineOptions,
): MusicEngine {
  if (tracks.length === 0) throw new Error('createMusicEngine requires at least one track')
  const byId = new Map<string, MusicTrack>()
  for (const t of tracks) {
    trackCycleSteps(t)
    byId.set(t.id, t)
  }

  const pauseSource = options?.pauseSource ?? defaultPauseSource()

  let track: MusicTrack = (initialTrackId ? byId.get(initialTrackId) : undefined) ?? tracks[0]
  let playing = false
  let paused = pauseSource.isPaused()
  let layer = 0
  let volume = 1
  let cutoffOverride: number | null = null
  let stepIndex = 0
  let nextStepTime = 0

  let ctx: AudioContext | null = null
  let busFilter: BiquadFilterNode | null = null
  let busGain: GainNode | null = null
  let noiseBuf: AudioBuffer | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  const activeNodes = new Set<AudioScheduledSourceNode>()

  const effectiveCutoff = () => cutoffOverride ?? track.cutoffHz ?? 7000
  const effectiveGain = () => Math.max(0, volume * (track.gain ?? 1))

  function updateBusFilter(rampSec = 0.25): void {
    if (!ctx || !busFilter) return
    const now = ctx.currentTime
    const hz = Math.max(120, Math.min(18000, effectiveCutoff()))
    busFilter.frequency.cancelScheduledValues(now)
    if (rampSec <= 0.005) {
      busFilter.frequency.setValueAtTime(hz, now)
    } else {
      busFilter.frequency.setTargetAtTime(hz, now, rampSec / 3)
    }
  }

  function updateBusGain(target: number, rampSec = 0.04): void {
    if (!ctx || !busGain) return
    const now = ctx.currentTime
    busGain.gain.cancelScheduledValues(now)
    if (rampSec <= 0.005) {
      busGain.gain.setValueAtTime(target, now)
    } else {
      busGain.gain.setTargetAtTime(target, now, rampSec / 3)
    }
  }

  function killActiveNodes(): void {
    for (const node of activeNodes) {
      try {
        node.stop()
      } catch {
        // Already ended or not yet started.
      }
      try {
        node.disconnect()
      } catch {
        // Ignore disconnect errors on ended nodes.
      }
    }
    activeNodes.clear()
  }

  function scheduleVoice(voice: MusicVoice, step: MusicStep, when: number, stepDur: number): void {
    if (!ctx || !busFilter) return
    const peak = voice.gain * step.vel
    if (peak <= 0.0001) return

    const totalDur = step.steps * stepDur
    const gate = voice.gate ?? 0.85
    const holdDur = Math.max(0.012, totalDur * gate)
    const attack = Math.min(voice.attack ?? 0.01, holdDur * 0.45)
    const release = Math.max(0.015, voice.release ?? 0.08)
    const endTime = when + holdDur + release

    const amp = ctx.createGain()
    amp.gain.setValueAtTime(0.0001, when)
    amp.gain.linearRampToValueAtTime(peak, when + attack)
    if (holdDur > attack + 0.004) {
      amp.gain.setValueAtTime(peak, when + holdDur)
    }
    amp.gain.exponentialRampToValueAtTime(0.0001, endTime)

    let target: AudioNode = amp
    if (voice.filterHz !== undefined || voice.wave === 'noise') {
      const filter = ctx.createBiquadFilter()
      filter.type = voice.filterType ?? (voice.wave === 'noise' ? 'bandpass' : 'lowpass')
      filter.frequency.setValueAtTime(voice.filterHz ?? midiToHz(step.midi), when)
      filter.Q.setValueAtTime(voice.filterQ ?? (voice.wave === 'noise' ? 1.8 : 1), when)
      filter.connect(amp)
      target = filter
    }
    amp.connect(busFilter)

    let src: AudioScheduledSourceNode
    if (voice.wave === 'noise') {
      if (!noiseBuf) return
      const bufSrc = ctx.createBufferSource()
      bufSrc.buffer = noiseBuf
      bufSrc.loop = true
      bufSrc.connect(target)
      bufSrc.start(when, (stepIndex * 0.173) % 0.75)
      bufSrc.stop(endTime + 0.02)
      src = bufSrc
    } else {
      const osc = ctx.createOscillator()
      osc.type = voice.wave
      const startHz = midiToHz(step.midi)
      osc.frequency.setValueAtTime(startHz, when)
      if (voice.detune) osc.detune.setValueAtTime(voice.detune, when)
      if (voice.slideSemitones) {
        const endHz = Math.max(24, midiToHz(step.midi + voice.slideSemitones))
        osc.frequency.exponentialRampToValueAtTime(endHz, when + holdDur + release * 0.6)
      }
      osc.connect(target)
      osc.start(when)
      osc.stop(endTime + 0.02)
      src = osc
    }

    activeNodes.add(src)
    src.onended = () => {
      activeNodes.delete(src)
      try {
        amp.disconnect()
      } catch {
        // Ignore already disconnected node.
      }
    }
  }

  function tick(): void {
    if (!playing || paused || !ctx || (ctx.state as string) !== 'running') return

    const now = ctx.currentTime
    // If the context just resumed or the tab stalled, snap cleanly forward
    // rather than trying to burst missed notes.
    if (nextStepTime < now - 0.1 || nextStepTime > now + 2) {
      nextStepTime = now + 0.02
    }

    const stepDur = stepDurationSec(track.bpm, track.stepsPerBeat ?? 2)
    while (nextStepTime < now + LOOKAHEAD_SEC) {
      for (const voice of track.voices) {
        if ((voice.minLayer ?? 0) > layer) continue
        const step = voice.steps[stepIndex % voice.steps.length]
        if (step) scheduleVoice(voice, step, nextStepTime, stepDur)
      }
      nextStepTime += stepDur
      stepIndex += 1
    }
  }

  function startTimer(): void {
    if (timer !== null || paused) return
    timer = setInterval(tick, TICK_MS)
  }

  function stopTimer(): void {
    if (timer === null) return
    clearInterval(timer)
    timer = null
  }

  const unPause = pauseSource.onPause(() => {
    if (paused) return
    paused = true
    stopTimer()
    if (ctx && busGain) {
      busGain.gain.cancelScheduledValues(ctx.currentTime)
      busGain.gain.setValueAtTime(0, ctx.currentTime)
    }
    killActiveNodes()
  })

  const unResume = pauseSource.onResume(() => {
    if (!paused) return
    paused = false
    if (playing && ctx && busGain) {
      nextStepTime = ctx.currentTime + 0.03
      updateBusFilter(0.05)
      updateBusGain(effectiveGain(), 0.04)
      startTimer()
      tick()
    }
  })

  return {
    attach(ac, destination) {
      if (ctx === ac) {
        if (playing && !paused) {
          startTimer()
          tick()
        }
        return
      }
      killActiveNodes()
      ctx = ac
      busFilter = ac.createBiquadFilter()
      busFilter.type = 'lowpass'
      busFilter.frequency.setValueAtTime(effectiveCutoff(), ac.currentTime)
      busFilter.Q.setValueAtTime(0.7, ac.currentTime)

      busGain = ac.createGain()
      busGain.gain.setValueAtTime(playing && !paused ? effectiveGain() : 0, ac.currentTime)
      busFilter.connect(busGain).connect(destination)
      noiseBuf = buildNoiseBuffer(ac)

      if (playing && !paused) {
        nextStepTime = ac.currentTime + 0.02
        startTimer()
        tick()
      }
    },

    start(trackId) {
      if (trackId && byId.has(trackId) && trackId !== track.id) {
        track = byId.get(trackId)!
        stepIndex = 0
      }
      playing = true
      if (ctx && busGain && !paused) {
        nextStepTime = ctx.currentTime + 0.02
        updateBusFilter(0.05)
        updateBusGain(effectiveGain(), 0.04)
        startTimer()
        tick()
      }
    },

    stop() {
      playing = false
      stopTimer()
      if (ctx && busGain) {
        busGain.gain.cancelScheduledValues(ctx.currentTime)
        busGain.gain.setValueAtTime(0, ctx.currentTime)
      }
      killActiveNodes()
    },

    setTrack(trackId, opts) {
      const next = byId.get(trackId)
      if (!next || next.id === track.id) return
      track = next
      if (!opts?.keepPhase) stepIndex = 0
      if (!paused) {
        updateBusFilter(0.25)
        if (playing && ctx && busGain) {
          updateBusGain(effectiveGain(), 0.12)
        }
      }
    },

    setLayer(nextLayer) {
      layer = Math.max(0, Math.floor(nextLayer))
    },

    setCutoff(hz, rampSec = 0.25) {
      cutoffOverride = hz
      if (!paused) updateBusFilter(rampSec)
    },

    setVolume(nextVolume, rampSec = 0.1) {
      volume = Math.max(0, nextVolume)
      if (playing && !paused) {
        updateBusGain(effectiveGain(), rampSec)
      }
    },

    currentTrack: () => track.id,
    isPlaying: () => playing,

    dispose() {
      playing = false
      stopTimer()
      killActiveNodes()
      unPause()
      unResume()
      try {
        busFilter?.disconnect()
        busGain?.disconnect()
      } catch {
        // Ignore already disconnected nodes.
      }
      ctx = null
      busFilter = null
      busGain = null
      noiseBuf = null
    },
  }
}
