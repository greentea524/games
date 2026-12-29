// A small hotel band, and the noises.
//
// The band plays to the fight's clock and not the other way round: each beat is
// booked a moment ahead at the time the rules say it falls, so what lands on a
// beat in the picture lands on it in the music, at any frame rate. What it
// plays in each room is in `songs.ts`, and what on is in `instruments.ts`.

import * as made from './instruments'
import { chop, hiss, note, onFilm, strike, type Desk } from './instruments'
import type { Fight } from './rules'
import { SONGS, type Chord, type Song, type Tone } from './songs'
import type { StageId } from './stages'

/** Where the second half of a beat falls: late, which is what makes it swing. */
const SWING = 0.64
/** Which tunes are played as they are written, down the middle of the beat. */
const STRAIGHT: readonly Song['style'][] = ['waltz', 'polka', 'chase']
const AHEAD = 0.2
/**
 * A busy beat is twenty notes, and a slow phone cannot make them all in one
 * frame. So a few are made each frame, the soonest first, and any that are due
 * before a slow frame would be over.
 */
const A_FRAME = 4
const DUE = 0.12

export type Noise = 'taste' | 'stamp' | 'back' | 'call' | 'chime' | 'swoop' | 'ring' | 'rung' | 'dizzy' | 'hop' | 'bump' | 'spit' | 'peg' | 'unpeg' | 'plug' | 'swap' | 'simmer' | 'steam' | 'clang' | 'clank' | 'heave' | 'thud' | 'hit' | 'hurt' | 'roar' | 'poof' | 'won' | 'lost'
/** What a noise may need to know: the beat it is on, to be in tune with, and whose it is. */
interface About {
  beat?: number
  perfect?: boolean
  lane?: number
  big?: boolean
}
export type Band = ReturnType<typeof createBand>
/** How loud each half of it is, from 0 to 1. */
export interface Volume {
  music: number
  sounds: number
}

const LOUD = 0.85
const MUSIC = 0.62

export function createBand(muted = false, volume: Volume = { music: 1, sounds: 1 }) {
  /** The two volumes, once there is a desk to have them. */
  let faders: Record<keyof Volume, GainNode> | null = null
  /** When a taste of the band is over, so that a second is not laid on it. */
  let tasted = 0
  let desk: Desk | null = null
  let skew: number | null = null
  let next = 0
  let first = 0
  let song: Song = SONGS.trunk
  let waiting: { at: number; play: () => void }[] = []

  /** An instrument that is asked now and plays when there is a moment. */
  const seated = <Rest extends unknown[]>(play: (d: Desk, at: number, ...rest: Rest) => void) => (d: Desk, at: number, ...rest: Rest) => {
    waiting.push({ at, play: () => play(d, at, ...rest) })
  }
  const tuba = seated(made.tuba)
  const strum = seated(made.strum)
  const pluck = seated(made.pluck)
  const horn = seated(made.horn)
  const reed = seated(made.reed)
  const slide = seated(made.slide)
  const saw = seated(made.saw)
  const bones = seated(made.bones)
  const block = seated(made.block)
  const cowbell = seated(made.cowbell)
  const tom = seated(made.tom)
  const choke = seated(made.choke)
  const brush = seated(made.brush)

  /** Lets there be sound. Only a player's own press may, so call it from one. */
  async function wake(): Promise<void> {
    desk ??= open()
    if (desk && desk.ctx.state !== 'running') await desk.ctx.resume().catch(() => {})
  }
  function open(): Desk | null {
    if (typeof AudioContext === 'undefined') return null
    const ctx = new AudioContext()
    const low = ctx.createBiquadFilter()
    low.type = 'highpass'
    low.frequency.value = 130
    const high = ctx.createBiquadFilter()
    high.type = 'lowpass'
    high.frequency.value = 6200
    const squash = ctx.createDynamicsCompressor()
    squash.threshold.value = -16
    squash.ratio.value = 5
    const master = ctx.createGain()
    master.gain.value = muted ? 0 : LOUD
    const mix = ctx.createGain()
    mix.connect(low).connect(high).connect(squash).connect(master).connect(ctx.destination)
    const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const d = noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    faders = { music: ctx.createGain(), sounds: ctx.createGain() }
    faders.music.gain.value = volume.music
    faders.sounds.gain.value = volume.sounds
    faders.music.connect(mix)
    faders.sounds.connect(mix)
    const room = faders.sounds
    // The band is on an old film. The noises are not, so they stand clear of it.
    // It is turned down after the film, which it would be a cleaner band without.
    const music = ctx.createGain()
    music.gain.value = MUSIC
    music.connect(onFilm(ctx, noise, faders.music))
    const skin = ctx.createBiquadFilter()
    skin.type = 'peaking'
    skin.frequency.value = 1500
    skin.gain.value = 7
    skin.connect(music)
    return { ctx, master, music, room, noise, skin, kept: new Map() }
  }

  const barAt = (n: number) => (Math.floor(n / song.bar) + song.bars.length * 64) % song.bars.length
  const beatOf = (n: number) => ((n % song.bar) + song.bar) % song.bar
  /** What the band is on at a beat. A bar with two chords gives each half. */
  function chordAt(n: number): Chord {
    const chords = song.bars[barAt(n)]
    return chords[Math.floor((beatOf(n) / song.bar) * chords.length)]
  }

  /** One beat: the count, whoever keeps the time, and the tune over them. */
  function beat(d: Desk, n: number, at: number, long: number, f: Fight) {
    const { state, phase } = f
    const bar = barAt(n)
    const q = beatOf(n)
    // Dust on the film.
    if (Math.random() < 0.6) brush(d, at + Math.random() * long, 0.004, 0.16 * Math.random(), 2600)
    if (state === 'intro' && n < song.bar) {
      block(d, at, q ? 0 : 1, 0.4) // the count
      if (n === song.bar - 1) block(d, at + long * SWING, 0, 0.3)
      return
    }
    const off = at + long * (STRAIGHT.includes(song.style) ? 0.5 : SWING)
    if (state === 'change') {
      // It is up to something: on tiptoe, a step higher each beat.
      const step = n - first
      const up = 0.3 + step * 0.05
      tuba(d, at, 48 + step, long * 0.4, up)
      pluck(d, at, 60 + step, 0.3, up)
      bones(d, off, 72 + step, 0.1, up * 0.7)
      block(d, at, step % 2, 0.2)
      if (step >= 4) brush(d, at, long * 0.95, 0.05 + 0.03 * step, 1200, 4000)
      return
    }
    // While a call is out the band holds back: that is the tune to listen to.
    const called = f.things.some((t) => t.called !== undefined && f.timeOf(n + 1) > t.called && f.timeOf(n) < t.land)
    const alone = state === 'fight' && song.breaks.includes(bar)
    if (alone) {
      // The band stops dead and leaves the tune out there.
      if (q === 0) {
        tuba(d, at, chordAt(n).root, long * 0.5, 0.5)
        strum(d, at, chordAt(n).notes, 0.16, 0.3)
        choke(d, at, 0.3)
      } else block(d, at, q % 2, 0.16)
    } else PLAYERS[song.style]({ d, bar, q, at, off, long, phase, called, chord: chordAt(n) })
    if (state !== 'fight' && state !== 'intro') return
    for (const tone of song.tune[bar]) {
      if (Math.floor(tone.on / 2) !== q) continue
      const place = (half: number) => at + long * (Math.floor(half / 2) - q) + (half % 2 ? off - at : 0)
      const when = place(tone.on)
      const held = place(tone.on + tone.halves) - when
      LEADS[song.style]({ d, tone, bar, phase, when, held: held * (tone.halves > 1 ? 0.94 : 0.8), loud: called ? 0.35 : 1, chord: chordAt(n) })
    }
  }

  interface Bit {
    d: Desk
    bar: number
    q: number
    at: number
    off: number
    long: number
    phase: number
    called: boolean
    chord: Chord
  }
  /** Whoever keeps the time. There is more of them each round. */
  const PLAYERS: Record<Song['style'], (bit: Bit) => void> = {
    // Two beats to a tuba and two to a banjo: oom, chuck, oom, chuck.
    foxtrot({ d, bar, q, at, off, long, phase, chord }) {
      if (q % 2 === 0) tuba(d, at, q && chord === song.bars[bar][0] ? chord.fifth : chord.root, long * 0.7, 0.52)
      else {
        strum(d, at, chord.notes, 0.26, 0.4)
        choke(d, at, 0.12)
      }
      if (phase >= 1) {
        strum(d, off, chord.notes, 0.12, 0.16, true)
        choke(d, off, 0.09, 0.04)
      }
      if (phase === 2) {
        if (q % 2 === 0) strum(d, at, chord.notes, 0.14, 0.22)
        // The clarinet has had enough of waiting its turn.
        const run = [0, 2, 1, 3]
        reed(d, at, chord.notes[run[q]] + 24, (off - at) * 0.85, 0.045)
        reed(d, off, chord.notes[run[(q + 1) % 4]] + 23, long * 0.3, 0.035)
      }
      if (bar % 8 === 7) {
        // Two bells' worth of rest in the tune, and somebody always fills it.
        if (q === 1) for (let i = 0; i < 3; i++) block(d, at + (i * long) / 3, i === 1 ? 1 : 0, 0.3)
        if (q === 3 && phase >= 1) cowbell(d, off, 0.09)
      }
      if (bar % 4 === 3 && q === 2 && phase >= 1) slide(d, at, chord.root + 7, song.bars[(bar + 1) % song.bars.length][0].root + 12, long * 1.9, 0.16)
    },
    // Sand on the floor, a clock on the wall and a plucked bass.
    softshoe({ d, bar, q, at, off, long, phase, called, chord }) {
        const low = q && chord === song.bars[bar][0] ? chord.fifth : chord.root
      if (q % 2 === 0) {
        pluck(d, at, low + 12, long * 0.9, 0.6)
        tuba(d, at, low, long * 0.45, phase === 2 ? 0.42 : 0.24)
      } else if (!called) for (const m of chord.notes.slice(0, 3)) reed(d, at, m, 0.12, 0.042 + phase * 0.008)
      block(d, at, q % 2 ? 0 : 1, 0.2)
      brush(d, at, long * 0.4, 0.1, 3400, 2200)
      brush(d, off, long * 0.22, 0.16, 3800)
      // Something in the works has come loose.
      if (phase >= 1 && (q === 3 || phase === 2)) for (let i = 0; i < 3; i++) block(d, off + i * 0.045, i === 1 ? 1.6 : 1.1, 0.13)
      if (phase === 2 && !called) {
        strum(d, at, chord.notes, 0.12, q % 2 ? 0.2 : 0.1)
        if (q === 3 && bar % 2) cowbell(d, off, 0.09)
        if (bar % 4 === 3 && q === 2) slide(d, at, chord.root + 19, chord.root + 7, long * 1.8, 0.16)
      }
    },
    // Oom, pah, pah.
    waltz({ d, bar, q, at, off, long, phase, chord }) {
      if (q === 0) {
        tuba(d, at, bar % 2 ? chord.fifth : chord.root, long * 1.1, 0.55)
        if (phase >= 1) choke(d, at, 0.2, 0.16)
      } else {
        for (const m of chord.notes.slice(0, 3)) reed(d, at, m, long * 0.4, 0.045)
        strum(d, at, chord.notes, 0.2, 0.22)
      }
      if (phase >= 1 && q === 2) block(d, off, bar % 2, 0.24)
      if (phase === 2) {
        choke(d, off, 0.08, 0.04)
        // Up and down the stairs behind it.
        if (q) bones(d, off, chord.notes[(q + bar) % 4] + 24, 0.1, 0.12)
        if (bar % 4 === 3 && q === 0) slide(d, at, chord.root + 12, song.bars[(bar + 1) % song.bars.length][0].root + 12, long * 2.8, 0.18)
      }
    },
    // Toms all the way through, and somebody adding it all up.
    stomp({ d, bar, q, at, off, long, phase, chord }) {
      const low = q >= 2 && chord === song.bars[bar][0] ? chord.fifth : chord.root
      tom(d, at, q % 2, q % 2 ? 0.5 : 0.62)
      if (q === 3 || phase >= 1) tom(d, off, q === 3 ? 1.6 : 0, q === 3 ? 0.4 : 0.24)
      if (q % 2 === 0) tuba(d, at, low, long * 0.6, 0.46)
      else {
        strum(d, at, chord.notes, 0.2, 0.34)
        choke(d, at, 0.1)
      }
      // The adding machine: three keys and a pull of the handle.
      if (phase >= 1 && bar % 2) {
        if (q < 3) for (const k of q === 1 ? [0, 0.5] : [0]) block(d, at + k * (off - at), 1.7, 0.17)
        else {
          block(d, at, 0.4, 0.26)
          brush(d, at + 0.03, long * 0.5, 0.2, 1700, 3600)
        }
      }
      if (phase === 2) {
        if (q % 2) tuba(d, at, low + 12, long * 0.4, 0.26)
        strum(d, off, chord.notes, 0.1, 0.16, true)
        // Two clarinets who have seen the total.
        for (const m of [chord.notes[2], chord.notes[1]]) reed(d, off, m + 12, long * 0.26, 0.036)
        if (bar % 4 === 3 && q === 2) slide(d, at, chord.root + 19, chord.root + 7, long * 1.8, 0.18)
      }
    },
    // Oom-pah, oom-pah, and a thimble up and down a washboard.
    polka({ d, bar, q, at, off, long, phase, chord }) {
      tuba(d, at, q % 2 ? chord.fifth : chord.root, long * 0.42, q % 2 ? 0.42 : 0.52)
      for (const m of chord.notes.slice(1)) reed(d, off, m, long * 0.24, 0.044)
      if (phase >= 1) strum(d, off, chord.notes, 0.1, 0.2, true)
      brush(d, at, long * 0.2, 0.2, 2300, 3600)
      brush(d, off, long * 0.14, 0.26, 3600, 2300)
      if (q === 3 || phase === 2) brush(d, at + long * 0.75, long * 0.12, 0.2, 2300, 3600)
      if (bar % 8 === 7 && q === 3) for (const k of [0, 0.25, 0.5]) block(d, at + k * long, k * 2, 0.24)
      if (phase === 2) {
        choke(d, off, 0.08, 0.04)
        if (q % 2 === 0) strum(d, at, chord.notes, 0.12, 0.18)
        if (bar % 4 === 3 && q === 2) slide(d, at, chord.root + 7, song.bars[(bar + 1) % song.bars.length][0].root + 12, long * 1.8, 0.17)
      }
    },
    // A banjo in four, and a typewriter that does not know when to stop. No
    // cowbell: in this room a bell would be somebody ringing up.
    quickstep({ d, bar, q, at, off, long, phase, chord }) {
      if (q % 2 === 0) tuba(d, at, q && chord === song.bars[bar][0] ? chord.fifth : chord.root, long * 0.6, 0.5)
      strum(d, at, chord.notes, q % 2 ? 0.2 : 0.1, q % 2 ? 0.34 : 0.18)
      brush(d, at, long * 0.3, q % 2 ? 0.2 : 0.1, 3400, 2300)
      brush(d, off, long * 0.14, 0.14, 3800)
      const keys = phase === 2 ? 4 : phase === 1 || bar % 2 ? 2 : 0
      if (q === 1 || (q === 3 && phase === 2)) for (let i = 0; i < keys; i++) block(d, at + (i * long) / 4, 1.4 + (i % 2) * 0.3, 0.15)
      if (phase >= 1) strum(d, off, chord.notes, 0.09, 0.13, true)
      if (phase === 2) {
        // Everybody on the line at once.
        const talk = [2, 3, 1, 2]
        reed(d, off, chord.notes[talk[q]] + 12, long * 0.2, 0.04)
        reed(d, at + long * 0.82, chord.notes[talk[(q + 1) % 4]] + 12, long * 0.14, 0.034)
        if (bar % 4 === 3 && q === 2) slide(d, at, chord.root + 19, chord.root + 7, long * 1.8, 0.17)
      }
    },
    // Eight to the bar in the left hand, over something that chuffs.
    boogie({ d, bar, q, at, off, long, phase, chord }) {
      const walk = [0, 4, 7, 9, 10, 9, 7, 4]
      tuba(d, at, chord.root + walk[q * 2], (off - at) * 0.8, 0.44)
      tuba(d, off, chord.root + walk[q * 2 + 1], (at + long - off) * 0.8, 0.34)
      pluck(d, at, chord.root + 12 + walk[q * 2], 0.24, 0.3)
      brush(d, at, long * 0.34, q % 2 ? 0.3 : 0.17, 1300, 2600)
      brush(d, off, long * 0.18, 0.13, 1700, 2600)
      if (q % 2) {
        strum(d, at, chord.notes, 0.15, 0.26)
        choke(d, at, 0.09)
      }
      if (phase >= 1) {
        tom(d, at, q % 2 ? 1 : 0, 0.3)
        if (q === 3) tom(d, off, 1.4, 0.28)
      }
      if (phase === 2) {
        // The brass lean on the off beat, and the pipes knock.
        if (q % 2 === 0) for (const m of [chord.notes[2], chord.notes[1]]) horn(d, off, m + 12, long * 0.22, 0.12, { plain: true })
        if (bar % 2) block(d, off, 0.3, 0.24)
        if (bar % 4 === 3 && q === 2) slide(d, at, chord.root + 5, chord.root + 14, long * 1.8, 0.18)
      }
    },
    // Hooves. They stop to listen while it clangs, and only the count goes on.
    chase({ d, bar, q, at, off, long, phase, called, chord }) {
      tuba(d, at, q % 2 ? chord.fifth : chord.root, long * 0.36, called ? 0.3 : 0.5)
      if (called) return
      strum(d, off, chord.notes, 0.1, 0.3, true)
      tom(d, at, q % 2, 0.3 + phase * 0.05)
      for (const k of phase ? [0.5, 0.75] : [0.5]) block(d, at + k * long, k > 0.6 ? 0.2 : 0.7, 0.2)
      if (bar % 8 === 7 && q >= 2) for (const k of [0, 0.25, 0.5, 0.75]) tom(d, at + k * long, 0.4 + q * 0.3, 0.26)
      if (phase === 2) {
        choke(d, off, 0.1, 0.05)
        for (const m of [chord.notes[1], chord.notes[2]]) reed(d, off, m + 12, long * 0.2, 0.036)
        if (bar % 4 === 1 && q === 2) slide(d, at, chord.root + 7, chord.root + 19, long * 1.8, 0.17)
      }
    },
  }

  interface Line {
    d: Desk
    tone: Tone
    bar: number
    phase: number
    when: number
    held: number
    loud: number
    chord: Chord
  }
  /** The next note of the chord below the tune, for a second player on it. */
  const under = ({ tone, chord }: Line) => Math.max(...chord.notes.flatMap((m) => [m, m + 12]).filter((m) => m <= tone.midi - 3))
  const LEADS: Record<Song['style'], (line: Line) => void> = {
    // The trumpet has the tune, the xylophone the second time round, and a
    // trombone the middle. From the second round they stop taking turns.
    foxtrot(line) {
      const { d, tone, bar, phase, when, held, loud } = line
      const part = Math.floor(bar / 8)
      const fall = tone.halves >= 3 ? 2 : 0
      if (part !== 1 || phase === 2) horn(d, when, tone.midi, held, 0.4 * loud, { growl: phase === 2 && held > 0.25, fall })
      if (part === 1 || (phase >= 1 && part !== 2)) bones(d, when, tone.midi + 12, held, (part === 1 ? 0.24 : 0.13) * loud)
      if (part === 1 && phase < 2) reed(d, when, tone.midi - 12, held, 0.075 * loud)
      if (part === 2 || phase === 2) horn(d, when, under(line), held, 0.22 * loud, { fall, plain: true })
    },
    // A clarinet minding its manners, low down, until the works go. Nothing
    // here may ring: in this room a bell is somebody being called.
    softshoe(line) {
      const { d, tone, bar, phase, when, held, loud } = line
      const short = Math.min(held, 0.42)
      if (phase === 2) {
        horn(d, when, tone.midi, short, 0.34 * loud, { growl: held > 0.3 })
        // A wrong note first, and then the right one.
        if (tone.on % 4 === 0) bones(d, when, tone.midi + 11, 0.1, 0.12 * loud)
        bones(d, when + (tone.on % 4 === 0 ? 0.045 : 0), tone.midi + 12, 0.1, 0.18 * loud)
      } else {
        reed(d, when, tone.midi - 12, short, 0.095 * loud)
        pluck(d, when, tone.midi, 0.22, 0.4 * loud)
      }
      if (phase === 1 && bar % 16 >= 8) bones(d, when, tone.midi + 12, 0.1, 0.13 * loud)
    },
    // The saw sings it. The xylophone walks beside it, and then the brass come.
    waltz(line) {
      const { d, tone, phase, when, held, loud } = line
      saw(d, when, tone.from, tone.midi, held, 0.115 * loud)
      if (phase >= 1) bones(d, when, tone.midi + 12, 0.1, 0.17 * loud)
      if (phase === 2) {
        horn(d, when, tone.midi, held, 0.24 * loud)
        horn(d, when, under(line), held, 0.18 * loud, { plain: true })
      }
    },
    // A growl from the bottom of the trumpet, and the clarinet for the middle.
    // It climbs an octave when it loses its temper.
    stomp(line) {
      const { d, tone, bar, phase, when, held, loud } = line
      const middle = Math.floor(bar / 8) === 2
      const growl = held > 0.25
      if (!middle || phase === 2) horn(d, when, tone.midi - (phase === 2 ? 0 : 12), held, (phase === 2 ? 0.4 : 0.6) * loud, { growl, fall: tone.halves >= 3 ? 2 : 0 })
      if (middle || phase >= 1) reed(d, when, tone.midi, held, (middle ? 0.085 : 0.05) * loud)
      if (middle && phase >= 1) horn(d, when, under(line), held, 0.24 * loud, { plain: true })
      if (phase === 2) bones(d, when, tone.midi + 12, 0.1, 0.15 * loud)
    },
    // The clarinet skips and the xylophone skips after it. The trumpet has the
    // middle, where there is a tune to be had.
    polka(line) {
      const { d, tone, bar, phase, when, held } = line
      const loud = line.loud * 1.3
      const middle = Math.floor(bar / 8) === 2
      const short = middle ? held : Math.min(held, 0.17)
      if (!middle) reed(d, when, tone.midi, short, 0.1 * loud)
      if (!middle || phase >= 1) bones(d, when, tone.midi + 12, 0.1, (phase ? 0.24 : 0.15) * loud)
      if (middle || phase === 2) horn(d, when, tone.midi, short, (middle ? 0.42 : 0.3) * loud, { growl: phase === 2 && held > 0.4 })
      if (middle && phase >= 1) horn(d, when, under(line), short, 0.22 * loud, { plain: true })
    },
    // Dots and dashes on a muted trumpet, with the xylophone taking them down.
    quickstep(line) {
      const { d, tone, bar, phase, when, held } = line
      const loud = line.loud * 1.2
      const middle = Math.floor(bar / 8) === 2
      const short = Math.min(held, tone.halves > 1 ? 0.4 : 0.15)
      if (middle && phase < 2) reed(d, when, tone.midi - 12, held, 0.12 * loud)
      else horn(d, when, tone.midi, short, 0.38 * loud, { growl: phase === 2 && held > 0.3 })
      if (!middle || phase >= 1) bones(d, when, tone.midi + 12, 0.1, (0.14 + phase * 0.04) * loud)
      if (middle && phase >= 1) horn(d, when, under(line), short, 0.2 * loud, { plain: true })
    },
    // Twelve bars from the trumpet and twelve from the clarinet, with their
    // hats over the ends, and all of them for the way out.
    boogie(line) {
      const { d, tone, bar, phase, when, held, loud } = line
      const part = Math.min(2, Math.floor(bar / 12))
      const growl = held > 0.26
      if (part !== 1 || phase === 2) horn(d, when, tone.midi, held, 0.4 * loud, { growl, fall: tone.halves >= 3 ? 2 : 0 })
      if (part === 1) {
        reed(d, when, tone.midi - 12, held, 0.11 * loud)
        bones(d, when, tone.midi + 12, 0.1, 0.18 * loud)
      }
      if (part === 2 || (phase >= 1 && part === 1)) horn(d, when, under(line), held, 0.22 * loud, { plain: true })
      if (phase === 2 && part !== 1) bones(d, when, tone.midi + 12, 0.1, 0.13 * loud)
    },
    // Whoever can play it that fast. The trumpet only has breath for the long ones.
    chase(line) {
      const { d, tone, bar, phase, when, held, loud } = line
      const middle = Math.floor(bar / 8) === 2
      reed(d, when, tone.midi, Math.min(held, 0.3), 0.09 * loud)
      if (!middle || phase >= 1) bones(d, when, tone.midi + 12, 0.1, (0.17 + phase * 0.03) * loud)
      if (tone.halves > 1 || phase === 2) horn(d, when, tone.midi, held, 0.36 * loud, { growl: held > 0.3, fall: tone.halves >= 3 ? 2 : 0 })
      if (middle && tone.halves > 1) horn(d, when, under(line), held, 0.2 * loud, { plain: true })
    },
  }

  const now = (d: Desk) => d.ctx.currentTime + 0.004
  const sounds: Record<Noise, (d: Desk, about: Required<About>) => void> = {
    // Two bars' worth of the band, for somebody setting how loud it is.
    taste(d) {
      const t = now(d)
      if (t < tasted) return
      tasted = t + 1.1
      const { home } = song
      for (const [i, low] of [0, -5].entries()) {
        made.tuba(d, t + i * 0.5, home - 12 + low, 0.3, 0.52)
        made.strum(d, t + i * 0.5 + 0.25, [home, home + 4, home + 7], 0.24, 0.4)
      }
      ;[7, 9, 12].forEach((up, i) => made.horn(d, t + [0, 0.32, 0.5][i], home + up, i === 2 ? 0.4 : 0.16, 0.36))
    },
    // The bell is always in tune with the bar it is rung in.
    ring: (d, { beat: n }) => strike(d, now(d), chordAt(n).notes[2] + 24, 1.25, 1),
    rung(d, { beat: n, perfect }) {
      hiss(d, now(d), 0.09, 0.4, 1800)
      note(d, now(d), 60, 0.12, { type: 'square', gain: 0.18, cut: 1800, bend: 14 })
      if (perfect) for (const [i, m] of chordAt(n).notes.entries()) note(d, now(d) + i * 0.045, m + 24, 0.5, { type: 'sine', gain: 0.16, cut: 9000 })
    },
    // Ding for what is small and dong for what is big, higher to the right.
    call(d, { beat: n, lane, big }) {
      const tone = chordAt(n).notes[lane]
      if (big) {
        note(d, now(d), tone - 5, 0.6, { type: 'triangle', gain: 0.5, cut: 1600, attack: 0.003 })
        note(d, now(d), tone - 5 + 12.2, 0.3, { type: 'square', gain: 0.08, cut: 1500 })
      } else strike(d, now(d), tone + 19, 1.15, 0.6)
    },
    chime(d, { beat: n }) {
      for (const [i, m] of chordAt(n).notes.entries()) note(d, now(d) + i * 0.028, m + 31 + (i % 2) * 5, 0.4, { type: 'sine', gain: 0.1, cut: 11000, attack: 0.002 })
      hiss(d, now(d), 0.12, 0.1, 7600)
    },
    swoop(d) {
      hiss(d, now(d), 0.34, 0.34, 500, { sweep: 2600, q: 1.6 })
    },
    // Rubber on wood, and whatever it hit on its way back.
    stamp(d) {
      note(d, now(d), 52, 0.11, { type: 'square', gain: 0.3, cut: 900, bend: -9 })
      hiss(d, now(d), 0.05, 0.5, 700)
      hiss(d, now(d) + 0.035, 0.03, 0.2, 2600)
    },
    back: (d) => note(d, now(d) + 0.03, 60, 0.2, { type: 'square', gain: 0.17, cut: 1700, bend: 12 }),
    // Wood on a cord, and then off it.
    peg(d) {
      note(d, now(d), 88, 0.05, { type: 'square', gain: 0.12, cut: 2600 })
      note(d, now(d) + 0.06, 84, 0.05, { type: 'square', gain: 0.1, cut: 2600 })
    },
    unpeg(d) {
      note(d, now(d), 76, 0.07, { type: 'square', gain: 0.16, cut: 2400, bend: 9 })
      note(d, now(d) + 0.02, 57, 0.22, { type: 'triangle', gain: 0.24, bend: -5, wobble: 90 })
    },
    // A jack going home: higher for a spot further right, and lower for a big one.
    plug(d, { beat: n, lane, big }) {
      hiss(d, now(d), 0.03, 0.4, 2200)
      note(d, now(d) + 0.02, chordAt(n).notes[lane] + (big ? 0 : 12), big ? 0.16 : 0.1, { type: 'square', gain: 0.2, cut: big ? 1000 : 2000 })
    },
    swap(d) {
      note(d, now(d), 64, 0.13, { type: 'square', gain: 0.2, cut: 2200, bend: 17 })
      hiss(d, now(d) + 0.13, 0.04, 0.5, 2400)
      note(d, now(d) + 0.14, 81, 0.1, { type: 'square', gain: 0.18, cut: 2600 })
    },
    // Coming to the boil under a spot, and then up through it.
    simmer: (d) => hiss(d, now(d), 0.95, 0.34, 900, { sweep: 3200, q: 2.4 }),
    steam: (d) => hiss(d, now(d), 0.8, 0.5, 2600, { sweep: 1100, q: 0.5 }),
    // Iron on iron. A big one is two of them, and lower.
    clang(d, { beat: n, lane, big }) {
      const tone = chordAt(n).notes[lane] + (big ? 7 : 19)
      hiss(d, now(d), 0.03, 0.5, 3200)
      for (const [up, gain] of [[0, 0.2], [4.9, 0.12], [10.6, 0.1], [17.2, 0.06]]) note(d, now(d), tone + up, big ? 0.42 : 0.26, { type: big ? 'square' : 'triangle', gain: gain * (big ? 0.8 : 1.5), cut: big ? 2400 : 6000, attack: 0.002 })
    },
    clank(d) {
      for (const [up, gain] of [[0, 0.24], [6.3, 0.14], [13.8, 0.1]]) note(d, now(d), 55 + up, 0.2, { type: 'square', gain, cut: 2200, bend: -1, attack: 0.002 })
      hiss(d, now(d), 0.1, 0.35, 1300)
    },
    dizzy: (d) => note(d, now(d), 67, 0.3, { type: 'triangle', gain: 0.14, bend: -7, wobble: 60 }),
    hop: (d) => note(d, now(d), 72, 0.13, { type: 'sine', gain: 0.16, bend: 11 }),
    bump: (d) => note(d, now(d), 48, 0.12, { type: 'square', gain: 0.18, cut: 700 }),
    spit(d) {
      note(d, now(d), 55, 0.16, { type: 'square', gain: 0.17, cut: 1400, bend: 16 })
      hiss(d, now(d), 0.1, 0.25, 900)
    },
    heave: (d) => note(d, now(d), 81, 0.85, { type: 'sine', gain: 0.13, bend: -24, wobble: 20 }),
    thud(d) {
      note(d, now(d), 40, 0.32, { type: 'sine', gain: 0.9, bend: -10, cut: 700 })
      hiss(d, now(d), 0.24, 0.55, 420)
    },
    hit(d) {
      note(d, now(d), 76, 0.1, { type: 'square', gain: 0.17, cut: 2400, bend: -9 })
      hiss(d, now(d), 0.08, 0.4, 1400)
    },
    hurt(d) {
      for (const m of [58, 64.4, 71.3, 79.7]) note(d, now(d), m, 0.55, { type: 'square', gain: 0.1, cut: 2600, bend: -3 })
      hiss(d, now(d), 0.2, 0.45, 2400)
    },
    roar(d) {
      note(d, now(d), 38, 0.9, { type: 'sawtooth', gain: 0.4, cut: 900, wobble: 90, bend: 5 })
      hiss(d, now(d), 0.9, 0.4, 500, { sweep: 1600 })
    },
    poof: (d) => hiss(d, now(d), 0.16, 0.3, 1500, { sweep: 500 }),
    // A run up the bones, ta-da from everybody, and ding, ding.
    won(d) {
      const t = now(d) + 0.4
      const { home } = song
      ;[0, 4, 7, 9, 12, 16, 19, 21].forEach((up, i) => made.bones(d, t + i * 0.07, home + 12 + up, 0.1, 0.3))
      for (const [when, long] of [[0.62, 0.16], [0.86, 0.95]]) {
        for (const up of [4, 9, 12, 16]) made.horn(d, t + when, home + up, long, 0.24)
        made.tuba(d, t + when, home - 12, long, 0.6)
        made.choke(d, t + when, 0.45, long)
      }
      for (const when of [1.95, 2.17]) strike(d, t + when, home + 31, 0.8, 0.7)
    },
    // Everybody knows this one.
    lost(d) {
      const { home } = song
      ;[7, 6, 5].forEach((up, i) => made.horn(d, now(d) + 0.35 + i * 0.36, home - 12 + up, 0.33, 0.75))
      made.horn(d, now(d) + 1.43, home - 8, 1.2, 0.75, { growl: true, fall: 3 })
      made.tuba(d, now(d) + 2.6, home - 24, 0.4, 0.6)
    },
  }

  return {
    wake,
    /** Books every beat that falls in the next moment. Call it each frame. */
    follow(f: Fight) {
      if (!desk || desk.ctx.state !== 'running') return
      const { ctx } = desk
      const target = ctx.currentTime - f.time
      if (skew === null || Math.abs(target - skew) > 0.06) skew = target
      else skew += (target - skew) * 0.05
      // What is booked now is heard this much later.
      const late = Math.min(0.15, ctx.outputLatency || ctx.baseLatency || 0)
      const from = Math.ceil(f.beatAt(f.time + late))
      if (next < from) next = from
      while (f.timeOf(next) < f.time + late + AHEAD) {
        const at = Math.max(ctx.currentTime, f.timeOf(next) + skew - late)
        beat(desk, next, at, f.timeOf(next + 1) - f.timeOf(next), f)
        next++
      }
      waiting.sort((a, b) => a.at - b.at)
      for (let n = 0; waiting.length && (n < A_FRAME || waiting[0].at < ctx.currentTime + DUE); n++) waiting.shift()?.play()
    },
    /** From the top, in the room it is in now. */
    restart(id: StageId) {
      song = SONGS[id]
      next = 0
      skew = null
      waiting = []
      // The banjo tunes up before it is wanted, and not on the first beat.
      if (desk) for (const { notes } of song.bars.flat()) for (const up of [false, true]) chop(desk, notes, up)
    },
    /** The beat a climb starts from, as the tempo changes. */
    mark(n: number) {
      first = Math.ceil(n)
    },
    play(name: Noise, { beat: n = 0, perfect = false, lane = 1, big = false }: About = {}) {
      if (desk?.ctx.state === 'running') sounds[name](desk, { beat: n, perfect, lane, big })
    },
    rest() {
      if (desk?.ctx.state === 'running') void desk.ctx.suspend().catch(() => {})
    },
    mute(on: boolean) {
      muted = on
      desk?.master.gain.setTargetAtTime(on ? 0 : LOUD, desk.ctx.currentTime, 0.02)
    },
    volume(to: Volume) {
      volume = to
      if (!desk || !faders) return
      faders.music.gain.setTargetAtTime(to.music, desk.ctx.currentTime, 0.02)
      faders.sounds.gain.setTargetAtTime(to.sounds, desk.ctx.currentTime, 0.02)
    },
    /** Stops the tune and leaves the noises, so a check can hear one alone. */
    hush() {
      desk?.music.gain.setValueAtTime(0, desk.ctx.currentTime)
    },
    muted: () => muted,
    /** For checks: how loud it is right now. */
    level() {
      return desk && faders ? { state: desk.ctx.state, gain: desk.master.gain.value, music: faders.music.gain.value, sounds: faders.sounds.gain.value, at: desk.ctx.currentTime, next, skew } : null
    },
  }
}
