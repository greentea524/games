/**
 * Procedural Web Audio synthesis and cozy chapter-themed workshop waltzes for
 * Potion Sort (#191).
 *
 * Ships zero external audio files and silences `masterGain` instantaneously on
 * mute so automated RMS probes (#136) see zero lingering ramp.
 */
import {
  createAudioBus,
  createMusicEngine,
  seq,
  type MusicTrack,
} from '../shared/music'

const bus = createAudioBus({ muteKey: 'potion_sort_muted' })

/**
 * Five cozy 3/4 workbench waltzes — one per chapter in `bench.ts`:
 *   0 Apprentice Walnut      — F major warm hearth waltz
 *   1 Alchemist Oak          — D Dorian scholarly harp & box
 *   2 Grand Distillery Cedar — G major copper-kettle swing
 *   3 Master Slate           — E minor crystalline celesta
 *   4 Philosopher's Obsidian — Eb Lydian starry celestial waltz
 */
export const TRACKS: readonly MusicTrack[] = [
  // Chapter 0: Apprentice Walnut (F major, 3/4, 6 eighth-note steps per bar)
  {
    id: 'chapter-0',
    bpm: 88,
    stepsPerBeat: 2,
    cutoffHz: 2600,
    voices: [
      {
        wave: 'triangle',
        gain: 0.044,
        attack: 0.015,
        release: 0.22,
        gate: 0.65,
        filterHz: 700,
        steps: seq('F2 . . . . . | C3 . . . . . | D3 . . . . . | Bb2 . . C3 . .'),
      },
      {
        wave: 'sine',
        gain: 0.026,
        attack: 0.012,
        release: 0.2,
        gate: 0.42,
        steps: seq('. . A3 . C4 . | . . G3 . Bb3 . | . . A3 . F3 . | . . F3 . G3 .'),
      },
      {
        wave: 'triangle',
        gain: 0.036,
        attack: 0.012,
        release: 0.24,
        gate: 0.55,
        filterHz: 2200,
        steps: seq(
          'C5 - A4 F4 G4 A4 | G4 - - E4 - . | A4 - F4 D4 F4 A4 | G4 - . C4 - . | A4 - C5 D5 C5 A4 | G4 - E4 C4 - . | F4 - A4 G4 - E4 | F4 - - - . .',
        ),
      },
    ],
  },
  // Chapter 1: Alchemist Oak (D Dorian, 3/4)
  {
    id: 'chapter-1',
    bpm: 86,
    stepsPerBeat: 2,
    cutoffHz: 2700,
    voices: [
      {
        wave: 'triangle',
        gain: 0.044,
        attack: 0.015,
        release: 0.22,
        gate: 0.65,
        filterHz: 680,
        steps: seq('D2 . . . . . | G2 . . . . . | C3 . . . . . | A2 . . G2 . .'),
      },
      {
        wave: 'sine',
        gain: 0.026,
        attack: 0.012,
        release: 0.2,
        gate: 0.4,
        steps: seq('. . F3 . A3 . | . . B3 . D4 . | . . G3 . E3 . | . . E3 . C3 .'),
      },
      {
        wave: 'triangle',
        gain: 0.035,
        attack: 0.01,
        release: 0.26,
        gate: 0.5,
        filterHz: 2400,
        steps: seq(
          'A4 - F4 D4 E4 F4 | G4 - B4 A4 - . | G4 - E4 C4 D4 E4 | F4 - E4 D4 - . | D5 - C5 A4 - F4 | B4 - G4 D4 - . | E4 - G4 F4 - E4 | D4 - - - . .',
        ),
      },
    ],
  },
  // Chapter 2: Grand Distillery Cedar (G major, 3/4)
  {
    id: 'chapter-2',
    bpm: 90,
    stepsPerBeat: 2,
    cutoffHz: 2800,
    voices: [
      {
        wave: 'triangle',
        gain: 0.044,
        attack: 0.014,
        release: 0.22,
        gate: 0.68,
        filterHz: 740,
        steps: seq('G2 . . . . . | D3 . . . . . | E3 . . . . . | C3 . . D3 . .'),
      },
      {
        wave: 'sine',
        gain: 0.026,
        attack: 0.012,
        release: 0.18,
        gate: 0.42,
        steps: seq('. . B3 . D4 . | . . A3 . C4 . | . . G3 . B3 . | . . G3 . A3 .'),
      },
      {
        wave: 'triangle',
        gain: 0.036,
        attack: 0.01,
        release: 0.24,
        gate: 0.52,
        filterHz: 2400,
        steps: seq(
          'D5 - B4 G4 A4 B4 | A4 - - F#4 - . | B4 - G4 E4 G4 B4 | A4 - . D4 - . | B4 - D5 E5 D5 B4 | C5 - A4 F#4 - . | G4 - B4 A4 - F#4 | G4 - - - . .',
        ),
      },
    ],
  },
  // Chapter 3: Master Slate (E minor crystalline celesta, 3/4)
  {
    id: 'chapter-3',
    bpm: 84,
    stepsPerBeat: 2,
    cutoffHz: 3200,
    voices: [
      {
        wave: 'sine',
        gain: 0.044,
        attack: 0.02,
        release: 0.28,
        gate: 0.72,
        steps: seq('E2 . . . . . | C3 . . . . . | A2 . . . . . | B2 . . . . .'),
      },
      {
        wave: 'sine',
        gain: 0.026,
        attack: 0.01,
        release: 0.28,
        gate: 0.38,
        detune: 4,
        steps: seq('. . G3 . B3 . | . . G3 . E3 . | . . E3 . C4 . | . . F#3 . B3 .'),
      },
      {
        wave: 'sine',
        gain: 0.035,
        attack: 0.008,
        release: 0.34,
        gate: 0.45,
        steps: seq(
          'B4 - G4 E4 F#4 G4 | E5 - C5 G4 - . | A4 - C5 B4 - A4 | F#4 - - B4 - . | G5 - E5 B4 - G4 | E5 - C5 G4 - . | A4 - F#4 G4 - F#4 | E4 - - - . .',
        ),
      },
    ],
  },
  // Chapter 4: Philosopher's Obsidian (Eb Lydian starry celestial waltz, 3/4)
  {
    id: 'chapter-4',
    bpm: 82,
    stepsPerBeat: 2,
    cutoffHz: 3400,
    voices: [
      {
        wave: 'sine',
        gain: 0.044,
        attack: 0.03,
        release: 0.32,
        gate: 0.78,
        steps: seq('Eb2 . . . . . | F2 . . . . . | G2 . . . . . | Bb2 . . F2 . .'),
      },
      {
        wave: 'triangle',
        gain: 0.025,
        attack: 0.015,
        release: 0.3,
        gate: 0.44,
        filterHz: 1800,
        detune: -5,
        steps: seq('. . Bb3 . G3 . | . . C4 . A3 . | . . D4 . Bb3 . | . . D4 . C4 .'),
      },
      {
        wave: 'sine',
        gain: 0.034,
        attack: 0.01,
        release: 0.36,
        gate: 0.46,
        detune: 5,
        steps: seq(
          'Bb4 - G4 Eb4 F4 G4 | A4 - C5 F4 - . | D5 - Bb4 G4 A4 Bb4 | F4 - - . . . | G5 - F5 D5 - Bb4 | C5 - A4 F4 - . | G4 - Bb4 A4 - F4 | G4 - - - . .',
        ),
      },
    ],
  },
]

const music = createMusicEngine(TRACKS, 'chapter-0')
let musicSilenced = false

bus.onWake((ac, master) => {
  music.attach(ac, master)
  if (!musicSilenced && !music.isPlaying()) music.start()
})

/** Creates or resumes the shared `AudioContext`, returning `null` if blocked. */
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

/** Selects the chapter workbench waltz (0..4). */
export function setMusicChapter(chapterIndex: number): void {
  const idx = ((chapterIndex % TRACKS.length) + TRACKS.length) % TRACKS.length
  music.setTrack(`chapter-${idx}`)
  if (!musicSilenced && !music.isPlaying()) music.start()
}

/** Stops background music immediately without muting SFX (used by QA). */
export function stopMusic(): void {
  musicSilenced = true
  music.stop()
}

function tone(
  freq: number,
  endFreq: number,
  durationMs: number,
  type: OscillatorType,
  gain: number,
  delaySec = 0,
): void {
  bus.tone({
    freq,
    endFreq,
    durationMs,
    type,
    gain,
    delayMs: delaySec * 1000,
  })
}

/** Crisp glass clink when lifting/selecting a flask. */
export function playSelect(): void {
  tone(920, 1160, 65, 'sine', 0.14)
  tone(1840, 2020, 40, 'triangle', 0.06)
}

/** Bubbly rising liquid glugs scaled to destination fill level. */
export function playPour(fillAfter: number, count: number): void {
  const layers = Math.max(1, count)
  for (let i = 0; i < layers; i++) {
    const level = Math.max(1, fillAfter - layers + i + 1)
    const base = 260 + level * 75
    const delay = i * 0.085
    tone(base, base + 120, 105, 'sine', 0.14, delay)
    tone(base * 0.5, base * 0.5 + 65, 85, 'triangle', 0.06, delay)
  }
}

/** Wooden cork pop when a flask reaches 4 matching layers. */
export function playCork(): void {
  tone(440, 155, 85, 'sine', 0.18)
  tone(760, 320, 35, 'triangle', 0.09)
}

/** Soft low thud on an invalid selection or pour attempt. */
export function playInvalid(): void {
  tone(170, 105, 110, 'triangle', 0.14)
}

/** Gentle downward blip when undoing a move. */
export function playUndo(): void {
  tone(520, 380, 70, 'sine', 0.11)
}

/** Bright four-note chord chime on level completion. */
export function playClear(): void {
  const notes = [523.25, 659.25, 783.99, 1046.5]
  notes.forEach((hz, i) => {
    tone(hz, hz, 160, 'sine', 0.14, i * 0.075)
  })
}

/** Crisp two-note shimmer when requesting a hint. */
export function playHint(): void {
  tone(660, 880, 90, 'triangle', 0.11, 0)
  tone(880, 987.77, 110, 'sine', 0.1, 0.06)
}

/** Airy glass-chime swell when conjuring an extra helper flask. */
export function playAddFlask(): void {
  tone(440, 587.33, 110, 'triangle', 0.12, 0)
  tone(783.99, 1046.5, 130, 'sine', 0.11, 0.05)
}
