// Tube Runner's audio — procedural SFX and 5-zone synthwave soundtrack (#111).
//
// Everything runs through one shared AudioBus/masterGain so mute silences both
// music and SFX instantaneously, with zero external audio assets.
import {
  createAudioBus,
  createMusicEngine,
  seq,
  type MusicTrack,
  type MusicVoice,
} from '../shared/music'
import type { Screen } from './hud'

const bus = createAudioBus({ muteKey: 'tube_runner_muted' })

const RUN_KICK: MusicVoice = {
  wave: 'sine',
  gain: 0.062,
  attack: 0.004,
  release: 0.08,
  gate: 0.45,
  slideSemitones: -18,
  steps: seq('G2 . . . | . . . . | G2 . . . | . . . .'),
}

const RUN_HAT: MusicVoice = {
  wave: 'noise',
  gain: 0.017,
  attack: 0.003,
  release: 0.035,
  gate: 0.25,
  filterHz: 6800,
  filterType: 'highpass',
  filterQ: 0.9,
  steps: seq('. . C5:0.7 . | . . C5:1 . | . . C5:0.7 . | . C5:0.4 C5:1 C5:0.5'),
}

/**
 * Six tracks: a cool pulsing tunnel pad on Title/Over plus five phase-locked
 * 132 BPM synthwave tracks corresponding to the five zones in `zones.ts`:
 *   0 The Turbine   — A minor industrial precision arp
 *   1 Ember Works   — D minor fiery syncopated saw pulse
 *   2 Verdant Line  — E Dorian bright flowing groove
 *   3 Neon Grid     — F# minor high-energy arcade synthwave hook
 *   4 Deep Orbit    — C minor soaring cosmic arpeggio
 */
export const TRACKS: readonly MusicTrack[] = [
  {
    id: 'menu',
    bpm: 100,
    stepsPerBeat: 2,
    cutoffHz: 1500,
    voices: [
      {
        wave: 'sawtooth',
        gain: 0.032,
        attack: 0.02,
        release: 0.14,
        gate: 0.65,
        filterHz: 460,
        filterQ: 1.8,
        steps: seq('A1 . A1:0.7 . | E2 . E2:0.7 . | F1 . F1:0.7 . | G1 . G1:0.7 .'),
      },
      {
        wave: 'triangle',
        gain: 0.03,
        attack: 0.08,
        release: 0.28,
        gate: 0.85,
        filterHz: 1400,
        steps: seq('E4 - . C4 | B3 - . . | C4 - . A3 | B3 - G3 .'),
      },
    ],
  },
  // Zone 0: The Turbine (A minor)
  {
    id: 'zone-0',
    bpm: 132,
    stepsPerBeat: 4,
    cutoffHz: 3400,
    voices: [
      RUN_KICK,
      RUN_HAT,
      {
        wave: 'sawtooth',
        gain: 0.044,
        attack: 0.006,
        release: 0.05,
        gate: 0.62,
        filterHz: 540,
        filterQ: 2.2,
        steps: seq(
          'A1 . A1 A2:0.7 | A1 . E2 . | F1 . F1 F2:0.7 | G1 . G2:0.7 E2',
        ),
      },
      {
        wave: 'square',
        gain: 0.024,
        attack: 0.008,
        release: 0.09,
        gate: 0.55,
        filterHz: 1800,
        filterQ: 1.4,
        steps: seq(
          'A4 . E4 . | C5 . A4 . | G4 . E4 . | B4 - . . | F4 . A4 . | C5 . A4 . | G4 . B4 . | E5 - . .',
        ),
      },
    ],
  },
  // Zone 1: Ember Works (D minor / Phrygian drive)
  {
    id: 'zone-1',
    bpm: 132,
    stepsPerBeat: 4,
    cutoffHz: 3600,
    voices: [
      RUN_KICK,
      RUN_HAT,
      {
        wave: 'sawtooth',
        gain: 0.046,
        attack: 0.006,
        release: 0.05,
        gate: 0.6,
        filterHz: 580,
        filterQ: 2.4,
        steps: seq(
          'D2 . D2 D3:0.7 | A1 . D2 . | Bb1 . Bb1 Bb2:0.7 | C2 . A1 C2',
        ),
      },
      {
        wave: 'sawtooth',
        gain: 0.026,
        attack: 0.008,
        release: 0.09,
        gate: 0.52,
        filterHz: 2000,
        filterQ: 1.6,
        steps: seq(
          'D5 . . A4 | F4 . A4 . | Eb5 . D5 . | C5 - . . | Bb4 . D5 . | F5 . D5 . | E5 . C5 . | A4 - . .',
        ),
      },
    ],
  },
  // Zone 2: Verdant Line (E Dorian)
  {
    id: 'zone-2',
    bpm: 132,
    stepsPerBeat: 4,
    cutoffHz: 3800,
    voices: [
      RUN_KICK,
      RUN_HAT,
      {
        wave: 'sawtooth',
        gain: 0.044,
        attack: 0.006,
        release: 0.05,
        gate: 0.65,
        filterHz: 520,
        filterQ: 2.0,
        steps: seq(
          'E2 . E2 B2:0.7 | E2 . D2 . | C2 . C2 G2:0.7 | D2 . A2:0.7 B1',
        ),
      },
      {
        wave: 'triangle',
        gain: 0.036,
        attack: 0.008,
        release: 0.11,
        gate: 0.62,
        filterHz: 2600,
        steps: seq(
          'E5 . B4 . | G4 . B4 . | C#5 . B4 . | A4 - . . | G4 . B4 . | D5 . B4 . | F#5 . D5 . | B4 - . .',
        ),
      },
    ],
  },
  // Zone 3: Neon Grid (F# minor synthwave hook)
  {
    id: 'zone-3',
    bpm: 132,
    stepsPerBeat: 4,
    cutoffHz: 4200,
    voices: [
      {
        ...RUN_KICK,
        steps: seq('G2 . . . | . . . . | G2 . . G2:0.65 | . . . .'),
      },
      {
        ...RUN_HAT,
        steps: seq('C5:0.4 . C5:0.8 . | C5:0.4 . C5:1 . | C5:0.4 . C5:0.8 . | C5:0.4 C5:0.6 C5:1 C5:0.5'),
      },
      {
        wave: 'sawtooth',
        gain: 0.046,
        attack: 0.005,
        release: 0.05,
        gate: 0.62,
        filterHz: 620,
        filterQ: 2.5,
        steps: seq(
          'F#1 . F#2 F#1 | C#2 . F#1 . | D2 . D3:0.7 D2 | E2 . B1 C#2',
        ),
      },
      {
        wave: 'square',
        gain: 0.025,
        attack: 0.006,
        release: 0.08,
        gate: 0.5,
        filterHz: 2200,
        filterQ: 1.5,
        steps: seq(
          'F#4 . A4 . | C#5 . F#5 . | E5 . C#5 . | B4 - . . | D5 . F#5 . | A5 . F#5 . | E5 . B4 . | C#5 - . .',
        ),
      },
    ],
  },
  // Zone 4: Deep Orbit (C minor cosmic glide)
  {
    id: 'zone-4',
    bpm: 132,
    stepsPerBeat: 4,
    cutoffHz: 4000,
    voices: [
      RUN_KICK,
      RUN_HAT,
      {
        wave: 'sawtooth',
        gain: 0.044,
        attack: 0.006,
        release: 0.06,
        gate: 0.68,
        filterHz: 500,
        filterQ: 2.0,
        steps: seq(
          'C2 . C2 G2:0.7 | C2 . Bb1 . | Ab1 . Ab1 Eb2:0.7 | Bb1 . F2:0.7 G1',
        ),
      },
      {
        wave: 'triangle',
        gain: 0.032,
        attack: 0.01,
        release: 0.16,
        gate: 0.65,
        filterHz: 2500,
        detune: 4,
        steps: seq(
          'C5 . G4 . | Eb5 . G5 . | F5 . D5 . | G5 - . . | Ab4 . C5 . | Eb5 . G5 . | F5 . D5 . | C5 - . .',
        ),
      },
    ],
  },
]

const music = createMusicEngine(TRACKS, 'menu')
let musicSilenced = false

bus.onWake((ac, master) => {
  music.attach(ac, master)
  if (!musicSilenced && !music.isPlaying()) music.start()
})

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

/** Syncs the soundtrack to the current screen and tunnel zone index (0..4). */
export function setMusicState(screen: Screen, zoneIndex: number): void {
  if (screen === 'run') {
    const id = `zone-${((zoneIndex % 5) + 5) % 5}`
    const wasZone = music.currentTrack().startsWith('zone-')
    music.setTrack(id, { keepPhase: wasZone })
  } else {
    music.setTrack('menu')
  }
  if (!musicSilenced && !music.isPlaying()) music.start()
}

/** Stops background music immediately without muting SFX (used by QA). */
export function stopMusic(): void {
  musicSilenced = true
  music.stop()
}

/**
 * Passing through a ring. Short and dry — one of these fires every third of a
 * second at the speed cap, so anything with a tail would smear into a drone.
 */
export function playClear(count: number): void {
  const step = count % 8
  bus.tone({
    freq: 440 * Math.pow(2, step / 12),
    endFreq: 40,
    durationMs: 55,
    type: 'square',
    gain: 0.1,
  })
}

/** Clipping a hurdle. The run is over. */
export function playCrash(spilled = 0): void {
  bus.tone({ freq: 180, endFreq: 40, durationMs: 620, type: 'sawtooth', gain: 0.2 })
  // The clatter under it (#259): a knock for each time the body comes down,
  // and a ring of small change if any coins came out.
  for (const [delayMs, freq] of [[90, 240], [360, 190], [490, 150]]) {
    bus.tone({ freq, endFreq: freq * 0.6, durationMs: 45, type: 'square', gain: 0.07, delayMs })
  }
  for (let i = 0; i < Math.min(5, spilled); i++) {
    const freq = [1760, 2350, 1980, 2640, 2090][i]
    bus.tone({ freq, endFreq: freq * 0.92, durationMs: 50, type: 'triangle', gain: 0.06, delayMs: 130 + i * 75 })
  }
}

/** Taking off. Short and rising, so it reads under the stride. */
export function playJump(): void {
  bus.tone({ freq: 300, endFreq: 540, durationMs: 100, type: 'square', gain: 0.1 })
}

/** Menus. */
export function playBlip(): void {
  bus.tone({ freq: 620, endFreq: 880, durationMs: 60, type: 'square', gain: 0.12 })
}

/** An outfit bought: a coin's note, then the two above it. */
export function playBought(): void {
  for (const [i, freq] of [660, 880, 1320].entries()) {
    bus.tone({ freq, endFreq: freq * 1.02, durationMs: 90, type: 'triangle', gain: 0.1, delayMs: i * 70 })
  }
}

/**
 * Taking a coin. One short, rising note per coin, stepped across a run so a
 * full three reads as an arpeggio rather than the same blip three times. It is
 * quieter than the jump; a coin is not a demand.
 *
 * On a streak the whole arpeggio is a fourth higher for each step of what a
 * coin is worth (#257), so a run going well is heard to go up.
 */
export function playCoin(step: number, worth = 1): void {
  const semitones = [0, 4, 7][step % 3] + 5 * (worth - 1)
  const freq = 660 * Math.pow(2, semitones / 12)
  bus.tone({ freq, endFreq: freq * 1.4, durationMs: 45, type: 'square', gain: 0.08 })
}

/**
 * Reaching the saved best. Two rising triangle notes, the one fanfare in the
 * game: higher and longer than the start blip, and unlike the crash's fall.
 */
export function playBest(): void {
  bus.tone({ freq: 660, endFreq: 880, durationMs: 110, type: 'triangle', gain: 0.1 })
  bus.tone({ freq: 990, endFreq: 1320, durationMs: 160, type: 'triangle', gain: 0.09, delayMs: 100 })
}
