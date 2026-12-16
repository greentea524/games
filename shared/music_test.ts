// Pure unit tests for the shared procedural music sequencer (`shared/music.ts`).
//
//   npx tsx shared/music_test.ts
import {
  createMusicEngine,
  midiToHz,
  parseNote,
  seq,
  stepDurationSec,
  trackCycleSteps,
  type MusicTrack,
} from './music'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const throws = (fn: () => unknown): boolean => {
  try {
    fn()
    return false
  } catch {
    return true
  }
}

console.log('\nshared/music_test.ts')

// --- pitch & tempo arithmetic ------------------------------------------------

check(
  'midiToHz maps A4 (69) to 440 Hz and octaves double cleanly',
  Math.abs(midiToHz(69) - 440) < 1e-9 &&
    Math.abs(midiToHz(81) - 880) < 1e-9 &&
    Math.abs(midiToHz(57) - 220) < 1e-9 &&
    Math.abs(midiToHz(60) - 261.6255653) < 1e-5,
  `C4=${midiToHz(60).toFixed(2)} Hz, A4=${midiToHz(69)} Hz`,
)

check(
  'parseNote handles naturals, sharps, flats, and case',
  parseNote('C4') === 60 &&
    parseNote('A4') === 69 &&
    parseNote('F#3') === 54 &&
    parseNote('Gb3') === 54 &&
    parseNote('bb2') === 46 &&
    parseNote('C0') === 12,
  `C4=${parseNote('C4')}, F#3=${parseNote('F#3')}, Bb2=${parseNote('bb2')}`,
)

check(
  'parseNote rejects malformed note names',
  throws(() => parseNote('H4')) && throws(() => parseNote('C')) && throws(() => parseNote('')),
)

check(
  'stepDurationSec computes beat subdivisions accurately',
  Math.abs(stepDurationSec(120, 2) - 0.25) < 1e-9 &&
    Math.abs(stepDurationSec(120, 4) - 0.125) < 1e-9 &&
    Math.abs(stepDurationSec(90, 3) - 60 / 90 / 3) < 1e-9,
  `120bpm/8th=${stepDurationSec(120, 2)}s`,
)

check(
  'stepDurationSec rejects non-positive tempo or subdivision',
  throws(() => stepDurationSec(0, 2)) && throws(() => stepDurationSec(120, 0)),
)

// --- step pattern parser -----------------------------------------------------

{
  const steps = seq('C4 - E4 . | G4:0.6 - - _')
  check(
    'seq parses notes, ties, rests, velocities, and barlines',
    steps.length === 8 &&
      steps[0]?.midi === 60 &&
      steps[0]?.steps === 2 &&
      steps[0]?.vel === 1 &&
      steps[1] === null &&
      steps[2]?.midi === 64 &&
      steps[2]?.steps === 1 &&
      steps[3] === null &&
      steps[4]?.midi === 67 &&
      steps[4]?.steps === 3 &&
      Math.abs((steps[4]?.vel ?? 0) - 0.6) < 1e-9 &&
      steps[5] === null &&
      steps[6] === null &&
      steps[7] === null,
    `${steps.length} steps`,
  )

  const transposed = seq('C4 G4', 12)
  check(
    'seq applies optional semitone transposition',
    transposed[0]?.midi === 72 && transposed[1]?.midi === 79,
    `C5=${transposed[0]?.midi}, G5=${transposed[1]?.midi}`,
  )

  check(
    'seq rejects invalid velocity suffixes',
    throws(() => seq('C4:-1')) && throws(() => seq('C4:abc')),
  )
}

// --- track validation & headless engine state --------------------------------

{
  const a: MusicTrack = {
    id: 'alpha',
    bpm: 108,
    stepsPerBeat: 2,
    voices: [
      { wave: 'triangle', gain: 0.04, steps: seq('C4 E4 G4 B4') },
      { wave: 'sine', gain: 0.04, steps: seq('C3 - G2 - A2 -') },
    ],
  }
  const b: MusicTrack = {
    id: 'beta',
    bpm: 128,
    stepsPerBeat: 4,
    voices: [{ wave: 'sawtooth', gain: 0.03, steps: seq('A2 . A2 . | C3 . E3 .') }],
  }

  check(
    'trackCycleSteps computes LCM across polymetric voices',
    trackCycleSteps(a) === 12 && trackCycleSteps(b) === 8,
    `alpha=${trackCycleSteps(a)}, beta=${trackCycleSteps(b)}`,
  )

  check(
    'trackCycleSteps rejects empty voices or tracks',
    throws(() => trackCycleSteps({ id: 'empty', bpm: 100, voices: [] })) &&
      throws(() =>
        trackCycleSteps({ id: 'blank', bpm: 100, voices: [{ wave: 'sine', gain: 0.02, steps: [] }] }),
      ),
  )

  const engine = createMusicEngine([a, b], 'alpha')
  check(
    'music engine tracks state cleanly before AudioContext attaches',
    engine.currentTrack() === 'alpha' && !engine.isPlaying(),
  )
  engine.start()
  engine.setTrack('beta')
  engine.setLayer(2)
  engine.setCutoff(900)
  check(
    'start, setTrack, setLayer, setCutoff update engine safely headless',
    engine.isPlaying() && engine.currentTrack() === 'beta',
  )
  engine.stop()
  check('stop halts playback flag cleanly', !engine.isPlaying())
  engine.dispose()
}

// --- every game's soundtrack validates cleanly -------------------------------

const GAME_TRACKS: readonly [string, () => Promise<{ TRACKS: readonly MusicTrack[] }>, number][] = [
  ['tower-stacker', () => import('../tower-stacker/audio'), 2],
  ['tube-runner', () => import('../tube-runner/audio'), 6],
  ['potion-sort', () => import('../potion-sort/sound'), 5],
  ['minigolf', () => import('../minigolf/audio'), 3],
  ['tilt-maze', () => import('../tilt-maze/audio'), 3],
  ['voxel-digger', () => import('../voxel-digger/audio'), 1],
]

for (const [name, load, expectedCount] of GAME_TRACKS) {
  const { TRACKS } = await load()
  const ids = new Set(TRACKS.map((t) => t.id))
  const cycles = TRACKS.map((t) => trackCycleSteps(t))
  check(
    `${name}: soundtrack defines ${expectedCount} valid unique track(s)`,
    TRACKS.length === expectedCount && ids.size === expectedCount && cycles.every((c) => c > 0),
    TRACKS.map((t, i) => `${t.id}@${t.bpm}bpm(${cycles[i]})`).join(', '),
  )
}

console.log(ok ? '\nALL MUSIC CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
