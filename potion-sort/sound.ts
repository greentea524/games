/**
 * Procedural Web Audio synthesis for Potion Sort (#191).
 *
 * Ships zero external audio files and silences `masterGain` instantaneously on
 * mute so automated RMS probes (#136) see zero lingering ramp.
 */

let ctx: AudioContext | null = null
let masterGain: GainNode | null = null
let muted = false

/** Creates or resumes the shared `AudioContext`, returning `null` if blocked. */
export function ensureCtx(): AudioContext | null {
  try {
    if (!ctx) {
      const Ctor =
        window.AudioContext ??
        (window as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext
      if (!Ctor) return null
      ctx = new Ctor()
      masterGain = ctx.createGain()
      masterGain.gain.setValueAtTime(muted ? 0 : 1, ctx.currentTime)
      masterGain.connect(ctx.destination)
    }
    if (ctx.state === 'suspended') void ctx.resume()
    return ctx
  } catch {
    return null
  }
}

export function isMuted(): boolean {
  return muted
}

export function setMuted(next: boolean): void {
  muted = next
  if (ctx && masterGain) {
    masterGain.gain.setValueAtTime(muted ? 0 : 1, ctx.currentTime)
  }
}

export function toggleMuted(): boolean {
  setMuted(!muted)
  return muted
}

function tone(
  freq: number,
  endFreq: number,
  durationMs: number,
  type: OscillatorType,
  gain: number,
  delaySec = 0,
): void {
  if (muted) return
  const ac = ensureCtx()
  if (!ac || !masterGain) return

  const start = ac.currentTime + delaySec
  const dur = durationMs / 1000
  const osc = ac.createOscillator()
  const amp = ac.createGain()

  osc.type = type
  osc.frequency.setValueAtTime(freq, start)
  if (endFreq !== freq) {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(1, endFreq),
      start + dur,
    )
  }

  amp.gain.setValueAtTime(0.0001, start)
  amp.gain.exponentialRampToValueAtTime(gain, start + 0.006)
  amp.gain.exponentialRampToValueAtTime(0.0001, start + dur)

  osc.connect(amp).connect(masterGain)
  osc.start(start)
  osc.stop(start + dur + 0.02)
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
