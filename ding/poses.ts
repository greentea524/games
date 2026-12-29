// How the bell is held, twelve drawings a second, and what a boss needs to know
// to be held too.
//
// Two clocks, on purpose. Where a character is moves every frame, because that
// is what is played. How it is posed changes twelve times a second, because
// that is what is drawn; a pose that answers the player starts its own twelfth
// at the press, so it is never late.
import type { BellPose } from './art'
import type { Pose } from './ink'
import { roundOf, type Fight, type Thing } from './rules'
import { TAU, bellAt, clamp, held, shoved, thingAt, type Scene } from './scene'

/** Beats since the fight's state last changed. */
export const beatsIn = (f: Fight) => ((f.time - f.since) * roundOf(f).bpm) / 60

/** What a boss is about to do, and what has just been done to it. */
export function cues({ fight: f, boss, view, calm }: Scene) {
  const time = f.time
  const waiting = f.things.filter((t) => !t.told).sort((x, y) => x.thrown - y.thrown)
  return {
    time,
    /** Seconds to a beat. */
    spb: 60 / roundOf(f).bpm,
    /** From 1 on the beat to -1 half way to the next, for keeping time to. */
    nod: calm ? 0 : Math.cos(TAU * held(f.beat, 6)),
    next: waiting.length ? waiting[0] : null,
    /** Seconds until that is thrown, and since the last thing was. */
    due: waiting.length ? waiting[0].thrown - time : 9,
    age: held(time - boss.threwAt),
    /** Which way a thing's spot is: -1, 0 or 1. */
    toward: (t: Thing) => (t.lane >= 0 ? Math.sign(view.spots[t.lane] - boss.x) : 0),
  }
}

/** How a boss is held. `open` is its mouth, and `awake` is 0 until it has a face. */
export interface BossPose extends Pose {
  open?: number
  angry?: number
  awake?: number
  phase?: number
}

/** How any of them takes a win, or a round lost: what it changes, or null in a fight. */
export function temper(scene: Scene): BossPose | null {
  const { fight: f } = scene
  const { time } = f
  if (f.state === 'lost') {
    const a = held(time - f.since)
    const ha = Math.abs(Math.sin(a * 11))
    return { eyes: 'shut', open: 0.25 + ha * 0.6, sy: 0.96 + ha * 0.1, sx: 1.04 - ha * 0.07, lean: -0.05, left: [-150, -46, 0.4, 'fist', 60], right: [225, -170, -0.35, 'point', -26] }
  }
  if (f.state === 'change') {
    const n = beatsIn(f)
    if (n < 2) return { eyes: 'dizzy', turn: held(time) * 5, lean: Math.sin(held(time) * 7) * 0.14, open: 0.3, left: [-160, 6, 1.6, 'open', 20], right: [160, 6, 1.5, 'open', -20] }
    if (n < 4) {
      const k = (n - 2) / 2
      return { angry: 1, sy: 1 - k * 0.32, sx: 1 + k * 0.2, shake: scene.calm ? 0 : Math.sin(time * 70) * (3 + k * 6), left: [-150, -96, -1.1, 'fist', 40], right: [150, -96, -2, 'fist', -40], look: [0, 0.2] }
    }
    const a = held(((n - 4) * 60) / roundOf(f).bpm)
    const k = Math.exp(-a * 2.2)
    return {
      angry: 1, open: clamp(1.15 - a * 0.42), sy: 1 + 0.26 * k * (0.7 + 0.3 * Math.cos(a * 22)), sx: 1 + 0.05 * Math.cos(a * 22) * k, look: [0, 0.1], lean: Math.sin(a * 19) * 0.05 * k,
      left: [-205, -205 + a * 60, -2.3 + a * 0.6, 'open', 30], right: [205, -205 + a * 60, -0.85 - a * 0.6, 'open', -30],
    }
  }
  return null
}

/**
 * What the staff downstairs have in common: how one wakes, keeps time, winds up
 * and throws. `rest` is how it stands, and its own file has the rest of it.
 * `busy` is that it is waking or in a temper, and has no time for anything else.
 */
export function onDuty<P extends BossPose>(scene: Scene, rest: P): { p: P; busy: boolean } {
  const { fight: f, boss } = scene
  const { time, spb, nod: b, next, due, age, toward } = cues(scene)
  const p = {
    phase: f.phase,
    angry: [0.1, 0.5, 1][f.phase],
    look: [clamp((bellAt(scene).x - boss.x) / 260, -1, 1), 0.7],
    sx: 1 - b * 0.02,
    sy: 1 + b * 0.028,
    ...rest,
  }
  const pose = (more: BossPose, busy = false) => ({ p: Object.assign(p, more), busy })
  if (f.state === 'intro' && f.beat < 4) {
    const a = held(time - boss.landedAt)
    const k = boss.thudded ? 0.1 * Math.exp(-a * 7) * Math.cos(a * 19) : 0
    return pose({ awake: 0, sx: 1 + k, sy: 1 - k, shake: f.beat > 3.3 ? Math.sin(f.beat * 40) * 4 : 0 }, true)
  }
  if (f.state === 'intro' && f.beat < 5.5) {
    const a = held(((f.beat - 4) * 60) / f.stage.phases[0].bpm)
    const k = 0.24 * Math.exp(-a * 6) * Math.cos(a * 15)
    return pose({ sy: 1 + k, sx: 1 - k * 0.6, open: clamp(1 - a * 0.4), angry: 0.5, look: [0, 0], left: [-180, -210, -2.5, 'open', 30], right: [180, -210, -0.64, 'open', -30] }, true)
  }
  const mood = temper(scene)
  if (mood) return pose(mood, true)
  if (f.state === 'won' || (f.slam && (time < f.slam.land || time > f.slam.leave))) return { p, busy: false }
  const last = boss.threw
  if (last && age < 0.34 && last.kind !== 'slam') {
    const k = Math.exp(-age * 7) * (last.kind === 'big' ? 1.5 : 1)
    const way = toward(last)
    pose({ open: clamp(1 - age * 1.8), sy: 1 + 0.15 * k, sx: 1 - 0.08 * k, lean: way * 0.08 * k, look: [way, 0.6], left: [-176, -150, -2.6, 'open', 26], right: [176, -150, -0.54, 'open', -26] })
  } else if (next && due < spb * 0.6 && next.kind !== 'slam') {
    const k = 1 - held(due, 16) / (spb * 0.6)
    pose({ sy: 1 - k * 0.14, sx: 1 + k * 0.09, look: [toward(next), 0.8], open: 0, left: [-146, -90 - k * 20, -1.3, 'fist', 34], right: [146, -90 - k * 20, -1.84, 'fist', -34] })
  } else if (next && due < spb * 1.3 && next.kind === 'slam') {
    const k = clamp(1 - held(due, 16) / (spb * 1.3))
    pose({ angry: 1, look: [0, -0.8], shake: Math.sin(time * 60) * (2 + k * 5), sy: 1 - k * 0.12, sx: 1 + k * 0.06, left: [-128, -210 - k * 40, -1, 'fist', 50], right: [128, -210 - k * 40, -2.14, 'fist', -50] })
  }
  return { p, busy: false }
}

/** The same boss with a thing just rung back into its face. */
export function knocked<P extends BossPose>(scene: Scene, p: P): P {
  const { time } = scene.fight
  const hit = held(time - scene.boss.hitAt)
  if (hit < 0.36) {
    const k = (scene.boss.hard ? 0.3 : 0.2) * Math.exp(-hit * 6) * Math.cos(hit * 20)
    Object.assign(p, { eyes: 'x', sx: (p.sx ?? 1) + k, sy: (p.sy ?? 1) - k, open: Math.max(p.open ?? 0, 0.35), lean: Math.sin(hit * 26) * 0.12, shake: Math.sin(hit * 60) * 8 })
  }
  return p
}

export function bellPose(scene: Scene): BellPose {
  const { fight: f, boss, calm } = scene
  const time = f.time
  const b = calm ? 0 : Math.cos(TAU * held(f.beat, 6))
  const at = bellAt(scene)
  const near = f.things.filter((t) => t.state === 'coming' && t.told).sort((x, y) => x.land - y.land)[0]
  const eyeOn = near ? thingAt(scene, near) : { x: boss.x, y: boss.y - 280 }
  const p: BellPose = {
    look: [clamp((eyeOn.x - at.x) / 240, -1, 1), clamp((eyeOn.y - at.y + 90) / 260, -1, 0.6)],
    sy: 1 + b * 0.04,
    sx: 1 - b * 0.035,
    left: [-92, -14 + b * 5, 2.2, 'fist', 26],
    right: [92, -14 + b * 5, 0.9, 'fist', -26],
    lips: near && near.kind !== 'small' && near.lane === f.lane ? 'o' : 'smile',
    footR: [28, 0, b > 0.4 ? -0.28 : 0],
  }
  const pose = (more: BellPose) => Object.assign(p, more)
  if (f.state === 'won' || f.state === 'lost') return endPose(p, f.state === 'won', held(time - f.since), calm)

  const ring = f.ring ? held(time - f.ring.at) : 9
  const hurt = held(time - f.hurtAt)
  if (f.dizzy()) {
    const a = held(time) * 9
    pose({ eyes: 'dizzy', turn: a, lips: 'sad', lean: Math.sin(a) * 0.16, sy: 0.95, left: [-88, 4, 1.7, 'open', 20], right: [88, 4, 1.4, 'open', -20] })
  } else if (ring < 0.42) {
    const down = ring < 0.08
    const k = Math.exp(-ring * 7)
    pose({
      sy: down ? 0.8 : 1 + 0.22 * k * Math.cos(ring * 24 - 1.2), sx: down ? 1.14 : 1 - 0.14 * k * Math.cos(ring * 24 - 1.2),
      hat: down ? 15 : 0, lips: 'shout', shake: down ? 0 : Math.sin(ring * 75) * 9 * k,
      right: down ? [34, -128, 2.6, 'flat', -78] : [72, -146, -1.2, 'open', -44], left: [-104, -66, 2.9, 'open', 22],
    })
  }
  const going = f.hop ?? shoved(scene)
  if (going) {
    const dir = going.to - going.from
    pose({ sy: (p.sy ?? 1) + 0.12, sx: 0.9, lean: dir * 0.22, footL: [-28 - dir * 24, -6, dir * 0.5], footR: [28 - dir * 24, -6, dir * 0.5] })
    if (ring > 0.42) pose({ left: [-104, -84, -2.6, 'open', 22], right: [104, -84, -0.5, 'open', -22] })
  }
  if (hurt < 0.6) {
    const flat = hurt < 0.17
    const k = Math.exp(-(hurt - 0.17) * 7) * Math.cos((hurt - 0.17) * 20)
    pose({ eyes: 'x', lips: 'grit', sy: flat ? 0.34 : 1 + 0.3 * k, sx: flat ? 1.42 : 1 - 0.22 * k, lean: 0, hat: 0, left: [-110, -40, 2.8, 'open', 16], right: [110, -40, 0.3, 'open', -16] })
  }
  return p
}

/** How it takes the end of the fight, `a` seconds after it. */
export function endPose(p: BellPose, won: boolean, a: number, calm: boolean): BellPose {
  if (won) {
    const j = calm ? 0.5 : Math.abs(Math.sin(a * 2.8))
    return Object.assign(p, { lips: 'shout', eyes: 'shut', jump: j * 50, sy: 0.94 + j * 0.14, sx: 1.05 - j * 0.1, left: [-100, -140, -2.1, 'open', 24], right: [100, -140, -1.04, 'open', -24], footL: [-28, 0, j * 0.4], footR: [28, 0, -j * 0.4] })
  }
  const k = 0.5 * Math.exp(-a * 3) * Math.cos(a * 11)
  return Object.assign(p, { lips: 'sad', eyes: a < 1.2 ? 'dizzy' : 'x', turn: a * 6, sy: 0.7 - k, sx: 1.16 + k * 0.5, lean: 0.1, left: [-116, 22, 2.8, 'open', 10], right: [116, 22, 0.3, 'open', -10] })
}
