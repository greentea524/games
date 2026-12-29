// Deep Signal's procedural audio — subterranean sonar ambience and dig/detector SFX.
//
// Zero external audio files; all music and SFX share one masterGain so mute
// silences everything immediately.
import {
  createAudioBus,
  createMusicEngine,
  seq,
  type MusicTrack,
} from '../shared/music'
import type { Mode, Phase } from './game'
import type { Band } from './palette'

const bus = createAudioBus({ muteKey: 'voxel_digger_muted' })

/**
 * Calm subterranean sonar ambient loop (78 BPM):
 *   - Layer 0 (always active): warm earthy sub-bass + soft cavern pad + sparse sonar blips.
 *   - Layer 1 (survey view): adds a gentle crystalline high harmonic while opening the
 *     low-pass bus filter so switching between yard and survey feels audibly distinct.
 */
export const TRACKS: readonly MusicTrack[] = [
  {
    id: 'deep-signal',
    bpm: 78,
    stepsPerBeat: 2,
    cutoffHz: 1400,
    voices: [
      {
        wave: 'sine',
        gain: 0.048,
        attack: 0.14,
        release: 0.36,
        gate: 0.88,
        steps: seq('D2 - - - | - - - - | A1 - - - | - - - - | B1 - - - | - - - - | G1 - - - | A1 - - -'),
      },
      {
        wave: 'triangle',
        gain: 0.03,
        attack: 0.22,
        release: 0.42,
        gate: 0.9,
        filterHz: 1100,
        detune: -4,
        steps: seq('A3 - - - | F3 - - - | E3 - - - | - - - - | F#3 - - - | D3 - - - | D3 - - - | E3 - - -'),
      },
      // Sparse subterranean sonar ping motif.
      {
        wave: 'sine',
        gain: 0.028,
        attack: 0.012,
        release: 0.36,
        gate: 0.32,
        detune: 4,
        steps: seq(
          'A4 . . . | . . D5:0.7 . | . . . . | E5:0.65 . . . | D5 . . . | . . B4:0.7 . | . . A4:0.6 . | . . . .',
        ),
      },
      // Layer 1 (survey mode): open-air crystalline overtone shimmer.
      {
        wave: 'sine',
        gain: 0.022,
        attack: 0.02,
        release: 0.4,
        gate: 0.38,
        detune: 6,
        minLayer: 1,
        steps: seq(
          '. . F#5:0.7 . | . . . . | . . E5:0.65 . | . . A5:0.6 . | . . D5:0.7 . | . . . . | . . B4:0.65 . | . . E5:0.6 .',
        ),
      },
    ],
  },
]

const music = createMusicEngine(TRACKS, 'deep-signal')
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

/**
 * Adjusts the subterranean ambience to match the current view and depth:
 * darker/muffled in the yard (and deeper still inside a pit), open and airy
 * in the survey.
 */
export function setMusicState(mode: Mode, phase: Phase, inPit: boolean): void {
  if (mode === 'survey' || phase === 'over') {
    music.setLayer(1)
    music.setCutoff(3400, 0.35)
    music.setVolume(phase === 'over' ? 0.85 : 1, 0.25)
  } else {
    music.setLayer(0)
    music.setCutoff(inPit ? 820 : 1350, 0.35)
    music.setVolume(1, 0.25)
  }
  if (!musicSilenced && !music.isPlaying()) music.start()
}

/** Stops background music immediately without muting SFX (used by QA). */
export function stopMusic(): void {
  musicSilenced = true
  music.stop()
}

/** Earthy spade scoop crunch through brown soil. */
export function playDigSoil(): void {
  bus.noise({
    durationMs: 95,
    gain: 0.14,
    filterHz: 620,
    filterType: 'bandpass',
    filterQ: 1.1,
  })
  bus.tone({ freq: 145, endFreq: 68, durationMs: 85, type: 'triangle', gain: 0.14, attackMs: 4 })
}

/** Sharp stone clang when a scoop cracks grey granite. */
export function playCrackGranite(): void {
  bus.tone({ freq: 720, endFreq: 260, durationMs: 95, type: 'triangle', gain: 0.15, attackMs: 3 })
  bus.noise({
    durationMs: 75,
    gain: 0.12,
    filterHz: 2400,
    filterType: 'bandpass',
    filterQ: 2.2,
  })
}

/** Band-pitched detector sonar ping emitted right after a scoop reads distance. */
export function playReading(band: Band): void {
  if (band === 'hot') {
    bus.tone({ freq: 880, endFreq: 880, durationMs: 95, type: 'sine', gain: 0.13, delayMs: 65 })
    bus.tone({ freq: 1174.66, endFreq: 1174.66, durationMs: 120, type: 'sine', gain: 0.13, delayMs: 145 })
  } else if (band === 'warm') {
    bus.tone({ freq: 622.25, endFreq: 622.25, durationMs: 120, type: 'sine', gain: 0.12, delayMs: 70 })
  } else if (band === 'cool') {
    bus.tone({ freq: 415.3, endFreq: 415.3, durationMs: 130, type: 'sine', gain: 0.11, delayMs: 70 })
  } else {
    bus.tone({ freq: 246.94, endFreq: 210, durationMs: 90, type: 'triangle', gain: 0.08, delayMs: 70 })
  }
}

/** Shimmering chord when a buried cache is uncovered. */
export function playCacheFound(allFound: boolean): void {
  const notes = allFound ? [587.33, 739.99, 880, 1174.66] : [587.33, 739.99, 880]
  notes.forEach((hz, i) => {
    bus.tone({
      freq: hz,
      endFreq: hz,
      durationMs: 190,
      type: 'triangle',
      gain: 0.14,
      delayMs: 50 + i * 75,
    })
  })
}

/** Round-end cadence when all three caches are found, or the round is given up. */
export function playRoundOver(cleared: boolean): void {
  const notes = cleared ? [440, 587.33, 739.99, 880] : [392, 349.23, 293.66]
  notes.forEach((hz, i) => {
    bus.tone({
      freq: hz,
      endFreq: hz,
      durationMs: 220,
      type: 'sine',
      gain: 0.12,
      delayMs: 140 + i * 95,
    })
  })
}

/** Soft sonar tap on unmute. */
export function playUiBlip(): void {
  bus.tone({ freq: 660, endFreq: 880, durationMs: 65, type: 'sine', gain: 0.1 })
}
