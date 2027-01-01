// Tilt Maze's procedural audio — three chapter themes and tactile marble SFX.
//
// Zero external audio files; all music and SFX share one masterGain so mute
// silences everything immediately.
import {
  createAudioBus,
  createMusicEngine,
  seq,
  type MusicTrack,
} from '../shared/music'
import type { Theme } from './levels'

const bus = createAudioBus({ muteKey: 'tilt_maze_muted' })

/**
 * Three chapter soundtracks matching `CHAPTERS`:
 *   workshop — playful G major wooden marimba & light clockwork tick (104 BPM)
 *   alpine   — glassy C major / A minor snow-globe celesta ostinato (96 BPM)
 *   desert   — warm E Dorian minor-pentatonic pluck & soft sand pulse (102 BPM)
 */
export const TRACKS: readonly MusicTrack[] = [
  {
    id: 'workshop',
    bpm: 104,
    stepsPerBeat: 2,
    cutoffHz: 2800,
    voices: [
      {
        wave: 'triangle',
        gain: 0.044,
        attack: 0.01,
        release: 0.16,
        gate: 0.65,
        filterHz: 720,
        steps: seq('G2 - D2 . | E2 - B2 . | C3 - G2 . | D3 - A2 D2:0.7'),
      },
      {
        wave: 'triangle',
        gain: 0.038,
        attack: 0.006,
        release: 0.14,
        gate: 0.4,
        filterHz: 2200,
        steps: seq(
          'B4 . G4 D4 | G4 . B4 D5 | B4 . G4 E4 | G4 - . . | C5 . A4 E4 | B4 . G4 D4 | A4 . F#4 D4 | G4 - . .',
        ),
      },
      // Delicate wooden clockwork tick-tock.
      {
        wave: 'noise',
        gain: 0.013,
        attack: 0.002,
        release: 0.025,
        gate: 0.18,
        filterHz: 3200,
        filterType: 'bandpass',
        filterQ: 4.5,
        steps: seq('C5:0.5 . C5:0.9 . | C5:0.4 . C5:0.8 C5:0.4'),
      },
    ],
  },
  {
    id: 'alpine',
    bpm: 96,
    stepsPerBeat: 2,
    cutoffHz: 3600,
    voices: [
      {
        wave: 'sine',
        gain: 0.042,
        attack: 0.03,
        release: 0.3,
        gate: 0.78,
        steps: seq('A2 - - . | F2 - - . | C3 - - . | G2 - E2 .'),
      },
      {
        wave: 'sine',
        gain: 0.034,
        attack: 0.006,
        release: 0.32,
        gate: 0.38,
        detune: 5,
        steps: seq(
          'E5 . C5 A4 | B4 . C5 E5 | F5 . C5 A4 | G5 - . . | E5 . C5 G4 | D5 . B4 G4 | C5 . A4 B4 | A4 - . .',
        ),
      },
      {
        wave: 'triangle',
        gain: 0.02,
        attack: 0.12,
        release: 0.34,
        gate: 0.86,
        filterHz: 2000,
        detune: -4,
        steps: seq('C4 - - - | A3 - - - | G4 - - - | B3 - - -'),
      },
    ],
  },
  {
    id: 'desert',
    bpm: 102,
    stepsPerBeat: 2,
    cutoffHz: 2700,
    voices: [
      {
        wave: 'triangle',
        gain: 0.044,
        attack: 0.01,
        release: 0.18,
        gate: 0.65,
        filterHz: 680,
        steps: seq('E2 - . B2 | D2 - . A2 | C2 - . G2 | B1 - F#2 B2:0.7'),
      },
      {
        wave: 'sawtooth',
        gain: 0.024,
        attack: 0.006,
        release: 0.15,
        gate: 0.36,
        filterHz: 1800,
        filterQ: 1.5,
        steps: seq(
          'B4 . G4 E4 | F#4 . G4 B4 | A4 . F#4 D4 | E4 - . . | G4 . B4 D5 | C5 . B4 A4 | F#4 . A4 G4 | F#4 - . .',
        ),
      },
      {
        wave: 'noise',
        gain: 0.016,
        attack: 0.005,
        release: 0.045,
        gate: 0.25,
        filterHz: 4800,
        filterType: 'bandpass',
        filterQ: 1.8,
        steps: seq('C5:0.4 C5:0.8 C5:0.35 C5:0.65 | C5:0.4 C5:0.85 C5:0.45 C5:0.6'),
      },
    ],
  },
]

const music = createMusicEngine(TRACKS, 'workshop')
let musicSilenced = false

bus.onWake((ac, master) => {
  music.attach(ac, master)
  if (!musicSilenced && !music.isPlaying()) music.start()
})

export function ensureCtx(): AudioContext | null {
  return bus.ensureCtx()
}

export function isMuted(): boolean {
  return bus.isMuted()
}

export function setMuted(next: boolean): void {
  bus.setMuted(next)
  if (!next) {
    musicSilenced = false
    ensureCtx()
  }
}

/** Switches the soundtrack to the active chapter theme (`workshop`, `alpine`, `desert`). */
export function setMusicTheme(theme: Theme): void {
  music.setTrack(theme)
  if (!musicSilenced && !music.isPlaying()) music.start()
}

/** Stops background music immediately without muting SFX (used by QA). */
export function stopMusic(): void {
  musicSilenced = true
  music.stop()
}

/** Smooth hollow downward drop when the marble falls through a hole. */
export function playDrop(): void {
  bus.tone({ freq: 340, endFreq: 105, durationMs: 220, type: 'sine', gain: 0.16, attackMs: 6 })
  bus.tone({ freq: 190, endFreq: 72, durationMs: 180, type: 'triangle', gain: 0.1, delayMs: 40 })
}

/** Bright marimba/bell chime on resting in the goal tile (richer on all-clear). */
export function playWin(allClear: boolean): void {
  const notes = allClear ? [523.25, 659.25, 783.99, 1046.5, 1318.5] : [523.25, 659.25, 783.99]
  notes.forEach((hz, i) => {
    bus.tone({
      freq: hz,
      endFreq: hz,
      durationMs: 180,
      type: 'triangle',
      gain: 0.14,
      delayMs: i * 80,
    })
  })
}

/** Tactile wooden/stone knock when the marble taps a maze wall. */
export function playWallBump(intensity: number): void {
  const v = Math.max(0.15, Math.min(1, intensity))
  bus.tone({
    freq: 195 + v * 90,
    endFreq: 95 + v * 35,
    durationMs: 42,
    type: 'triangle',
    gain: 0.04 + v * 0.09,
    attackMs: 2,
  })
  bus.noise({
    durationMs: 26,
    gain: 0.02 + v * 0.04,
    filterHz: 1400 + v * 900,
    filterType: 'bandpass',
    filterQ: 2.2,
  })
}

/** Crisp tactile wooden click on manual restart. */
export function playRestart(): void {
  bus.tone({ freq: 480, endFreq: 660, durationMs: 65, type: 'triangle', gain: 0.12, attackMs: 4 })
}

/** Soft confirmation blip on unmute. */
export function playUiBlip(): void {
  bus.tone({ freq: 620, endFreq: 820, durationMs: 60, type: 'sine', gain: 0.1 })
}
