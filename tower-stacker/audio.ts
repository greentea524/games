// Tower Stacker's audio — procedural SFX and altitude-reactive music (#110).
//
// Everything is synthesised with Web Audio through a single shared masterGain
// so the game ships zero external audio files and mute silences both music and
// SFX instantaneously.
import {
  createAudioBus,
  createMusicEngine,
  seq,
  type MusicTrack,
} from '../shared/music'
import type { Screen } from './hud'

const bus = createAudioBus({ muteKey: 'tower_stacker_muted' })

/**
 * Two tracks: a calm twilight chord float on the title/over screens and an
 * uplifting minimalist pentatonic pulse during a run that layers in a pad at
 * height 10 and celestial bells at height 20 as the tower rises into the sky.
 */
export const TRACKS: readonly MusicTrack[] = [
  {
    id: 'idle',
    bpm: 84,
    stepsPerBeat: 2,
    cutoffHz: 1700,
    voices: [
      {
        wave: 'sine',
        gain: 0.04,
        attack: 0.14,
        release: 0.35,
        gate: 0.9,
        steps: seq('C3 - - - | - - - - | A2 - - - | - - - - | F2 - - - | - - - - | G2 - - - | - - - -'),
      },
      {
        wave: 'triangle',
        gain: 0.032,
        attack: 0.02,
        release: 0.25,
        gate: 0.5,
        filterHz: 1500,
        steps: seq(
          'E4 . G4 . | D5 - . . | C4 . E4 . | B4 - . . | A4 . C5 . | G4 - . . | B4 . D5 . | G4 - . .',
        ),
      },
    ],
  },
  {
    id: 'climb',
    bpm: 108,
    stepsPerBeat: 2,
    cutoffHz: 2600,
    voices: [
      // Warm foundational sine bass across an 8-bar progression.
      {
        wave: 'sine',
        gain: 0.044,
        attack: 0.015,
        release: 0.16,
        gate: 0.8,
        steps: seq(
          'C3 - . C3:0.7 | G2 - . . | A2 - . A2:0.7 | E2 - . . | F2 - . F2:0.7 | C3 - . . | D3 - . D3:0.7 | G2 - . .',
        ),
      },
      // Minimalist wooden marimba arpeggio — rhythmic anchor for slab timing.
      {
        wave: 'triangle',
        gain: 0.042,
        attack: 0.008,
        release: 0.14,
        gate: 0.42,
        filterHz: 2200,
        steps: seq(
          'C4 E4 G4 D5 | E4 G4 C5 G4 | A4 E4 C4 E4 | G4 B4 E5 B4 | F4 A4 C5 G4 | E4 G4 C5 E4 | D4 F4 A4 D5 | G4 B4 D5 B4',
        ),
      },
      // Subtle brushed off-beat pulse.
      {
        wave: 'noise',
        gain: 0.014,
        attack: 0.004,
        release: 0.035,
        gate: 0.22,
        filterHz: 4200,
        filterType: 'bandpass',
        filterQ: 2.2,
        steps: seq('. C5:0.7 . C5:0.4 | . C5:0.8 . C5:0.5'),
      },
      // Layer 1 (height >= 10): warm floating cloud pad.
      {
        wave: 'sine',
        gain: 0.026,
        attack: 0.18,
        release: 0.36,
        gate: 0.92,
        detune: 5,
        minLayer: 1,
        steps: seq(
          'G4 - - - | - - - - | E4 - - - | - - - - | C5 - - - | - - - - | D5 - - - | B4 - - -',
        ),
      },
      // Layer 2 (height >= 20): starry high-altitude chime motif.
      {
        wave: 'sine',
        gain: 0.024,
        attack: 0.01,
        release: 0.34,
        gate: 0.35,
        detune: -4,
        minLayer: 2,
        steps: seq(
          'G5 . . E5:0.8 | . D5 . . | E5 . . C5:0.8 | . B4 . . | C5 . . A4:0.8 | . G4 . . | A4 . D5 . | B4 . G5:0.9 .',
        ),
      },
    ],
  },
]

const music = createMusicEngine(TRACKS, 'idle')
let musicSilenced = false

bus.onWake((ac, master) => {
  music.attach(ac, master)
  if (!musicSilenced && !music.isPlaying()) music.start()
})

/** Creates or resumes the context. Safe to call on every press. */
export function ensureCtx(): AudioContext | null {
  return bus.ensureCtx()
}

export function setMuted(next: boolean): void {
  bus.setMuted(next)
  if (!next) {
    musicSilenced = false
    ensureCtx()
  }
}

export function isMuted(): boolean {
  return bus.isMuted()
}

/** Syncs the soundtrack to the current screen and tower height. */
export function setMusicState(screen: Screen, height: number): void {
  const isRun = screen === 'run'
  music.setTrack(isRun ? 'climb' : 'idle')
  if (isRun) {
    const layer = height >= 20 ? 2 : height >= 10 ? 1 : 0
    music.setLayer(layer)
    music.setCutoff(2200 + Math.min(height, 30) * 85, 0.35)
  } else {
    music.setLayer(0)
    music.setCutoff(1700, 0.35)
  }
  if (!musicSilenced && !music.isPlaying()) music.start()
}

/** Stops background music immediately without muting SFX (used by QA). */
export function stopMusic(): void {
  musicSilenced = true
  music.stop()
}

/** A slab landing. Low, short, and with a click of noise on top for the impact. */
export function playLand(level: number): void {
  const base = 96 + Math.min(level, 24) * 2.5
  bus.tone({ freq: base, endFreq: base * 0.55, durationMs: 150, type: 'square', gain: 0.22, attackMs: 8 })
  bus.tone({ freq: base * 4, endFreq: base * 2, durationMs: 55, type: 'triangle', gain: 0.09, attackMs: 8 })
}

/** A perfect drop. The one sound the game wants the player chasing. */
export function playPerfect(streak: number): void {
  const step = Math.min(streak, 7)
  const root = 523.25 * Math.pow(2, step / 12)
  bus.tone({ freq: root, endFreq: root, durationMs: 90, type: 'square', gain: 0.16, attackMs: 8 })
  bus.tone({ freq: root * 1.5, endFreq: root * 1.5, durationMs: 130, type: 'square', gain: 0.14, delayMs: 70, attackMs: 8 })
}

/** The run ending. */
export function playMiss(): void {
  bus.tone({ freq: 220, endFreq: 55, durationMs: 550, type: 'sawtooth', gain: 0.18, attackMs: 8 })
}

/** Menu movement and confirmations. */
export function playBlip(): void {
  bus.tone({ freq: 660, endFreq: 880, durationMs: 60, type: 'square', gain: 0.12, attackMs: 8 })
}
