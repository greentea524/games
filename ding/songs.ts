// What the band plays in each room, in the manner of the dance bands that
// played for cartoons around 1930. All of the tunes are original.
//
// Each is 32 bars. A bar is written as its chord, or two for half a bar each,
// and its tune in halves of a beat: a note, '-' to hold it and '.' for a rest.
// Every tune has the same two short notes in it somewhere: ding, ding.
//
// Whatever the chord, its first note is lower than any chord's second, and that
// is lower than any third. The lift calls a spot by those three notes, so a
// call further right is always higher, though the chord has changed under it.
import type { StageId } from './stages'

export interface Chord {
  /** For the tuba: the root, and what it steps to in between. */
  root: number
  fifth: number
  notes: readonly number[]
}
export interface Tone {
  /** When, and how long for, in halves of a beat from the start of the bar. */
  on: number
  halves: number
  midi: number
  /** The note before it, for anything that slides. */
  from: number
}
export interface Song {
  /** Beats to a bar, as it is counted. */
  bar: number
  style: 'foxtrot' | 'softshoe' | 'waltz' | 'stomp' | 'polka' | 'quickstep' | 'boogie' | 'chase'
  /** The note it comes home to, for the tag at the end of a fight. */
  home: number
  bars: readonly (readonly Chord[])[]
  tune: readonly (readonly Tone[])[]
  /** Bars where the band stops and leaves the tune out on its own. */
  breaks: readonly number[]
}

const CHORDS: Record<string, Chord> = {
  'C6': { root: 48, fifth: 43, notes: [60, 64, 67, 69] },
  'Cm': { root: 48, fifth: 43, notes: [60, 63, 67, 72] },
  'Cm7': { root: 48, fifth: 43, notes: [58, 63, 67, 72] },
  'C7': { root: 48, fifth: 43, notes: [58, 64, 67, 72] },
  'Dm': { root: 50, fifth: 45, notes: [57, 62, 65, 69] },
  'D7': { root: 50, fifth: 45, notes: [60, 62, 66, 69] },
  'Eb': { root: 51, fifth: 46, notes: [58, 63, 67, 70] },
  'Eo': { root: 40, fifth: 46, notes: [58, 64, 67, 73] },
  'E7': { root: 40, fifth: 47, notes: [59, 62, 68, 71] },
  'F6': { root: 41, fifth: 48, notes: [60, 62, 65, 69] },
  'Fm6': { root: 41, fifth: 48, notes: [60, 62, 65, 68] },
  'F7': { root: 41, fifth: 48, notes: [60, 63, 65, 69] },
  'F#o': { root: 42, fifth: 48, notes: [60, 63, 66, 69] },
  'G': { root: 43, fifth: 50, notes: [59, 62, 67, 71] },
  'Gm7': { root: 43, fifth: 50, notes: [58, 62, 65, 67] },
  'Gm': { root: 43, fifth: 50, notes: [58, 62, 67, 70] },
  'G7': { root: 43, fifth: 50, notes: [59, 62, 65, 67] },
  'A7': { root: 45, fifth: 40, notes: [57, 61, 67, 69] },
  'Am6': { root: 45, fifth: 40, notes: [60, 64, 66, 69] },
  'B7': { root: 47, fifth: 42, notes: [57, 63, 66, 71] },
  'Bb6': { root: 46, fifth: 41, notes: [58, 62, 65, 67] },
  'Bo': { root: 47, fifth: 41, notes: [59, 62, 65, 68] },
}
const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

function pitch(name: string): number {
  const m = /^([A-G])([#b]?)(\d)$/.exec(name)
  if (!m) throw new Error(`"${name}" is not a note`)
  return 12 * (Number(m[3]) + 1) + STEPS[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0)
}

type Bar = readonly [chords: string, tune: string]

function song(about: Pick<Song, 'bar' | 'style' | 'home'> & { breaks?: readonly number[] }, lines: readonly Bar[]): Song {
  const bars = lines.map(([chords]) =>
    chords.split(' ').map((name) => {
      if (!CHORDS[name]) throw new Error(`"${name}" is not a chord`)
      return CHORDS[name]
    }),
  )
  const tune = lines.map(([, text]) => {
    const slots = text.trim().split(/\s+/)
    if (slots.length !== about.bar * 2) throw new Error(`"${text}" does not fill its bar`)
    const row: Tone[] = []
    slots.forEach((slot, on) => {
      if (slot === '-') row[row.length - 1].halves++
      else if (slot !== '.') row.push({ on, halves: 1, midi: pitch(slot), from: 0 })
    })
    return row
  })
  const all = tune.flat()
  all.forEach((tone, i) => (tone.from = all[(i + all.length - 1) % all.length].midi))
  return { breaks: [], ...about, bars, tune }
}

// The lobby: a hot foxtrot in C, for a trumpet with a plunger.
const LOBBY: readonly Bar[] = [
  ['C6', 'G5 . G5 . . E5 F5 F#5'],
  ['A7', 'G5 - E5 C#5 - A4 . .'],
  ['D7', 'A5 . A5 . . F#5 G5 G#5'],
  ['G7', 'A5 - F5 D5 - B4 . .'],
  ['C6 C7', 'C6 - B5 C6 Bb5 - G5 E5'],
  ['F6 Fm6', 'A5 - - C6 Ab5 - F5 D5'],
  ['C6 G7', 'E5 G5 . A5 G5 F5 D5 B4'],
]
const TROT = song({ bar: 4, style: 'foxtrot', home: 60, breaks: [22, 23] }, [
  ...LOBBY,
  ['C6 G7', 'C5 . . . G5 . G5 .'],
  ...LOBBY,
  ['C6', 'C5 . E5 G5 C6 . . .'],
  ['E7', 'B5 . . B5 - - G#5 E5'],
  ['E7', 'D5 E5 F5 E5 - - . .'],
  ['A7', 'A5 . . A5 - - G5 E5'],
  ['A7', 'C#5 D5 D#5 E5 - - . .'],
  ['D7', 'C6 . . C6 - - A5 F#5'],
  ['D7', 'E5 F5 F#5 A5 - - . .'],
  ['G7', 'B5 . A5 . G5 . F5 .'],
  ['G7', 'D5 D#5 E5 F5 D5 E5 F5 F#5'],
  ...LOBBY,
  ['C6', 'C5 . G5 . C6 . . .'],
])

// The lift hall: a soft-shoe in F, going up a floor every two bars and coming
// down in the middle.
const HALL: readonly Bar[] = [
  ['F6', 'A5 . F5 . C5 D5 F5 .'],
  ['F6 F#o', 'A5 . F5 . C5 Eb5 F#5 .'],
  ['Gm7', 'Bb5 . G5 . D5 F5 G5 .'],
  ['C7', 'Bb5 . G5 . E5 F5 G5 .'],
  ['F6', 'C6 . A5 . F5 G5 A5 .'],
  ['D7', 'C6 . A5 . F#5 G5 A5 .'],
  ['G7 C7', 'B5 . A5 G5 Bb5 . A5 G5'],
]
const SHOE = song({ bar: 4, style: 'softshoe', home: 65, breaks: [22, 23] }, [
  ...HALL,
  ['F6 C7', 'F5 . . . C6 . C6 .'],
  ...HALL,
  ['F6', 'F5 . A5 . C6 . . .'],
  ['Bb6', 'D6 - - C6 Bb5 . G5 .'],
  ['Bo', 'D6 - - B5 Ab5 . F5 .'],
  ['F6', 'C6 - - A5 F5 . D5 .'],
  ['D7', 'C6 - - A5 F#5 . D5 .'],
  ['G7', 'B5 - - A5 G5 . F5 .'],
  ['G7', 'D5 E5 F5 G5 A5 . B5 .'],
  ['C7', 'C6 . Bb5 . A5 . G5 .'],
  ['C7', 'C5 D5 E5 F5 F#5 G5 G#5 .'],
  ...HALL,
  ['F6', 'F5 . C6 . F5 . . .'],
])

// The ballroom: a waltz in D minor on a musical saw, for somebody who means it.
const BALL = song({ bar: 3, style: 'waltz', home: 62 }, [
  ['Dm', 'A5 - - - F5 -'],
  ['Dm', 'D5 - - - E5 F5'],
  ['Eo', 'G5 - - - E5 -'],
  ['Eo', 'Bb4 - - - C#5 E5'],
  ['A7', 'G5 - - - F5 E5'],
  ['A7', 'C#5 - - - D5 E5'],
  ['Dm', 'F5 - - - E5 D5'],
  ['Dm', 'A4 . A5 . A5 .'],
  ['Gm', 'Bb5 - - - G5 -'],
  ['Gm', 'D5 - - - F#5 G5'],
  ['Dm', 'A5 - - - F5 -'],
  ['Dm', 'D5 - - - C#5 D5'],
  ['E7', 'E5 - G#5 - B5 -'],
  ['E7', 'D6 - B5 - G#5 -'],
  ['A7', 'A5 - - - Bb5 A5'],
  ['A7', 'G5 - E5 - C#5 -'],
  ['F6', 'C6 - - A5 F5 -'],
  ['F6', 'A5 - - - C6 -'],
  ['C7', 'Bb5 - - G5 E5 -'],
  ['C7', 'G5 - - - Bb5 -'],
  ['C7', 'Bb5 - A5 - G5 -'],
  ['C7', 'C5 - E5 - G5 -'],
  ['F6', 'A5 - - - F5 -'],
  ['D7', 'F#5 . A5 . A5 .'],
  ['Gm', 'Bb5 - - A5 G5 -'],
  ['Eb', 'G5 - - - Bb5 -'],
  ['Dm', 'A5 - - G5 F5 -'],
  ['Dm', 'F5 - - - A5 -'],
  ['E7', 'G#5 - B5 - D6 -'],
  ['A7', 'C#6 - A5 - G5 -'],
  ['Dm', 'F5 - D5 - A4 -'],
  ['A7', '. E5 F5 F#5 G5 G#5'],
])

// The checkout: a stomp in A minor, on the toms, for somebody who is owed.
const LEDGER: readonly Bar[] = [
  ['Am6', 'A4 C5 E5 . E5 . C5 .'],
  ['Am6', 'D5 C5 D5 E5 - - . .'],
  ['Am6', 'A4 C5 E5 . E5 . C5 .'],
  ['Am6', 'D5 C5 B4 A4 - - . .'],
  ['Dm', 'D5 F5 A5 . A5 . F5 .'],
  ['Am6', 'E5 . D#5 E5 - - C5 .'],
  ['B7 E7', 'D#5 . F#5 . G#5 . B5 .'],
]
const STOMP = song({ bar: 4, style: 'stomp', home: 57, breaks: [22, 23] }, [
  ...LEDGER,
  ['Am6', 'A5 . . . E5 . E5 .'],
  ...LEDGER,
  ['Am6', 'A5 . E5 . A4 . . .'],
  ['C6', 'C6 - - B5 C6 - G5 -'],
  ['C6', 'E5 - - F5 G5 - - .'],
  ['G7', 'B5 - - A5 B5 - F5 -'],
  ['G7', 'D5 - - E5 F5 - - .'],
  ['F6', 'A5 - - G#5 A5 - F5 -'],
  ['Dm', 'D5 - - E5 F5 - A5 -'],
  ['E7', 'B5 . B5 . G#5 . E5 .'],
  ['E7', 'E5 F5 F#5 G5 G#5 A5 A#5 B5'],
  ...LEDGER,
  ['Am6', 'A4 . E5 . A5 . . .'],
])

// The laundry: a polka in G, for a washboard and somebody with elbows.
const WASH: readonly Bar[] = [
  ['G', 'D5 . G5 . B5 . G5 .'],
  ['G', 'D5 G5 B5 G5 D5 . B4 .'],
  ['D7', 'C5 . F#5 . A5 . F#5 .'],
  ['D7', 'C5 F#5 A5 F#5 D5 . C5 .'],
  ['D7', 'A5 . F#5 . D5 . C5 .'],
  ['G', 'B5 . B5 A5 G5 . D5 .'],
  ['A7 D7', 'C#5 E5 A5 G5 F#5 . A5 .'],
]
const POLKA = song({ bar: 4, style: 'polka', home: 55, breaks: [22, 23] }, [
  ...WASH,
  ['G D7', 'G5 . G5 . D5 . . .'],
  ...WASH,
  ['G', 'G5 . B5 . G5 . . .'],
  ['C6', 'E5 - - D5 E5 - G5 -'],
  ['C6', 'C6 - - B5 A5 - G5 -'],
  ['G', 'B5 - - A#5 B5 - D6 -'],
  ['G', 'G5 - - F#5 G5 - . .'],
  ['A7', 'E5 . A5 . C#6 . A5 .'],
  ['A7', 'E5 A5 C#6 A5 G5 . E5 .'],
  ['D7', 'F#5 . A5 . C6 . A5 .'],
  ['D7', 'D5 E5 F#5 G5 A5 B5 C6 C#6'],
  ...WASH,
  ['G', 'G5 . D5 . G5 . . .'],
])

// The phone room: a quickstep in B flat that is mostly dots and dashes.
const PHONES: readonly Bar[] = [
  ['Bb6', 'F5 F5 . F5 . F5 G5 .'],
  ['Bb6', 'D5 F5 Bb5 F5 G5 - . .'],
  ['G7', 'F5 F5 . F5 . F5 D5 .'],
  ['G7', 'B4 D5 G5 F5 D5 - . .'],
  ['Cm7', 'Eb5 Eb5 . Eb5 . Eb5 G5 .'],
  ['F7', 'A5 . G5 . F5 . Eb5 .'],
  ['Bb6 G7', 'D5 F5 Bb5 D6 B5 . G5 .'],
]
const QUICK = song({ bar: 4, style: 'quickstep', home: 58, breaks: [22, 23] }, [
  ...PHONES,
  ['Cm7 F7', 'C5 . Eb5 . F5 . F5 .'],
  ...PHONES,
  ['Bb6', 'Bb5 . F5 . Bb5 . . .'],
  ['Eb', 'G5 - Bb5 - G5 - Eb5 -'],
  ['Eb', 'Bb5 - G5 - Eb5 - - .'],
  ['Bb6', 'F5 - Bb5 - F5 - D5 -'],
  ['Bb6', 'G5 - F5 - D5 - - .'],
  ['C7', 'E5 . E5 E5 G5 . E5 .'],
  ['C7', 'Bb5 . Bb5 Bb5 G5 . E5 .'],
  ['F7', 'A5 A5 . A5 . A5 C6 .'],
  ['F7', 'Eb6 D6 C6 Bb5 A5 G5 F5 Eb5'],
  ...PHONES,
  ['Bb6', 'Bb5 . F5 . Bb5 . . .'],
])

// The boiler room: a boogie in D. Twelve bars, twelve bars, and eight to get out.
const BOOGIE = song({ bar: 4, style: 'boogie', home: 50, breaks: [22, 23] }, [
  ['D7', 'D5 - F5 F#5 A5 . F#5 .'],
  ['D7', 'A5 . B5 . A5 . F#5 .'],
  ['D7', 'D5 - F5 F#5 A5 . F#5 .'],
  ['D7', 'C6 - A5 - F#5 . D5 .'],
  ['G7', 'D5 - F5 . G5 . B5 .'],
  ['G7', 'D6 . B5 . G5 . F5 .'],
  ['D7', 'D5 - F5 F#5 A5 . F#5 .'],
  ['D7', 'A5 . F#5 . D5 . . .'],
  ['A7', 'C#6 . A5 . G5 . E5 .'],
  ['G7', 'B5 . G5 . F5 . D5 .'],
  ['D7', 'D5 . F#5 . A5 . A5 .'],
  ['A7', 'G5 . G5 . E5 . C#5 .'],
  ['D7', 'A5 A5 . A5 . A5 F#5 .'],
  ['D7', 'A5 A5 . A5 C6 . A5 .'],
  ['D7', 'A5 A5 . A5 . A5 F#5 .'],
  ['D7', 'C6 . A5 . F#5 G5 G#5 A5'],
  ['G7', 'B5 B5 . B5 . B5 G5 .'],
  ['G7', 'B5 B5 . B5 D6 . B5 .'],
  ['D7', 'A5 A5 . A5 . A5 F#5 .'],
  ['D7', 'D5 E5 F5 F#5 A5 . . .'],
  ['A7', 'E5 . G5 . A5 . C#6 .'],
  ['G7', 'D6 . B5 . G5 . F5 .'],
  ['D7', 'D5 . F5 F#5 A5 . F#5 .'],
  ['D7', 'D6 . A5 . F#5 . D5 .'],
  ['G7', 'G5 - - - B5 - D6 -'],
  ['G7', 'F5 - - - D5 - - .'],
  ['D7', 'F#5 - - - A5 - D6 -'],
  ['B7', 'D#5 - F#5 - A5 - - .'],
  ['E7', 'E5 . G#5 . B5 . D6 .'],
  ['A7', 'C#6 . A5 . G5 . E5 .'],
  ['D7', 'D5 . F#5 . A5 . A5 .'],
  ['A7', 'G5 . G5 . A4 B4 C#5 .'],
])

// The fire door: a chase in G minor, which nobody has time to swing.
const RUN: readonly Bar[] = [
  ['Gm', 'G5 D5 G5 A5 Bb5 A5 G5 D5'],
  ['Gm', 'G5 . Bb5 . D6 - - .'],
  ['D7', 'F#5 D5 F#5 G5 A5 G5 F#5 D5'],
  ['D7', 'F#5 . A5 . C6 - - .'],
  ['Gm', 'Bb5 A5 G5 A5 Bb5 C6 D6 Bb5'],
  ['Cm', 'C6 Bb5 A5 G5 Eb5 - - .'],
  ['A7 D7', 'C#5 E5 G5 A5 F#5 . A5 .'],
]
const CHASE = song({ bar: 4, style: 'chase', home: 55, breaks: [22, 23] }, [
  ...RUN,
  ['Gm', 'G5 . . . D6 . D6 .'],
  ...RUN,
  ['Gm', 'G5 . D5 . G5 . . .'],
  ['Eb', 'Bb5 - - A5 Bb5 - G5 -'],
  ['Eb', 'Eb5 - - F5 G5 - - .'],
  ['Bb6', 'D6 - - C6 D6 - Bb5 -'],
  ['Bb6', 'F5 - - G5 Bb5 - - .'],
  ['Eo', 'E5 G5 Bb5 C#6 E6 C#6 Bb5 G5'],
  ['F#o', 'F#5 A5 C6 Eb6 C6 A5 F#5 D#5'],
  ['D7', 'D5 . D5 . F#5 . A5 .'],
  ['D7', 'C6 B5 Bb5 A5 G#5 G5 F#5 F5'],
  ...RUN,
  ['Gm', 'G5 . D5 . G5 . . .'],
])

export const SONGS: Record<StageId, Song> = { trunk: TROT, lift: SHOE, chandelier: BALL, bill: STOMP, laundry: POLKA, switchboard: QUICK, boiler: BOOGIE, firebell: CHASE }
