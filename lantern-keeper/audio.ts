// audio.ts
// Procedural Web Audio synth for Lantern Keeper's woodland soundtrack & 8-bit SFX.
//
// Zero external audio files; music and SFX share one `createAudioBus` masterGain
// so mute silences everything instantaneously, tab switches pause audio cleanly
// on web portals, and Playables follows YouTube's host pause & mute (#224).
import {
  createAudioBus,
  createMusicEngine,
  seq,
  type MusicTrack,
} from '../shared/music'
import { after } from '../shared/pausable'
import { inPlayables } from '../shared/playables'
import { migrateKey } from '../shared/storage'

/**
 * Whether the game offers a mute of its own. Not on YouTube, which has one:
 * a Playable should not add a second, and its own must never win (#224).
 */
export const ownMute = !inPlayables()

const MUTE_KEY = 'lantern_keeper_muted'
if (ownMute) {
  // Renamed from 'lantern_muted' (#104); carry the old setting across.
  migrateKey('lantern_muted', MUTE_KEY)
}

const bus = createAudioBus({ muteKey: ownMute ? MUTE_KEY : undefined })

/**
 * Two nostalgic GBC-styled nocturnal woodland themes:
 *   title     — 8-bar E minor hearth prelude (84 BPM) for MenuScene & EndScene
 *   adventure — 16-bar forest lantern quest (102 BPM) with A/B melodic phrases,
 *               walking triangle bass, soft firefly counter-pad, and quiet brush
 */
export const TRACKS: readonly MusicTrack[] = [
  {
    id: 'title',
    bpm: 84,
    stepsPerBeat: 2,
    cutoffHz: 2200,
    voices: [
      {
        wave: 'triangle',
        gain: 0.044,
        attack: 0.025,
        release: 0.28,
        gate: 0.78,
        filterHz: 680,
        steps: seq(
          'E2 - - . B2 - . . | C3 - - . G2 - . . | A2 - - . E2 - . . | B2 - - . F#2 - . . | ' +
          'E2 - - . B2 - . . | C3 - - . G2 - . . | A2 - . B2 C3 - . D3 | B2 - - - . . . .',
        ),
      },
      {
        wave: 'square',
        gain: 0.024,
        attack: 0.014,
        release: 0.22,
        gate: 0.52,
        filterHz: 1650,
        steps: seq(
          'B4 . G4 E4 G4 - . . | E4 . G4 C5 B4 - . . | A4 . E4 C4 E4 - . . | F#4 - . A4 B4 - . . | ' +
          'E5 . D5 B4 G4 - . . | C5 . B4 G4 E4 - . . | A4 . C5 B4 A4 . G4 F#4 | E4 - - - . . . .',
        ),
      },
      {
        wave: 'sine',
        gain: 0.018,
        attack: 0.08,
        release: 0.35,
        gate: 0.85,
        detune: 4,
        steps: seq(
          'E5 - - - . . . . | G4 - - - . . . . | C5 - - - . . . . | B4 - - - . . . . | ' +
          'G5 - - - . . . . | E5 - - - . . . . | C5 - - - D5 - - - | B4 - - - . . . .',
        ),
      },
    ],
  },
  {
    id: 'adventure',
    bpm: 102,
    stepsPerBeat: 2,
    cutoffHz: 2500,
    voices: [
      // Walking triangle woodland bass across a 16-bar A/B progression.
      {
        wave: 'triangle',
        gain: 0.046,
        attack: 0.012,
        release: 0.16,
        gate: 0.72,
        filterHz: 720,
        steps: seq(
          'E2 - . B2 E2 - G2 . | C2 - . G2 C2 - E2 . | G2 - . D3 G2 - B2 . | D2 - . A2 D2 - F#2 . | ' +
          'E2 - . B2 E2 - G2 . | C2 - . G2 C2 - E2 . | A2 - . E2 A2 - C3 . | B2 - . F#2 B2 - . . | ' +
          'C3 - . G2 C3 - E3 . | D3 - . A2 D3 - F#3 . | G2 - . D3 B2 - G2 . | E2 - . B2 E2 - G2 . | ' +
          'A2 - . E2 A2 - C3 . | C3 - . G2 C3 - E3 . | F#2 - . B2 D#3 - B2 . | E2 - . B2 E2 - . .',
        ),
      },
      // Filtered 8-bit square folk lead (mysterious A section, uplifting B section).
      {
        wave: 'square',
        gain: 0.024,
        attack: 0.008,
        release: 0.14,
        gate: 0.56,
        filterHz: 1850,
        steps: seq(
          'E4 . G4 B4 E5 . D5 B4 | C5 - . G4 E4 - . . | G4 . A4 B4 D5 . C5 B4 | A4 - . F#4 D4 - . . | ' +
          'E4 . G4 B4 G5 . F#5 E5 | E5 . D5 C5 G4 - . . | A4 . B4 C5 E5 . D5 C5 | B4 - - . . . . . | ' +
          'C5 . D5 E5 G5 . E5 C5 | D5 . E5 F#5 A5 . F#5 D5 | G5 . F#5 D5 B4 . G4 B4 | E5 - . B4 G4 - . . | ' +
          'A4 . C5 E5 D5 . C5 B4 | C5 . E5 G5 E5 - . . | F#5 . D#5 B4 A4 . B4 D#5 | E5 - - . . . . .',
        ),
      },
      // Gentle firefly shimmer arpeggio.
      {
        wave: 'sine',
        gain: 0.017,
        attack: 0.04,
        release: 0.24,
        gate: 0.65,
        detune: 5,
        steps: seq(
          '. . B4 . . . G4 . | . . E5 . . . C5 . | . . D5 . . . B4 . | . . A4 . . . F#4 . | ' +
          '. . B4 . . . E5 . | . . G5 . . . E5 . | . . E5 . . . C5 . | . . D#5 . . . B4 .',
        ),
      },
      // Subtle leafy brush pulse.
      {
        wave: 'noise',
        gain: 0.011,
        attack: 0.004,
        release: 0.032,
        gate: 0.22,
        filterHz: 4800,
        filterType: 'bandpass',
        filterQ: 2.0,
        steps: seq('. C5:0.45 . C5:0.75 | . C5:0.4 C5:0.3 C5:0.7'),
      },
    ],
  },
]

export type TrackName = 'title' | 'adventure'

const engine = createMusicEngine(TRACKS, 'adventure')
let currentTrack: TrackName | null = null

bus.onWake((ac, master) => {
  engine.attach(ac, master)
  if (currentTrack && !engine.isPlaying()) engine.start(currentTrack)
})

export function ensureCtx() {
  bus.ensureCtx()
}

export function isMuted(): boolean {
  return bus.isMuted()
}

export function setMuted(m: boolean) {
  if (!ownMute) return
  bus.setMuted(m)
}

export const sfx = {
  jump: () => bus.tone({ type: 'square', freq: 150, endFreq: 300, durationMs: 150, gain: 0.08 }),
  doubleJump: () => bus.tone({ type: 'square', freq: 210, endFreq: 420, durationMs: 150, gain: 0.08 }),
  dash: () => bus.noise({ durationMs: 180, gain: 0.14, filterHz: 1100, filterType: 'bandpass', filterQ: 1.2 }),
  wallKick: () => {
    bus.tone({ type: 'square', freq: 110, endFreq: 55, durationMs: 100, gain: 0.07 })
    bus.noise({ durationMs: 90, gain: 0.06, filterHz: 1000, filterType: 'bandpass', filterQ: 1.4 })
  },
  land: () => bus.tone({ type: 'triangle', freq: 85, endFreq: 42, durationMs: 95, gain: 0.07 }),
  lantern: () => {
    bus.tone({ type: 'sine', freq: 440, endFreq: 880, durationMs: 280, gain: 0.11 })
    bus.tone({ type: 'triangle', freq: 659.25, endFreq: 987.77, durationMs: 220, gain: 0.06, delayMs: 60 })
  },
  // Low fuel (#70): falling, and deliberately unlike `lantern`, which rises.
  // The two are the only cues tied to light, so they must not be confusable.
  lowFuel: () => {
    bus.tone({ type: 'sine', freq: 300, endFreq: 200, durationMs: 250, gain: 0.07 })
    after(180, () => bus.tone({ type: 'sine', freq: 220, endFreq: 140, durationMs: 350, gain: 0.07 }))
  },
  // Picking up an oil flask: a short rise, quieter than lighting a lantern.
  flask: () => bus.tone({ type: 'sine', freq: 350, endFreq: 620, durationMs: 180, gain: 0.08 }),
  win: () => {
    bus.tone({ type: 'square', freq: 440, endFreq: 440, durationMs: 180, gain: 0.1 })
    after(180, () => bus.tone({ type: 'square', freq: 554.37, endFreq: 554.37, durationMs: 180, gain: 0.1 }))
    after(360, () => bus.tone({ type: 'square', freq: 659.25, endFreq: 880, durationMs: 380, gain: 0.11 }))
  },
  die: () => bus.tone({ type: 'sawtooth', freq: 200, endFreq: 50, durationMs: 460, gain: 0.1, filterHz: 900 }),
}

export const music = {
  play(name: TrackName = 'adventure') {
    if (currentTrack === name && engine.isPlaying()) return
    currentTrack = name
    engine.start(name)
    const ac = bus.context()
    const master = bus.master()
    if (ac && master) {
      engine.attach(ac, master)
      engine.start(name)
    }
  },
  stop() {
    currentTrack = null
    engine.stop()
  },
  get current() {
    return currentTrack
  },
}
