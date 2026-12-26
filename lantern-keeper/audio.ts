// audio.ts
// Lightweight Web Audio API synth for 8-bit sound effects

import { createAudioBus } from '../shared/music'
import { after, every, type CancelTimer } from '../shared/pausable'
import { inPlayables } from '../shared/playables'
import { migrateKey, readSetting, writeSetting } from '../shared/storage'

// The context and its one master gain are the shared bus's (#224): on YouTube
// it is what stops for a pause, follows YouTube's mute and starts at
// `gameReady`. The voices and the tune below are this game's own.
const bus = createAudioBus()

/**
 * Whether the game offers a mute of its own. Not on YouTube, which has one:
 * a Playable should not add a second, and its own must never win (#224).
 */
export const ownMute = !inPlayables()

if (ownMute) {
  // Renamed from 'lantern_muted' (#104); carry the old setting across.
  migrateKey('lantern_muted', 'lantern_keeper_muted')
  // Through the guarded read: storage can be denied, and then this threw as
  // the module loaded and the game never started.
  bus.setMuted(readSetting('lantern_keeper_muted') === '1')
}

export function ensureCtx() { bus.ensureCtx() }

export function isMuted(): boolean { return bus.isMuted() }
export function setMuted(m: boolean) {
  if (!ownMute) return
  bus.setMuted(m)
  writeSetting('lantern_keeper_muted', m ? '1' : '0')
}

function playTone(
  type: OscillatorType,
  freqStart: number,
  freqEnd: number,
  duration: number,
  vol: number = 0.1
) {
  // Null while YouTube has the game paused.
  const audioCtx = bus.ensureCtx()
  const master = bus.master()
  if (!audioCtx || !master) return

  const osc = audioCtx.createOscillator()
  const gain = audioCtx.createGain()

  osc.type = type
  osc.connect(gain)
  gain.connect(master)

  const now = audioCtx.currentTime
  osc.frequency.setValueAtTime(freqStart, now)
  if (freqStart !== freqEnd) {
    osc.frequency.exponentialRampToValueAtTime(freqEnd, now + duration)
  }

  gain.gain.setValueAtTime(vol, now)
  gain.gain.exponentialRampToValueAtTime(0.01, now + duration)

  osc.start(now)
  osc.stop(now + duration)
}

function playNoise(duration: number, vol: number = 0.1) {
  const audioCtx = bus.ensureCtx()
  const master = bus.master()
  if (!audioCtx || !master) return

  const bufferSize = audioCtx.sampleRate * duration
  const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < bufferSize; i++) {
    data[i] = Math.random() * 2 - 1
  }

  const noise = audioCtx.createBufferSource()
  noise.buffer = buffer

  // Simple bandpass filter for "woosh" or "hit" sound
  const filter = audioCtx.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = 1000

  const gain = audioCtx.createGain()
  gain.gain.setValueAtTime(vol, audioCtx.currentTime)
  gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + duration)

  noise.connect(filter)
  filter.connect(gain)
  gain.connect(master)

  noise.start()
}

export const sfx = {
  jump: () => playTone('square', 150, 300, 0.15, 0.05),
  doubleJump: () => playTone('square', 200, 400, 0.15, 0.05),
  dash: () => playNoise(0.2, 0.15),
  wallKick: () => {
    playTone('square', 100, 50, 0.1, 0.05)
    playNoise(0.1, 0.05)
  },
  land: () => playTone('triangle', 80, 40, 0.1, 0.05),
  lantern: () => playTone('sine', 400, 800, 0.3, 0.1),
  // Low fuel (#70): falling, and deliberately unlike `lantern`, which rises.
  // The two are the only cues tied to light, so they must not be confusable.
  lowFuel: () => {
    playTone('sine', 300, 200, 0.25, 0.06)
    after(180, () => playTone('sine', 220, 140, 0.35, 0.06))
  },
  // Picking up an oil flask: a short rise, quieter than lighting a lantern.
  flask: () => playTone('sine', 350, 620, 0.18, 0.07),
  win: () => {
    playTone('square', 400, 400, 0.2, 0.1)
    after(200, () => playTone('square', 500, 500, 0.2, 0.1))
    after(400, () => playTone('square', 600, 800, 0.4, 0.1))
  },
  die: () => playTone('sawtooth', 200, 50, 0.5, 0.1)
}

let musicBus: GainNode | null = null
let stopTimer: CancelTimer | null = null
let currentTrack: string | null = null

function musicOut(audioCtx: AudioContext): GainNode | null {
  const master = bus.master()
  if (!master) return null
  if (!musicBus) {
    musicBus = audioCtx.createGain()
    musicBus.gain.value = 0.3
    musicBus.connect(master)
  }
  return musicBus
}

function musicNote(audioCtx: AudioContext, f: number, dur: number, at: number, wave: OscillatorType, vol: number) {
  if (f === 0) return
  const b = musicOut(audioCtx)
  if (!b) return
  const osc = audioCtx.createOscillator()
  const g = audioCtx.createGain()
  osc.type = wave
  osc.frequency.value = f
  osc.connect(g)
  g.connect(b)
  g.gain.setValueAtTime(0, at)
  g.gain.linearRampToValueAtTime(vol, at + 0.05)
  g.gain.exponentialRampToValueAtTime(0.001, at + dur * 0.9)
  osc.start(at)
  osc.stop(at + dur)
}

type MNote = { f: number; d: number }
const LEAD: MNote[] = [
  { f: 523.25, d: 0.125 }, { f: 587.33, d: 0.125 }, { f: 659.25, d: 0.25 },
  { f: 523.25, d: 0.25 }, { f: 783.99, d: 0.25 },
]
const BASS: MNote[] = [
  { f: 130.81, d: 0.25 }, { f: 0, d: 0.25 }, { f: 130.81, d: 0.5 },
]

const TRACKS: Record<string, { lead: OscillatorType; bass: OscillatorType; tempo: number; l: MNote[]; b: MNote[] }> = {
  adventure: { lead: 'square', bass: 'sawtooth', tempo: 0.7, l: LEAD, b: BASS }
}

export const music = {
  play(name: 'adventure') {
    if (currentTrack === name) return
    this.stop()
    const cfg = TRACKS[name]
    if (!cfg) return
    currentTrack = name
    let leadStep = 0, bassStep = 0
    const from = (bus.ensureCtx()?.currentTime ?? 0) + 0.1
    let leadT = from, bassT = from
    const tick = () => {
      if (currentTrack !== name) return
      const audioCtx = bus.ensureCtx()
      if (!audioCtx) return
      const horizon = audioCtx.currentTime + 0.25
      while (leadT < horizon) {
        const n = cfg.l[leadStep % cfg.l.length]
        musicNote(audioCtx, n.f, n.d * cfg.tempo, leadT, cfg.lead, 0.06)
        leadT += n.d * cfg.tempo
        leadStep++
      }
      while (bassT < horizon) {
        const n = cfg.b[bassStep % cfg.b.length]
        musicNote(audioCtx, n.f, n.d * cfg.tempo, bassT, cfg.bass, 0.08)
        bassT += n.d * cfg.tempo
        bassStep++
      }
    }
    tick()
    // Stops with the rest of the game on YouTube's pause, and goes on after.
    stopTimer = every(60, tick)
  },
  stop() {
    currentTrack = null
    stopTimer?.()
    stopTimer = null
  },
  get current() { return currentTrack }
}
