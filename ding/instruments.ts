// The instruments: a cartoon's dance band of about 1930, made of plain waves.
//
// What puts it in its year is mostly what is missing. A microphone and a strip
// of film kept the middle of the sound and lost both ends, so nothing here
// leans on its bottom note: the tuba is heard by its overtones, which is also
// the only way a phone's speaker can play one.
//
// Nothing in the band rings like a bell or falls like a whistle. Those are the
// game's own noises, and a player acts on them.
//
// What is struck or plucked is worked out once and played back after that. Made
// from oscillators each time, a roll on the xylophone was sixty things to build
// in one frame, and a slow phone drops frames for it on the beat.

/** Everything made once the player's first press lets there be sound. */
export interface Desk {
  ctx: AudioContext
  master: GainNode
  /** Where the band goes, to be put on film. */
  music: GainNode
  /** Where the noises go. The band is not among them, so each has its own volume. */
  room: GainNode
  noise: AudioBuffer
  /** A banjo's skin, which is most of what makes it one. */
  skin: BiquadFilterNode
  /** Whatever has been struck or plucked once already, by what it was. */
  kept: Map<string, AudioBuffer>
}
export interface NoteOptions {
  type?: OscillatorType
  gain?: number
  to?: AudioNode
  cut?: number
  attack?: number
  hold?: number
  bend?: number
  wobble?: number
}
interface HissOptions {
  type?: BiquadFilterType
  to?: AudioNode
  sweep?: number
  q?: number
}

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12)
const SILENT = 0.0001

/** One note: a wave through a filter, with a pluck or a held shape. */
export function note({ ctx, room }: Desk, at: number, midi: number, long: number, o: NoteOptions = {}) {
  const { type = 'triangle', gain = 0.2, to = room, cut = 3000, attack = 0.006, hold = 0, bend = 0, wobble = 0 } = o
  const osc = ctx.createOscillator()
  osc.type = type
  osc.frequency.setValueAtTime(hz(midi), at)
  if (bend) osc.frequency.exponentialRampToValueAtTime(hz(midi + bend), at + long)
  if (wobble) shake(ctx, osc.detune, at, long, 6, wobble)
  const f = ctx.createBiquadFilter()
  f.type = 'lowpass'
  f.frequency.value = cut
  const g = ctx.createGain()
  g.gain.setValueAtTime(SILENT, at)
  g.gain.exponentialRampToValueAtTime(gain, at + attack)
  if (hold) g.gain.setValueAtTime(gain, at + long * hold)
  g.gain.exponentialRampToValueAtTime(SILENT, at + long)
  osc.connect(f).connect(g).connect(to)
  osc.start(at)
  osc.stop(at + long + 0.05)
}

export function hiss({ ctx, room, noise }: Desk, at: number, long: number, gain: number, freq: number, o: HissOptions = {}) {
  const src = ctx.createBufferSource()
  src.buffer = noise
  const f = ctx.createBiquadFilter()
  f.type = o.type ?? 'bandpass'
  f.frequency.setValueAtTime(freq, at)
  if (o.sweep) f.frequency.exponentialRampToValueAtTime(o.sweep, at + long)
  f.Q.value = o.q ?? 0.8
  const g = ctx.createGain()
  g.gain.setValueAtTime(gain, at)
  g.gain.exponentialRampToValueAtTime(SILENT, at + long)
  src.connect(f).connect(g).connect(o.to ?? room)
  src.start(at, Math.random() * 0.5)
  src.stop(at + long + 0.02)
}

/** A bell struck once, `tone` high. */
export function strike(d: Desk, at: number, tone: number, loud: number, long: number) {
  for (const [ratio, gain, ring] of [[0, 0.3, 0.9], [12.1, 0.13, 0.6], [17.6, 0.09, 0.4], [28.9, 0.05, 0.2]]) note(d, at, tone + ratio, ring * long, { type: 'sine', gain: gain * loud, cut: 9000, attack: 0.002 })
}

function shake(ctx: BaseAudioContext, what: AudioParam, at: number, long: number, rate: number, depth: number, after = 0) {
  const lfo = ctx.createOscillator()
  const g = ctx.createGain()
  lfo.frequency.value = rate
  g.gain.setValueAtTime(after ? 0 : depth, at)
  if (after) g.gain.linearRampToValueAtTime(depth, at + after)
  lfo.connect(g).connect(what)
  lfo.start(at)
  lfo.stop(at + long + 0.1)
}

/** Up quickly, held, and let go: how anything that is blown is shaped. */
function breath(g: AudioParam, at: number, long: number, gain: number, attack: number) {
  const up = Math.min(attack, long * 0.4)
  g.setValueAtTime(SILENT, at)
  g.exponentialRampToValueAtTime(gain, at + up)
  g.setValueAtTime(gain, at + Math.max(up, long - 0.06))
  g.exponentialRampToValueAtTime(SILENT, at + long)
}

/**
 * A trumpet with a plunger over it. The hand comes away as the note starts and
 * goes back as it ends, which is the "wah", and it slides up into the note.
 * `growl` is the player's throat, `fall` is how far the note drops off, and a
 * `plain` one does not waver, which is for whoever is under the tune.
 */
export function horn({ ctx, music }: Desk, at: number, midi: number, long: number, gain: number, o: { growl?: boolean; fall?: number; plain?: boolean } = {}) {
  const osc = ctx.createOscillator()
  osc.type = 'sawtooth'
  osc.frequency.setValueAtTime(hz(midi - 1.2), at)
  osc.frequency.exponentialRampToValueAtTime(hz(midi), at + Math.min(0.06, long * 0.4))
  if (o.fall) {
    osc.frequency.setValueAtTime(hz(midi), at + long * 0.6)
    osc.frequency.exponentialRampToValueAtTime(hz(midi - o.fall), at + long)
  }
  if (long > 0.3 && !o.plain) shake(ctx, osc.detune, at, long, 6.2, 28, 0.25)
  const hand = ctx.createBiquadFilter()
  hand.type = 'bandpass'
  hand.Q.value = 1.7
  const open = Math.min(0.13, long * 0.5)
  hand.frequency.setValueAtTime(620, at)
  hand.frequency.exponentialRampToValueAtTime(1900, at + open)
  if (long > 0.3) hand.frequency.setValueAtTime(1900, at + long * 0.62)
  hand.frequency.exponentialRampToValueAtTime(720, at + long)
  const g = ctx.createGain()
  breath(g.gain, at, long, gain, 0.022)
  osc.connect(hand)
  if (o.growl) {
    // Its own gain, or it would go on growling after the note had stopped.
    const throat = ctx.createGain()
    shake(ctx, throat.gain, at, long, 27, 0.42)
    hand.connect(throat).connect(g)
  } else hand.connect(g)
  g.connect(music)
  osc.start(at)
  osc.stop(at + long + 0.05)
}

/** A clarinet: a hollow wave, and quick on its feet. */
export function reed({ ctx, music }: Desk, at: number, midi: number, long: number, gain: number) {
  const osc = ctx.createOscillator()
  osc.type = 'square'
  osc.frequency.setValueAtTime(hz(midi - 0.4), at)
  osc.frequency.exponentialRampToValueAtTime(hz(midi), at + 0.03)
  if (long > 0.3) shake(ctx, osc.detune, at, long, 5.4, 14, 0.2)
  const f = ctx.createBiquadFilter()
  f.type = 'lowpass'
  f.frequency.value = Math.min(3200, hz(midi) * 4.2)
  f.Q.value = 1.2
  const g = ctx.createGain()
  breath(g.gain, at, long, gain, 0.016)
  osc.connect(f).connect(g).connect(music)
  osc.start(at)
  osc.stop(at + long + 0.05)
}

/** A trombone, from one note to another without letting go. */
export function slide({ ctx, music }: Desk, at: number, from: number, to: number, long: number, gain: number) {
  const osc = ctx.createOscillator()
  osc.type = 'sawtooth'
  osc.frequency.setValueAtTime(hz(from), at)
  osc.frequency.setValueAtTime(hz(from), at + long * 0.15)
  osc.frequency.exponentialRampToValueAtTime(hz(to), at + long * 0.8)
  const f = ctx.createBiquadFilter()
  f.type = 'lowpass'
  f.frequency.setValueAtTime(700, at)
  f.frequency.linearRampToValueAtTime(1500, at + long * 0.8)
  f.Q.value = 2
  const g = ctx.createGain()
  breath(g.gain, at, long, gain, 0.05)
  osc.connect(f).connect(g).connect(music)
  osc.start(at)
  osc.stop(at + long + 0.05)
}

/** A musical saw, bent from the last note to this one and never quite still. */
export function saw({ ctx, music }: Desk, at: number, from: number, midi: number, long: number, gain: number) {
  const g = ctx.createGain()
  breath(g.gain, at, long, gain, 0.07)
  g.connect(music)
  for (const [times, share] of [[1, 1], [2, 0.16], [3, 0.1]]) {
    const osc = ctx.createOscillator()
    osc.frequency.setValueAtTime(hz(from) * times, at)
    osc.frequency.exponentialRampToValueAtTime(hz(midi) * times, at + Math.min(0.13, long * 0.4))
    shake(ctx, osc.detune, at, long, 5.6, 38, 0.18)
    const part = ctx.createGain()
    part.gain.value = share
    osc.connect(part).connect(g)
    osc.start(at)
    osc.stop(at + long + 0.05)
  }
}

export function tuba({ ctx, music }: Desk, at: number, midi: number, long: number, gain: number) {
  const osc = ctx.createOscillator()
  osc.type = 'sawtooth'
  osc.frequency.setValueAtTime(hz(midi - 0.7), at)
  osc.frequency.exponentialRampToValueAtTime(hz(midi), at + 0.04)
  // It opens as it is blown: the "oom".
  const f = ctx.createBiquadFilter()
  f.type = 'lowpass'
  f.frequency.setValueAtTime(260, at)
  f.frequency.exponentialRampToValueAtTime(640, at + 0.05)
  f.frequency.exponentialRampToValueAtTime(300, at + long)
  f.Q.value = 2.5
  const g = ctx.createGain()
  g.gain.setValueAtTime(SILENT, at)
  g.gain.exponentialRampToValueAtTime(gain, at + 0.02)
  g.gain.exponentialRampToValueAtTime(gain * 0.55, at + long * 0.6)
  g.gain.exponentialRampToValueAtTime(SILENT, at + long)
  osc.connect(f).connect(g).connect(music)
  osc.start(at)
  osc.stop(at + long + 0.05)
}

function once({ ctx, kept }: Desk, name: string, long: number, fill: (y: Float32Array, rate: number) => void): AudioBuffer {
  let buffer = kept.get(name)
  if (!buffer) {
    buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * long), ctx.sampleRate)
    fill(buffer.getChannelData(0), ctx.sampleRate)
    kept.set(name, buffer)
  }
  return buffer
}
/** Plays one back, let go after `long` if it is not left to ring. */
function again({ ctx }: Desk, buffer: AudioBuffer, at: number, gain: number, to: AudioNode, long?: number) {
  const src = ctx.createBufferSource()
  src.buffer = buffer
  const g = ctx.createGain()
  g.gain.setValueAtTime(gain, at)
  if (long) g.gain.exponentialRampToValueAtTime(SILENT, at + long)
  src.connect(g).connect(to)
  src.start(at)
  if (long) src.stop(at + long + 0.02)
}

/**
 * A plucked string: a burst of noise going round a loop one wave long, and
 * losing its top each time round.
 */
const string = (d: Desk, midi: number) =>
  once(d, `string ${midi}`, 0.6, (y, rate) => {
    const round = rate / hz(midi) - 0.5
    const whole = Math.floor(round)
    const part = round - whole
    let last = 0
    let top = 0
    for (let i = 0; i <= whole; i++) y[i] = Math.random() * 2 - 1
    for (let i = whole + 1; i < y.length; i++) {
      const back = y[i - whole] * (1 - part) + y[i - whole - 1] * part
      y[i] = 0.4965 * (back + last)
      last = back
      // The first time round is the pick, and is not what to measure it by.
      if (i > whole * 2) top = Math.max(top, Math.abs(y[i]))
    }
    for (let i = 0; i < y.length; i++) y[i] = Math.max(-1, Math.min(1, y[i] / top))
  })
export const pluck = (d: Desk, at: number, midi: number, long: number, gain: number) => again(d, string(d, midi), at, gain, d.music, long)

/** A banjo's chop: its strings one after another, down or back up. */
export const strum = (d: Desk, at: number, notes: readonly number[], long: number, gain: number, up = false) => again(d, chop(d, notes, up), at, gain, d.skin, long)
export const chop = (d: Desk, notes: readonly number[], up: boolean) =>
  once(d, `chop ${notes.join()} ${up}`, 0.4, (y, rate) =>
    (up ? [...notes].reverse() : notes).forEach((m, i) => {
      const from = string(d, m).getChannelData(0)
      const late = Math.round(i * 0.009 * rate)
      for (let j = late; j < y.length; j++) y[j] += from[j - late]
    }),
  )

/** Something hard struck: `parts` are each a note, how loud and how soon gone. */
const knock = (d: Desk, name: string, parts: readonly (readonly [midi: number, share: number, long: number, bend: number])[]) =>
  once(d, name, Math.max(...parts.map(([, , long]) => long)), (y, rate) => {
    for (const [midi, share, long, bend] of parts) {
      let turn = 0
      for (let i = 0; i < long * rate; i++) {
        const t = i / rate
        y[i] += share * Math.sin(turn) * Math.exp((-8 * t) / long) * Math.min(1, t / 0.0015)
        turn += (2 * Math.PI * hz(midi + (bend * t) / long)) / rate
      }
    }
  })

/** A xylophone, dry as a bone. It cannot hold a note, so it rolls on a long one. */
export function bones(d: Desk, at: number, midi: number, long: number, gain: number) {
  const bar = knock(d, `bone ${midi}`, [[midi, 1, 0.17, 0], [midi + 19, 0.4, 0.06, 0]])
  const blows = long > 0.42 ? Math.max(3, Math.round(long * 13)) : 1
  for (let i = 0; i < blows; i++) again(d, bar, at + (i * long) / blows, i ? gain * (0.42 + 0.22 * (i % 2)) : gain, d.music)
}

/** A hollow block of wood: `tone` 0 is low and 1 is high. */
export function block(d: Desk, at: number, tone: number, gain: number) {
  const midi = 78 + tone * 6
  again(d, knock(d, `block ${tone}`, [[midi, 1, 0.07, -1], [midi + 14.6, 0.5, 0.025, 0]]), at, gain, d.music)
}

/** A tom-tom, which drops as it is struck: `tone` as for a block. */
export function tom(d: Desk, at: number, tone: number, gain: number) {
  const midi = 43 + tone * 7
  again(d, knock(d, `tom ${tone}`, [[midi, 1, 0.34, -7], [midi + 7.6, 0.5, 0.16, -5], [midi + 19, 0.22, 0.04, 0]]), at, gain, d.music)
}

export function cowbell(d: Desk, at: number, gain: number) {
  for (const m of [72.6, 79.8]) note(d, at, m, 0.13, { type: 'square', gain, cut: 2600, attack: 0.001, to: d.music })
}

/** A cymbal struck and caught at once. */
export const choke = (d: Desk, at: number, gain: number, long = 0.07) => hiss(d, at, long, gain, 4300, { q: 0.6, to: d.music })

/** Sand on a floor, or anything else that is only a rustle. */
export const brush = (d: Desk, at: number, long: number, gain: number, freq: number, sweep?: number) => hiss(d, at, long, gain, freq, { to: d.music, sweep })

/**
 * Puts the band on film: a small room, a little too loud for the track, with
 * the ends of the sound gone and the reel not quite round. Returns where to
 * play to.
 */
export function onFilm(ctx: BaseAudioContext, noise: AudioBuffer, out: AudioNode): GainNode {
  const start = ctx.createGain()
  const bottom = ctx.createBiquadFilter()
  bottom.type = 'highpass'
  bottom.frequency.value = 190
  const crush = ctx.createWaveShaper()
  const curve = new Float32Array(1025)
  for (let i = 0; i < curve.length; i++) {
    const x = (i / 512 - 1) * 1.7
    // Fuller on one side than the other, as a valve is.
    curve[i] = (Math.tanh(x + 0.12) - Math.tanh(0.12)) / 1.35
  }
  crush.curve = curve
  const middle = ctx.createBiquadFilter()
  middle.type = 'peaking'
  middle.frequency.value = 1250
  middle.Q.value = 0.7
  middle.gain.value = 4.5
  const top = ctx.createBiquadFilter()
  top.type = 'lowpass'
  top.frequency.value = 4400
  top.Q.value = 0.6
  // Wow is the reel, once round in a second and a half; flutter is the teeth.
  const reel = ctx.createDelay(0.05)
  reel.delayTime.value = 0.006
  for (const [rate, depth] of [[0.65, 0.0009], [9.3, 0.000022]]) {
    const lfo = ctx.createOscillator()
    const g = ctx.createGain()
    lfo.frequency.value = rate
    g.gain.value = depth
    lfo.connect(g).connect(reel.delayTime)
    lfo.start()
  }
  const walls = ctx.createConvolver()
  const tail = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.32), ctx.sampleRate)
  const t = tail.getChannelData(0)
  const n = noise.getChannelData(0)
  for (let i = 0; i < t.length; i++) t[i] = n[i] * Math.exp((-5.5 * i) / t.length)
  walls.buffer = tail
  const wet = ctx.createGain()
  wet.gain.value = 0.3
  start.connect(bottom)
  bottom.connect(crush)
  bottom.connect(walls).connect(wet).connect(crush)
  // Turned down only now, so that it is the film it is too loud for.
  const level = ctx.createGain()
  level.gain.value = 0.45
  crush.connect(middle).connect(top).connect(reel).connect(level).connect(out)
  return start
}
