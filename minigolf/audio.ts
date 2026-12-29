// Minigolf's procedural audio — three course soundtracks and tactile golf SFX.
//
// Zero external audio assets; all music and SFX share one masterGain so mute
// silences everything immediately.
import {
  createAudioBus,
  createMusicEngine,
  seq,
  type MusicTrack,
} from '../shared/music'
import type { CourseId } from './holes'

const bus = createAudioBus({ muteKey: 'minigolf_muted' })

/**
 * Three course-themed loops matching `COURSES`:
 *   parkland — warm sunlit C major marimba stroll (96 BPM)
 *   alpine   — wintry G major glockenspiel & music-box shimmer (92 BPM)
 *   desert   — sun-baked D Dorian acoustic pluck & soft shaker (98 BPM)
 */
export const TRACKS: readonly MusicTrack[] = [
  {
    id: 'parkland',
    bpm: 96,
    stepsPerBeat: 2,
    cutoffHz: 2900,
    voices: [
      {
        wave: 'sine',
        gain: 0.044,
        attack: 0.015,
        release: 0.2,
        gate: 0.72,
        steps: seq('C3 - . G2 | A2 - . E2 | F2 - . C3 | G2 - D3 G2:0.7'),
      },
      {
        wave: 'triangle',
        gain: 0.038,
        attack: 0.008,
        release: 0.16,
        gate: 0.44,
        filterHz: 2100,
        steps: seq(
          'E4 . G4 C5 | B4 . A4 G4 | A4 . C5 E5 | D5 - . . | F4 . A4 C5 | G4 . E4 C4 | D4 . F4 A4 | G4 - . .',
        ),
      },
      {
        wave: 'sine',
        gain: 0.022,
        attack: 0.08,
        release: 0.25,
        gate: 0.85,
        detune: 4,
        steps: seq('G4 - - - | E4 - - - | A4 - - - | B4 - - -'),
      },
      {
        wave: 'noise',
        gain: 0.012,
        attack: 0.004,
        release: 0.035,
        gate: 0.22,
        filterHz: 5200,
        filterType: 'bandpass',
        filterQ: 2,
        steps: seq('. C5:0.5 . C5:0.7 | . C5:0.5 C5:0.35 C5:0.7'),
      },
    ],
  },
  {
    id: 'alpine',
    bpm: 92,
    stepsPerBeat: 2,
    cutoffHz: 3600,
    voices: [
      {
        wave: 'sine',
        gain: 0.042,
        attack: 0.03,
        release: 0.3,
        gate: 0.78,
        steps: seq('G2 - - . | E2 - - . | C3 - - . | D3 - A2 .'),
      },
      {
        wave: 'sine',
        gain: 0.034,
        attack: 0.006,
        release: 0.34,
        gate: 0.38,
        detune: 5,
        steps: seq(
          'D5 . B4 G4 | B4 . D5 G5 | E5 . B4 G4 | F#5 - . . | E5 . C5 G4 | D5 . B4 G4 | A4 . C5 E5 | D5 - . .',
        ),
      },
      {
        wave: 'triangle',
        gain: 0.02,
        attack: 0.12,
        release: 0.35,
        gate: 0.88,
        filterHz: 2200,
        detune: -4,
        steps: seq('B3 - - - | G3 - - - | E4 - - - | F#4 - - -'),
      },
    ],
  },
  {
    id: 'desert',
    bpm: 98,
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
        steps: seq('D2 - . A2 | C2 - . G2 | Bb1 - . F2 | A1 - E2 A2:0.7'),
      },
      {
        wave: 'sawtooth',
        gain: 0.025,
        attack: 0.006,
        release: 0.15,
        gate: 0.36,
        filterHz: 1700,
        filterQ: 1.4,
        steps: seq(
          'A4 . F4 D4 | E4 . F4 A4 | G4 . E4 C4 | D4 - . . | F4 . A4 C5 | Bb4 . A4 G4 | E4 . G4 F4 | E4 - . .',
        ),
      },
      {
        wave: 'noise',
        gain: 0.017,
        attack: 0.006,
        release: 0.05,
        gate: 0.28,
        filterHz: 4600,
        filterType: 'bandpass',
        filterQ: 1.6,
        steps: seq('C5:0.4 C5:0.8 C5:0.4 C5:0.6 | C5:0.4 C5:0.9 C5:0.45 C5:0.65'),
      },
    ],
  },
]

const music = createMusicEngine(TRACKS, 'parkland')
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

export function toggleMuted(): boolean {
  const next = !isMuted()
  setMuted(next)
  return next
}

/** Switches the soundtrack to the active course (`parkland`, `alpine`, `desert`). */
export function setMusicCourse(courseId: CourseId): void {
  music.setTrack(courseId)
  if (!musicSilenced && !music.isPlaying()) music.start()
}

/** Stops background music immediately without muting SFX (used by QA). */
export function stopMusic(): void {
  musicSilenced = true
  music.stop()
}

/** Crisp woody putter strike scaled by putt power (0..1). */
export function playPutt(power: number): void {
  const p = Math.max(0.1, Math.min(1, power))
  const freq = 260 + p * 180
  bus.tone({
    freq,
    endFreq: freq * 0.48,
    durationMs: 75,
    type: 'triangle',
    gain: 0.14 + p * 0.08,
    attackMs: 3,
  })
  bus.noise({
    durationMs: 32,
    gain: 0.06 + p * 0.05,
    filterHz: 1800 + p * 900,
    filterType: 'bandpass',
    filterQ: 2,
  })
}

/** Cup drop rattle and cheerful chime on sinking the ball. */
export function playCupDrop(underPar: boolean): void {
  // Hollow cup rattle.
  bus.tone({ freq: 210, endFreq: 145, durationMs: 60, type: 'triangle', gain: 0.16, attackMs: 3 })
  bus.tone({ freq: 185, endFreq: 120, durationMs: 70, type: 'triangle', gain: 0.14, delayMs: 65, attackMs: 3 })
  // Bright celebration chime.
  const notes = underPar ? [523.25, 659.25, 783.99, 1046.5] : [523.25, 659.25, 783.99]
  notes.forEach((hz, i) => {
    bus.tone({
      freq: hz,
      endFreq: hz,
      durationMs: 170,
      type: 'sine',
      gain: 0.13,
      delayMs: 120 + i * 75,
    })
  })
}

/** Soft descending whistle on going out of bounds and returning to the tee. */
export function playOutOfBounds(): void {
  bus.tone({ freq: 390, endFreq: 210, durationMs: 220, type: 'triangle', gain: 0.14, attackMs: 8 })
}

/** Warm four-note chord arpeggio when the final scorecard opens. */
export function playCard(): void {
  const notes = [392, 493.88, 587.33, 783.99]
  notes.forEach((hz, i) => {
    bus.tone({
      freq: hz,
      endFreq: hz,
      durationMs: 220,
      type: 'triangle',
      gain: 0.12,
      delayMs: i * 85,
    })
  })
}

/** Crisp wall-bank knock scaled by impact speed and course rail material. */
export function playWallBounce(
  impactSpeed: number,
  railKind: 'painted' | 'timber' | 'adobe' = 'painted',
): void {
  const s = Math.max(0.1, Math.min(1, impactSpeed / 8))
  const base = railKind === 'timber' ? 210 : railKind === 'adobe' ? 255 : 310
  const freq = base + s * 130
  bus.tone({
    freq,
    endFreq: freq * 0.55,
    durationMs: 55,
    type: 'triangle',
    gain: 0.05 + s * 0.13,
    attackMs: 2,
  })
  bus.noise({
    durationMs: 24,
    gain: 0.025 + s * 0.055,
    filterHz: (railKind === 'timber' ? 1200 : 1900) + s * 800,
    filterType: 'bandpass',
    filterQ: 2.2,
  })
}

/** Light hollow cup-rim clink when a putt grazes or lips out of the hole. */
export function playRimHit(impactSpeed: number): void {
  const s = Math.max(0.12, Math.min(1, impactSpeed / 4.5))
  const hi = 680 + s * 220
  bus.tone({
    freq: hi,
    endFreq: hi * 0.72,
    durationMs: 42,
    type: 'sine',
    gain: 0.045 + s * 0.085,
    attackMs: 2,
  })
  bus.tone({
    freq: 260 + s * 80,
    endFreq: 170,
    durationMs: 48,
    type: 'triangle',
    gain: 0.04 + s * 0.06,
    attackMs: 2,
  })
}

/** Short soft confirmation blip on unmute. */
export function playUiBlip(): void {
  bus.tone({ freq: 640, endFreq: 840, durationMs: 60, type: 'sine', gain: 0.1 })
}
