// Ding!'s three tunes, read as a player of them would.
//
//   npx tsx ding/songs_test.ts
//
// Nobody can hear a unit test, so this holds what can be said on paper: every
// note a player dwells on belongs to the chord under it, and what the lift calls climbs from
// left to right whatever chord it is called on. A bar with too many notes in
// it, or a note there is no such thing as, throws as the songs are loaded.
import { SONGS } from './songs'
import { STAGES } from './stages'

let ok = true
const check = (name: string, pass: boolean, note = '') => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ` — ${note}` : ''}`)
}

for (const { id, place, bar } of STAGES) {
  const song = SONGS[id]
  console.log(`\n${place}`)
  // The trunk throws on any beat, so its stage does not count bars.
  check('the band counts as the boss does', song.bar % bar === 0 && (bar === 1 || song.bar === bar), `${song.bar} beats`)
  check('32 bars, each with its chord', song.bars.length === 32 && song.tune.length === 32 && song.bars.every((b) => song.bar % b.length === 0 || b.length === 1))

  // The ninth is as good as a note of the chord to a band of that year.
  const sweet = (i: number, on: number, midi: number) => {
    const chords = song.bars[i]
    const { root, fifth, notes } = chords[Math.floor((on / (song.bar * 2)) * chords.length)]
    return [...notes, root, fifth, root + 2].some((m) => (m - midi) % 12 === 0)
  }
  const sour: string[] = []
  let heard = 0
  song.tune.forEach((row, i) =>
    row.forEach(({ on, halves, midi }, k) => {
      const arrives = on % ((song.bar * 2) / song.bars[i].length) === 0
      if (halves < 2 && !arrives) return
      heard++
      // Or it is on its way, by a step, to one that does.
      const next = row[k + 1]
      const passing = next && Math.abs(next.midi - midi) <= 2 && sweet(i, next.on, next.midi)
      if (!sweet(i, on, midi) && !passing) sour.push(`bar ${i + 1}, ${midi}`)
    }),
  )
  check('a note that is held, or comes in with a chord, belongs to it', !sour.length && heard >= 32, sour.join('; ') || `${heard} of them`)

  const all = song.tune.flat()
  const [low, high] = [Math.min(...all.map((t) => t.midi)), Math.max(...all.map((t) => t.midi))]
  // A below the middle of a trumpet, to as high as film kept.
  check('the tune is where a trumpet can reach it', low >= 69 && high <= 88, `${low} to ${high}`)

  const dings = song.tune.filter((row) => row.some((a, i) => a.halves === 1 && row[i + 1]?.midi === a.midi && row[i + 1].on === a.on + 2 && row[i + 1].halves === 1))
  check('ding, ding is in it', dings.length > 0, `${dings.length} bars`)
  check('the tune plays through a break', song.breaks.every((b) => song.tune[b].length >= 4), `${song.breaks.length} bars`)

  const chords = song.bars.flat()
  const spot = (lane: number) => chords.map((c) => c.notes[lane])
  const climbs = [0, 1].every((lane) => Math.max(...spot(lane)) < Math.min(...spot(lane + 1)))
  check('a call further right is higher, over any two chords', climbs, [0, 1, 2].map((l) => `${Math.min(...spot(l))}-${Math.max(...spot(l))}`).join(', '))
}

console.log(ok ? '\nding songs: all passed' : '\nding songs: FAILED')
process.exit(ok ? 0 : 1)
