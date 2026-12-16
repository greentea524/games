// Shared procedural Web Audio music sequencer and audio bus.
//
// Every game in this repository ships zero external audio files so CSP stays
// strict and bundles stay small. This module provides two building blocks:
//
//   1. `createAudioBus()` — owns one lazy AudioContext and one masterGain so
//      mute silences both music and SFX instantaneously (zero lingering tail
//      for RMS probes in `qa/touch/driver.mjs`).
//   2. `createMusicEngine()` — a lookahead step sequencer supporting melodic
//      voices, warm filtered pads, pitch-bent synth drums, deterministic noise
//      percussion, dynamic layers, filter cutoff sweeps, track switching, and
//      automatic tab-visibility pause/resume.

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

// ------------------------------------------------------------------ audio bus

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
  isMuted(): boolean
  setMuted(next: boolean): void
  toggleMuted(): boolean
  /** Registers a callback fired whenever the context is created or resumed. */
  onWake(fn: (ctx: AudioContext, master: GainNode) => void): void
  /** Synthesises one enveloped oscillator SFX routed through `masterGain`. */
  tone(opts: ToneOptions): void
  /** Synthesises a short filtered noise burst routed through `masterGain`. */
  noise(opts: NoiseBurstOptions): void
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

export function createAudioBus(): AudioBus {
  let ctx: AudioContext | null = null
  let masterGain: GainNode | null = null
  let noiseBuf: AudioBuffer | null = null
  let muted = false
  const wakeListeners: ((ac: AudioContext, master: GainNode) => void)[] = []

  function ensureCtx(): AudioContext | null {
    try {
      if (!ctx) {
        const Ctor =
          window.AudioContext ??
          (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        if (!Ctor) return null
        ctx = new Ctor()
        masterGain = ctx.createGain()
        masterGain.gain.setValueAtTime(muted ? 0 : 1, ctx.currentTime)
        masterGain.connect(ctx.destination)
        noiseBuf = buildNoiseBuffer(ctx)
      }
      if (ctx.state === 'suspended') void ctx.resume()
      if (ctx && masterGain) {
        for (const fn of wakeListeners) fn(ctx, masterGain)
      }
      return ctx
    } catch {
      return null
    }
  }

  function setMuted(next: boolean): void {
    muted = next
    if (ctx && masterGain) {
      masterGain.gain.cancelScheduledValues(ctx.currentTime)
      masterGain.gain.setValueAtTime(muted ? 0 : 1, ctx.currentTime)
    }
  }

  function tone(opts: ToneOptions): void {
    if (muted) return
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
    if (muted) return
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
    isMuted: () => muted,
    setMuted,
    toggleMuted() {
      setMuted(!muted)
      return muted
    },
    onWake(fn) {
      wakeListeners.push(fn)
      if (ctx && masterGain) fn(ctx, masterGain)
    },
    tone,
    noise,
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

export function createMusicEngine(
  tracks: readonly MusicTrack[],
  initialTrackId?: string,
): MusicEngine {
  if (tracks.length === 0) throw new Error('createMusicEngine requires at least one track')
  const byId = new Map<string, MusicTrack>()
  for (const t of tracks) {
    trackCycleSteps(t)
    byId.set(t.id, t)
  }

  let track: MusicTrack = (initialTrackId ? byId.get(initialTrackId) : undefined) ?? tracks[0]
  let playing = false
  let layer = 0
  let volume = 1
  let cutoffOverride: number | null = null
  let stepIndex = 0
  let nextStepTime = 0

  let ctx: AudioContext | null = null
  let busFilter: BiquadFilterNode | null = null
  let busGain: GainNode | null = null
  let noiseBuf: AudioBuffer | null = null
  let timer: number | null = null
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
    if (!playing || !ctx || ctx.state !== 'running') return
    if (typeof document !== 'undefined' && document.hidden) return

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
    if (timer !== null || typeof window === 'undefined') return
    timer = window.setInterval(tick, TICK_MS)
  }

  function stopTimer(): void {
    if (timer === null || typeof window === 'undefined') return
    window.clearInterval(timer)
    timer = null
  }

  const onVisibility = () => {
    if (!ctx || !busGain) return
    if (document.hidden) {
      updateBusGain(0, 0.03)
    } else if (playing) {
      nextStepTime = ctx.currentTime + 0.05
      updateBusGain(effectiveGain(), 0.08)
    }
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility)
  }

  return {
    attach(ac, destination) {
      if (ctx === ac) {
        if (playing) {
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
      busGain.gain.setValueAtTime(playing ? effectiveGain() : 0, ac.currentTime)
      busFilter.connect(busGain).connect(destination)
      noiseBuf = buildNoiseBuffer(ac)

      if (playing) {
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
      if (ctx && busGain) {
        nextStepTime = ctx.currentTime + 0.02
        updateBusFilter(0.05)
        updateBusGain(typeof document !== 'undefined' && document.hidden ? 0 : effectiveGain(), 0.04)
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
      updateBusFilter(0.25)
      if (playing && ctx && busGain && !(typeof document !== 'undefined' && document.hidden)) {
        updateBusGain(effectiveGain(), 0.12)
      }
    },

    setLayer(nextLayer) {
      layer = Math.max(0, Math.floor(nextLayer))
    },

    setCutoff(hz, rampSec = 0.25) {
      cutoffOverride = hz
      updateBusFilter(rampSec)
    },

    setVolume(nextVolume, rampSec = 0.1) {
      volume = Math.max(0, nextVolume)
      if (playing && !(typeof document !== 'undefined' && document.hidden)) {
        updateBusGain(effectiveGain(), rampSec)
      }
    },

    currentTrack: () => track.id,
    isPlaying: () => playing,

    dispose() {
      playing = false
      stopTimer()
      killActiveNodes()
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility)
      }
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
